import { beforeEach, describe, expect, it } from 'vitest';
import type { RepairAttempt, TestExecution } from '../../../shared/types.js';
import { config } from '../config.js';
import { COL, SqliteStore, getStore, setStoreForTests } from '../db/store.js';
import { historyItem, mirrorEnabled, mirrorExecution, repairItem, s3Prefix } from '../services/aws/mirror.js';

const exec = (o: Partial<TestExecution> = {}): TestExecution => ({
  id: 'exe_abc', projectId: 'prj_1', flowId: 'flw_1', flowName: 'Create task', objective: 'o', url: 'http://localhost:4100', status: 'FAIL',
  startedAt: '2026-11-26T06:00:00.000Z', endedAt: '2026-11-26T06:01:00.000Z', durationSeconds: 60, exitCode: 1,
  failureReason: 'task list stays empty', steps: [{ index: 1, status: 'done', remark: 'x', ts: 't' }], warnings: [],
  rawStdout: 'x'.repeat(500_000), rawStderr: 'y'.repeat(100_000), screenshots: ['a.png', 'b.png'], command: 'kane-cli run', attempt: 2, trigger: 'kiro-mcp', ...o,
});

describe('AWS mirror', () => {
  beforeEach(() => {
    setStoreForTests(new SqliteStore(':memory:'));
    config.evidenceBucket = '';
    config.historyTable = '';
  });

  it('is off and does nothing unless a bucket or table is configured', async () => {
    expect(mirrorEnabled()).toBe(false);
    getStore().put(COL.executions, exec());
    expect(await mirrorExecution('exe_abc')).toBeUndefined();
    expect(getStore().get<TestExecution>(COL.executions, 'exe_abc')?.mirror).toBeUndefined();
  });

  it('keeps raw logs out of the DynamoDB item and stays far below the 400 KB item limit', () => {
    const item = historyItem(exec(), s3Prefix(exec())) as Record<string, unknown>;
    expect(item).not.toHaveProperty('rawStdout');
    expect(item).not.toHaveProperty('rawStderr');
    expect(Buffer.byteLength(JSON.stringify(item))).toBeLessThan(4_000);
  });

  it('keys history by project and sorts newest first within it', () => {
    const a = historyItem(exec({ id: 'exe_a', startedAt: '2026-11-26T06:00:00.000Z' }));
    const b = historyItem(exec({ id: 'exe_b', startedAt: '2026-11-26T07:00:00.000Z' }));
    expect(a.projectId).toBe('prj_1');
    expect(b.recordKey > a.recordKey).toBe(true); // ISO timestamp in the sort key, so a reverse Query is newest first
    expect(a.recordKey).toBe('2026-11-26T06:00:00.000Z#EXEC#exe_a');
  });

  it('keeps executions and repairs in one partition without key collisions', () => {
    const r: RepairAttempt = { id: 'rep_1', projectId: 'prj_1', flowId: 'f', failedExecutionId: 'exe_abc', analysisId: 'a', attemptNumber: 1, instruction: 'long text', status: 'PENDING', createdAt: '2026-11-26T06:02:00.000Z' };
    const ri = repairItem(r);
    expect(ri.recordKey).toBe('2026-11-26T06:02:00.000Z#REPAIR#rep_1');
    expect(ri).not.toHaveProperty('instruction');
    expect(ri.recordKey).not.toBe(historyItem(exec()).recordKey);
  });

  it('orders a repair created after an execution AFTER it, not by kind', () => {
    const run = historyItem(exec({ id: 'exe_x', startedAt: '2026-11-26T06:00:00.000Z' }));
    const laterRepair = repairItem({ id: 'rep_x', projectId: 'prj_1', flowId: 'f', failedExecutionId: 'exe_x', analysisId: 'a', attemptNumber: 1, instruction: '', status: 'PENDING', createdAt: '2026-11-26T06:05:00.000Z' });
    const laterRun = historyItem(exec({ id: 'exe_y', startedAt: '2026-11-26T06:10:00.000Z' }));
    const newestFirst = [run, laterRepair, laterRun].sort((a, b) => (a.recordKey < b.recordKey ? 1 : -1)).map((i) => i.id);
    expect(newestFirst).toEqual(['exe_y', 'rep_x', 'exe_x']);
  });
  it('puts evidence under a per-project, per-execution prefix', () => {
    expect(s3Prefix(exec())).toBe('projects/prj_1/executions/exe_abc/');
  });

  it('records a failed mirror on the execution without touching its verdict', async () => {
    getStore().put(COL.executions, exec({ status: 'PASS', rawStdout: 'ok', rawStderr: '' }));
    config.historyTable = 'does-not-exist-kaneloop-test';
    config.evidenceBucket = '';
    // No credentials/network path is guaranteed here, so point the SDK at an address that cannot answer.
    process.env.AWS_ENDPOINT_URL = 'http://127.0.0.1:9';
    process.env.AWS_ACCESS_KEY_ID = 'test';
    process.env.AWS_SECRET_ACCESS_KEY = 'test';
    const r = await mirrorExecution('exe_abc');
    delete process.env.AWS_ENDPOINT_URL;
    expect(r?.status).toBe('PASS');
    expect(r?.mirror?.status).toBe('FAILED');
    expect(r?.mirror?.error).toBeTruthy();
    expect(getStore().get<TestExecution>(COL.executions, 'exe_abc')?.status).toBe('PASS');
  }, 30_000);
});
