import type { TestExecution, VerificationFlowResult, VerificationReport } from '../../../shared/types.js';
import { listExecutions, listFlows, getProject } from './projects.js';
import { listRepairs } from './repair.js';

/**
 * Ship gate. Rules:
 *  - every mandatory flow needs a Kane execution whose LATEST status is PASS (an older PASS never counts);
 *  - ERROR, NOT_RUN and RUNNING are not PASS;
 *  - a repair reported as applied after the latest execution makes that result stale until Kane runs again.
 */
export function verifyProject(projectId: string): VerificationReport {
  const project = getProject(projectId);
  const flows = listFlows(projectId);
  const executions = listExecutions(projectId); // newest first
  const repairs = listRepairs(projectId);
  const reasons: string[] = [];

  if (flows.length === 0) reasons.push('No test flows defined.');
  if (flows.length > 0 && !flows.some((f) => f.mandatory)) reasons.push('No mandatory flow defined; nothing can be verified.');

  // listFlows is newest-first; show flows in the order they were created so "1. ... 5." reads top to bottom.
  const results: VerificationFlowResult[] = [...flows].reverse().map((flow) => {
    const latest: TestExecution | undefined = executions.find((e) => e.flowId === flow.id);
    const lastApplied = repairs
      .filter((r) => r.flowId === flow.id && r.appliedAt)
      .sort((a, b) => Date.parse(b.appliedAt!) - Date.parse(a.appliedAt!))[0];
    const stale = Boolean(latest && lastApplied && Date.parse(lastApplied.appliedAt!) > Date.parse(latest.startedAt));
    const res: VerificationFlowResult = {
      flowId: flow.id,
      flowName: flow.name,
      mandatory: flow.mandatory,
      latestExecutionId: latest?.id,
      latestStatus: latest?.status ?? 'NEVER_RUN',
      staleAfterRepair: stale,
    };
    if (flow.mandatory) {
      if (!latest) reasons.push(`Mandatory flow "${flow.name}" has never run.`);
      else if (latest.status !== 'PASS') reasons.push(`Mandatory flow "${flow.name}": latest Kane execution is ${latest.status}${latest.failureReason ? ` (${latest.failureReason})` : ''}.`);
      else if (stale) reasons.push(`Mandatory flow "${flow.name}": code was repaired after the last PASS. Run Kane again.`);
    }
    return res;
  });

  const exhausted = results.some(
    (r) => r.mandatory && r.latestStatus === 'FAIL' && repairs.filter((x) => x.flowId === r.flowId).length >= project.maxRepairAttempts, // same count the repair cap uses
  );
  if (exhausted) reasons.push(`Repair attempt limit (${project.maxRepairAttempts}) reached with a failing flow. Manual review needed.`);

  return {
    projectId,
    status: reasons.length === 0 ? 'READY_TO_SHIP' : 'BLOCKED',
    reasons,
    flows: results,
    repairAttempts: repairs.length,
    maxRepairAttempts: project.maxRepairAttempts,
    attemptsExhausted: exhausted,
    generatedAt: new Date().toISOString(),
  };
}
