import { Check, Copy, Sparkles } from 'lucide-react';
import { useState } from 'react';
import type { FailureAnalysis, RepairAttempt, TestExecution } from '../../../shared/types';
import { api, useApi } from '../api';
import { useApp } from '../context';
import { Button, Card, Empty, StatusBadge, fmtTime } from '../ui';

export function Analyzer() {
  const { projectId, notify, go } = useApp();
  const { data: execs = [] } = useApi<TestExecution[]>(projectId ? `/api/executions?projectId=${projectId}` : null, 3000);
  const { data: analyses = [], reload: reloadA } = useApi<FailureAnalysis[]>('/api/analyses', 3000);
  const { data: repairs = [], reload: reloadR } = useApi<RepairAttempt[]>(projectId ? `/api/repairs?projectId=${projectId}` : null, 3000);
  const [sel, setSel] = useState<string | undefined>();
  const [copied, setCopied] = useState(false);
  const bad = execs.filter((e) => e.status !== 'PASS' && e.status !== 'RUNNING');
  const cur = bad.find((e) => e.id === sel) ?? bad[0];
  const analysis = cur && analyses.find((a) => a.executionId === cur.id);
  const repair = cur && repairs.find((r) => r.failedExecutionId === cur.id);

  const run = async (path: string, ok: string) => {
    try { await api('POST', path); reloadA(); reloadR(); notify(ok, 'ok'); } catch (e) { notify((e as Error).message, 'error'); }
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-white">AI Failure Analyzer</h1>
      <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
        <Card title="Failed executions">
          {bad.length === 0 ? <Empty>No failures. Nothing to analyse.</Empty> : (
            <div className="space-y-2">
              {bad.map((x) => (
                <button key={x.id} onClick={() => setSel(x.id)} className={`w-full rounded-lg border px-3 py-2 text-left ${x.id === cur?.id ? 'border-blue-500/60 bg-blue-500/10' : 'border-navy-600 bg-navy-900/60 hover:bg-navy-700'}`}>
                  <div className="flex items-center justify-between"><span className="truncate text-sm">{x.flowName}</span><StatusBadge status={x.status} /></div>
                  <div className="text-xs text-slate-500">{fmtTime(x.startedAt)}</div>
                </button>
              ))}
            </div>
          )}
        </Card>

        {cur ? (
          <div className="space-y-6">
            <Card title="Analysis" action={
              <Button variant="primary" onClick={() => run(`/api/executions/${cur.id}/analyze${analysis ? '?force=true' : ''}`, 'Analysis complete.')}>
                <Sparkles className="h-4 w-4" /> {analysis ? 'Re-analyse' : 'Analyse failure'}
              </Button>}>
              <div className="mb-3 text-xs uppercase tracking-wide text-slate-500">Original scenario (preserved)</div>
              <p className="mb-4 text-sm text-slate-300">{cur.objective}</p>
              {analysis ? (
                <div className="space-y-3 text-sm">
                  <Field k="Failed user journey" v={analysis.failedJourney} />
                  <Field k="Expected behavior" v={analysis.expectedBehavior} />
                  <Field k="Observed behavior" v={analysis.observedBehavior} />
                  <Field k="Failed action" v={analysis.failedAction} />
                  <Field k="Error information" v={<span className="whitespace-pre-line">{analysis.errorInfo}</span>} />
                  <Field k="Category" v={<span className="rounded bg-amber-500/15 px-2 py-0.5 text-xs font-bold text-amber-300">{analysis.category}</span>} />
                  <Field k="Likely affected component (hint)" v={analysis.affectedComponent} />
                  <Field k="Probable root cause" v={analysis.rootCause} />
                  <Field k="Confidence" v={`${analysis.confidence} (provider: ${analysis.provider})`} />
                </div>
              ) : <Empty>Not analysed yet. The analyser reads only what Kane recorded for this execution.</Empty>}
            </Card>

            <Card title="Repair instruction for Kiro" action={
              <div className="flex gap-2">
                {repair && <Button onClick={async () => { await navigator.clipboard.writeText(repair.instruction); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} Copy</Button>}
                {!repair && <Button variant="primary" onClick={() => run(`/api/executions/${cur.id}/repair-instructions`, 'Repair instruction created.')}>Generate instruction</Button>}
              </div>}>
              {repair ? (
                <>
                  <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-lg bg-navy-950 p-3 font-mono text-xs text-slate-300">{repair.instruction}</pre>
                  <p className="mt-3 text-xs text-slate-500">Status: <b>{repair.status}</b>. Kiro receives this through the <code>kaneloop</code> MCP server (<code>kaneloop_repair_report</code>). Track it on <button className="text-sky-400 underline" onClick={() => go('repairs')}>Repair History</button>.</p>
                </>
              ) : <Empty>No instruction yet.</Empty>}
            </Card>
          </div>
        ) : <Empty>Select a failed execution.</Empty>}
      </div>
    </div>
  );
}

const Field = ({ k, v }: { k: string; v: React.ReactNode }) => (
  <div><div className="text-xs uppercase tracking-wide text-slate-500">{k}</div><div className="text-slate-200">{v}</div></div>
);
