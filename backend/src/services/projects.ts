import crypto from 'node:crypto';
import type { Project, TestExecution, TestFlow } from '../../../shared/types.js';
import { config } from '../config.js';
import { COL, getStore } from '../db/store.js';
import { HttpError } from '../http.js';
import { validateObjective, validateProjectDir, validateTestUrl } from './kane/kane.config.js';

const id = (p: string) => `${p}_${crypto.randomBytes(5).toString('hex')}`;

export interface NewProject {
  name: string;
  description: string;
  appUrl: string;
  projectDir: string;
  maxRepairAttempts?: number;
}

export function createProject(input: NewProject): Project {
  const err = validateTestUrl(input.appUrl) ?? validateProjectDir(input.projectDir);
  if (err) throw new HttpError(400, err);
  const project: Project = {
    id: id('prj'),
    name: input.name,
    description: input.description,
    appUrl: input.appUrl,
    projectDir: input.projectDir,
    maxRepairAttempts: input.maxRepairAttempts ?? config.maxRepairAttempts,
    createdAt: new Date().toISOString(),
  };
  getStore().put(COL.projects, project);
  getStore().audit('api', 'project.create', { projectId: project.id });
  return project;
}

export function getProject(projectId: string): Project {
  const p = getStore().get<Project>(COL.projects, projectId);
  if (!p) throw new HttpError(404, `Project ${projectId} not found.`);
  return p;
}

export const listProjects = () => getStore().list<Project>(COL.projects);

/**
 * Kane objectives are plain English (docs: kane-cli-writing-objectives), so the flow keeps the
 * user's instruction as written with whitespace normalised. The start URL goes through `--url`.
 */
export function toObjective(instruction: string): string {
  return instruction.replace(/\s+/g, ' ').trim();
}

export function createFlow(projectId: string, input: { name: string; instruction: string; mandatory?: boolean }): TestFlow {
  getProject(projectId);
  const objective = toObjective(input.instruction);
  const err = validateObjective(objective);
  if (err) throw new HttpError(400, err);
  const flow: TestFlow = {
    id: id('flw'),
    projectId,
    name: input.name,
    instruction: input.instruction,
    objective,
    mandatory: input.mandatory ?? true,
    createdAt: new Date().toISOString(),
  };
  getStore().put(COL.flows, flow);
  getStore().audit('api', 'flow.create', { flowId: flow.id, projectId });
  return flow;
}

export const listFlows = (projectId: string) => getStore().list<TestFlow>(COL.flows, (f) => f.projectId === projectId);

export function getFlow(flowId: string): TestFlow {
  const f = getStore().get<TestFlow>(COL.flows, flowId);
  if (!f) throw new HttpError(404, `Flow ${flowId} not found.`);
  return f;
}

export function getExecution(executionId: string): TestExecution {
  const e = getStore().get<TestExecution>(COL.executions, executionId);
  if (!e) throw new HttpError(404, `Execution ${executionId} not found.`);
  return e;
}

export const listExecutions = (projectId?: string) =>
  getStore().list<TestExecution>(COL.executions, projectId ? (e) => e.projectId === projectId : undefined);
