import type { RepairAttempt, TestExecution, VerificationReport } from '../../shared/types';

// Pure functions. Everything shown on the dashboard is derived from execution, repair and gate records.

export const STAGES = ['BUILD', 'TEST', 'ANALYZE', 'FIX', 'RETEST', 'SHIP'] as const;
export type StageState = 'done' | 'active' | 'todo' | 'failed';

export function loopStages(execs: TestExecution[], repairs: RepairAttempt[], gate?: VerificationReport): { states: StageState[]; note: string } {
  const sorted = [...execs].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
  const latest = sorted[sorted.length - 1];
  const lastRepair = [...repairs].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)).pop();
  const s: StageState[] = ['done', 'todo', 'todo', 'todo', 'todo', 'todo'];
  if (!latest) return { states: s, note: 'No Kane execution yet.' };
  if (latest.status === 'RUNNING') { s[1] = 'active'; return { states: s, note: 'Kane is running in a real browser.' }; }
  s[1] = latest.status === 'PASS' ? 'done' : 'failed';
  const ready = gate?.status === 'READY_TO_SHIP';
  if (latest.status === 'PASS' && !lastRepair) {
    s[5] = ready ? 'done' : 'active';
    return { states: s, note: ready ? 'Passed on the first run.' : 'Passed; the ship gate is still blocked.' };
  }
  if (latest.status === 'ERROR' || latest.status === 'NOT_RUN') return { states: s, note: 'Kane could not give a verdict. Fix the environment and run again. Nothing is verified.' };
  if (!lastRepair) { s[2] = 'active'; return { states: s, note: 'Failure recorded. Run the analyzer.' }; }
  s[2] = 'done';
  if (lastRepair.status === 'PENDING') { s[3] = 'active'; return { states: s, note: 'Awaiting repair: Kiro (or you) must change the code and report it.' }; }
  if (lastRepair.status === 'ABANDONED') { s[3] = 'failed'; return { states: s, note: 'Repair abandoned.' }; }
  s[3] = 'done';
  if (lastRepair.status === 'APPLIED') { s[4] = 'active'; return { states: s, note: 'Fix reported. A fresh Kane run is required before anything is verified.' }; }
  s[4] = 'done';
  if (lastRepair.status === 'RETESTED_PASS') {
    s[5] = ready ? 'done' : 'active';
    return { states: s, note: ready ? 'Retest passed in a fresh Kane execution.' : 'Retest passed; other mandatory flows still block the gate.' };
  }
  s[4] = 'failed';
  return { states: s, note: 'Retest failed. Another repair attempt is needed.' };
}

export type OverallState = 'NOT_EXECUTED' | 'RUNNING' | 'REAL_PASS' | 'REAL_FAIL' | 'EXECUTION_ERROR' | 'AWAITING_REPAIR' | 'VERIFICATION_BLOCKED' | 'READY_TO_SHIP';

/** READY_TO_SHIP needs the gate itself to say so. A lone PASS is REAL_PASS while the gate may still block. */
export function overallState(execs: TestExecution[], repairs: RepairAttempt[], gate?: VerificationReport): OverallState {
  if (execs.length === 0) return 'NOT_EXECUTED';
  const latest = [...execs].sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))[0];
  if (latest.status === 'RUNNING') return 'RUNNING';
  if (gate?.status === 'READY_TO_SHIP') return 'READY_TO_SHIP';
  if (repairs.some((r) => r.status === 'PENDING')) return 'AWAITING_REPAIR';
  if (latest.status === 'ERROR' || latest.status === 'NOT_RUN') return 'EXECUTION_ERROR';
  if (latest.status === 'FAIL') return 'REAL_FAIL';
  if (gate?.status === 'BLOCKED') return 'VERIFICATION_BLOCKED';
  return 'REAL_PASS';
}

export interface DemoStep { id: string; title: string; state: 'done' | 'active' | 'todo'; detail: string }

/**
 * Guided demo progress, computed from real records only. A step is "done" only when the matching
 * execution or repair record exists. The demo never runs anything by itself.
 */
export function demoSteps(args: {
  bugInjected: boolean;
  execs: TestExecution[];
  repairs: RepairAttempt[];
  gate?: VerificationReport;
  createFlowId?: string;
}): DemoStep[] {
  const { bugInjected, execs, repairs, gate, createFlowId } = args;
  const forFlow = execs.filter((e) => e.flowId === createFlowId).sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
  const firstPass = forFlow.find((e) => e.status === 'PASS');
  const failAfterPass = forFlow.find((e) => e.status === 'FAIL' && (!firstPass || Date.parse(e.startedAt) > Date.parse(firstPass.startedAt)));
  const applied = repairs.find((r) => r.appliedAt && (!failAfterPass || r.failedExecutionId === failAfterPass.id));
  const retest = applied?.retestExecutionId ? execs.find((e) => e.id === applied.retestExecutionId) : undefined;
  const defs: { id: string; title: string; done: boolean; detail: string }[] = [
    { id: 'baseline', title: 'Baseline: Kane PASS on correct code', done: Boolean(firstPass), detail: firstPass ? `Execution ${firstPass.id}` : 'Run Kane on the Task creation flow first.' },
    { id: 'bug', title: 'Inject the controlled bug (TaskFlow only)', done: bugInjected || Boolean(failAfterPass), detail: bugInjected ? 'Bug is active in taskflow/public/app.js' : failAfterPass ? 'Bug was injected' : 'Press Inject demo bug.' },
    { id: 'fail', title: 'Kane reports a real FAIL', done: Boolean(failAfterPass), detail: failAfterPass ? `Execution ${failAfterPass.id}: ${failAfterPass.failureReason ?? ''}` : 'Run the Task creation flow.' },
    { id: 'analyze', title: 'Analysis and repair instruction', done: repairs.some((r) => failAfterPass && r.failedExecutionId === failAfterPass.id), detail: 'Generated from the Kane failure record.' },
    { id: 'fix', title: 'Kiro changes the code and reports it', done: Boolean(applied), detail: applied ? `Reported by ${applied.appliedBy}: ${applied.appliedNote ?? ''}` : 'Ask Kiro to fix it (kaneloop_repair_report), or confirm your own edit on Repair History.' },
    { id: 'retest', title: 'Fresh Kane retest: PASS', done: retest?.status === 'PASS', detail: retest ? `Execution ${retest.id} is ${retest.status}` : 'Run the same flow again after the fix.' },
    { id: 'ship', title: 'Ship gate: READY TO SHIP', done: gate?.status === 'READY_TO_SHIP', detail: gate?.status === 'READY_TO_SHIP' ? 'All mandatory flows have a fresh PASS.' : 'Run the remaining mandatory flows.' },
  ];
  let activeSet = false;
  return defs.map((d) => {
    const state: DemoStep['state'] = d.done ? 'done' : !activeSet ? ((activeSet = true), 'active') : 'todo';
    return { id: d.id, title: d.title, detail: d.detail, state };
  });
}
