import fs from 'node:fs';
import path from 'node:path';
import type { RepairAttempt, TestExecution } from '../../../../shared/types.js';
import { config } from '../../config.js';
import { COL, getStore } from '../../db/store.js';
import { redact } from '../kane/kane.config.js';

/**
 * Optional AWS mirror. SQLite stays the source of truth: the ship gate and every verdict read from it,
 * so an AWS outage or a missing permission can never change a result. The mirror copies:
 *   S3        raw stdout/stderr, the execution record, the sealed .evidence pack, screenshots
 *   DynamoDB  slim history (one item per execution or repair, newest first per project)
 * It is off unless EVIDENCE_S3_BUCKET and/or HISTORY_TABLE are set.
 */
const evidenceDir = () => path.join(config.dataDir, 'evidence');
export const mirrorEnabled = () => Boolean(config.evidenceBucket || config.historyTable);

const clip = (s: string | undefined, n: number) => (s && s.length > n ? s.slice(0, n) + '…' : s);
const safeErr = (e: unknown) => redact(clip((e as Error)?.message ?? String(e), 300) ?? '');

let clients: Promise<{ s3: any; ddb: any; PutObjectCommand: any; PutCommand: any; QueryCommand: any }> | undefined;
function aws() {
  clients ??= (async () => {
    const [{ S3Client, PutObjectCommand }, { DynamoDBClient }, lib] = await Promise.all([
      import('@aws-sdk/client-s3'),
      import('@aws-sdk/client-dynamodb'),
      import('@aws-sdk/lib-dynamodb'),
    ]);
    const region = config.awsRegion;
    return {
      s3: new S3Client({ region }),
      ddb: lib.DynamoDBDocumentClient.from(new DynamoDBClient({ region }), { marshallOptions: { removeUndefinedValues: true } }),
      PutObjectCommand,
      PutCommand: lib.PutCommand,
      QueryCommand: lib.QueryCommand,
    };
  })();
  return clients;
}

export const s3Prefix = (e: Pick<TestExecution, 'projectId' | 'id'>) => `projects/${e.projectId}/executions/${e.id}/`;

/** Slim, queryable copy of an execution. Raw logs stay in S3; the item stays far below 400 KB. */
export function historyItem(e: TestExecution, prefix?: string) {
  return {
    projectId: e.projectId,
    recordKey: `${e.startedAt}#EXEC#${e.id}`, // time first, so one reverse Query is newest-first across executions AND repairs
    kind: 'EXECUTION',
    id: e.id,
    flowId: e.flowId,
    flowName: e.flowName,
    status: e.status,
    attempt: e.attempt,
    trigger: e.trigger,
    startedAt: e.startedAt,
    endedAt: e.endedAt,
    durationSeconds: e.durationSeconds,
    exitCode: e.exitCode,
    failureReason: clip(redact(e.failureReason ?? ''), 1000) || undefined,
    summary: clip(redact(e.summary ?? ''), 1500) || undefined,
    testUrl: e.testUrl,
    stepCount: e.steps.length,
    screenshotCount: e.screenshots.length,
    s3Bucket: config.evidenceBucket || undefined,
    s3Prefix: prefix,
  };
}

export function repairItem(r: RepairAttempt) {
  return {
    projectId: r.projectId,
    recordKey: `${r.createdAt}#REPAIR#${r.id}`,
    kind: 'REPAIR',
    id: r.id,
    flowId: r.flowId,
    failedExecutionId: r.failedExecutionId,
    retestExecutionId: r.retestExecutionId,
    attemptNumber: r.attemptNumber,
    status: r.status,
    appliedBy: r.appliedBy,
    appliedNote: clip(r.appliedNote, 500),
    createdAt: r.createdAt,
    appliedAt: r.appliedAt,
  };
}

const TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.evidence': 'application/zip' };

