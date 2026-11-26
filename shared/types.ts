// Data models shared by backend and frontend.

export type ExecutionStatus = 'PASS' | 'FAIL' | 'ERROR' | 'NOT_RUN' | 'RUNNING';

export interface Project {
  id: string;
  name: string;
  description: string;
  /** Local URL of the application under test. */
  appUrl: string;
  /** Absolute path of the project source, inside an approved root. */
  projectDir: string;
  maxRepairAttempts: number;
  createdAt: string;
}

export interface TestFlow {
  id: string;
  projectId: string;
  name: string;
  /** The user's natural-language instruction, kept verbatim. */
  instruction: string;
  /** The objective string actually passed to `kane-cli run`. */
  objective: string;
  /** Mandatory flows must PASS for the ship gate to open. */
  mandatory: boolean;
  createdAt: string;
}

export interface TestStep {
  index: number;
  status: 'running' | 'done' | 'failed';
  remark: string;
  ts: string;
}

export interface TestExecution {
  id: string;
  projectId: string;
  flowId: string;
  flowName: string;
  objective: string;
  url: string;
  status: ExecutionStatus;
  startedAt: string;
  endedAt?: string;
  durationSeconds?: number;
  exitCode?: number | null;
  /** Why it was FAIL / ERROR / NOT_RUN. */
  failureReason?: string;
  steps: TestStep[];
  summary?: string;
  /** Raw `run_end` event from Kane when one was received. */
  runEnd?: Record<string, unknown>;
  warnings: string[];
  rawStdout: string;
  rawStderr: string;
  sessionDir?: string;
  testUrl?: string;
  /** File name of the copied evidence pack, when one exists. */
  evidenceFile?: string;
  screenshots: string[];
  /** Redacted command line, for the audit trail. */
  command: string;
  /** Set only in the static snapshot: what was left out of this copy of a real execution. */
  snapshotNote?: string;
  /** Where the AWS mirror put the raw logs and evidence. Absent when the mirror is off. Never part of the verdict. */
  mirror?: { status: 'SYNCED' | 'FAILED'; bucket?: string; prefix?: string; table?: string; error?: string; at: string };
  /** 1 for the first run of a flow, 2+ for retests after a repair. */
  attempt: number;
  trigger: 'dashboard' | 'kiro-mcp' | 'cli';
}

export type FailureCategory =
  | 'UI_INTERACTION'
  | 'FORM_VALIDATION'
  | 'NAVIGATION'
  | 'DATA_PERSISTENCE'
  | 'APPLICATION_ERROR'
  | 'TEST_ENVIRONMENT'
  | 'AUTH_SETUP'
  | 'UNKNOWN';

/** Categories that point at the application. The rest are environment, setup or unknown. */
export const APPLICATION_CATEGORIES: FailureCategory[] = ['UI_INTERACTION', 'FORM_VALIDATION', 'NAVIGATION', 'DATA_PERSISTENCE', 'APPLICATION_ERROR'];
export interface FailureAnalysis {
  id: string;
  executionId: string;
  projectId: string;
  failedAction: string;
  /** The user journey (flow) that failed. */
  failedJourney: string;
  /** What the scenario expects, taken from the test objective. */
  expectedBehavior: string;
  /** What Kane observed, taken from Kane's own failure text. */
  observedBehavior: string;
  /** Likely affected component. A hint from the category, not a verified location. */
  affectedComponent: string;
  errorInfo: string;
  category: FailureCategory;
  rootCause: string;
  confidence: 'low' | 'medium' | 'high';
  /** Optional short fix suggestion from the provider. */
  repairHint?: string;
  /** Which provider produced this: heuristic or bedrock. */
  provider: string;
  originalObjective: string;
  createdAt: string;
}

export type RepairStatus = 'PENDING' | 'APPLIED' | 'RETESTED_PASS' | 'RETESTED_FAIL' | 'ABANDONED';

export interface RepairAttempt {
  id: string;
  projectId: string;
  flowId: string;
  failedExecutionId: string;
  analysisId: string;
  attemptNumber: number;
  /** Structured instruction handed to Kiro. */
  instruction: string;
  status: RepairStatus;
  /** Who reported the code change. Never set automatically. */
  appliedBy?: 'kiro-mcp' | 'user';
  appliedNote?: string;
  appliedAt?: string;
  retestExecutionId?: string;
  createdAt: string;
}

export interface VerificationFlowResult {
  flowId: string;
  flowName: string;
  mandatory: boolean;
  latestExecutionId?: string;
  latestStatus: ExecutionStatus | 'NEVER_RUN';
  /** True when the code was repaired after the latest execution and nothing re-ran yet. */
  staleAfterRepair: boolean;
}

export interface VerificationReport {
  projectId: string;
  status: 'READY_TO_SHIP' | 'BLOCKED';
  reasons: string[];
  flows: VerificationFlowResult[];
  repairAttempts: number;
  maxRepairAttempts: number;
  attemptsExhausted: boolean;
  generatedAt: string;
}

export interface KaneStatus {
  installed: boolean;
  version?: string;
  entry?: string;
  authenticated: boolean;
  authMethod?: string;
  message: string;
}
