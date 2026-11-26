import type { TestExecution } from '../../../shared/types.js';
import { listExecutions, listProjects } from './projects.js';
import { listRepairs } from './repair.js';
import { verifyProject } from './verification.js';

export type OverviewExecution = Omit<TestExecution, 'rawStdout' | 'rawStderr'>;

/** Counts and latest runs for the Overview page. Shared by the live API and the static snapshot exporter. */
export function buildOverview() {
  const ex = listExecutions();
  const count = (s: string) => ex.filter((e) => e.status === s).length;
  const decided = count('PASS') + count('FAIL');
  const projects = listProjects();
  return {
    projects: projects.length,
    executions: ex.length,
    passed: count('PASS'),
    failed: count('FAIL'),
    errors: count('ERROR') + count('NOT_RUN'),
    successRate: decided ? Math.round((count('PASS') / decided) * 100) : null,
    repairAttempts: listRepairs().length,
    verification: projects.map((p) => ({ projectId: p.id, name: p.name, status: verifyProject(p.id).status })),
    latest: ex.slice(0, 8).map(({ rawStdout: _o, rawStderr: _e, ...r }): OverviewExecution => r),
  };
}
