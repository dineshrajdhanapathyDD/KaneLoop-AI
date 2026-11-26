import type { FailureAnalysis, FailureCategory, TestExecution } from '../../../../shared/types.js';

export type AnalysisDraft = Pick<
  FailureAnalysis,
  'failedAction' | 'failedJourney' | 'expectedBehavior' | 'observedBehavior' | 'affectedComponent' | 'errorInfo' | 'category' | 'rootCause' | 'confidence' | 'repairHint'
>;

/** Pluggable failure-analysis provider. Add new ones (other LLMs, rules) by implementing this. */
export interface AnalysisProvider {
  name: string;
  analyze(execution: TestExecution): Promise<AnalysisDraft>;
}

export const CATEGORIES: FailureCategory[] = [
  'UI_INTERACTION', 'FORM_VALIDATION', 'NAVIGATION', 'DATA_PERSISTENCE', 'APPLICATION_ERROR', 'TEST_ENVIRONMENT', 'AUTH_SETUP', 'UNKNOWN',
];

/** Where to look, by category. A hint only; it names a kind of component, never a file the analyzer has not seen. */
export const COMPONENT_HINT: Record<FailureCategory, string> = {
  UI_INTERACTION: 'The control Kane tried to use (button, input or its event handler)',
  FORM_VALIDATION: 'Form validation logic and its error messages',
  NAVIGATION: 'Routing or page loading for the page Kane tried to reach',
  DATA_PERSISTENCE: 'The create/save handler and the data the list reads (stored fields, list filter)',
  APPLICATION_ERROR: 'The code path that raised the error (see console log in the evidence pack)',
  TEST_ENVIRONMENT: 'None. This is not application code (app not running, Chrome, network, timeout)',
  AUTH_SETUP: 'None in application code. Kane sign-in or account setup',
  UNKNOWN: 'Unknown. Read the failing step and screenshots first',
};

/** What Kane actually reported for the failure: last failed step first, then run_end text. */
export function extractFailureEvidence(e: TestExecution) {
  const failedStep = [...e.steps].reverse().find((s) => s.status === 'failed');
  const lastStep = e.steps[e.steps.length - 1];
  const step = failedStep ?? lastStep;
  const clean = (s: string) => s.replace(/^[a-z_]+:\s*/i, '').replace(/\s+/g, ' ').trim();
  const parts = [e.failureReason, e.summary, typeof e.runEnd?.reason === 'string' ? e.runEnd.reason : undefined]
    .filter((v): v is string => Boolean(v))
    .map(clean)
    .filter((v, i, a) => a.indexOf(v) === i);
  const errorInfo = parts.join(' | ') || 'Kane gave no failure text.';
  const observed = observedFromSummary(e.summary) || clean(e.failureReason ?? '') || errorInfo;
  return {
    failedAction: step ? `Step ${step.index}: ${step.remark || '(no remark)'}` : 'No step reported (the run did not start or produced no steps).',
    failedJourney: e.flowName,
    expectedBehavior: expectedFromObjective(e.objective),
    observedBehavior: observed,
    errorInfo,
    stepsBeforeFailure: e.steps.filter((s) => s !== step).slice(-6).map((s) => `${s.index} ${s.status}: ${s.remark}`),
  };
}

/**
 * What Kane observed, from its summary: the observation sentences only. Drops the trailing
 * "evidence:" block and Kane's own advice ("Fix...", "Add a regression test...") so the repair
 * report does not smuggle in suggestions that widen the scope of the repair.
 */
export function observedFromSummary(summary?: string): string {
  if (!summary) return '';
  const body = summary.split(/\bevidence:/i)[0];
  return body
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s && !/^(fix|add|check|inspect|ensure|verify|review|update|investigate|make sure)\b/i.test(s))
    .join(' ');
}

/** The expected outcome is whatever the objective asks to verify. Falls back to the whole objective. */
export function expectedFromObjective(objective: string): string {
  const sentences = objective.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
  const checks = sentences.filter((s) => /\b(verify|confirm|check that|assert|ensure)\b/i.test(s));
  return (checks.length ? checks : [objective]).join(' ');
}
