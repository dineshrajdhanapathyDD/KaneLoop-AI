import crypto from 'node:crypto';
import { APPLICATION_CATEGORIES, type FailureAnalysis, type Project, type RepairAttempt, type TestExecution } from '../../../shared/types.js';
import { config } from '../config.js';
import { COL, getStore } from '../db/store.js';
import { HttpError } from '../http.js';
import { bedrockProvider } from './analysis/bedrock.js';
import { heuristicProvider } from './analysis/heuristic.js';
import type { AnalysisProvider } from './analysis/provider.js';
import { getExecution, getFlow, getProject } from './projects.js';
import { mirrorRepair } from './aws/mirror.js';

const id = (p: string) => `${p}_${crypto.randomBytes(5).toString('hex')}`;

export function getProvider(name?: string): AnalysisProvider {
  return (name ?? config.analysisProvider) === 'bedrock' ? bedrockProvider : heuristicProvider;
}

export function analysisFor(executionId: string): FailureAnalysis | undefined {
  return getStore().list<FailureAnalysis>(COL.analyses, (a) => a.executionId === executionId)[0];
}

/** Analyse a FAIL/ERROR/NOT_RUN execution. A PASS is never analysed. */
export async function analyzeExecution(executionId: string, force = false, providerName?: string): Promise<FailureAnalysis> {
  const exec = getExecution(executionId);
  if (exec.status === 'PASS') throw new HttpError(409, 'Execution passed; there is nothing to analyse.');
  if (exec.status === 'RUNNING') throw new HttpError(409, 'Execution is still running.');
  const existing = analysisFor(executionId);
  if (existing && !force) return existing;
  const provider = getProvider(providerName);
  const draft = await provider.analyze(exec);
  const analysis: FailureAnalysis = {
    id: id('ana'),
    executionId,
    projectId: exec.projectId,
    ...draft,
    provider: provider.name,
    originalObjective: exec.objective,
    createdAt: new Date().toISOString(),
  };
  getStore().put(COL.analyses, analysis);
  getStore().audit('api', 'analysis.create', { executionId, provider: provider.name, category: analysis.category });
  return analysis;
}

export const listRepairs = (projectId?: string) =>
  getStore().list<RepairAttempt>(COL.repairs, projectId ? (r) => r.projectId === projectId : undefined);

export function getRepair(repairId: string): RepairAttempt {
  const r = getStore().get<RepairAttempt>(COL.repairs, repairId);
  if (!r) throw new HttpError(404, `Repair ${repairId} not found.`);
  return r;
}

/** Instruction text for Kiro. Built only from recorded facts. */
export function buildInstruction(project: Project, exec: TestExecution, a: FailureAnalysis, attempt: number): string {
  const isEnv = !APPLICATION_CATEGORIES.includes(a.category) && a.category !== 'UNKNOWN';
  return [
    `# KaneLoop repair request (attempt ${attempt} of ${project.maxRepairAttempts})`,
    '',
    `Project: ${project.name}`,
    `Source directory: ${project.projectDir}`,
    `App URL: ${project.appUrl}`,
    `Failed execution: ${exec.id} (Kane status ${exec.status})`,
    '',
    '## Failed user journey',
    a.failedJourney,
    '',
    '## Test scenario (do not change it)',
    a.originalObjective,
    '',
    '## Expected behavior',
    a.expectedBehavior,
    '',
    '## Observed behavior (reported by Kane)',
    a.observedBehavior,
    `Failed action: ${a.failedAction}`,
    '',
    '## Analysis',
    `Category: ${a.category} (confidence ${a.confidence}, provider ${a.provider})`,
    `Likely affected component (hint, not verified): ${a.affectedComponent}`,
    `Probable root cause: ${a.rootCause}`,
    ...(a.repairHint ? [`Suggested correction: ${a.repairHint}`] : []),
    '',
    '## Instructions',
    isEnv
      ? '- This is an environment or setup problem. Do not change application code. Fix the environment, then run verification again.'
      : `- Find the defect in the source under ${project.projectDir} and make the smallest change that fixes it.`,
    '- Do not edit the test flow, weaken its assertions, or hard-code values to satisfy it.',
    '- Do not change unrelated files.',
    '- When the change is saved, call the kaneloop_report_repair_applied MCP tool, then kaneloop_verify for a fresh Kane execution.',
    '- Do not report the project as verified until Kane returns PASS for a new execution.',
  ].join('\n');
}
/** Create (or return the open) repair instruction for a failed execution. Enforces the attempt cap. */
export async function createRepairInstruction(executionId: string): Promise<{ repair: RepairAttempt; analysis: FailureAnalysis }> {
  const exec = getExecution(executionId);
  const project = getProject(exec.projectId);
  const flow = getFlow(exec.flowId);
  const analysis = await analyzeExecution(executionId);
  const all = listRepairs(project.id).filter((r) => r.flowId === flow.id);
  const open = all.find((r) => r.failedExecutionId === executionId);
  if (open) return { repair: open, analysis };
  if (all.length >= project.maxRepairAttempts)
    throw new HttpError(409, `Repair attempt limit reached (${project.maxRepairAttempts}) for flow "${flow.name}". Stop and review manually.`);
  const attemptNumber = all.length + 1;
  const repair: RepairAttempt = {
    id: id('rep'),
    projectId: project.id,
    flowId: flow.id,
    failedExecutionId: executionId,
    analysisId: analysis.id,
    attemptNumber,
    instruction: buildInstruction(project, exec, analysis, attemptNumber),
    status: 'PENDING',
    createdAt: new Date().toISOString(),
  };
  getStore().put(COL.repairs, repair);
  getStore().audit('api', 'repair.create', { repairId: repair.id, executionId, attemptNumber });
  void mirrorRepair(repair);
  return { repair, analysis };
}

/** Only a person (dashboard) or Kiro (MCP) can declare that code was changed. Nothing here edits code. */
export function markRepairApplied(repairId: string, by: 'kiro-mcp' | 'user', note?: string): RepairAttempt {
  const r = getRepair(repairId);
  if (r.status !== 'PENDING') throw new HttpError(409, `Repair is ${r.status}; only PENDING repairs can be marked applied.`);
  const updated: RepairAttempt = { ...r, status: 'APPLIED', appliedBy: by, appliedNote: note?.slice(0, 1000), appliedAt: new Date().toISOString() };
  getStore().put(COL.repairs, updated);
  getStore().audit(by, 'repair.applied', { repairId, note });
  void mirrorRepair(updated);
  return updated;
}

export function abandonRepair(repairId: string): RepairAttempt {
  const r = getRepair(repairId);
  const updated: RepairAttempt = { ...r, status: 'ABANDONED' };
  getStore().put(COL.repairs, updated);
  return updated;
}

/** Called when a fresh execution finishes: ties it to the latest APPLIED repair of the same flow. */
export function linkRetest(exec: TestExecution) {
  if (exec.status === 'RUNNING') return;
  const pending = listRepairs(exec.projectId).find((r) => r.flowId === exec.flowId && r.status === 'APPLIED' && !r.retestExecutionId);
  if (!pending || !pending.appliedAt || Date.parse(exec.startedAt) < Date.parse(pending.appliedAt)) return;
  if (exec.status !== 'PASS' && exec.status !== 'FAIL') return; // ERROR/NOT_RUN is not a retest verdict
  const linked: RepairAttempt = { ...pending, retestExecutionId: exec.id, status: exec.status === 'PASS' ? 'RETESTED_PASS' : 'RETESTED_FAIL' };
  getStore().put(COL.repairs, linked);
  void mirrorRepair(linked);
}
