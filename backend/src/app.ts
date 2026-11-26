import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { ZodError, z } from 'zod';
import { config } from './config.js';
import { HttpError } from './http.js';
import { COL, getStore } from './db/store.js';
import { backfillMirror, mirrorEnabled, readHistory } from './services/aws/mirror.js';
import { runVerification } from './services/loop.js';
import { abandonRepair, analyzeExecution, createRepairInstruction, listRepairs, markRepairApplied } from './services/repair.js';
import { ensureDemoProject, injectBug, resetDemo, startTaskflow, taskflowStatus } from './services/taskflow.js';
import { verifyProject } from './services/verification.js';
import { evidenceDir, getKaneStatus, startExecution } from './services/kane/kane.service.js';
import {
  createFlow, createProject, getExecution, getFlow, getProject, listExecutions, listFlows, listProjects,
} from './services/projects.js';

const wrap =
  (fn: (req: Request, res: Response) => Promise<void> | void) =>
  (req: Request, res: Response, next: NextFunction) =>
    Promise.resolve(fn(req, res)).catch(next);

const projectSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(2000).default(''),
  appUrl: z.string().trim().url(),
  projectDir: z.string().trim().min(1),
  maxRepairAttempts: z.number().int().min(1).max(10).optional(),
});
const flowSchema = z.object({
  name: z.string().trim().min(1).max(80),
  instruction: z.string().trim().min(5).max(4000),
  mandatory: z.boolean().optional(),
});
const executeSchema = z.object({ flowId: z.string().min(1) });

