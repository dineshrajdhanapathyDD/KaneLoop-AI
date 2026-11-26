import type { FailureAnalysis, RepairAttempt, TestExecution, VerificationReport } from '../../../shared/types.js';
import { HttpError } from '../http.js';
import { startExecution } from './kane/kane.service.js';
import { getProject, listFlows } from './projects.js';
import { createRepairInstruction } from './repair.js';
import { verifyProject } from './verification.js';

export interface LoopFlowResult {
  flowId: string;
  flowName: string;
  executionId: string;
  status: TestExecution['status'];
  failureReason?: string;
  summary?: string;
  testUrl?: string;
  analysis?: FailureAnalysis;
  repair?: RepairAttempt;
  note?: string;
}

export interface LoopResult {
  verification: VerificationReport;
  results: LoopFlowResult[];
  /** What the caller (Kiro) should do next. */
  next: string;
}

/**
 * One closed-loop pass: run Kane for each flow (default: mandatory flows), and for every FAIL
 * produce a structured repair instruction. Results come only from real Kane executions.
 */
export async function runVerification(
  projectId: string,
  trigger: TestExecution['trigger'],
  flowIds?: string[],
): Promise<LoopResult> {
  const project = getProject(projectId);
  const flows = listFlows(projectId).filter((f) => (flowIds?.length ? flowIds.includes(f.id) : f.mandatory)).reverse();
  if (flows.length === 0) throw new HttpError(400, 'No matching flows to run.');
  const results: LoopFlowResult[] = [];
  for (const flow of flows) {
    const { done } = await startExecution(project, flow, trigger);
    const exec = await done;
    const r: LoopFlowResult = {
      flowId: flow.id,
      flowName: flow.name,
      executionId: exec.id,
      status: exec.status,
      failureReason: exec.failureReason,
      summary: exec.summary,
      testUrl: exec.testUrl,
    };
    if (exec.status === 'FAIL' || exec.status === 'ERROR' || exec.status === 'NOT_RUN') {
      try {
        const { repair, analysis } = await createRepairInstruction(exec.id);
        r.repair = repair;
        r.analysis = analysis;
      } catch (e) {
        r.note = e instanceof HttpError ? e.message : (e as Error).message;
      }
    }
    results.push(r);
  }
  const verification = verifyProject(projectId);
  const failing = results.find((r) => r.repair && r.status === 'FAIL');
  const limit = results.find((r) => r.note?.includes('limit reached'));
  const next =
    verification.status === 'READY_TO_SHIP'
      ? 'All mandatory flows passed in fresh Kane executions. READY TO SHIP.'
      : limit
        ? 'Repair attempt limit reached. Stop and ask the user to review manually.'
        : failing
          ? `Apply the repair instruction (repair ${failing.repair!.id}), call kaneloop_report_repair_applied, then call kaneloop_verify again.`
          : 'Not verified. Read the reasons; the problem may be environmental (Kane sign-in, app not running).';
  return { verification, results, next };
}
