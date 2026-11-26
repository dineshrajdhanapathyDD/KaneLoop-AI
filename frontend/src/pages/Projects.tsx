import { Bug, Play, RotateCcw, Rocket, Server } from 'lucide-react';
import { useState } from 'react';
import type { Project, RepairAttempt, TestExecution, TestFlow, VerificationReport } from '../../../shared/types';
import { api, useApi } from '../api';
import { LoopViz, ShipGate } from '../components';
import { loopStages } from '../logic';
import { useApp } from '../context';
import { Button, Card, Empty, StatusBadge, fmtDur, inputCls } from '../ui';

interface TaskflowInfo { running: boolean; url: string; bugInjected: boolean; dir: string }

export function Projects() {
  const { project, projectId, setProjectId, reloadProjects, notify, runKane, go } = useApp();
  const { data: tf, reload: reloadTf } = useApi<TaskflowInfo>('/api/taskflow', 4000);
  const { data: detail } = useApi<Project & { flows: TestFlow[] }>(projectId ? `/api/projects/${projectId}` : null, 5000);
  const { data: execs = [] } = useApi<TestExecution[]>(projectId ? `/api/executions?projectId=${projectId}` : null, 2500);
  const { data: repairs = [] } = useApi<RepairAttempt[]>(projectId ? `/api/repairs?projectId=${projectId}` : null, 3000);
  const { data: gate } = useApi<VerificationReport>(projectId ? `/api/projects/${projectId}/verification` : null, 3000);
  const [form, setForm] = useState({ name: '', description: '', appUrl: 'http://localhost:4100', projectDir: '' });
  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const live = execs.find((e) => e.status === 'RUNNING');

  const guard = async (fn: () => Promise<unknown>, ok?: string) => {
    try { await fn(); if (ok) notify(ok, 'ok'); } catch (e) { notify((e as Error).message, 'error'); }
  };

  const create = () => guard(async () => {
    const p = await api<Project>('POST', '/api/projects', { ...form, projectDir: form.projectDir || tf?.dir });
    setProjectId(p.id); reloadProjects(); setForm({ ...form, name: '', description: '' });
  }, 'Project created.');

  const createDemo = () => guard(async () => {
    const r = await api<{ project: Project }>('POST', '/api/taskflow/project');
    setProjectId(r.project.id); reloadProjects();
  }, 'TaskFlow demo project ready with its 5 user-journey flows.');
  const stages = loopStages(execs, repairs, gate);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-white">Projects</h1>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Create project">
          <div className="space-y-3">
            <input className={inputCls} placeholder="Project name" value={form.name} onChange={(e) => set('name', e.target.value)} />
            <textarea className={inputCls} rows={3} placeholder="Describe the application" value={form.description} onChange={(e) => set('description', e.target.value)} />
            <input className={inputCls} placeholder="Local app URL (localhost only)" value={form.appUrl} onChange={(e) => set('appUrl', e.target.value)} />
            <input className={inputCls} placeholder={`Project directory (default: ${tf?.dir ?? 'taskflow'})`} value={form.projectDir} onChange={(e) => set('projectDir', e.target.value)} />
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" onClick={create} disabled={!form.name || !form.appUrl}>Create project</Button>
              <Button onClick={createDemo} title="Creates a project pointing at the built-in TaskFlow app">
                <Rocket className="h-4 w-4" /> One-click TaskFlow demo
              </Button>
            </div>
          </div>
        </Card>

        <Card title="TaskFlow sample app (demo controls)">
          <div className="space-y-3 text-sm">
            <div className="flex items-center gap-2"><Server className="h-4 w-4 text-slate-500" />
              {tf?.running ? <span className="text-emerald-300">Running at {tf.url}</span> : <span className="text-amber-300">Not running</span>}
              {!tf?.running && <Button onClick={() => guard(async () => { await api('POST', '/api/taskflow/start'); reloadTf(); }, 'TaskFlow started.')}>Start</Button>}
            </div>
            <div className="flex items-center gap-2"><Bug className="h-4 w-4 text-slate-500" />
              Controlled bug: {tf?.bugInjected ? <span className="font-semibold text-rose-300">INJECTED in task creation</span> : <span className="text-slate-400">off (code is correct)</span>}
            </div>
            <p className="text-xs text-slate-500">The bug only exists inside <code>taskflow/public/app.js</code>. It is never added to this dashboard. The fix is made by Kiro (or you) editing that file.</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="danger" disabled={tf?.bugInjected} onClick={() => guard(async () => { await api('POST', '/api/taskflow/inject-bug'); reloadTf(); }, 'Bug injected into TaskFlow task creation.')}>
                <Bug className="h-4 w-4" /> Inject demo bug
              </Button>
              <Button disabled={!tf?.bugInjected} onClick={() => guard(async () => { await api('POST', '/api/taskflow/reset'); reloadTf(); }, 'TaskFlow restored to known-good code (demo reset, not a repair).')} title="Restores known-good code for repeating the demo. It does not count as a repair.">
                <RotateCcw className="h-4 w-4" /> Reset demo
              </Button>
            </div>
          </div>
        </Card>
      </div>

      <Card title="Your projects">
        {detail === undefined && !project ? <Empty>No projects yet. Create one above.</Empty> : null}
        <div className="grid gap-2 md:grid-cols-2">
          <ProjectList />
        </div>
      </Card>

      {project && detail && (
        <>
          <Card title={`Workspace: ${project.name}`} action={<Button variant="primary" onClick={() => void runKane()} disabled={!!live}><Play className="h-4 w-4" /> Run mandatory flows</Button>}>
            <p className="text-sm text-slate-400">{project.description || 'No description.'}</p>
            <div className="mt-2 grid gap-1 text-xs text-slate-500 md:grid-cols-2">
              <div>URL: <span className="font-mono text-slate-300">{project.appUrl}</span></div>
              <div>Directory: <span className="font-mono text-slate-300">{project.projectDir}</span></div>
              <div>Max repair attempts: {project.maxRepairAttempts}</div>
            </div>
            <div className="mt-5"><LoopViz {...stages} /></div>
            <div className="mt-5 space-y-2">
              {detail.flows.length === 0 && <Empty>No flows. <button className="text-sky-400 underline" onClick={() => go('flows')}>Open the flow builder</button>.</Empty>}
              {detail.flows.map((f) => {
                const last = execs.find((e) => e.flowId === f.id);
                return (
                  <div key={f.id} className="rounded-lg bg-navy-900/70 p-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="font-medium text-slate-200">{f.name} {f.mandatory && <span className="ml-1 text-[10px] uppercase text-slate-500">mandatory</span>}</div>
                      <div className="flex items-center gap-3">
                        {last && <StatusBadge status={last.status} />}
                        <Button onClick={() => void runKane([f.id])} disabled={!!live}><Play className="h-3.5 w-3.5" /> Run</Button>
                      </div>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">{f.objective}</p>
                  </div>
                );
              })}
            </div>
          </Card>

          {live && (
            <Card title="Execution in progress">
              <div className="mb-3 flex items-center gap-3"><StatusBadge status="RUNNING" /><span className="text-sm text-slate-300">{live.flowName}</span><span className="text-xs text-slate-500">{live.steps.length} steps so far</span></div>
              <ol className="space-y-1 font-mono text-xs">
                {live.steps.slice(-8).map((s) => <li key={s.index} className={s.status === 'failed' ? 'text-rose-300' : 'text-slate-400'}>{s.index}. [{s.status}] {s.remark}</li>)}
              </ol>
            </Card>
          )}

          <ShipGate gate={gate} executions={execs} />
          <Card title="Final report">
            {execs.length === 0 ? <Empty>No executions yet.</Empty> : (
              <div className="space-y-2 text-sm">
                {execs.slice(0, 5).map((e) => (
                  <div key={e.id} className="flex items-center justify-between rounded-lg bg-navy-900/70 px-3 py-2">
                    <span className="font-mono text-xs text-slate-400">{e.id} · attempt {e.attempt} · {fmtDur(e.durationSeconds)}</span>
                    <StatusBadge status={e.status} />
                  </div>
                ))}
                <button className="text-xs text-sky-400 hover:underline" onClick={() => go('executions')}>Open execution monitor</button>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );

  function ProjectList() {
    const { projects } = useApp();
    return <>{projects.map((p) => (
      <button key={p.id} onClick={() => setProjectId(p.id)}
        className={`rounded-lg border px-4 py-3 text-left transition ${p.id === projectId ? 'border-blue-500/60 bg-blue-500/10' : 'border-navy-600 bg-navy-900/60 hover:border-navy-600 hover:bg-navy-700'}`}>
        <div className="font-medium text-slate-100">{p.name}</div>
        <div className="font-mono text-xs text-slate-500">{p.appUrl}</div>
      </button>
    ))}</>;
  }
}
