// Runs the KaneLoop failure analyzer against a recorded Kane failure using Amazon Bedrock (read-only: no AWS resources are created).
// Usage: node scripts/check-bedrock.mjs <executionId>   (API must be running)
import http from 'node:http';

const id = process.argv[2];
if (!id) { console.error('Usage: node scripts/check-bedrock.mjs <executionId>'); process.exit(2); }
const req = http.request(
  { host: 'localhost', port: 4000, path: `/api/executions/${encodeURIComponent(id)}/analyze?force=true&provider=bedrock`, method: 'POST' },
  (res) => {
    let b = '';
    res.on('data', (d) => (b += d));
    res.on('end', () => {
      const a = JSON.parse(b || '{}');
      if (res.statusCode >= 400) { console.error('HTTP', res.statusCode, a.error); process.exit(1); }
      console.log(JSON.stringify({ provider: a.provider, category: a.category, confidence: a.confidence, affectedComponent: a.affectedComponent, rootCause: a.rootCause, repairHint: a.repairHint }, null, 2));
      const fellBack = /Bedrock unavailable/.test(a.rootCause ?? '');
      console.log(fellBack ? 'RESULT: Bedrock call FAILED, heuristic fallback was used' : 'RESULT: Bedrock answered');
      process.exit(fellBack ? 1 : 0);
    });
  },
);
req.on('error', (e) => { console.error('API not reachable:', e.message); process.exit(2); });
req.end();
