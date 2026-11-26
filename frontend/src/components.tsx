import { motion } from 'framer-motion';
import { ArrowRight, Check, Circle, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { TestExecution, VerificationReport } from '../../shared/types';
import { type DemoStep, type OverallState, STAGES, type StageState } from './logic';
import { Card, StatusBadge } from './ui';

export function LoopViz({ states, note }: { states: StageState[]; note: string }) {
  const tone = { done: 'border-emerald-500/50 bg-emerald-500/10 text-emerald-300', active: 'border-sky-400/70 bg-sky-500/10 text-sky-200', todo: 'border-navy-600 bg-navy-900/60 text-slate-500', failed: 'border-rose-500/60 bg-rose-500/10 text-rose-300' };
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        {STAGES.map((name, i) => (
          <div key={name} className="flex items-center gap-2">
            <motion.div
              animate={states[i] === 'active' ? { scale: [1, 1.05, 1] } : { scale: 1 }}
              transition={{ repeat: states[i] === 'active' ? Infinity : 0, duration: 1.6 }}
              className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold tracking-wider ${tone[states[i]]}`}
            >
              {states[i] === 'done' && <Check className="h-3.5 w-3.5" />}
              {name}
            </motion.div>
            {i < STAGES.length - 1 && <ArrowRight className="h-3.5 w-3.5 text-navy-600" />}
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs text-slate-500">{note}</p>
    </div>
  );
}

const STATE_UI: Record<OverallState, { label: string; cls: string }> = {
  NOT_EXECUTED: { label: 'NOT EXECUTED', cls: 'bg-slate-500/15 text-slate-300' },
  RUNNING: { label: 'KANE RUNNING', cls: 'bg-sky-500/15 text-sky-300' },
  REAL_PASS: { label: 'REAL KANE PASS', cls: 'bg-emerald-500/15 text-emerald-300' },
  REAL_FAIL: { label: 'REAL KANE FAIL', cls: 'bg-rose-500/15 text-rose-300' },
  EXECUTION_ERROR: { label: 'EXECUTION ERROR', cls: 'bg-amber-500/15 text-amber-300' },
  AWAITING_REPAIR: { label: 'AWAITING REPAIR', cls: 'bg-orange-500/15 text-orange-300' },
  VERIFICATION_BLOCKED: { label: 'VERIFICATION BLOCKED', cls: 'bg-rose-500/15 text-rose-300' },
  READY_TO_SHIP: { label: 'READY TO SHIP', cls: 'bg-emerald-500/15 text-emerald-300' },
};

export function StateChip({ state }: { state: OverallState }) {
  const u = STATE_UI[state];
  return <span className={`rounded-md px-2.5 py-1 text-xs font-bold tracking-wide ${u.cls}`}>{u.label}</span>;
}

export function ShipGate({ gate, executions }: { gate?: VerificationReport; executions: TestExecution[] }) {
  if (!gate) return <Card title="Ship gate"><p className="text-sm text-slate-500">Loading...</p></Card>;
  const ready = gate.status === 'READY_TO_SHIP';
  return (
    <Card title="Ship gate" className={ready ? 'ring-1 ring-emerald-500/40' : 'ring-1 ring-rose-500/30'}>
      <div className="flex items-center gap-3">
        {ready ? <ShieldCheck className="h-9 w-9 text-emerald-400" /> : <ShieldAlert className="h-9 w-9 text-rose-400" />}
        <div>
          <div className={`text-2xl font-extrabold tracking-wide ${ready ? 'text-emerald-300' : 'text-rose-300'}`}>{ready ? 'READY TO SHIP' : 'BLOCKED'}</div>
          <div className="text-xs text-slate-500">Repair attempts {gate.repairAttempts}/{gate.maxRepairAttempts}{gate.attemptsExhausted ? ' (limit reached)' : ''}</div>
        </div>
      </div>
      {gate.reasons.length > 0 && (
        <ul className="mt-4 space-y-1.5 text-sm text-rose-200/90">
          {gate.reasons.map((r) => <li key={r} className="rounded-md bg-rose-500/10 px-3 py-1.5">{r}</li>)}
        </ul>
      )}
      <div className="mt-4 space-y-2">
        <div className="text-xs uppercase tracking-wide text-slate-500">Evidence (latest run per flow)</div>
        {gate.flows.map((f) => {
          const e = executions.find((x) => x.id === f.latestExecutionId);
          return (
            <div key={f.flowId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-navy-900/70 px-3 py-2 text-sm">
              <div>
                <span className="font-medium text-slate-200">{f.flowName}</span>
                {f.mandatory && <span className="ml-2 text-[10px] uppercase text-slate-500">mandatory</span>}
                {f.staleAfterRepair && <span className="ml-2 text-[10px] uppercase text-amber-400">stale after repair</span>}
              </div>
              <div className="flex items-center gap-3 text-xs text-slate-400">
                {e && <span className="font-mono">{e.id}</span>}
                {e?.testUrl && <a className="text-sky-400 hover:underline" href={e.testUrl} target="_blank" rel="noreferrer">Kane report</a>}
                {e?.evidenceFile && <a className="text-sky-400 hover:underline" href={`/api/executions/${e.id}/evidence/${e.evidenceFile}`}>.evidence pack</a>}
                <StatusBadge status={f.latestStatus} />
              </div>
            </div>
          );
        })}
        {gate.flows.length === 0 && <p className="text-sm text-slate-500">No flows yet.</p>}
      </div>
    </Card>
  );
}

export function DemoGuide({ steps, actions }: { steps: DemoStep[]; actions?: Record<string, React.ReactNode> }) {
  return (
    <ol className="space-y-2">
      {steps.map((s, i) => (
        <li key={s.id} className={`flex items-start gap-3 rounded-lg border px-3 py-2 ${s.state === 'active' ? 'border-sky-500/50 bg-sky-500/10' : 'border-navy-600/60 bg-navy-900/60'}`}>
          <span className="mt-0.5">{s.state === 'done' ? <Check className="h-4 w-4 text-emerald-400" /> : <Circle className={`h-4 w-4 ${s.state === 'active' ? 'text-sky-400' : 'text-navy-600'}`} />}</span>
          <div className="min-w-0 flex-1">
            <div className={`text-sm font-medium ${s.state === 'todo' ? 'text-slate-500' : 'text-slate-200'}`}>{i + 1}. {s.title}</div>
            <div className="break-words text-xs text-slate-500">{s.detail}</div>
          </div>
          {s.state === 'active' && actions?.[s.id]}
        </li>
      ))}
    </ol>
  );
}
