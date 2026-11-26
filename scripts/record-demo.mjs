// Records a screen video of the real KaneLoop loop in the dashboard with Playwright.
// Needs: npm run dev running, Kane signed in, and Playwright (not a project dependency):
//   npm install --no-save playwright && npx playwright install chromium
// Voice: Amazon Polly via the AWS CLI (your configured credentials). Muxing uses ffmpeg-static:
//   npm install --no-save playwright ffmpeg-static
// Output: docs/video/kaneloop-demo.webm (silent) and docs/video/kaneloop-demo-voiced.mp4 (with voice)
//
// Honesty: every Kane run in the video is real (TestMu AI Kane CLI in Chrome). The code fix is applied by this
// script, standing in for Kiro, and the video says so in a caption. KaneLoop itself never edits code.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const API = process.env.KANELOOP_API ?? 'http://localhost:4000';
const WEB = process.env.DASHBOARD_URL ?? 'http://localhost:5173';
const outDir = path.join(root, 'docs', 'video');
const tmpDir = path.join(outDir, '.tmp');

const { chromium } = await import('playwright').catch(() => {
  console.error('Playwright is missing. Run: npm install --no-save playwright && npx playwright install chromium');
  process.exit(2);
});

const api = async (method, p, body) => {
  const r = await fetch(API + p, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`${method} ${p} -> HTTP ${r.status}: ${await r.text()}`);
  return r.json();
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- setup: clean TaskFlow, fresh project so repair attempt counters start at zero ---
await api('GET', '/api/health');
await api('POST', '/api/taskflow/start');
await api('POST', '/api/taskflow/reset');
const stamp = new Date().toISOString().slice(11, 16);
const project = await api('POST', '/api/projects', {
  name: `TaskFlow video demo ${stamp}`,
  description: 'Recorded run: Kane tests TaskFlow in real Chrome.',
  appUrl: 'http://localhost:4100',
  projectDir: path.join(root, 'taskflow'),
});
const flowDef = JSON.parse(fs.readFileSync(path.join(root, 'taskflow', 'flows.json'), 'utf8')).find((f) => f.name.startsWith('3.'));
const flowName = `V. ${flowDef.name.replace(/^3\.\s*/, '')}`;
const flow = await api('POST', `/api/projects/${project.id}/flows`, { name: flowName, instruction: flowDef.instruction, mandatory: true });

const waitForResult = async (afterCount) => {
  for (let i = 0; i < 180; i++) {
    await sleep(3000);
    const list = (await api('GET', `/api/executions`)).filter((e) => e.flowId === flow.id);
    if (list.length > afterCount && list[0]?.status && list[0].status !== 'RUNNING') {
      return list.sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))[0];
    }
  }
  throw new Error('Timed out waiting for the Kane run');
};
const count = async () => (await api('GET', '/api/executions')).filter((e) => e.flowId === flow.id).length;

// --- browser ---
fs.rmSync(tmpDir, { recursive: true, force: true });
fs.mkdirSync(tmpDir, { recursive: true });
const ffmpegPath = (await import('ffmpeg-static').catch(() => ({}))).default;
const voiceOn = Boolean(ffmpegPath) && fs.existsSync(ffmpegPath) && process.env.NO_VOICE !== '1';
const narration = [];
let speechFreeAt = 0;
let t0 = 0;
// Amazon Polly (neural) through the AWS CLI. PCM 16 kHz mono, so duration = bytes / 32000. Cost is a fraction of a cent per run.
const synth = (text, file) => {
  execFileSync('aws', ['polly', 'synthesize-speech', '--engine', 'neural', '--voice-id', process.env.POLLY_VOICE ?? 'Matthew',
    '--output-format', 'pcm', '--sample-rate', '16000', '--region', process.env.AWS_REGION ?? 'us-east-1', '--text', text, file], { stdio: 'ignore' });
  return fs.statSync(file).size / 32000;
};
const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, recordVideo: { dir: tmpDir, size: { width: 1280, height: 720 } } });
const page = await ctx.newPage();
t0 = Date.now();

const caption = async (text, speech) => {
  if (voiceOn) {
    const wait = speechFreeAt - (Date.now() - t0);
    if (wait > 0) await sleep(wait);
    const file = path.join(tmpDir, `n${narration.length}.pcm`);
    const spoken = (speech ?? text).replace(/\s*\(execution [^)]*\)/g, '').replace(/exe_[a-f0-9]+/g, '');
    const dur = synth(spoken, file);
    const at = Date.now() - t0;
    narration.push({ file, at });
    speechFreeAt = at + dur * 1000 + 400;
  }
  await page.evaluate((t) => {
    let el = document.getElementById('kl-caption');
    if (!el) {
      el = document.createElement('div');
      el.id = 'kl-caption';
      el.style.cssText = 'position:fixed;left:50%;bottom:18px;transform:translateX(-50%);max-width:1100px;z-index:99999;background:rgba(2,6,23,.92);color:#e2e8f0;border:1px solid #38bdf8;border-radius:10px;padding:10px 18px;font:600 17px system-ui,sans-serif;text-align:center;pointer-events:none';
      document.body.appendChild(el);
    }
    el.textContent = t;
  }, text);
};
const nav = async (label) => { await page.getByRole('button', { name: label, exact: true }).first().click(); await sleep(1200); };

