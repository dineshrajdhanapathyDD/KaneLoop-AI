// Restores the known-good TaskFlow code between demo takes. Does not mark any repair as applied.
const api = process.env.KANELOOP_API ?? 'http://localhost:4000';
try {
  const r = await fetch(`${api}/api/taskflow/reset`, { method: 'POST', signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const s = await r.json();
  console.log(`TaskFlow reset. bugInjected=${s.bugInjected} running=${s.running}`);
} catch (e) {
  console.error(`Could not reset: ${e.message}. Is the API running (npm run dev)?`);
  process.exit(2);
}
