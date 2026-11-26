// CLI fallback for the closed loop (use from a runCommand hook, CI, or by hand).
// Usage: node scripts/kaneloop-verify.mjs <projectId> [--json]
// Exit codes: 0 READY_TO_SHIP, 1 BLOCKED (a repair report is printed), 2 usage / API error.
import http from 'node:http';

const [projectId, flag] = process.argv.slice(2);
if (!projectId) {
  console.error('Usage: node scripts/kaneloop-verify.mjs <projectId> [--json]');
  process.exit(2);
}
const base = new URL(process.env.KANELOOP_API ?? 'http://localhost:4000');
const payload = JSON.stringify({ trigger: 'cli' });
const req = http.request(
  { host: base.hostname, port: base.port, path: `/api/projects/${encodeURIComponent(projectId)}/verify`, method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } },
  (res) => {
    let buf = '';
    res.on('data', (d) => (buf += d));
    res.on('end', () => {
      const data = JSON.parse(buf || '{}');
      if (res.statusCode >= 400) { console.error(data.error ?? buf); process.exit(2); }
      if (flag === '--json') console.log(JSON.stringify(data, null, 2));
      else {
        for (const r of data.results) {
          console.log(`${r.status.padEnd(8)} ${r.flowName} (${r.executionId})${r.failureReason ? ' - ' + r.failureReason : ''}`);
          if (r.repair) console.log('\n' + r.repair.instruction + '\n');
        }
        console.log(`Gate: ${data.verification.status}\nNext: ${data.next}`);
      }
      process.exit(data.verification.status === 'READY_TO_SHIP' ? 0 : 1);
    });
  },
);
req.on('error', (e) => { console.error(`API not reachable: ${e.message}`); process.exit(2); });
req.write(payload);
req.end();
