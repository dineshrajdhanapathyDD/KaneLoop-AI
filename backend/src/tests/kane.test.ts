import { describe, expect, it } from 'vitest';
import { classify, parseStream } from '../services/kane/kane.parser.js';
import { validateObjective, validateProjectDir, validateTestUrl } from '../services/kane/kane.config.js';
import { REPO_ROOT } from '../config.js';
import path from 'node:path';

const raw = (o: Partial<Parameters<typeof classify>[0]>) => ({
  exitCode: 0, signal: null, timedOut: false, stdout: '', stderr: '', ...o,
});
const passEnd = '{"type":"run_end","status":"passed","summary":"ok","duration":3}';
const failEnd = '{"type":"run_end","status":"failed","reason":"x"}';

describe('kane parser', () => {
  it('parses steps, run_end and skips junk lines', () => {
    const out = [
      '{"type":"stream_start","cli_version":"0.10.9"}',
      'not json',
      '{"step":2,"status":"running","remark":"Step 1"}',
      '{"step":2,"status":"done","remark":"navigate: go"}',
      '{"step":3,"status":"failed","remark":"assert: nope"}',
      failEnd,
    ].join('\n');
    const p = parseStream(out);
    expect(p.steps).toEqual([
      expect.objectContaining({ index: 2, status: 'done', remark: 'navigate: go' }),
      expect.objectContaining({ index: 3, status: 'failed' }),
    ]);
    expect(p.runEnd?.status).toBe('failed');
  });
});

describe('classify (no fabricated PASS)', () => {
  it('PASS only with exit 0 and run_end passed', () => {
    expect(classify(raw({}), parseStream(passEnd)).status).toBe('PASS');
  });
  it('exit 0 without run_end is ERROR, not PASS', () => {
    expect(classify(raw({}), parseStream('')).status).toBe('ERROR');
  });
  it('exit 0 with failed run_end is ERROR, not PASS', () => {
    expect(classify(raw({}), parseStream(failEnd)).status).not.toBe('PASS');
  });
  it('exit 1 is FAIL with failing step remark', () => {
    const p = parseStream('{"step":4,"status":"failed","remark":"task missing"}\n' + failEnd);
    const c = classify(raw({ exitCode: 1 }), p);
    expect(c).toEqual({ status: 'FAIL', reason: 'task missing' });
  });
  it('exit 2 / 3 / timeout / spawn error are ERROR', () => {
    expect(classify(raw({ exitCode: 2, stderr: 'not logged in' }), parseStream('')).status).toBe('ERROR');
    expect(classify(raw({ exitCode: 3 }), parseStream('')).status).toBe('ERROR');
    expect(classify(raw({ exitCode: null, timedOut: true }), parseStream('')).status).toBe('ERROR');
    expect(classify(raw({ exitCode: null, spawnError: 'ENOENT' }), parseStream('')).status).toBe('ERROR');
  });
  it('passed run_end with non-zero exit is not PASS', () => {
    expect(classify(raw({ exitCode: 1 }), parseStream(passEnd)).status).toBe('FAIL');
  });
});

describe('input guards', () => {
  it('allows only local http(s) URLs', () => {
    expect(validateTestUrl('http://localhost:4100')).toBeUndefined();
    expect(validateTestUrl('http://127.0.0.1:3000/x')).toBeUndefined();
    expect(validateTestUrl('http://169.254.169.254/latest/meta-data')).toBeDefined();
    expect(validateTestUrl('https://example.com')).toBeDefined();
    expect(validateTestUrl('file:///etc/passwd')).toBeDefined();
    expect(validateTestUrl('http://user:pw@localhost:1')).toBeDefined();
  });
  it('restricts project dirs to approved roots', () => {
    expect(validateProjectDir(path.join(REPO_ROOT, 'taskflow'))).toBeUndefined();
    expect(validateProjectDir(path.join(REPO_ROOT, 'taskflow', '..', '..'))).toBeDefined();
    expect(validateProjectDir('C:\\Windows')).toBeDefined();
    expect(validateProjectDir('relative/path')).toBeDefined();
  });
  it('rejects empty or NUL objectives', () => {
    expect(validateObjective('  ')).toBeDefined();
    expect(validateObjective('a\0b')).toBeDefined();
    expect(validateObjective('Open the app')).toBeUndefined();
  });
});
