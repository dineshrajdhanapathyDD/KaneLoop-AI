import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * The repository (or image) root: the nearest parent whose package.json declares the workspaces.
 * Walking up keeps this correct both when run from backend/src (tsx) and from compiled backend/dist/backend/src.
 */
function findRoot(from: string): string {
  if (process.env.KANELOOP_ROOT) return path.resolve(process.env.KANELOOP_ROOT);
  let dir = from;
  for (let i = 0; i < 8; i++) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')) as { workspaces?: unknown };
      if (pkg.workspaces) return dir;
    } catch {
      /* no package.json here, keep climbing */
    }
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return path.resolve(from, '..', '..');
}

export const REPO_ROOT = findRoot(here);
dotenv.config({ path: path.join(REPO_ROOT, '.env') });

const int = (v: string | undefined, d: number) => {
  const n = Number.parseInt(v ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : d;
};
const list = (v: string | undefined, sep: RegExp) =>
  (v ?? '').split(sep).map((s) => s.trim()).filter(Boolean);
const origin = (o: string) => o.replace(/\/+$/, '');

const nodeEnv = process.env.NODE_ENV ?? 'development';

export const config = {
  nodeEnv,
  isProduction: nodeEnv === 'production',
  port: int(process.env.PORT, 4000),
  /** Approved browser origins (the deployed dashboard). CORS_ORIGINS is a comma-separated list; CORS_ORIGIN is the older single value. */
  corsOrigins: list(process.env.CORS_ORIGINS ?? process.env.CORS_ORIGIN ?? 'http://localhost:5173', /[,;]/).map(origin),
  dataDir: path.resolve(REPO_ROOT, process.env.DATA_DIR ?? './backend/data'),
  taskflowPort: int(process.env.TASKFLOW_PORT, 4100),
  taskflowDir: path.join(REPO_ROOT, 'taskflow'),
  dogfoodDir: path.join(REPO_ROOT, 'dogfood'),
  dashboardUrl: process.env.DASHBOARD_URL || 'http://localhost:5173',
  maxRepairAttempts: int(process.env.MAX_REPAIR_ATTEMPTS, 3),
  allowedHosts: ['localhost', '127.0.0.1', '::1', '[::1]', ...list(process.env.ALLOWED_TEST_HOSTS, /[,;]/)],
  approvedRoots: [
    path.join(REPO_ROOT, 'taskflow'),
    path.join(REPO_ROOT, 'frontend'),
    path.join(REPO_ROOT, 'projects'),
    ...list(process.env.APPROVED_PROJECT_ROOTS, /;/).map((p) => path.resolve(p)),
  ],
  kane: {
    entry: process.env.KANE_CLI_ENTRY || '',
    username: process.env.LT_USERNAME || '',
    accessKey: process.env.LT_ACCESS_KEY || '',
    timeoutSeconds: int(process.env.KANE_TIMEOUT_SECONDS, 300),
    maxSteps: int(process.env.KANE_MAX_STEPS, 50),
    headless: (process.env.KANE_HEADLESS ?? 'true') !== 'false',
  },
  analysisProvider: process.env.ANALYSIS_PROVIDER ?? 'heuristic',
  awsRegion: process.env.AWS_REGION ?? 'us-east-1',
  bedrockModelId: process.env.BEDROCK_MODEL_ID ?? 'us.amazon.nova-2-lite-v1:0',
  evidenceBucket: process.env.EVIDENCE_S3_BUCKET ?? '',
  historyTable: process.env.HISTORY_TABLE ?? '',
};
