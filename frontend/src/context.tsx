import { createContext, useContext } from 'react';
import type { Project } from '../../shared/types';

export interface AppCtx {
  projects: Project[];
  projectId?: string;
  project?: Project;
  setProjectId: (id: string) => void;
  reloadProjects: () => void;
  notify: (msg: string, kind?: 'info' | 'error' | 'ok') => void;
  /** Runs mandatory flows of the selected project through Kane. Not awaited by the UI; progress is polled. */
  runKane: (flowIds?: string[]) => Promise<void>;
  go: (page: string) => void;
}

export const Ctx = createContext<AppCtx>(undefined as unknown as AppCtx);
export const useApp = () => useContext(Ctx);
