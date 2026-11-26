// Call one KaneLoop MCP tool over stdio, exactly as an MCP client such as Kiro does.
// Usage: node scripts/mcp-call.mjs <tool> '<json args>'
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [tool, argJson = '{}'] = process.argv.slice(2);
if (!tool) { console.error('Usage: node scripts/mcp-call.mjs <tool> [jsonArgs]'); process.exit(2); }
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const child = spawn(process.execPath, [path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs'), 'backend/src/mcp/server.ts'], { cwd: root, stdio: ['pipe', 'pipe', 'inherit'] });
const send = (o) => child.stdin.write(JSON.stringify(o) + '\n');
let buf = '';
child.stdout.on('data', (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const m = JSON.parse(line);
    if (m.id === 2) {
      console.log(m.result.content.map((c) => c.text).join('\n'));
      child.kill();
      process.exit(m.result.isError ? 1 : 0);
    }
  }
});
send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'mcp-call', version: '1' } } });
send({ jsonrpc: '2.0', method: 'notifications/initialized' });
send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: tool, arguments: parseArgs() } });

// Accepts JSON, or key=value pairs (easier in PowerShell, which strips quotes from native args).
function parseArgs() {
  const rest = process.argv.slice(3);
  if (rest.length === 0) return {};
  if (rest[0].startsWith('@')) return JSON.parse(readFileSync(rest[0].slice(1), 'utf8').replace(/^\uFEFF/, ''));
  if (rest[0].trim().startsWith('{')) return JSON.parse(rest.join(' '));
  return Object.fromEntries(rest.map((kv) => [kv.slice(0, kv.indexOf('=')), kv.slice(kv.indexOf('=') + 1)]));
}
