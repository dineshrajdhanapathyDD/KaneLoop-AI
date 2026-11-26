import { spawn } from 'node:child_process';
import { config } from '../../config.js';
import { redact, resolveKaneEntry } from './kane.config.js';
import type { KaneRawResult, KaneRunOptions } from './kane.types.js';

/** Build argv for `kane-cli run`. Only flags documented in `kane-cli run --help`. */
export function buildRunArgs(opts: KaneRunOptions): string[] {
  const args = [
    'run',
    opts.objective,
    '--url', opts.url,
    '--agent',
    '--timeout', String(config.kane.timeoutSeconds),
    '--max-steps', String(config.kane.maxSteps),
    '--name', opts.name,
  ];
  if (config.kane.headless) args.push('--headless');
  if (config.kane.username && config.kane.accessKey)
    args.push('--username', config.kane.username, '--access-key', config.kane.accessKey);
  return args;
}

/** Tags every Kane command with its runtime, as the official agent instructions (AGENTS.md rule 8) ask. */
function kaneEnv(): NodeJS.ProcessEnv {
  return { ...process.env, NO_COLOR: '1', KANE_CLI_USER_AGENT: process.env.KANE_CLI_USER_AGENT || 'kiro' };
}

export function describeCommand(args: string[]): string {
  const shown = args.map((a, i) => (args[i - 1] === '--username' || args[i - 1] === '--access-key' ? '***' : a));
  return redact('kane-cli ' + shown.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' '));
}

/** Spawn Kane without a shell. A hard kill timer sits slightly above Kane's own --timeout. */
export function execKane(args: string[], cwd: string, onLine?: (line: string) => void): Promise<KaneRawResult> {
  return new Promise((resolve) => {
    const entry = resolveKaneEntry();
    const cmd = entry ? process.execPath : 'kane-cli';
    const argv = entry ? [entry, ...args] : args;
    let stdout = '';
    let stderr = '';
    let buf = '';
    let timedOut = false;
    let done = false;
    const finish = (r: Omit<KaneRawResult, 'stdout' | 'stderr' | 'timedOut'>) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (buf.trim()) onLine?.(buf);
      resolve({ ...r, timedOut, stdout: redact(stdout), stderr: redact(stderr) });
    };
    let child;
    try {
      child = spawn(cmd, argv, { cwd, shell: false, windowsHide: true, env: kaneEnv() });
    } catch (e) {
      resolve({ exitCode: null, signal: null, timedOut: false, spawnError: String(e), stdout: '', stderr: '' });
      return;
    }
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
      setTimeout(() => child.kill('SIGKILL'), 5000).unref();
    }, (config.kane.timeoutSeconds + 30) * 1000);
    child.stdout.on('data', (d: Buffer) => {
      const s = d.toString('utf8');
      stdout += s;
      buf += s;
      let i: number;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        if (line.trim()) onLine?.(line);
      }
    });
    child.stderr.on('data', (d: Buffer) => (stderr += d.toString('utf8')));
    child.on('error', (e) => finish({ exitCode: null, signal: null, spawnError: e.message }));
    child.on('close', (code, signal) => finish({ exitCode: code, signal }));
  });
}

/** Run a short Kane subcommand (version, config show) and return stdout. */
export async function kaneQuick(args: string[]): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  const entry = resolveKaneEntry();
  return new Promise((resolve) => {
    const child = spawn(entry ? process.execPath : 'kane-cli', entry ? [entry, ...args] : args, {
      shell: false,
      windowsHide: true,
      env: kaneEnv(),
    });
    let stdout = '';
    let stderr = '';
    const t = setTimeout(() => child.kill(), 20000);
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', (e) => {
      clearTimeout(t);
      resolve({ ok: false, stdout, stderr: e.message });
    });
    child.on('close', (code) => {
      clearTimeout(t);
      resolve({ ok: code === 0, stdout: redact(stdout), stderr: redact(stderr) });
    });
  });
}
