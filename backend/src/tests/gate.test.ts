import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { TestExecution } from '../../../shared/types.js';
import { REPO_ROOT, config } from '../config.js';
import { COL, SqliteStore, getStore, setStoreForTests } from '../db/store.js';
import { createFlow, createProject } from '../services/projects.js';
import { createRepairInstruction, markRepairApplied } from '../services/repair.js';
import { verifyProject } from '../services/verification.js';
import { observedFromSummary } from '../services/analysis/provider.js';
import { unsafeText, withoutTestAdvice } from '../services/analysis/bedrock.js';

let n = 0;
function exec(projectId: string, flowId: string, status: TestExecution['status'], startedAt: string, reason?: string): TestExecution {
  return getStore().put(COL.executions, {
    id: `exe_t${n++}`, projectId, flowId, flowName: 'f', objective: 'Open the app and click Add Task', url: 'http://localhost:4100',
    status, startedAt, endedAt: startedAt, failureReason: reason, steps: [{ index: 3, status: 'failed', remark: 'task does not appear in the list', ts: startedAt }],
    warnings: [], rawStdout: '', rawStderr: '', screenshots: [], command: 'kane-cli run', attempt: 1, trigger: 'cli',
  } as TestExecution);
}

describe('ship gate', () => {
  let pid: string;
  let fid: string;
  beforeEach(() => {
    setStoreForTests(new SqliteStore(':memory:'));
    config.analysisProvider = 'heuristic'; // tests must be deterministic and never call Bedrock, whatever the environment says
    const p = createProject({ name: 'p', description: '', appUrl: 'http://localhost:4100', projectDir: path.join(REPO_ROOT, 'taskflow'), maxRepairAttempts: 2 });
    pid = p.id;
    fid = createFlow(pid, { name: 'create task', instruction: 'Open the app and add a task', mandatory: true }).id;
  });

  it('lists flows in creation order and still enforces the repair cap per flow', async () => {
    const second = createFlow(pid, { name: 'second flow', instruction: 'Open the app and check the title', mandatory: true });
    expect(verifyProject(pid).flows.map((f) => f.flowId)).toEqual([fid, second.id]);
    // The cap looks counts up by flow id, not by array position: fail only the SECOND flow past its cap.
    for (let i = 0; i < 2; i++) await createRepairInstruction(exec(pid, second.id, 'FAIL', `2026-01-0${i + 1}T00:00:00Z`, 'x').id);
    const r = verifyProject(pid);
    expect(r.attemptsExhausted).toBe(true);
    expect(r.flows.find((f) => f.flowId === fid)?.latestStatus).toBe('NEVER_RUN');
  });
  it('blocks when never run', () => expect(verifyProject(pid).status).toBe('BLOCKED'));
  it('ready when latest mandatory run passed', () => {
    exec(pid, fid, 'PASS', '2026-01-01T00:00:00Z');
    expect(verifyProject(pid).status).toBe('READY_TO_SHIP');
  });
  it('older PASS cannot override a newer FAIL', () => {
    exec(pid, fid, 'PASS', '2026-01-01T00:00:00Z');
    exec(pid, fid, 'FAIL', '2026-01-02T00:00:00Z', 'x');
    expect(verifyProject(pid).status).toBe('BLOCKED');
  });
  it('newer ERROR / NOT_RUN blocks too', () => {
    exec(pid, fid, 'PASS', '2026-01-01T00:00:00Z');
    exec(pid, fid, 'NOT_RUN', '2026-01-02T00:00:00Z', 'app down');
    expect(verifyProject(pid).status).toBe('BLOCKED');
  });
  it('repair requires a fresh run before ship', async () => {
    const f = exec(pid, fid, 'FAIL', '2026-01-01T00:00:00Z', 'x');
    const { repair } = await createRepairInstruction(f.id);
    markRepairApplied(repair.id, 'user');
    expect(verifyProject(pid).status).toBe('BLOCKED');
    exec(pid, fid, 'PASS', new Date(Date.now() + 1000).toISOString());
    expect(verifyProject(pid).status).toBe('READY_TO_SHIP');
  });
  it('enforces the repair attempt limit', async () => {
    const a = exec(pid, fid, 'FAIL', '2026-01-01T00:00:00Z', 'x');
    await createRepairInstruction(a.id);
    const b = exec(pid, fid, 'FAIL', '2026-01-02T00:00:00Z', 'x');
    await createRepairInstruction(b.id);
    const c = exec(pid, fid, 'FAIL', '2026-01-03T00:00:00Z', 'x');
    await expect(createRepairInstruction(c.id)).rejects.toThrow(/limit reached/);
    expect(verifyProject(pid).attemptsExhausted).toBe(true);
  });
  it('classifies "task list remains empty" as DATA_NOT_PERSISTED', async () => {
    const f = exec(pid, fid, 'FAIL', '2026-01-01T00:00:00Z', 'agent_info: Three submissions cleared the title, but the task list remains empty with 0 active tasks.');
    const { analysis } = await createRepairInstruction(f.id);
    expect(analysis.category).toBe('DATA_PERSISTENCE');
  });
  it('classifies "did not add the task to the visible list" as DATA_PERSISTENCE', async () => {
    const f = exec(pid, fid, 'FAIL', '2026-01-01T00:00:00Z', 'The app did not add the requested task to the visible task list after the user submitted the completed form.');
    const { analysis } = await createRepairInstruction(f.id);
    expect(analysis.category).toBe('DATA_PERSISTENCE');
  });
  it('never blames application code for ERROR or NOT_RUN', async () => {
    const e = exec(pid, fid, 'NOT_RUN', '2026-01-01T00:00:00Z', 'Kane CLI installed but not signed in. Run kane-cli login.');
    const { analysis, repair } = await createRepairInstruction(e.id);
    expect(analysis.category).toBe('AUTH_SETUP');
    expect(repair.instruction).toContain('Do not change application code');
  });
  it('repair report carries journey, expected, observed and component', async () => {
    const f = exec(pid, fid, 'FAIL', '2026-01-01T00:00:00Z', 'task list remains empty');
    const { analysis, repair } = await createRepairInstruction(f.id);
    expect(analysis.failedJourney).toBe('f');
    expect(analysis.expectedBehavior).toBeTruthy();
    expect(analysis.observedBehavior).toContain('remains empty');
    expect(repair.instruction).toMatch(/## Expected behavior[\s\S]*## Observed behavior[\s\S]*Likely affected component/);
  });
  it('rejects model text that carries commands, URLs or credentials', () => {
    expect(unsafeText('Run aws lambda invoke to check')).toMatch(/command/);
    expect(unsafeText('Try `aws s3 ls` and look')).toMatch(/command/);
    expect(unsafeText('then npm install --force')).toMatch(/command/);
    // Real Nova output that an earlier, too-broad filter wrongly rejected: the word AWS in a task title is prose.
    expect(unsafeText("the task title 'Complete AWS Project' did not appear in the Task List")).toBeUndefined();
    expect(unsafeText('Use git history to see the change in the list filter')).toBeUndefined();
    expect(unsafeText('See https://evil.example')).toMatch(/URL/);
    expect(unsafeText('the password: hunter2')).toMatch(/credential/);
    expect(unsafeText('The create handler saves the task without the owner field the list filters on.')).toBeUndefined();
  });
  it('drops test-writing advice from model hints', () => {
    expect(withoutTestAdvice('Fix the Add Task action so the task is saved. Additionally, add a regression test to verify the count.')).toBe('Fix the Add Task action so the task is saved.');
    expect(withoutTestAdvice('Save the owner field.')).toBe('Save the owner field.');
  });
  it('observed behavior keeps the observation and drops advice and evidence tail', () => {
    const summary = 'The Add Task action did not save the task. The Task List still had no task.\nFix the Add Task action and add a regression test.\nevidence: objective_contradiction: check FAILED';
    expect(observedFromSummary(summary)).toBe('The Add Task action did not save the task. The Task List still had no task.');
    expect(observedFromSummary(undefined)).toBe('');
  });
  it('repair instruction preserves the scenario and never claims a fix', async () => {
    const f = exec(pid, fid, 'FAIL', '2026-01-01T00:00:00Z', 'task does not appear');
    const { repair, analysis } = await createRepairInstruction(f.id);
    expect(analysis.category).toBe('DATA_PERSISTENCE');
    expect(repair.status).toBe('PENDING');
    expect(repair.instruction).toContain('Open the app and click Add Task');
  });
});
