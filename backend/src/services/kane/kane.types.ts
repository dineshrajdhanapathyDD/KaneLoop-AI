/** Shapes of the Kane CLI `--agent` NDJSON stream (docs: kane-cli-agent-mode). Unknown fields are ignored. */
export interface KaneStepLine {
  step: number;
  status: 'running' | 'done' | 'failed';
  remark?: string;
  ts?: string;
}

export interface KaneRunEnd {
  type: 'run_end';
  status?: 'passed' | 'failed' | string;
  summary?: string;
  one_liner?: string;
  reason?: string;
  duration?: number;
  credits_consumed?: number;
  test_url?: string;
  session_dir?: string;
  result_code?: number;
  final_state?: Record<string, unknown>;
  [k: string]: unknown;
}

export interface KaneParsedLine {
  kind: 'step' | 'run_end' | 'warning' | 'error' | 'other' | 'invalid';
  step?: KaneStepLine;
  runEnd?: KaneRunEnd;
  message?: string;
  raw: string;
}

export interface KaneRawResult {
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  timedOut: boolean;
  spawnError?: string;
  stdout: string;
  stderr: string;
}

export interface KaneRunOptions {
  objective: string;
  url: string;
  name: string;
  cwd: string;
  onLine?: (line: string) => void;
}
