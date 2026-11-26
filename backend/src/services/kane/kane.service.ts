import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { unzipSync } from 'fflate';
import type { KaneStatus, Project, TestExecution, TestFlow } from '../../../../shared/types.js';
import { config } from '../../config.js';
import { COL, getStore } from '../../db/store.js';
import { HttpError } from '../../http.js';
import { linkRetest } from '../repair.js';
import { mirrorExecution } from '../aws/mirror.js';
import { expandHome, isSafeName, redact, resolveKaneEntry, validateObjective, validateProjectDir, validateTestUrl } from './kane.config.js';
import { buildRunArgs, describeCommand, execKane, kaneQuick } from './kane.executor.js';
import { applyStep, classify, parseLine, parseStream } from './kane.parser.js';

const running = new Set<string>(); // project ids with a run in flight

export const isProjectBusy = (projectId: string) => running.has(projectId);

export async function getKaneStatus(): Promise<KaneStatus> {
  const entry = resolveKaneEntry();
  const v = await kaneQuick(['--version']);
  if (!v.ok) {
    return { installed: false, authenticated: false, message: 'Kane CLI not found. Run: npm install -g @testmuai/kane-cli' };
  }
  const version = v.stdout.trim().split(/\r?\n/).pop()?.trim();
  const basic = Boolean(config.kane.username && config.kane.accessKey);
  const cfg = await kaneQuick(['config', 'show']);
  let authMethod: string | undefined;
  let authenticated = basic;
  try {
    const j = JSON.parse(cfg.stdout.slice(cfg.stdout.indexOf('{')));
    if (j.auth && j.auth !== 'not configured') {
      authenticated = true;
      authMethod = String(j.auth);
    }
  } catch {
    /* config show not parseable; fall back to env credentials */
  }
  if (basic) authMethod = 'basic (env)';
  return {
    installed: true,
    version,
    entry,
    authenticated,
    authMethod,
    message: authenticated ? 'Kane CLI ready.' : 'Kane CLI installed but not signed in. Run `kane-cli login` or set LT_USERNAME and LT_ACCESS_KEY.',
  };
}

async function appReachable(url: string): Promise<string | undefined> {
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 5000);
    const res = await fetch(url, { method: 'GET', redirect: 'manual', signal: ctl.signal });
    clearTimeout(t);
    await res.body?.cancel();
    return undefined;
  } catch (e) {
    return `Application at ${url} is not reachable (${(e as Error).message}).`;
  }
}

function newId(prefix: string) {
  return `${prefix}_${crypto.randomBytes(5).toString('hex')}`;
}

export interface StartedExecution {
  execution: TestExecution;
  done: Promise<TestExecution>;
}

