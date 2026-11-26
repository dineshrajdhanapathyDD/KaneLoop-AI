import { Play, Plus, Wand2 } from 'lucide-react';
import { useState } from 'react';
import type { TestFlow } from '../../../shared/types';
import { api, useApi } from '../api';
import { useApp } from '../context';
import { Button, Card, Empty, inputCls } from '../ui';
import { SAMPLE_INSTRUCTION } from '../samples';

export function Flows() {
  const { project, projectId, notify, runKane } = useApp();
  const { data: detail, reload } = useApi<{ flows: TestFlow[] }>(projectId ? `/api/projects/${projectId}` : null, 5000);
  const [name, setName] = useState('');
  const [instruction, setInstruction] = useState('');
  const [mandatory, setMandatory] = useState(true);
  const objective = instruction.replace(/\s+/g, ' ').trim();

  const save = async () => {
    try {
      await api('POST', `/api/projects/${projectId}/flows`, { name, instruction, mandatory });
      setName(''); setInstruction(''); reload();
      notify('Flow saved.', 'ok');
    } catch (e) { notify((e as Error).message, 'error'); }
  };

  if (!project) return <Empty>Select or create a project first.</Empty>;
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-white">Test Flows</h1>
      <Card title="Flow builder" action={<Button onClick={() => { setName('Create task'); setInstruction(SAMPLE_INSTRUCTION); }}><Wand2 className="h-4 w-4" /> Load TaskFlow example</Button>}>
        <div className="space-y-3">
          <input className={inputCls} placeholder="Flow name" value={name} onChange={(e) => setName(e.target.value)} />
          <textarea className={inputCls} rows={5} placeholder="Describe the browser test in plain English: open the app, log in, create a task, verify it appears..." value={instruction} onChange={(e) => setInstruction(e.target.value)} />
          <label className="flex items-center gap-2 text-sm text-slate-400">
            <input type="checkbox" checked={mandatory} onChange={(e) => setMandatory(e.target.checked)} /> Mandatory for the ship gate
          </label>
          {objective && (
            <div className="rounded-lg border border-navy-600 bg-navy-900 p-3">
              <div className="mb-1 text-xs uppercase tracking-wide text-slate-500">Kane CLI command preview</div>
              <p className="mb-2 text-xs text-slate-500">Kane objectives are plain English, so your text is passed as written (whitespace normalised). The start page goes through <code>--url</code>. No extra syntax is added.</p>
              <pre className="whitespace-pre-wrap break-all font-mono text-xs text-emerald-300">kane-cli run {JSON.stringify(objective)} --url {project.appUrl} --agent --headless --timeout 300 --max-steps 50</pre>
            </div>
          )}
          <Button variant="primary" onClick={save} disabled={!name || instruction.trim().length < 5}><Plus className="h-4 w-4" /> Save flow</Button>
        </div>
      </Card>

      <Card title={`Flows in ${project.name}`}>
        {detail?.flows.length ? (
          <div className="space-y-3">
            {detail.flows.map((f) => (
              <div key={f.id} className="rounded-lg bg-navy-900/70 p-3">
                <div className="flex items-center justify-between">
                  <div className="font-medium text-slate-200">{f.name} <span className="ml-1 text-[10px] uppercase text-slate-500">{f.mandatory ? 'mandatory' : 'optional'}</span></div>
                  <Button onClick={() => void runKane([f.id])}><Play className="h-3.5 w-3.5" /> Run Kane</Button>
                </div>
                <p className="mt-1 text-sm text-slate-400">{f.instruction}</p>
                <div className="mt-1 font-mono text-[11px] text-slate-600">{f.id}</div>
              </div>
            ))}
          </div>
        ) : <Empty>No flows yet.</Empty>}
      </Card>
    </div>
  );
}
