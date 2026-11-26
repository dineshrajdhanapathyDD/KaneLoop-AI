import { describe, expect, it } from 'vitest';
import type { RepairAttempt, TestExecution, VerificationReport } from '../../../shared/types';
import { demoSteps, loopStages, overallState } from '../logic';

const ex = (o: Partial<TestExecution>): TestExecution => ({
  id: 'exe_1', projectId: 'p', flowId: 'f', flowName: 'Create task', objective: 'o', url: 'u', status: 'PASS',
  startedAt: '2026-01-01T00:00:00Z', steps: [], warnings: [], rawStdout: '', rawStderr: '', screenshots: [], command: '', attempt: 1, trigger: 'cli', ...o,
});
const rep = (o: Partial<RepairAttempt>): RepairAttempt => ({
  id: 'rep_1', projectId: 'p', flowId: 'f', failedExecutionId: 'exe_1', analysisId: 'a', attemptNumber: 1, instruction: '', status: 'PENDING', createdAt: '2026-01-01T00:01:00Z', ...o,
});
const gate = (status: VerificationReport['status']): VerificationReport => ({
  projectId: 'p', status, reasons: [], flows: [], repairAttempts: 0, maxRepairAttempts: 3, attemptsExhausted: false, generatedAt: '',
});

describe('overallState', () => {
  it('no executions means NOT_EXECUTED, never a pass', () => expect(overallState([], [], undefined)).toBe('NOT_EXECUTED'));
  it('a lone PASS is REAL_PASS until the gate says ready', () => {
    expect(overallState([ex({})], [], undefined)).toBe('REAL_PASS');
    expect(overallState([ex({})], [], gate('BLOCKED'))).toBe('VERIFICATION_BLOCKED');
    expect(overallState([ex({})], [], gate('READY_TO_SHIP'))).toBe('READY_TO_SHIP');
  });
  it('FAIL with a pending repair is AWAITING_REPAIR', () => {
    expect(overallState([ex({ status: 'FAIL' })], [rep({})], gate('BLOCKED'))).toBe('AWAITING_REPAIR');
  });
  it('ERROR and NOT_RUN are EXECUTION_ERROR, not a pass or an app failure', () => {
    expect(overallState([ex({ status: 'ERROR' })], [], gate('BLOCKED'))).toBe('EXECUTION_ERROR');
    expect(overallState([ex({ status: 'NOT_RUN' })], [], gate('BLOCKED'))).toBe('EXECUTION_ERROR');
  });
  it('a newer FAIL wins over an older PASS', () => {
    const older = ex({ id: 'a', startedAt: '2026-01-01T00:00:00Z' });
    const newer = ex({ id: 'b', status: 'FAIL', startedAt: '2026-01-02T00:00:00Z' });
    expect(overallState([older, newer], [], gate('BLOCKED'))).toBe('REAL_FAIL');
  });
});

describe('loopStages', () => {
  it('applied repair waits for a fresh retest', () => {
    const r = loopStages([ex({ status: 'FAIL' })], [rep({ status: 'APPLIED' })], gate('BLOCKED'));
    expect(r.states[3]).toBe('done');
    expect(r.states[4]).toBe('active');
    expect(r.states[5]).toBe('todo');
  });
  it('SHIP completes only when the gate is ready', () => {
    const e = [ex({ status: 'FAIL' })];
    const r = rep({ status: 'RETESTED_PASS' });
    expect(loopStages(e, [r], gate('BLOCKED')).states[5]).toBe('active');
    expect(loopStages(e, [r], gate('READY_TO_SHIP')).states[5]).toBe('done');
  });
  it('ERROR shows no verdict and no analysis stage', () => {
    const r = loopStages([ex({ status: 'ERROR' })], [], undefined);
    expect(r.states.slice(2)).toEqual(['todo', 'todo', 'todo', 'todo']);
  });
});

describe('demoSteps', () => {
  it('starts at the baseline and marks nothing done without records', () => {
    const s = demoSteps({ bugInjected: false, execs: [], repairs: [], createFlowId: 'f' });
    expect(s[0].state).toBe('active');
    expect(s.filter((x) => x.state === 'done')).toHaveLength(0);
  });
  it('a repair without a passing retest does not complete the retest step', () => {
    const pass = ex({ id: 'p1', startedAt: '2026-01-01T00:00:00Z' });
    const fail = ex({ id: 'f1', status: 'FAIL', startedAt: '2026-01-02T00:00:00Z' });
    const applied = rep({ failedExecutionId: 'f1', status: 'APPLIED', appliedAt: '2026-01-02T01:00:00Z', appliedBy: 'kiro-mcp' });
    const s = demoSteps({ bugInjected: false, execs: [pass, fail], repairs: [applied], createFlowId: 'f' });
    expect(s.find((x) => x.id === 'fix')?.state).toBe('done');
    expect(s.find((x) => x.id === 'retest')?.state).toBe('active');
    expect(s.find((x) => x.id === 'ship')?.state).toBe('todo');
  });
});
