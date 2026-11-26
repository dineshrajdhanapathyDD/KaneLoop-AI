import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config } from '../../config.js';

/** Locate the kane-cli JS entry so we can spawn `node <entry>` without a shell (works with the Windows .cmd shim). */
export function resolveKaneEntry(): string | undefined {
  const candidates: string[] = [];
  if (config.kane.entry) candidates.push(config.kane.entry);
  const rel = path.join('@testmuai', 'kane-cli', 'bin', 'kane-cli.cjs');
  if (process.env.APPDATA) candidates.push(path.join(process.env.APPDATA, 'npm', 'node_modules', rel));
  const nodeDir = path.dirname(process.execPath);
  candidates.push(path.join(nodeDir, 'node_modules', rel)); // Windows installer layout
  candidates.push(path.join(nodeDir, '..', 'lib', 'node_modules', rel)); // unix layout
  if (process.env.npm_config_prefix) {
    candidates.push(path.join(process.env.npm_config_prefix, 'node_modules', rel));
    candidates.push(path.join(process.env.npm_config_prefix, 'lib', 'node_modules', rel));
  }
  return candidates.find((c) => fs.existsSync(c));
}

/** Expand a leading ~ the way Kane prints session_dir. */
export function expandHome(p: string): string {
  return p.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : p;
}

export function isSafeName(name: string): boolean {
  return /^[a-zA-Z0-9_-]{1,64}$/.test(name);
}

/** Objective is passed as a single argv element (no shell), so only sanity limits apply. */
export function validateObjective(objective: string): string | undefined {
  if (!objective.trim()) return 'Objective is empty.';
  if (objective.length > 4000) return 'Objective is longer than 4000 characters.';
  if (objective.includes('\0')) return 'Objective contains a NUL character.';
  return undefined;
}

/** SSRF guard: only http(s) URLs on explicitly allowed hosts. */
export function validateTestUrl(raw: string): string | undefined {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return 'URL is not valid.';
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return 'Only http and https URLs are allowed.';
  if (u.username || u.password) return 'URLs with embedded credentials are not allowed.';
  const host = u.hostname.toLowerCase();
  if (!config.allowedHosts.map((h) => h.toLowerCase()).includes(host))
    return `Host "${host}" is not allowed. Allowed: ${config.allowedHosts.join(', ')}. Add hosts through ALLOWED_TEST_HOSTS.`;
  return undefined;
}

/** Project directories must sit inside an approved root. */
export function validateProjectDir(dir: string): string | undefined {
  if (!path.isAbsolute(dir)) return 'Project directory must be an absolute path.';
  const resolved = path.resolve(dir);
  const ok = config.approvedRoots.some((root) => {
    const rel = path.relative(root, resolved);
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  });
  if (!ok) return `Directory is outside the approved roots: ${config.approvedRoots.join('; ')}`;
  return undefined;
}

/** Remove credentials from any text before it is stored or returned. */
export function redact(text: string): string {
  let out = text;
  for (const secret of [config.kane.accessKey, config.kane.username]) {
    if (secret && secret.length >= 4) out = out.split(secret).join('***');
  }
  return out.replace(/(--access-key\s+)\S+/gi, '$1***').replace(/(access[_-]?key["':= ]+)[A-Za-z0-9]{16,}/gi, '$1***');
}
