import { motion } from 'framer-motion';
import { CheckCircle2, CircleDashed, Loader2, MinusCircle, OctagonAlert, XCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ExecutionStatus } from '../../shared/types';

const STATUS_STYLE: Record<string, string> = {
  PASS: 'bg-emerald-500/10 text-emerald-300 ring-emerald-500/30',
  FAIL: 'bg-rose-500/10 text-rose-300 ring-rose-500/30',
  ERROR: 'bg-amber-500/10 text-amber-300 ring-amber-500/30',
  NOT_RUN: 'bg-slate-500/10 text-slate-300 ring-slate-500/30',
  RUNNING: 'bg-sky-500/10 text-sky-300 ring-sky-500/30',
  NEVER_RUN: 'bg-slate-500/10 text-slate-400 ring-slate-500/30',
};

export function StatusIcon({ status, className = 'h-4 w-4' }: { status: string; className?: string }) {
  if (status === 'PASS') return <CheckCircle2 className={`${className} text-emerald-400`} />;
  if (status === 'FAIL') return <XCircle className={`${className} text-rose-400`} />;
  if (status === 'ERROR') return <OctagonAlert className={`${className} text-amber-400`} />;
  if (status === 'RUNNING') return <Loader2 className={`${className} animate-spin text-sky-400`} />;
  if (status === 'NOT_RUN') return <MinusCircle className={`${className} text-slate-400`} />;
  return <CircleDashed className={`${className} text-slate-500`} />;
}

export function StatusBadge({ status }: { status: ExecutionStatus | 'NEVER_RUN' | string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${STATUS_STYLE[status] ?? STATUS_STYLE.NOT_RUN}`}>
      <StatusIcon status={status} className="h-3 w-3" />
      {status.replace('_', ' ')}
    </span>
  );
}

export function Card({ title, action, children, className = '' }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className={`rounded-xl border border-navy-600/60 bg-navy-800/70 p-5 shadow-lg shadow-black/20 backdrop-blur ${className}`}
    >
      {(title || action) && (
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-400">{title}</h2>
          {action}
        </div>
      )}
      {children}
    </motion.section>
  );
}

export function Stat({ label, value, hint, tone = 'text-white' }: { label: string; value: ReactNode; hint?: string; tone?: string }) {
  return (
    <Card>
      <div className="text-xs uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`mt-1 text-3xl font-bold ${tone}`}>{value}</div>
      {hint && <div className="mt-1 text-xs text-slate-500">{hint}</div>}
    </Card>
  );
}

type BtnProps = { children: ReactNode; onClick?: () => void; disabled?: boolean; variant?: 'primary' | 'ghost' | 'danger'; type?: 'button' | 'submit'; title?: string };
export function Button({ children, onClick, disabled, variant = 'ghost', type = 'button', title }: BtnProps) {
  const v = {
    primary: 'bg-gradient-to-r from-blue-500 to-indigo-500 text-white shadow-lg shadow-blue-500/20 hover:brightness-110',
    ghost: 'bg-navy-700 text-slate-200 hover:bg-navy-600',
    danger: 'bg-rose-500/15 text-rose-300 hover:bg-rose-500/25',
  }[variant];
  return (
    <button type={type} title={title} onClick={onClick} disabled={disabled}
      className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${v}`}>
      {children}
    </button>
  );
}

export const inputCls = 'w-full rounded-lg border border-navy-600 bg-navy-900 px-3 py-2 text-sm text-slate-100 placeholder-slate-600 outline-none focus:border-blue-500';

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-lg border border-dashed border-navy-600 p-6 text-center text-sm text-slate-500">{children}</div>;
}

export const fmtTime = (iso?: string) => (iso ? new Date(iso).toLocaleString() : '-');
export const fmtDur = (s?: number) => (s === undefined ? '-' : s >= 60 ? `${Math.floor(s / 60)}m ${Math.round(s % 60)}s` : `${Math.round(s)}s`);
