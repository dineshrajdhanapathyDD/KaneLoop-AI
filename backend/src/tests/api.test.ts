import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../app.js';
import { config } from '../config.js';
import { SqliteStore, setStoreForTests } from '../db/store.js';

const GOOD_ORIGIN = 'https://dashboard.example.com';
const savedOrigins = config.corsOrigins;
let server: Server | undefined;
let base = '';

async function start() {
  server = buildApp().listen(0, '127.0.0.1');
  await new Promise((r) => server!.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

beforeEach(() => {
  setStoreForTests(new SqliteStore(':memory:'));
  config.corsOrigins = [GOOD_ORIGIN];
});
afterEach(async () => {
  vi.restoreAllMocks();
  config.corsOrigins = savedOrigins;
  if (server) await new Promise((r) => server!.close(r));
  server = undefined;
});

const json = { 'content-type': 'application/json' };

describe('the API works without any login', () => {
  it('serves every route to a plain request, exactly like local use', async () => {
    await start();
    for (const p of ['/api/health', '/api/projects', '/api/executions', '/api/overview', '/api/repairs', '/api/analyses', '/api/audit', '/api/mirror/status'])
      expect((await fetch(base + p)).status, p).toBe(200);
  });

  it('has no login, session or token endpoints', async () => {
    await start();
    expect((await fetch(`${base}/api/auth/status`)).status).toBe(404);
    expect((await fetch(`${base}/api/auth/login`, { method: 'POST', headers: json, body: '{}' })).status).toBe(404);
  });

  it('does not require or interpret an Authorization header', async () => {
    await start();
    expect((await fetch(`${base}/api/projects`, { headers: { authorization: 'Bearer anything' } })).status).toBe(200);
  });
});

describe('CORS', () => {
  it('gives CORS headers only to the approved dashboard origin', async () => {
    await start();
    const good = await fetch(`${base}/api/health`, { headers: { origin: GOOD_ORIGIN } });
    expect(good.headers.get('access-control-allow-origin')).toBe(GOOD_ORIGIN);
    const evil = await fetch(`${base}/api/health`, { headers: { origin: 'https://evil.example' } });
    expect(evil.headers.get('access-control-allow-origin')).toBeNull();
    const tricky = await fetch(`${base}/api/health`, { headers: { origin: `${GOOD_ORIGIN}.evil.example` } });
    expect(tricky.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('accepts several approved origins', async () => {
    config.corsOrigins = [GOOD_ORIGIN, 'http://localhost:5173'];
    await start();
    const r = await fetch(`${base}/api/health`, { headers: { origin: 'http://localhost:5173' } });
    expect(r.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
  });
});

describe('error handling', () => {
  it('returns a JSON 404 for unknown API paths, never the dashboard page', async () => {
    await start();
    const r = await fetch(`${base}/api/does-not-exist`);
    expect(r.status).toBe(404);
    expect(await r.json()).toEqual({ error: 'Not found' });
  });

  it('answers malformed JSON with 400, not a stack trace', async () => {
    await start();
    const r = await fetch(`${base}/api/projects`, { method: 'POST', headers: json, body: '{not json' });
    expect(r.status).toBe(400);
    expect(await r.text()).not.toMatch(/at .*\(|node_modules|SyntaxError/);
  });

  it('never leaks internals or secrets when something unexpected breaks, but still logs for operators', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(SqliteStore.prototype, 'list').mockImplementation(() => {
      throw new Error('boom at C:\\secret\\place with access_key=AKIAABCDEFGHIJKLMNOP');
    });
    await start();
    const r = await fetch(`${base}/api/projects`);
    expect(r.status).toBe(500);
    expect(await r.text()).toBe('{"error":"Internal server error"}');
    expect(err).toHaveBeenCalled();
  });

  it('rejects an oversized body', async () => {
    await start();
    const r = await fetch(`${base}/api/projects`, { method: 'POST', headers: json, body: JSON.stringify({ description: 'x'.repeat(300_000) }) });
    expect(r.status).toBe(413);
  });

  it('rejects an invalid test URL with a validation error (SSRF guard still in place)', async () => {
    await start();
    const r = await fetch(`${base}/api/projects`, {
      method: 'POST', headers: json,
      body: JSON.stringify({ name: 'x', description: '', appUrl: 'http://169.254.169.254/latest', projectDir: process.cwd() }),
    });
    expect(r.status).toBe(400);
  });
});
