import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { config } from '../config.js';
import { getStore } from '../db/store.js';

const bugModule = () => import(pathToFileURL(path.join(config.taskflowDir, 'demo', 'bug.mjs')).href);

export async function taskflowStatus() {
  let running = false;
  try {
    const r = await fetch(`http://127.0.0.1:${config.taskflowPort}/`, { signal: AbortSignal.timeout(2000) });
    running = r.ok;
  } catch {
    running = false;
  }
  const { readState } = await bugModule();
  return { running, url: `http://localhost:${config.taskflowPort}`, bugInjected: Boolean(readState().buggy), dir: config.taskflowDir };
}

export async function startTaskflow() {
  if ((await taskflowStatus()).running) return taskflowStatus();
  const child = spawn(process.execPath, [path.join(config.taskflowDir, 'server.mjs')], {
    detached: true, stdio: 'ignore', windowsHide: true, env: { ...process.env, TASKFLOW_PORT: String(config.taskflowPort) }, // TASKFLOW_HOST passes through
  });
  child.unref();
  await new Promise((r) => setTimeout(r, 800));
  getStore().audit('api', 'taskflow.start', {});
  return taskflowStatus();
}

/** Creates (or returns) the TaskFlow demo project with the journeys from taskflow/flows.json. Flows are never regenerated. */
export async function ensureDemoProject() {
  const { createProject, createFlow, listProjects, listFlows } = await import('./projects.js');
  const flows: { name: string; instruction: string; mandatory: boolean }[] = JSON.parse(
    fs.readFileSync(path.join(config.taskflowDir, 'flows.json'), 'utf8'),
  );
  const url = `http://localhost:${config.taskflowPort}`;
  let project = listProjects().find((p) => p.name === 'TaskFlow demo');
  if (!project)
    project = createProject({ name: 'TaskFlow demo', description: 'Built-in sample task app with a controlled bug mode.', appUrl: url, projectDir: config.taskflowDir });
  const have = new Set(listFlows(project.id).map((f) => f.name));
  for (const f of flows) if (!have.has(f.name)) createFlow(project.id, f);
  return { project, flows: listFlows(project.id) };
}

/** Kane tests KaneLoop's own dashboard using the journeys in dogfood/flows.json. The dashboard must be reachable at DASHBOARD_URL. */
export async function ensureDogfoodProject() {
  const { createProject, createFlow, listProjects, listFlows } = await import('./projects.js');
  const flows: { name: string; instruction: string; mandatory: boolean }[] = JSON.parse(
    fs.readFileSync(path.join(config.dogfoodDir, 'flows.json'), 'utf8'),
  );
  let project = listProjects().find((p) => p.name === 'KaneLoop dashboard (dogfood)');
  if (!project)
    project = createProject({ name: 'KaneLoop dashboard (dogfood)', description: 'Kane tests the KaneLoop dashboard itself.', appUrl: config.dashboardUrl, projectDir: path.join(config.taskflowDir, '..', 'frontend') });
  const have = new Set(listFlows(project.id).map((f) => f.name));
  for (const f of flows) if (!have.has(f.name)) createFlow(project.id, f);
  return { project, flows: listFlows(project.id) };
}
/** Controlled demo bug. Only edits taskflow/public/app.js between its markers. */
export async function injectBug() {
  const { inject } = await bugModule();
  const r = inject();
  getStore().audit('api', 'taskflow.inject_bug', r);
  return taskflowStatus();
}

/** Restores the known-good TaskFlow code so the demo can be repeated. It does not mark any repair as applied. */
export async function resetDemo() {
  const { reset } = await bugModule();
  const r = reset();
  getStore().audit('api', 'taskflow.reset_demo', r);
  return taskflowStatus();
}
