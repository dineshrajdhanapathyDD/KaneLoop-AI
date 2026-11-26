// KaneLoop MCP server (stdio). Lets Kiro run real Kane verification and read structured repair reports.
// It is a thin client of the KaneLoop API, so the dashboard and Kiro share one run lock and one history.
import http from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

const BASE = new URL(process.env.KANELOOP_API ?? 'http://localhost:4000');

/** node:http has no header timeout, so long Kane runs (minutes) do not abort. */
function api(method: string, path: string, body?: unknown): Promise<{ status: number; data: any }> {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request(
      { host: BASE.hostname, port: BASE.port, path, method, headers: payload ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } : {} },
      (res) => {
        let buf = '';
        res.on('data', (d) => (buf += d));
        res.on('end', () => {
          try { resolve({ status: res.statusCode ?? 0, data: buf ? JSON.parse(buf) : {} }); } catch { resolve({ status: res.statusCode ?? 0, data: { raw: buf } }); }
        });
      },
    );
    req.on('error', (e) => reject(new Error(`KaneLoop API not reachable at ${BASE.origin}: ${e.message}. Start it with: npm run dev`)));
    if (payload) req.write(payload);
    req.end();
  });
}

const text = (v: unknown, isError = false) => ({ content: [{ type: 'text' as const, text: typeof v === 'string' ? v : JSON.stringify(v, null, 2) }], isError });
const guard = (fn: () => Promise<{ status: number; data: any }>) => async () => {
  try {
    const r = await fn();
    return text(r.data, r.status >= 400);
  } catch (e) {
    return text((e as Error).message, true);
  }
};

const server = new McpServer({ name: 'kaneloop', version: '0.1.0' });

server.tool('kaneloop_status', 'Kane CLI readiness plus the list of KaneLoop projects (ids needed by the other tools).', {}, async () => {
  try {
    const [k, p] = await Promise.all([api('GET', '/api/kane/status'), api('GET', '/api/projects')]);
    return text({ kane: k.data, projects: p.data });
  } catch (e) {
    return text((e as Error).message, true);
  }
});

server.tool(
  'kaneloop_verify',
  'Run the project\'s mandatory flows in a REAL browser through Kane CLI (takes about 1-3 minutes per flow). Returns each flow status (PASS/FAIL/ERROR/NOT_RUN) and, for failures, a structured repair instruction. Call after changing code.',
  { projectId: z.string(), flowIds: z.array(z.string()).optional() },
  async ({ projectId, flowIds }) => guard(() => api('POST', `/api/projects/${encodeURIComponent(projectId)}/verify`, { trigger: 'kiro-mcp', flowIds }))(),
);

server.tool(
  'kaneloop_repair_report',
  'Get the open (PENDING) repair instructions and the current ship-gate status for a project, without running any test.',
  { projectId: z.string() },
  async ({ projectId }) => {
    try {
      const id = encodeURIComponent(projectId);
      const [repairs, gate] = await Promise.all([api('GET', `/api/repairs?projectId=${id}`), api('GET', `/api/projects/${id}/verification`)]);
      const pending = Array.isArray(repairs.data) ? repairs.data.filter((r: any) => r.status === 'PENDING') : repairs.data;
      return text({ pendingRepairs: pending, verification: gate.data });
    } catch (e) {
      return text((e as Error).message, true);
    }
  },
);

server.tool(
  'kaneloop_report_repair_applied',
  'Tell KaneLoop that you saved a code change for a repair instruction. Call this ONLY after the files were actually edited. A fresh kaneloop_verify is still required before shipping.',
  { repairId: z.string(), note: z.string().max(1000).describe('What you changed, and in which file') },
  async ({ repairId, note }) => guard(() => api('POST', `/api/repairs/${encodeURIComponent(repairId)}/applied`, { by: 'kiro-mcp', note }))(),
);

server.tool(
  'kaneloop_verification',
  'Ship-gate status (READY_TO_SHIP or BLOCKED) with reasons for a project.',
  { projectId: z.string() },
  async ({ projectId }) => guard(() => api('GET', `/api/projects/${encodeURIComponent(projectId)}/verification`))(),
);

await server.connect(new StdioServerTransport());