export function buildApp() {
  const app = express();
  app.use(cors({ origin: config.corsOrigin }));
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req, res) => res.json({ ok: true, time: new Date().toISOString() }));
  app.get('/api/kane/status', wrap(async (_req, res) => void res.json(await getKaneStatus())));

  app.post('/api/projects', wrap((req, res) => void res.status(201).json(createProject(projectSchema.parse(req.body)))));
  app.get('/api/projects', wrap((_req, res) => void res.json(listProjects())));
  app.get('/api/projects/:id', wrap((req, res) => {
    const project = getProject(req.params.id);
    res.json({ ...project, flows: listFlows(project.id) });
  }));

  app.post('/api/projects/:id/flows', wrap((req, res) =>
    void res.status(201).json(createFlow(req.params.id, flowSchema.parse(req.body)))));

  app.post('/api/projects/:id/execute', wrap(async (req, res) => {
    const { flowId } = executeSchema.parse(req.body);
    const project = getProject(req.params.id);
    const flow = getFlow(flowId);
    if (flow.projectId !== project.id) throw new HttpError(400, 'Flow does not belong to this project.');
    const { execution } = await startExecution(project, flow, 'dashboard');
    res.status(execution.status === 'NOT_RUN' ? 200 : 202).json(execution);
  }));

  app.get('/api/executions', wrap((req, res) => {
    const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : undefined;
    res.json(listExecutions(projectId).map(({ rawStdout: _o, rawStderr: _e, ...rest }) => rest));
  }));
  app.get('/api/executions/:id', wrap((req, res) => void res.json(getExecution(req.params.id))));

  app.post('/api/executions/:id/analyze', wrap(async (req, res) =>
    void res.json(await analyzeExecution(req.params.id, req.query.force === 'true', typeof req.query.provider === 'string' ? req.query.provider : undefined))));
  app.post('/api/executions/:id/repair-instructions', wrap(async (req, res) =>
    void res.status(201).json(await createRepairInstruction(req.params.id))));
  app.get('/api/repairs', wrap((req, res) =>
    void res.json(listRepairs(typeof req.query.projectId === 'string' ? req.query.projectId : undefined))));
  app.post('/api/repairs/:id/applied', wrap((req, res) => {
    const body = z.object({ note: z.string().max(1000).optional(), by: z.enum(['user', 'kiro-mcp']).default('user') }).parse(req.body ?? {});
    res.json(markRepairApplied(req.params.id, body.by, body.note));
  }));
  app.post('/api/repairs/:id/abandon', wrap((req, res) => void res.json(abandonRepair(req.params.id))));
  app.get('/api/analyses', wrap((_req, res) => void res.json(getStore().list(COL.analyses))));

  app.get('/api/projects/:id/verification', wrap((req, res) => void res.json(verifyProject(req.params.id))));
  app.post('/api/projects/:id/verify', wrap(async (req, res) => {
    getProject(req.params.id);
    const body = z.object({
      trigger: z.enum(['dashboard', 'kiro-mcp', 'cli']).default('cli'),
      flowIds: z.array(z.string()).max(20).optional(),
    }).parse(req.body ?? {});
    res.json(await runVerification(req.params.id, body.trigger, body.flowIds));
  }));

  app.get('/api/overview', wrap((_req, res) => {
    const ex = listExecutions();
    const count = (s: string) => ex.filter((e) => e.status === s).length;
    const decided = count('PASS') + count('FAIL');
    const projects = listProjects();
    res.json({
      projects: projects.length,
      executions: ex.length,
      passed: count('PASS'),
      failed: count('FAIL'),
      errors: count('ERROR') + count('NOT_RUN'),
      successRate: decided ? Math.round((count('PASS') / decided) * 100) : null,
      repairAttempts: listRepairs().length,
      verification: projects.map((p) => ({ projectId: p.id, name: p.name, status: verifyProject(p.id).status })),
      latest: ex.slice(0, 8).map(({ rawStdout: _o, rawStderr: _e, ...r }) => r),
    });
  }));
  app.get('/api/mirror/status', wrap((_req, res) => void res.json({ enabled: mirrorEnabled(), bucket: config.evidenceBucket || null, table: config.historyTable || null, region: config.awsRegion })));
  app.get('/api/mirror/history', wrap(async (req, res) => {
    const projectId = z.string().min(1).parse(req.query.projectId);
    res.json(await readHistory(projectId, Number(req.query.limit ?? 25)));
  }));
  app.post('/api/mirror/backfill', wrap(async (req, res) => {
    if (!mirrorEnabled()) throw new HttpError(409, 'AWS mirror is not configured. Set EVIDENCE_S3_BUCKET and/or HISTORY_TABLE.');
    res.json(await backfillMirror(req.query.force === 'true'));
  }));
  app.get('/api/audit', wrap((_req, res) => void res.json(getStore().listAudit())));

  app.get('/api/taskflow', wrap(async (_req, res) => void res.json(await taskflowStatus())));
  app.post('/api/taskflow/project', wrap(async (_req, res) => void res.status(201).json(await ensureDemoProject())));
  app.post('/api/taskflow/start', wrap(async (_req, res) => void res.json(await startTaskflow())));
  app.post('/api/taskflow/inject-bug', wrap(async (_req, res) => void res.json(await injectBug())));
  app.post('/api/taskflow/reset', wrap(async (_req, res) => void res.json(await resetDemo())));

  // Evidence files (screenshots + sealed pack). Names are validated, never joined from raw user input.
  app.get('/api/executions/:id/evidence/:file', wrap((req, res) => {
    const exec = getExecution(req.params.id);
    const file = req.params.file;
    const allowed = file === exec.evidenceFile || exec.screenshots.includes(file);
    if (!allowed) throw new HttpError(404, 'Evidence file not found.');
    const p = file === exec.evidenceFile ? path.join(evidenceDir(), file) : path.join(evidenceDir(), exec.id, file);
    if (!fs.existsSync(p)) throw new HttpError(404, 'Evidence file missing on disk.');
    res.sendFile(p);
  }));

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ZodError)
      return void res.status(400).json({ error: 'Validation failed', details: err.issues.map((i) => `${i.path.join('.')}: ${i.message}`) });
    if (err instanceof HttpError) return void res.status(err.status).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  });
  return app;
}
