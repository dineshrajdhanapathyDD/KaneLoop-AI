#!/usr/bin/env node
// Connects Kiro to KaneLoop: writes (or updates) .kiro/settings/mcp.json with the "kaneloop" MCP server.
//   npm run setup:kiro
// Safe to re-run. Other MCP servers already in the file are kept. Paths are absolute so it works from any Kiro window.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tsx = path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs');
if (!fs.existsSync(tsx)) {
  console.error('Dependencies are not installed. Run "npm install" first, then "npm run setup:kiro".');
  process.exit(1);
}

const file = path.join(root, '.kiro', 'settings', 'mcp.json');
let config = { mcpServers: {} };
if (fs.existsSync(file)) {
  try {
    config = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    config.mcpServers ??= {};
  } catch {
    console.error(`${file} exists but is not valid JSON. Fix or delete it, then run this again.`);
    process.exit(1);
  }
}

config.mcpServers.kaneloop = {
  command: process.execPath, // the same Node that runs this script: no PATH or npx surprises on Windows
  args: [tsx, path.join(root, 'backend', 'src', 'mcp', 'server.ts')],
  env: { KANELOOP_API: process.env.KANELOOP_API || 'http://localhost:4000' },
  // Reading is automatic. Starting a Kane run spends credits and reporting a repair changes the ship gate, so those ask first.
  autoApprove: ['kaneloop_status', 'kaneloop_repair_report', 'kaneloop_verification'],
};

fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, JSON.stringify(config, null, 2) + '\n');
console.log(`Wrote ${path.relative(process.cwd(), file) || file}`);
console.log('Kiro tools added: kaneloop_status, kaneloop_verify, kaneloop_repair_report, kaneloop_report_repair_applied, kaneloop_verification');
console.log('Next: start the API (npm run dev), then reconnect MCP servers in Kiro (MCP Server panel) or restart Kiro.');
