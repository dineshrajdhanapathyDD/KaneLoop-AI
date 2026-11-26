#!/usr/bin/env node
// Runs REAL Kane browser verification through the KaneLoop API and reports the result. Works on Windows, macOS and Linux.
//
// Used by the Kiro hook (.kiro/hooks/kaneloop-verification.json), CI, or by hand:
//   node scripts/verify-with-kane.mjs                       all mandatory flows of the TaskFlow demo project
//   node scripts/verify-with-kane.mjs --flow "3."           only flows whose name contains "3."
//   node scripts/verify-with-kane.mjs --project prj_xxx     a specific project
//   node scripts/verify-with-kane.mjs --api http://host:4000 --json
//
// Exit codes (Kiro hook semantics: 0 sends stdout to the agent; any other code sends stderr to the agent as an error):
//   0  READY TO SHIP: every selected mandatory flow passed in a fresh Kane run
//   1  BLOCKED: a Kane flow FAILED. stderr carries the failure report and the repair instruction
//   2  Not verified: environment problem (API, Kane CLI, sign-in, app) or Kane returned ERROR / NOT_RUN
// The raw API response is saved to .kaneloop/runs/ and .kaneloop/last-verification.json.
// This script never edits source code and never decides a verdict itself: it only relays what Kane reported.
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const api = (opt('api') || process.env.KANELOOP_API || 'http://localhost:4000').replace(/\/+$/, '');
const wantJson = args.includes('--json');
const flowFilter = opt('flow');
let projectId = opt('project') || process.env.KANELOOP_PROJECT_ID;

const notVerified = (msg) => {
  console.error(`KANELOOP NOT VERIFIED (environment): ${msg}`);
  process.exit(2);
};

/** Small JSON client. No timeout on purpose: a real Kane run takes minutes. */
function call(method, urlPath, body) {
  return new Promise((resolve, reject) => {
    const u = new URL(api + urlPath);
    const lib = u.protocol === 'https:' ? https : http;
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = lib.request(
      u,
      { method, headers: payload ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } : {} },
      (res) => {
        let buf = '';
        res.on('data', (d) => (buf += d));
        res.on('end', () => {
          let data = {};
          try { data = buf ? JSON.parse(buf) : {}; } catch { data = { raw: buf.slice(0, 300) }; }
          resolve({ status: res.statusCode ?? 0, data });
        });
      },
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

// 1. API
try {
  const h = await call('GET', '/api/health');
  if (h.status !== 200) notVerified(`KaneLoop API at ${api} answered HTTP ${h.status}.`);
} catch {
  notVerified(`KaneLoop API is not reachable at ${api}. Start it with: npm run dev`);
}

// 2. Kane CLI installed and signed in (no credentials are read or printed)
const kane = (await call('GET', '/api/kane/status')).data;
if (!kane.installed || !kane.authenticated) notVerified(kane.message || 'Kane CLI is not ready.');

// 3. Project
if (!projectId) {
  let projects = (await call('GET', '/api/projects')).data;
  if (!Array.isArray(projects) || projects.length === 0) {
    const seeded = await call('POST', '/api/taskflow/project');
    if (seeded.status >= 400) notVerified(`No project exists and the demo project could not be created: ${seeded.data.error ?? seeded.status}`);
    projects = [seeded.data.project];
  }
  projectId = (projects.find((p) => p.name === 'TaskFlow demo') ?? projects[0]).id;
}
const detail = (await call('GET', `/api/projects/${encodeURIComponent(projectId)}`)).data;
if (!detail.id) notVerified(`Project ${projectId} was not found.`);

// 4. Application under test must answer before we spend a Kane run on it
const reachable = async () => {
  try {
    const r = await fetch(detail.appUrl, { signal: AbortSignal.timeout(5000), redirect: 'manual' });
    await r.body?.cancel();
    return true;
  } catch {
    return false;
  }
};
if (!(await reachable())) {
  await call('POST', '/api/taskflow/start'); // starts the bundled TaskFlow app if that is what this project points at
  await new Promise((r) => setTimeout(r, 1500));
  if (!(await reachable())) notVerified(`The application at ${detail.appUrl} is not running. For TaskFlow: npm run dev (starts it) or npm run taskflow.`);
}

// 5. Choose flows
let flowIds;
if (flowFilter) {
  const picked = (detail.flows ?? []).filter((f) => f.name.toLowerCase().includes(flowFilter.toLowerCase()));
  if (picked.length === 0) notVerified(`No flow name contains "${flowFilter}". Flows: ${(detail.flows ?? []).map((f) => f.name).join(' | ')}`);
  flowIds = picked.map((f) => f.id);
}

// 6. Real Kane execution. Blocks until every selected flow has finished.
let res;
try {
  res = await call('POST', `/api/projects/${encodeURIComponent(projectId)}/verify`, { trigger: 'cli', flowIds });
} catch (e) {
  notVerified(`Verification request failed: ${e.message}`);
}
if (res.status >= 400) notVerified(`Verification request was refused: ${res.data.error ?? `HTTP ${res.status}`}`);
const data = res.data;

// 7. Save raw output
const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 15);
fs.mkdirSync(path.join(root, '.kaneloop', 'runs'), { recursive: true });
const raw = JSON.stringify(data, null, 2);
fs.writeFileSync(path.join(root, '.kaneloop', 'runs', `verification-${stamp}.json`), raw);
fs.writeFileSync(path.join(root, '.kaneloop', 'last-verification.json'), raw);

if (wantJson) console.log(raw);

// 8. Report exactly what Kane said
const lines = (data.results ?? []).map((r) => `${r.status.padEnd(8)} ${r.flowName} (${r.executionId})${r.failureReason ? ` - ${r.failureReason}` : ''}`);
lines.push(`Gate: ${data.verification?.status}`);
const failed = (data.results ?? []).filter((r) => r.status === 'FAIL');
const envProblem = (data.results ?? []).filter((r) => r.status === 'ERROR' || r.status === 'NOT_RUN');

if (data.verification?.status === 'READY_TO_SHIP') {
  if (!wantJson) console.log(lines.join('\n') + '\nRaw output: .kaneloop/last-verification.json');
  process.exit(0);
}
const err = ['KANELOOP BLOCKED', ...lines];
for (const f of failed) {
  if (f.repair) err.push('', f.repair.instruction);
  else if (f.note) err.push('', f.note);
}
err.push('', `Next: ${data.next}`, 'Raw output: .kaneloop/last-verification.json');
console.error(err.join('\n'));
process.exit(failed.length > 0 ? 1 : envProblem.length > 0 ? 2 : 1);
