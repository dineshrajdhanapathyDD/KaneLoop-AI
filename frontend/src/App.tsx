import { AnimatePresence, motion } from 'framer-motion';
import { Activity, Bot, Cog, FlaskConical, FolderKanban, History, LayoutDashboard, Play, Repeat } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { Project, TestExecution } from '../../shared/types';
import { api, useApi } from './api';
import { Ctx } from './context';
import { Analyzer } from './pages/Analyzer';
import { Executions } from './pages/Executions';
import { Flows } from './pages/Flows';
import { Overview } from './pages/Overview';
import { Projects } from './pages/Projects';
import { Repairs } from './pages/Repairs';
import { Settings } from './pages/Settings';
import { Button } from './ui';

const NAV = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'projects', label: 'Projects', icon: FolderKanban },
  { id: 'flows', label: 'Test Flows', icon: FlaskConical },
  { id: 'executions', label: 'Executions', icon: Activity },
  { id: 'analyzer', label: 'AI Analyzer', icon: Bot },
  { id: 'repairs', label: 'Repair History', icon: History },
  { id: 'settings', label: 'Settings', icon: Cog },
] as const;

export default function App() {
  const [page, setPage] = useState<string>(() => location.hash.slice(1) || 'overview');
  const [projectId, setProjectIdState] = useState<string | undefined>(() => localStorage.getItem('kaneloop.project') ?? undefined);
  const [toast, setToast] = useState<{ msg: string; kind: string } | undefined>();
  const { data: projectsData, reload: reloadProjects } = useApi<Project[]>('/api/projects', 5000);
  const projects = projectsData ?? [];
  const { data: running } = useApi<TestExecution[]>('/api/executions', 2500);

  useEffect(() => {
    const h = () => setPage(location.hash.slice(1) || 'overview');
    window.addEventListener('hashchange', h);
    return () => window.removeEventListener('hashchange', h);
  }, []);
  // The saved project can be stale (data cleared, DB replaced). Never keep polling a project that does not exist.
  useEffect(() => {
    if (!projectsData) return; // not loaded yet
    const saved = projectId && projectsData.some((p) => p.id === projectId) ? projectId : undefined;
    if (saved) return;
    const next = projectsData[0]?.id;
    setProjectIdState(next);
    if (next) localStorage.setItem('kaneloop.project', next);
    else localStorage.removeItem('kaneloop.project');
  }, [projectsData, projectId]);

  const go = useCallback((p: string) => { location.hash = p; }, []);
  const setProjectId = (id: string) => { setProjectIdState(id); localStorage.setItem('kaneloop.project', id); };
  const notify = useCallback((msg: string, kind: 'info' | 'error' | 'ok' = 'info') => {
    setToast({ msg, kind });
    setTimeout(() => setToast(undefined), 6000);
  }, []);
  const project = projects.find((p) => p.id === projectId);
  // Pages only ever see a project id that is confirmed to exist, so nothing polls a missing project while the list loads.
  const activeProjectId = project?.id;
  const isRunning = (running ?? []).some((e) => e.status === 'RUNNING' && e.projectId === activeProjectId);

  const runKane = useCallback(async (flowIds?: string[]) => {
    if (!activeProjectId) return notify('Create or select a project first.', 'error');
    try {
      notify('Kane run started in a real browser. Results appear below as steps complete.', 'ok');
      // ?async=true: the server starts the run and answers at once, so a multi-minute run is not cut off by a proxy or CDN timeout.
      void api('POST', `/api/projects/${activeProjectId}/verify?async=true`, { trigger: 'dashboard', flowIds }).catch((e: Error) => notify(e.message, 'error'));
      setTimeout(() => go('executions'), 400);
    } catch (e) {
      notify((e as Error).message, 'error');
    }
  }, [activeProjectId, notify, go]);

  const ctx = { projects, projectId: activeProjectId, project, setProjectId, reloadProjects, notify, runKane, go };
  const Page = { overview: Overview, projects: Projects, flows: Flows, executions: Executions, analyzer: Analyzer, repairs: Repairs, settings: Settings }[page] ?? Overview;

  return (
    <Ctx.Provider value={ctx}>
      <div className="flex min-h-screen">
        <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-navy-700 bg-navy-900/80 p-4 backdrop-blur md:flex">
          <div className="mb-8 flex items-center gap-2.5 px-2">
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 shadow-lg shadow-blue-500/30"><Repeat className="h-5 w-5 text-white" /></div>
            <div>
              <div className="text-lg font-extrabold leading-none text-white">KaneLoop <span className="text-blue-400">AI</span></div>
              <div className="mt-1 text-[10px] uppercase tracking-widest text-slate-500">build · test · fix · ship</div>
            </div>
          </div>
          <nav className="space-y-1">
            {NAV.map(({ id, label, icon: Icon }) => (
              <button key={id} onClick={() => go(id)}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${page === id ? 'bg-blue-500/15 text-blue-300' : 'text-slate-400 hover:bg-navy-800 hover:text-slate-200'}`}>
                <Icon className="h-4 w-4" /> {label}
              </button>
            ))}
          </nav>
          <p className="mt-auto px-2 text-[11px] leading-relaxed text-slate-600">PASS is shown only when a real Kane CLI run confirms it.</p>
        </aside>

        <div className="min-w-0 flex-1">
          <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b border-navy-700 bg-navy-950/80 px-6 py-3 backdrop-blur">
            <div className="flex items-center gap-2 text-sm">
              <span className="text-slate-500">Project</span>
              <select value={projectId ?? ''} onChange={(e) => setProjectId(e.target.value)}
                className="rounded-lg border border-navy-600 bg-navy-900 px-3 py-1.5 text-sm text-slate-100 outline-none">
                {projects.length === 0 && <option value="">none yet</option>}
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <div className="flex items-center gap-2">
            <Button variant="primary" onClick={() => void runKane()} disabled={!activeProjectId || isRunning}>
              <Play className="h-4 w-4" /> {isRunning ? 'Kane is running...' : 'Run Kane Test'}
            </Button>
            </div>
          </header>
          <main className="mx-auto max-w-6xl p-6">
            <AnimatePresence mode="wait">
              <motion.div key={page} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                <Page />
              </motion.div>
            </AnimatePresence>
          </main>
        </div>
      </div>
      <AnimatePresence>
        {toast && (
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
            className={`fixed bottom-5 right-5 z-50 max-w-md rounded-lg px-4 py-3 text-sm shadow-xl ${toast.kind === 'error' ? 'bg-rose-600 text-white' : toast.kind === 'ok' ? 'bg-emerald-600 text-white' : 'bg-navy-600 text-slate-100'}`}>
            {toast.msg}
          </motion.div>
        )}
      </AnimatePresence>
    </Ctx.Provider>
  );
}