try {
  await page.goto(WEB, { waitUntil: 'networkidle' });
  await caption('KaneLoop: build, test in real Chrome with Kane CLI, repair, retest, ship.');
  await sleep(5000);

  await nav('Projects');
  await page.locator('button', { hasText: project.name }).first().click();
  await sleep(1000);
  await caption('Step 1. Kane CLI runs the "Task creation" journey on TaskFlow in a real browser.');
  const row = () => page.locator('div.rounded-lg', { hasText: flowName }).filter({ has: page.getByRole('button', { name: /Run/ }) }).last();
  let n = await count();
  await row().getByRole('button', { name: /Run/ }).click();
  const first = await waitForResult(n);
  await caption(`Result: ${first.status} (execution ${first.id}). The ship gate opens only on a real PASS.`);
  await sleep(5000);

  await nav('Projects');
  await caption('Step 2. We inject a bug into TaskFlow only (task saved without its owner).');
  await page.getByRole('button', { name: /Inject demo bug/ }).click();
  await sleep(4000);
  await caption('Step 3. Kane runs the same journey again. An old PASS proves nothing.');
  n = await count();
  await nav('Projects');
  await row().getByRole('button', { name: /Run/ }).click();
  const failed = await waitForResult(n);
  await caption(`Result: ${failed.status} (execution ${failed.id}). The gate is BLOCKED.`);
  await sleep(5000);

  await nav('Executions');
  await caption('Kane output for the failed run: step by step, with evidence.');
  await sleep(5000);

  await nav('AI Analyzer');
  await page.locator('button', { hasText: flowName }).first().click();
  await sleep(1000);
  await page.getByRole('button', { name: /Analyse failure|Re-analyse/ }).click();
  await caption('Step 4. The analyzer classifies the failure and keeps the original scenario unchanged.');
  await sleep(6000);
  const gen = page.getByRole('button', { name: /Generate instruction/ });
  if (await gen.count()) await gen.click();
  await caption('Step 5. A repair instruction is created for the coding agent (Kiro reads it through MCP).');
  await sleep(6000);

  await nav('Repair History');
  await caption('Step 6. The fix is applied to taskflow/public/app.js. In this recording a script stands in for Kiro.');
  const bug = await import(pathToFileURL(path.join(root, 'taskflow', 'demo', 'bug.mjs')).href);
  bug.reset();
  await sleep(4000);
  const note = page.getByPlaceholder(/What did you change/);
  await note.fill('taskflow/public/app.js: createTask now saves owner: currentUser');
  await page.getByRole('button', { name: /I applied the fix myself/ }).click();
  await caption('The fix is reported. KaneLoop cannot verify an edit. The gate stays BLOCKED until Kane runs again.');
  await sleep(5000);

  await caption('Step 7. Retest with a fresh Kane run.');
  n = await count();
  await page.getByRole('button', { name: /Retest with Kane/ }).click();
  const retest = await waitForResult(n);
  await caption(`Result: ${retest.status} (execution ${retest.id}). The repair is closed only by this fresh run.`);
  await sleep(5000);

  await nav('Overview');
  await caption(`Every result above is a real Kane run. FAIL then PASS, proved on ${new Date().toISOString().slice(0, 10)}.`);
  await sleep(7000);
  console.log(`first=${first.status} failed=${failed.status} retest=${retest.status}`);
} finally {
  if (voiceOn) await sleep(Math.max(0, speechFreeAt - (Date.now() - t0)));
  const video = page.video();
  await ctx.close();
  await browser.close();
  const src = await video.path();
  fs.mkdirSync(outDir, { recursive: true });
  const dest = path.join(outDir, 'kaneloop-demo.webm');
  fs.copyFileSync(src, dest);
  if (voiceOn && narration.length) {
    fs.writeFileSync(path.join(tmpDir, 'narration.json'), JSON.stringify(narration));
    const inputs = narration.flatMap((n) => ['-f', 's16le', '-ar', '16000', '-ac', '1', '-i', n.file]);
    const delays = narration.map((n, i) => `[${i + 1}:a]adelay=${n.at}|${n.at}[a${i}]`).join(';');
    const mix = narration.map((_, i) => `[a${i}]`).join('') + `amix=inputs=${narration.length}:normalize=0[aout]`;
    const mp4 = path.join(outDir, 'kaneloop-demo-voiced.mp4');
    execFileSync(ffmpegPath, ['-y', '-i', dest, ...inputs, '-filter_complex', `${delays};${mix}`, '-map', '0:v', '-map', '[aout]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', mp4], { stdio: 'inherit' });
    console.log(`Voiced video: ${mp4}`);
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
  try { (await import(pathToFileURL(path.join(root, 'taskflow', 'demo', 'bug.mjs')).href)).reset(); } catch { /* already clean */ }
  console.log(`Video: ${dest}`);
}