async function uploadEvidence(e: TestExecution, prefix: string) {
  const { s3, PutObjectCommand } = await aws();
  const put = (key: string, body: string | Buffer, type: string) =>
    s3.send(new PutObjectCommand({ Bucket: config.evidenceBucket, Key: prefix + key, Body: body, ContentType: type, ServerSideEncryption: 'AES256' }));
  const { rawStdout, rawStderr, ...record } = e;
  await put('stdout.ndjson', redact(rawStdout), 'application/x-ndjson');
  await put('stderr.txt', redact(rawStderr), 'text/plain');
  await put('execution.json', JSON.stringify(record, null, 2), 'application/json');
  if (e.evidenceFile) {
    const p = path.join(evidenceDir(), e.evidenceFile);
    if (fs.existsSync(p)) await put(e.evidenceFile, fs.readFileSync(p), TYPES['.evidence']);
  }
  for (const shot of e.screenshots) {
    const p = path.join(evidenceDir(), e.id, shot);
    if (fs.existsSync(p)) await put(`screenshots/${shot}`, fs.readFileSync(p), TYPES[path.extname(shot).toLowerCase()] ?? 'application/octet-stream');
  }
}

/** Mirrors one execution. Never throws and never changes status; the outcome is recorded on `execution.mirror`. */
export async function mirrorExecution(executionId: string): Promise<TestExecution | undefined> {
  if (!mirrorEnabled()) return undefined;
  const store = getStore();
  const e = store.get<TestExecution>(COL.executions, executionId);
  if (!e || e.status === 'RUNNING') return e;
  const prefix = s3Prefix(e);
  const at = new Date().toISOString();
  try {
    if (config.evidenceBucket) await uploadEvidence(e, prefix);
    if (config.historyTable) {
      const { ddb, PutCommand } = await aws();
      await ddb.send(new PutCommand({ TableName: config.historyTable, Item: historyItem(e, config.evidenceBucket ? prefix : undefined) }));
    }
    e.mirror = { status: 'SYNCED', bucket: config.evidenceBucket || undefined, prefix: config.evidenceBucket ? prefix : undefined, table: config.historyTable || undefined, at };
    store.audit('mirror', 'mirror.synced', { executionId, bucket: config.evidenceBucket, table: config.historyTable });
  } catch (err) {
    e.mirror = { status: 'FAILED', error: safeErr(err), at };
    store.audit('mirror', 'mirror.failed', { executionId, error: e.mirror.error });
  }
  store.put(COL.executions, e);
  return e;
}

export async function mirrorRepair(r: RepairAttempt): Promise<void> {
  if (!config.historyTable) return;
  try {
    const { ddb, PutCommand } = await aws();
    await ddb.send(new PutCommand({ TableName: config.historyTable, Item: repairItem(r) }));
  } catch (err) {
    getStore().audit('mirror', 'mirror.repair_failed', { repairId: r.id, error: safeErr(err) });
  }
}

/** Reads history back from DynamoDB (newest first). Proves the table is the history store, not just a write target. */
export async function readHistory(projectId: string, limit = 25) {
  if (!config.historyTable) return { configured: false as const, items: [] as Record<string, unknown>[] };
  const { ddb, QueryCommand } = await aws();
  const out = await ddb.send(
    new QueryCommand({
      TableName: config.historyTable,
      KeyConditionExpression: 'projectId = :p',
      ExpressionAttributeValues: { ':p': projectId },
      ScanIndexForward: false,
      Limit: Math.min(Math.max(limit, 1), 100),
    }),
  );
  return { configured: true as const, items: (out.Items ?? []) as Record<string, unknown>[] };
}

/** Mirrors every finished execution (and repair) that has no SYNCED mirror yet. Safe to repeat. */
export async function backfillMirror(force = false) {
  const store = getStore();
  const execs = store.list<TestExecution>(COL.executions, (e) => e.status !== 'RUNNING' && (force || e.mirror?.status !== 'SYNCED'));
  let synced = 0;
  let failed = 0;
  for (const e of execs.reverse()) {
    const r = await mirrorExecution(e.id);
    r?.mirror?.status === 'SYNCED' ? synced++ : failed++;
  }
  for (const r of store.list<RepairAttempt>(COL.repairs)) await mirrorRepair(r);
  return { total: execs.length, synced, failed };
}
