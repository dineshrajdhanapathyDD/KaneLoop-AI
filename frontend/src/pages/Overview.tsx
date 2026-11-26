import { Bug, Play, Plug } from 'lucide-react';
import type { KaneStatus, RepairAttempt, TestExecution, TestFlow, VerificationReport } from '../../../shared/types';
import { api, useApi } from '../api';
import { DemoGuide, LoopViz, ShipGate, StateChip } from '../components';
import { useApp } from '../context';
import { demoSteps, loopStages, overallState } from '../logic';
import { Button, Card, Empty, Stat, StatusBadge, fmtDur, fmtTime } from '../ui';

interface OverviewData {
  projects: number; executions: number; passed: number; failed: number; errors: number;
  successRate: number | null; repairAttempts: number;
  verification: { projectId: string; name: string; status: string }[];
  latest: TestExecution[];
}
interface TaskflowInfo { running: boolean; bugInjected: boolean }

export function Overview() {
  const { projectId, go, runKane, notify } = useApp();
  const { data } = useApi<OverviewData>('/api/overview', 3000);
  const { data: kane } = useApi<KaneStatus>('/api/kane/status', 15000);
  const { data: tf, reload: reloadTf } = useApi<TaskflowInfo>('/api/taskflow', 3000);
  const { data: gate } = useApi<VerificationReport>(projectId ? `/api/projects/${projectId}/verification` : null, 3000);
  const { data: execs = [] } = useApi<TestExecution[]>(projectId ? `/api/executions?projectId=${projectId}` : null, 3000);
  const { data: repairs = [] } = useApi<RepairAttempt[]>(projectId ? `/api/repairs?projectId=${projectId}` : null, 3000);
  const { data: detail } = useApi<{ flows: TestFlow[] }>(projectId ? `/api/projects/${projectId}` : null, 8000);
  const stages = loopStages(execs, repairs, gate);
  const state = overallState(execs, repairs, gate);
  const createFlow = detail?.flows.find((f) => /creation|create/i.test(f.name));
  const steps = demoSteps({ bugInjected: Boolean(tf?.bugInjected), execs, repairs, gate, createFlowId: createFlow?.id });
  const running = execs.some((e) => e.status === 'RUNNING');

  const post = async (path: string, ok: string) => {
    try { await api('POST', path); reloadTf(); notify(ok, 'ok'); } catch (e) { notify((e as Error).message, 'error'); }
  };
  const timeline = [
    ...execs.map((e) => ({ t: e.startedAt, text: `Kane run ${e.id} (${e.flowName})`, status: e.status })),
    ...repairs.map((r) => ({ t: r.createdAt, text: `Repair attempt ${r.attemptNumber}: ${r.status}${r.appliedBy ? ` (reported by ${r.appliedBy})` : ''}`, status: r.status })),
  ].sort((a, b) => Date.parse(b.t) - Date.parse(a.t)).slice(0, 8);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Overview</h1>
          <p className="text-sm text-slate-500">AI can write the code. Kane proves it works. KaneLoop makes the two work together.</p>
        </div>
        <StateChip state={state} />
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Projects" value={data?.projects ?? '-'} />
        <Stat label="Kane executions" value={data?.executions ?? '-'} hint={data ? `${data.errors} error / not run` : undefined} />
        <Stat label="Passed" value={data?.passed ?? '-'} tone="text-emerald-300" />
        <Stat label="Failed" value={data?.failed ?? '-'} tone="text-rose-300" />
        <Stat label="Success rate" value={data?.successRate == null ? '-' : `${data.successRate}%`} hint="PASS / (PASS + FAIL)" />
        <Stat label="Agent repair attempts" value={data?.repairAttempts ?? '-'} />
        <Card title="Kane CLI connection">
          <div className="flex items-center gap-2 text-sm">
            <Plug className={`h-4 w-4 ${kane?.installed && kane.authenticated ? 'text-emerald-400' : 'text-rose-400'}`} />
            {kane ? (kane.installed ? <span>v{kane.version} · {kane.authenticated ? 'signed in' : 'not signed in'}</span> : <span className="text-rose-300">not installed</span>) : 'Checking...'}
          </div>
          {kane && !(kane.installed && kane.authenticated) && <p className="mt-2 text-xs text-amber-300">{kane.message}</p>}
        </Card>
        <Card title="Verification status">
          {data?.verification.length ? data.verification.map((v) => (
            <div key={v.projectId} className="flex items-center justify-between text-sm">
              <span className="truncate text-slate-300">{v.name}</span>
              <span className={`rounded-md px-2 py-0.5 text-xs font-bold ${v.status === 'READY_TO_SHIP' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'}`}>{v.status === 'READY_TO_SHIP' ? 'READY TO SHIP' : 'BLOCKED'}</span>
            </div>
          )) : <p className="text-sm text-slate-500">No projects yet.</p>}
        </Card>
      </div>

      <Card title="Build, test, fix, ship"><LoopViz {...stages} /></Card>

      <Card title="Guided demo (follows real records; nothing is simulated)">
        {projectId ? (
          <DemoGuide steps={steps} actions={{
            baseline: <Button variant="primary" disabled={running || !createFlow} onClick={() => void runKane(createFlow ? [createFlow.id] : undefined)}><Play className="h-3.5 w-3.5" /> Run</Button>,
            bug: <Button variant="danger" onClick={() => void post('/api/taskflow/inject-bug', 'Bug injected into TaskFlow task creation.')}><Bug className="h-3.5 w-3.5" /> Inject bug</Button>,
            fail: <Button variant="primary" disabled={running || !createFlow} onClick={() => void runKane(createFlow ? [createFlow.id] : undefined)}><Play className="h-3.5 w-3.5" /> Run</Button>,
            analyze: <Button onClick={() => go('analyzer')}>Open analyzer</Button>,
            fix: <Button onClick={() => go('repairs')}>Repair history</Button>,
            retest: <Button variant="primary" disabled={running || !createFlow} onClick={() => void runKane(createFlow ? [createFlow.id] : undefined)}><Play className="h-3.5 w-3.5" /> Retest</Button>,
            ship: <Button variant="primary" disabled={running} onClick={() => void runKane()}><Play className="h-3.5 w-3.5" /> Run all mandatory</Button>,
          }} />
        ) : <Empty>Create the TaskFlow demo project on the Projects page to start.</Empty>}
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <ShipGate gate={gate} executions={execs} />
        <div className="space-y-6">
          <Card title="Latest executions" action={<button className="text-xs text-sky-400 hover:underline" onClick={() => go('executions')}>View all</button>}>
            {data?.latest.length ? (
              <div className="space-y-2">
                {data.latest.map((e) => (
                  <div key={e.id} className="flex items-center justify-between rounded-lg bg-navy-900/70 px-3 py-2 text-sm">
                    <div className="min-w-0">
                      <div className="truncate text-slate-200">{e.flowName} <span className="text-xs text-slate-500">attempt {e.attempt}</span></div>
                      <div className="text-xs text-slate-500">{fmtTime(e.startedAt)} · {fmtDur(e.durationSeconds)}</div>
                    </div>
                    <StatusBadge status={e.status} />
                  </div>
                ))}
              </div>
            ) : <Empty>No Kane executions yet. Press Run Kane Test.</Empty>}
          </Card>
          <Card title="Build and verification timeline">
            {timeline.length === 0 ? <Empty>Nothing yet.</Empty> : (
              <ul className="space-y-1.5 text-xs">
                {timeline.map((x, i) => <li key={i} className="flex justify-between gap-3 text-slate-400"><span className="truncate">{x.text}</span><span className="shrink-0 text-slate-600">{new Date(x.t).toLocaleTimeString()}</span></li>)}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