/** Start a real Kane run. Returns immediately with a RUNNING (or NOT_RUN) execution plus a completion promise. */
export async function startExecution(
  project: Project,
  flow: TestFlow,
  trigger: TestExecution['trigger'],
): Promise<StartedExecution> {
  const store = getStore();
  const objErr = validateObjective(flow.objective);
  const urlErr = validateTestUrl(project.appUrl);
  const dirErr = validateProjectDir(project.projectDir);
  if (objErr || urlErr || dirErr) throw new HttpError(400, objErr ?? urlErr ?? dirErr!);
  if (running.has(project.id)) throw new HttpError(409, 'A Kane run is already in progress for this project.');

  const attempt = store.list<TestExecution>(COL.executions, (e) => e.flowId === flow.id).length + 1;
  const id = newId('exe');
  const name = `kl-${id.replace('_', '-')}`;
  if (!isSafeName(name)) throw new HttpError(500, 'Internal: generated run name is invalid.');
  const args = buildRunArgs({ objective: flow.objective, url: project.appUrl, name, cwd: project.projectDir });

  const execution: TestExecution = {
    id,
    projectId: project.id,
    flowId: flow.id,
    flowName: flow.name,
    objective: flow.objective,
    url: project.appUrl,
    status: 'RUNNING',
    startedAt: new Date().toISOString(),
    steps: [],
    warnings: [],
    rawStdout: '',
    rawStderr: '',
    screenshots: [],
    command: describeCommand(args),
    attempt,
    trigger,
  };

  running.add(project.id);
  store.audit(trigger, 'execution.start', { executionId: id, projectId: project.id, flowId: flow.id });

  const notRun = async (reason: string) => {
    execution.status = 'NOT_RUN';
    execution.failureReason = reason;
    execution.endedAt = new Date().toISOString();
    store.put(COL.executions, execution);
    store.audit(trigger, 'execution.not_run', { executionId: id, reason });
    running.delete(project.id);
    return execution;
  };

  store.put(COL.executions, execution);
  const status = await getKaneStatus();
  if (!status.installed || !status.authenticated) {
    const done = notRun(status.message);
    return { execution: await done, done };
  }
  const unreachable = await appReachable(project.appUrl);
  if (unreachable) {
    const done = notRun(unreachable);
    return { execution: await done, done };
  }

  const done = (async () => {
    try {
      let lastWrite = 0;
      const raw = await execKane(args, project.projectDir, (line) => {
        const p = parseLine(line);
        if (p.kind === 'step' && p.step) {
          applyStep(execution.steps, p.step.step, p.step.status, p.step.remark ?? '', p.step.ts);
          if (Date.now() - lastWrite > 400) {
            lastWrite = Date.now();
            store.put(COL.executions, execution);
          }
        }
      });
      const parsed = parseStream(raw.stdout);
      const verdict = classify(raw, parsed);
      execution.steps = parsed.steps;
      execution.warnings = parsed.warnings;
      execution.status = verdict.status;
      execution.failureReason = verdict.reason;
      execution.exitCode = raw.exitCode;
      execution.rawStdout = raw.stdout;
      execution.rawStderr = raw.stderr;
      execution.endedAt = new Date().toISOString();
      execution.durationSeconds = parsed.runEnd?.duration ?? (Date.parse(execution.endedAt) - Date.parse(execution.startedAt)) / 1000;
      if (parsed.runEnd) {
        execution.runEnd = parsed.runEnd;
        execution.summary = redact(String(parsed.runEnd.summary ?? parsed.runEnd.one_liner ?? ''));
        execution.testUrl = parsed.runEnd.test_url;
        execution.sessionDir = parsed.runEnd.session_dir;
      }
      collectEvidence(execution);
    } catch (e) {
      execution.status = 'ERROR';
      execution.failureReason = `Internal error while running Kane: ${(e as Error).message}`;
      execution.endedAt = new Date().toISOString();
    } finally {
      store.put(COL.executions, execution);
      linkRetest(execution);
      void mirrorExecution(execution.id).catch(() => undefined); // best effort, after the verdict is stored
      store.audit(trigger, 'execution.end', { executionId: id, status: execution.status, exitCode: execution.exitCode });
      running.delete(project.id);
    }
    return execution;
  })();
  return { execution, done };
}

export const evidenceDir = () => path.join(config.dataDir, 'evidence');

/** Copy the sealed .evidence pack and extract its screenshots, when present. Best effort; never changes the verdict. */
export function collectEvidence(execution: TestExecution) {
  if (!execution.sessionDir) return;
  try {
    const evDir = path.join(expandHome(execution.sessionDir), 'evidence');
    if (!fs.existsSync(evDir)) return;
    const pack = fs.readdirSync(evDir).find((f) => f.endsWith('.evidence'));
    if (!pack) return;
    fs.mkdirSync(evidenceDir(), { recursive: true });
    const dest = path.join(evidenceDir(), `${execution.id}.evidence`);
    fs.copyFileSync(path.join(evDir, pack), dest);
    execution.evidenceFile = `${execution.id}.evidence`;
    const files = unzipSync(new Uint8Array(fs.readFileSync(dest)));
    const shotDir = path.join(evidenceDir(), execution.id);
    fs.mkdirSync(shotDir, { recursive: true });
    let n = 0;
    for (const [name, data] of Object.entries(files)) {
      if (!/\.(png|jpe?g|webp)$/i.test(name) || n >= 60) continue;
      const safe = name.replace(/[^a-zA-Z0-9._-]+/g, '_');
      fs.writeFileSync(path.join(shotDir, safe), data);
      execution.screenshots.push(safe);
      n++;
    }
  } catch (e) {
    execution.warnings.push(`Evidence collection failed: ${(e as Error).message}`);
  }
}
