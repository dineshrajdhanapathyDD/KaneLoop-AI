import { useState } from 'react';
import type { RepairAttempt, TestExecution, TestFlow, VerificationReport } from '../../../shared/types';
import { api, useApi } from '../api';
import { LoopViz, ShipGate } from '../components';
import { loopStages } from '../logic';
import { useApp } from '../context';
import { Button, Card, Empty, StatusBadge, fmtTime, inputCls } from '../ui';

const REPAIR_TONE: Record<string, string> = {
  PENDING: 'text-amber-300', APPLIED: 'text-sky-300', RETESTED_PASS: 'text-emerald-300', RETESTED_FAIL: 'text-rose-300', ABANDONED: 'text-slate-500',
};

export function Repairs() {
  const { projectId, notify, runKane } = useApp();
  const { data: execs = [] } = useApi<TestExecution[]>(projectId ? `/api/executions?projectId=${projectId}` : null, 3000);
  const { data: repairs = [], reload } = useApi<RepairAttempt[]>(projectId ? `/api/repairs?projectId=${projectId}` : null, 3000);
  const { data: gate } = useApi<VerificationReport>(projectId ? `/api/projects/${projectId}/verification` : null, 3000);
  const { data: detail } = useApi<{ flows: TestFlow[] }>(projectId ? `/api/projects/${projectId}` : null, 8000);
  const [note, setNote] = useState('');
  const stages = loopStages(execs, repairs, gate);
  const timeline = [
    ...execs.map((e) => ({ t: e.startedAt, kind: 'exec' as const, e })),
    ...repairs.map((r) => ({ t: r.createdAt, kind: 'repair' as const, r })),
  ].sort((a, b) => Date.parse(a.t) - Date.parse(b.t));

  const act = async (path: string, body?: unknown) => {
    try { await api('POST', path, body); reload(); } catch (e) { notify((e as Error).message, 'error'); }
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-white">Repair History</h1>
      <Card title="Repair loop"><LoopViz {...stages} /></Card>

      <Card title="Pending repairs">
        {repairs.filter((r) => r.status === 'PENDING').length === 0 ? <Empty>No pending repair instructions.</Empty> : repairs.filter((r) => r.status === 'PENDING').map((r) => (
          <div key={r.id} className="rounded-lg bg-navy-900/70 p-3 text-sm">
            <div className="text-slate-300">Attempt {r.attemptNumber}: waiting for the code change.</div>
            <p className="mt-1 text-xs text-slate-500">Kiro marks this done through <code>kaneloop_report_repair_applied</code>. If you edited the code yourself, confirm it here. KaneLoop does not edit code and cannot verify the edit; only a fresh Kane run counts.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <input className={`${inputCls} max-w-md`} placeholder="What did you change? (file, one line)" value={note} onChange={(e) => setNote(e.target.value)} />
              <Button onClick={() => { void act(`/api/repairs/${r.id}/applied`, { note, by: 'user' }); setNote(''); }}>I applied the fix myself</Button>
              <Button variant="danger" onClick={() => void act(`/api/repairs/${r.id}/abandon`)}>Abandon</Button>
            </div>
          </div>
        ))}
        {repairs.some((r) => r.status === 'APPLIED') && (
          <div className="mt-3 flex items-center justify-between rounded-lg border border-sky-500/30 bg-sky-500/10 p-3 text-sm text-sky-200">
            Fix reported. The gate stays BLOCKED until Kane runs again.
            <Button variant="primary" onClick={() => void runKane(detail?.flows.filter((f) => repairs.some((r) => r.flowId === f.id && r.status === 'APPLIED')).map((f) => f.id))}>Retest with Kane</Button>
          </div>
        )}
      </Card>

      {repairs.filter((r) => r.retestExecutionId).map((r) => {
        const before = execs.find((e) => e.id === r.failedExecutionId);
        const after = execs.find((e) => e.id === r.retestExecutionId);
        if (!before || !after) return null;
        return (
          <Card key={r.id} title={`Before and after: repair attempt ${r.attemptNumber}`}>
            <div className="grid gap-4 md:grid-cols-2">
              {[['Initial failure', before], ['Fresh retest', after]].map(([label, e]) => (
                <div key={(e as TestExecution).id} className="rounded-lg bg-navy-900/70 p-3 text-sm">
                  <div className="mb-2 flex items-center justify-between"><span className="text-xs uppercase tracking-wide text-slate-500">{label as string}</span><StatusBadge status={(e as TestExecution).status} /></div>
                  <div className="font-mono text-xs text-slate-400">{(e as TestExecution).id} · {fmtTime((e as TestExecution).startedAt)}</div>
                  <p className="mt-2 whitespace-pre-line text-slate-300">{(e as TestExecution).failureReason ?? (e as TestExecution).summary}</p>
                </div>
              ))}
            </div>
            <p className="mt-3 text-xs text-slate-500">Same scenario text in both runs: {before.objective === after.objective ? 'yes, identical' : 'NO, the objective differs'}. Fix reported by {r.appliedBy === 'kiro-mcp' ? 'Kiro (MCP)' : 'the user'}{r.appliedNote ? `: ${r.appliedNote}` : ''}.</p>
          </Card>
        );
      })}

      <Card title="Attempt timeline">
        {timeline.length === 0 ? <Empty>No attempts yet.</Empty> : (
          <ol className="space-y-2">
            {timeline.map((x) => x.kind === 'exec' ? (
              <li key={x.e.id} className="flex items-center justify-between rounded-lg bg-navy-900/70 px-3 py-2 text-sm">
                <span><span className="text-slate-500">{fmtTime(x.t)}</span> · Kane run <span className="font-mono text-xs">{x.e.id}</span> · attempt {x.e.attempt} · {x.e.trigger}</span>
                <StatusBadge status={x.e.status} />
              </li>
            ) : (
              <li key={x.r.id} className="rounded-lg border border-navy-600 bg-navy-800 px-3 py-2 text-sm">
                <span className="text-slate-500">{fmtTime(x.t)}</span> · Repair attempt {x.r.attemptNumber} <span className={`font-semibold ${REPAIR_TONE[x.r.status]}`}>{x.r.status}</span>
                {x.r.appliedBy && <span className="text-slate-500"> · reported by {x.r.appliedBy === 'kiro-mcp' ? 'Kiro (MCP)' : 'user'}{x.r.appliedNote ? `: ${x.r.appliedNote}` : ''}</span>}
                {x.r.retestExecutionId && <span className="text-slate-500"> · retest <span className="font-mono text-xs">{x.r.retestExecutionId}</span></span>}
              </li>
            ))}
          </ol>
        )}
      </Card>

      <ShipGate gate={gate} executions={execs} />
    </div>
  );
}
