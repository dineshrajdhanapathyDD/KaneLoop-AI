import { ExternalLink, FileArchive } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { TestExecution } from '../../../shared/types';
import { useApi } from '../api';
import { useApp } from '../context';
import { Card, Empty, StatusBadge, fmtDur, fmtTime } from '../ui';

export function Executions() {
  const { projectId } = useApp();
  const { data: list = [] } = useApi<TestExecution[]>(projectId ? `/api/executions?projectId=${projectId}` : '/api/executions', 2500);
  const [sel, setSel] = useState<string | undefined>();
  useEffect(() => { if (!sel && list[0]) setSel(list[0].id); }, [list, sel]);
  const running = list.find((e) => e.id === sel)?.status === 'RUNNING';
  const { data: e } = useApi<TestExecution>(sel ? `/api/executions/${sel}` : null, running ? 1500 : 0);
  const [tab, setTab] = useState<'stdout' | 'stderr'>('stdout');

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-white">Kane Execution Monitor</h1>
      <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
        <Card title="History">
          {list.length === 0 ? <Empty>No executions yet.</Empty> : (
            <div className="max-h-[70vh] space-y-2 overflow-auto">
              {list.map((x) => (
                <button key={x.id} onClick={() => setSel(x.id)} className={`w-full rounded-lg border px-3 py-2 text-left ${x.id === sel ? 'border-blue-500/60 bg-blue-500/10' : 'border-navy-600 bg-navy-900/60 hover:bg-navy-700'}`}>
                  <div className="flex items-center justify-between"><span className="truncate text-sm text-slate-200">{x.flowName}</span><StatusBadge status={x.status} /></div>
                  <div className="mt-1 text-xs text-slate-500">{fmtTime(x.startedAt)} · attempt {x.attempt}</div>
                </button>
              ))}
            </div>
          )}
        </Card>

        {e ? (
          <div className="min-w-0 space-y-6">
            <Card title="Execution">
              <div className="grid gap-x-6 gap-y-2 text-sm md:grid-cols-2">
                <Row k="Execution ID" v={<span className="font-mono">{e.id}</span>} />
                <Row k="Status" v={<StatusBadge status={e.status} />} />
                <Row k="Started" v={fmtTime(e.startedAt)} />
                <Row k="Ended" v={fmtTime(e.endedAt)} />
                <Row k="Duration" v={fmtDur(e.durationSeconds)} />
                <Row k="Exit code" v={e.exitCode ?? '-'} />
                <Row k="Trigger" v={e.trigger} />
                <Row k="Attempt" v={e.attempt} />
                <Row k="AWS mirror" v={e.mirror ? (e.mirror.status === 'SYNCED' ? <span className="text-emerald-300" title={e.mirror.prefix}>synced to S3/DynamoDB</span> : <span className="text-amber-300" title={e.mirror.error}>failed (verdict unaffected)</span>) : <span className="text-slate-500">off</span>} />
              </div>
              <div className="mt-4 text-xs uppercase tracking-wide text-slate-500">Test scenario</div>
              <p className="text-sm text-slate-300">{e.objective}</p>
              {e.failureReason && (
                <div className="mt-4 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">
                  <div className="text-xs font-semibold uppercase text-rose-300">Failure reason</div>{e.failureReason}
                </div>
              )}
              {e.summary && <p className="mt-3 whitespace-pre-line text-sm text-slate-400">{e.summary}</p>}
              <div className="mt-3 flex flex-wrap gap-4 text-sm">
                {e.testUrl && <a className="inline-flex items-center gap-1 text-sky-400 hover:underline" href={e.testUrl} target="_blank" rel="noreferrer"><ExternalLink className="h-3.5 w-3.5" />Kane Test Manager report</a>}
                {e.evidenceFile && <a className="inline-flex items-center gap-1 text-sky-400 hover:underline" href={`/api/executions/${e.id}/evidence/${e.evidenceFile}`}><FileArchive className="h-3.5 w-3.5" />Download .evidence pack</a>}
              </div>
              <div className="mt-3 break-all font-mono text-[11px] text-slate-600">{e.command}</div>
            </Card>

            <Card title={`Steps (${e.steps.length})`}>
              {e.steps.length === 0 ? <Empty>No steps reported.</Empty> : (
                <ol className="space-y-1.5 text-sm">
                  {e.steps.map((s) => (
                    <li key={s.index} className="flex gap-3">
                      <span className="w-7 shrink-0 text-right font-mono text-xs text-slate-600">{s.index}</span>
                      <span className={`w-14 shrink-0 text-xs font-semibold uppercase ${s.status === 'failed' ? 'text-rose-400' : s.status === 'done' ? 'text-emerald-400' : 'text-sky-400'}`}>{s.status}</span>
                      <span className="text-slate-300">{s.remark}</span>
                    </li>
                  ))}
                </ol>
              )}
            </Card>

            <Card title={`Screenshots (${e.screenshots.length})`}>
              {e.screenshots.length === 0 ? <Empty>No screenshots captured for this execution.</Empty> : (
                <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                  {e.screenshots.map((f) => (
                    <a key={f} href={`/api/executions/${e.id}/evidence/${f}`} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border border-navy-600 bg-navy-900">
                      <img loading="lazy" src={`/api/executions/${e.id}/evidence/${f}`} alt={f} className="h-32 w-full object-cover object-top" />
                      <div className="truncate px-2 py-1 text-[10px] text-slate-500">{f}</div>
                    </a>
                  ))}
                </div>
              )}
            </Card>

            <Card title="Raw logs" action={
              <div className="flex gap-1 text-xs">
                {(['stdout', 'stderr'] as const).map((t) => <button key={t} onClick={() => setTab(t)} className={`rounded px-2 py-1 ${tab === t ? 'bg-blue-500/20 text-blue-300' : 'text-slate-500'}`}>{t}</button>)}
              </div>}>
              <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-navy-950 p-3 font-mono text-[11px] text-slate-400">{(tab === 'stdout' ? e.rawStdout : e.rawStderr) || '(empty)'}</pre>
            </Card>
          </div>
        ) : <Empty>Select an execution.</Empty>}
      </div>
    </div>
  );
}

const Row = ({ k, v }: { k: string; v: React.ReactNode }) => (
  <div className="flex items-center justify-between gap-3 border-b border-navy-700/60 py-1"><span className="text-slate-500">{k}</span><span className="text-slate-200">{v}</span></div>
);
