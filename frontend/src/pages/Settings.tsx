import type { KaneStatus } from '../../../shared/types';
import { api, useApi } from '../api';
import { useApp } from '../context';
import { Button, Card } from '../ui';

interface MirrorStatus { enabled: boolean; bucket: string | null; table: string | null; region: string }
interface HistoryItem { recordKey: string; kind: string; id: string; status: string; flowName?: string; startedAt?: string; createdAt?: string; s3Prefix?: string }

interface AuditRow { seq: number; ts: string; actor: string; action: string; detail: string }

export function Settings() {
  const { data: kane } = useApi<KaneStatus>('/api/kane/status', 10000);
  const { data: audit = [] } = useApi<AuditRow[]>('/api/audit', 5000);
  const { projectId, notify } = useApp();
  const { data: mirror } = useApi<MirrorStatus>('/api/mirror/status', 10000);
  const { data: hist, reload: reloadHist } = useApi<{ configured: boolean; items: HistoryItem[] }>(mirror?.enabled && mirror.table && projectId ? `/api/mirror/history?projectId=${projectId}&limit=8` : null, 10000);
  const backfill = async () => {
    try { const r = await api<{ total: number; synced: number; failed: number }>('POST', '/api/mirror/backfill'); notify(`Mirror backfill: ${r.synced} synced, ${r.failed} failed of ${r.total}`, r.failed ? 'error' : 'ok'); reloadHist(); } catch (e) { notify((e as Error).message, 'error'); }
  };
  const Dot = ({ ok }: { ok?: boolean }) => <span className={`mr-2 inline-block h-2 w-2 rounded-full ${ok ? 'bg-emerald-400' : 'bg-rose-400'}`} />;
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-white">Settings</h1>
      <Card title="Kane CLI">
        {kane ? (
          <div className="space-y-1.5 text-sm">
            <div><Dot ok={kane.installed} />Installed: {kane.installed ? `yes, v${kane.version}` : 'no. Run npm install -g @testmuai/kane-cli'}</div>
            <div><Dot ok={kane.authenticated} />Signed in: {kane.authenticated ? kane.authMethod : 'no. Run kane-cli login'}</div>
            <div className="break-all font-mono text-xs text-slate-500">{kane.entry}</div>
            <p className="text-xs text-slate-500">{kane.message}</p>
          </div>
        ) : <p className="text-sm text-slate-500">Checking...</p>}
      </Card>
      <Card title="AWS mirror (optional)" action={mirror?.enabled ? <Button onClick={backfill}>Backfill history</Button> : undefined}>
        {mirror?.enabled ? (
          <div className="space-y-2 text-sm">
            <div className="text-slate-300">Region {mirror.region}. SQLite stays the source of truth; AWS never changes a verdict.</div>
            <div>S3 evidence: <span className="font-mono text-xs text-slate-400">{mirror.bucket ?? 'off'}</span></div>
            <div>DynamoDB history: <span className="font-mono text-xs text-slate-400">{mirror.table ?? 'off'}</span></div>
            {hist?.items.length ? (
              <div className="mt-2 space-y-1 font-mono text-xs">
                <div className="text-slate-500">Read back from DynamoDB (newest first):</div>
                {hist.items.map((h) => <div key={h.recordKey} className="text-slate-400">{h.kind} {h.id} {h.status} {h.flowName ?? ''}</div>)}
              </div>
            ) : null}
          </div>
        ) : <p className="text-sm text-slate-500">Off. Everything stays local. To enable it, deploy <code>infra/</code> and set <code>EVIDENCE_S3_BUCKET</code> and <code>HISTORY_TABLE</code> (see docs/AWS.md).</p>}
      </Card>
      <Card title="Configuration">
        <p className="text-sm text-slate-400">Configuration comes from environment variables (see <code>.env.example</code>): allowed test hosts, approved project roots, repair attempt limit, timeouts, analysis provider (<code>heuristic</code> or <code>bedrock</code>). Credentials are never shown here or stored in logs.</p>
      </Card>
      <Card title="Audit history">
        <div className="max-h-96 overflow-auto font-mono text-xs">
          {audit.map((a) => (
            <div key={a.seq} className="border-b border-navy-700/60 py-1 text-slate-400">
              <span className="text-slate-600">{new Date(a.ts).toLocaleTimeString()}</span> <span className="text-sky-300">{a.actor}</span> {a.action} <span className="text-slate-600">{a.detail}</span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
