import type { ExecutionStatus, TestStep } from '../../../../shared/types.js';
import type { KaneParsedLine, KaneRawResult, KaneRunEnd } from './kane.types.js';

export function parseLine(raw: string): KaneParsedLine {
  const text = raw.trim();
  if (!text.startsWith('{')) return { kind: 'invalid', raw };
  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(text);
  } catch {
    return { kind: 'invalid', raw };
  }
  if (obj.type === 'run_end') return { kind: 'run_end', runEnd: obj as KaneRunEnd, raw };
  if (obj.type === 'warning') return { kind: 'warning', message: String(obj.message ?? obj.code ?? 'warning'), raw };
  if (obj.type === 'error') return { kind: 'error', message: String(obj.message ?? 'error'), raw };
  if (!obj.type && typeof obj.step === 'number' && typeof obj.status === 'string') {
    return {
      kind: 'step',
      step: {
        step: obj.step,
        status: obj.status as 'running' | 'done' | 'failed',
        remark: typeof obj.remark === 'string' ? obj.remark : '',
        ts: typeof obj.ts === 'string' ? obj.ts : undefined,
      },
      raw,
    };
  }
  return { kind: 'other', raw };
}

export interface ParsedRun {
  steps: TestStep[];
  runEnd?: KaneRunEnd;
  warnings: string[];
  errors: string[];
}

export function parseStream(stdout: string): ParsedRun {
  const out: ParsedRun = { steps: [], warnings: [], errors: [] };
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const p = parseLine(line);
    if (p.kind === 'step' && p.step) applyStep(out.steps, p.step.step, p.step.status, p.step.remark ?? '', p.step.ts);
    else if (p.kind === 'run_end') out.runEnd = p.runEnd;
    else if (p.kind === 'warning' && p.message) out.warnings.push(p.message);
    else if (p.kind === 'error' && p.message) out.errors.push(p.message);
  }
  return out;
}

/** A step prints `running` then `done`/`failed`. Keep one entry per step index. */
export function applyStep(steps: TestStep[], index: number, status: TestStep['status'], remark: string, ts?: string) {
  const existing = steps.find((s) => s.index === index);
  const when = ts ?? new Date().toISOString();
  if (existing) {
    existing.status = status;
    if (remark) existing.remark = remark;
    existing.ts = when;
  } else steps.push({ index, status, remark, ts: when });
}

/**
 * Map a finished process to a status. Only PASS when the exit code is 0 AND
 * Kane sent run_end with status "passed". Nothing else can produce PASS.
 */
export function classify(raw: KaneRawResult, parsed: ParsedRun): { status: ExecutionStatus; reason?: string } {
  if (raw.spawnError) return { status: 'ERROR', reason: `Could not start Kane CLI: ${raw.spawnError}` };
  if (raw.timedOut) return { status: 'ERROR', reason: 'Kane CLI run exceeded the execution timeout and was terminated.' };
  const end = parsed.runEnd;
  if (raw.exitCode === 0 && end?.status === 'passed') return { status: 'PASS' };
  if (raw.exitCode === 0) return { status: 'ERROR', reason: 'Kane exited 0 but sent no run_end with status "passed"; not treating as PASS.' };
  if (raw.exitCode === 1 || end?.status === 'failed') {
    const failedStep = [...parsed.steps].reverse().find((s) => s.status === 'failed');
    return { status: 'FAIL', reason: failedStep?.remark || end?.reason || end?.summary || 'Kane reported the objective did not pass.' };
  }
  if (raw.exitCode === 2)
    return { status: 'ERROR', reason: parsed.errors[0] || firstLine(raw.stderr) || 'Kane did not start (sign-in, configuration, start URL, Chrome or network).' };
  if (raw.exitCode === 3) return { status: 'ERROR', reason: 'Kane run was cancelled or hit its timeout.' };
  if (raw.signal) return { status: 'ERROR', reason: `Kane CLI was terminated by signal ${raw.signal}.` };
  return { status: 'ERROR', reason: `Unexpected Kane exit code ${raw.exitCode}.` };
}

function firstLine(s: string) {
  return s.split(/\r?\n/).map((l) => l.trim()).find((l) => l && !/^skill update available/i.test(l));
}
