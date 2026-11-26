import type { FailureCategory, TestExecution } from '../../../../shared/types.js';
import { type AnalysisDraft, type AnalysisProvider, COMPONENT_HINT, extractFailureEvidence } from './provider.js';

const RULES: { category: FailureCategory; test: RegExp; cause: string; hint: string }[] = [
  {
    category: 'DATA_PERSISTENCE',
    test: /(still shows (zero|no)|(remains?|is|still) empty|not saving|not (being )?saved|does not (appear|persist|remain)|did not (appear|persist|add|create|save)|not persist|disappear|no .* entry|not (added|created)|missing from the list|zero tasks)/i,
    cause:
      'The action ran, but the new item is not visible or not kept. Typical causes: the item is not stored, is stored without a field the list filter relies on (for example an owner or user id), or the list does not read the updated data.',
    hint: 'Inspect the create handler and the list query/filter. Make sure the saved record has every field the list filter needs, and that it is stored where the list reads from.',
  },
  {
    category: 'AUTH_SETUP',
    test: /(invalid (username|password|credentials)|login failed|unauthori[sz]ed|sign[- ]?in (failed|error)|not (logged|signed) in)/i,
    cause: 'The login step was rejected. The credentials in the flow may not match the app, or the login handler has a defect.',
    hint: 'Check the credentials used in the flow against the app, then the login handler.',
  },
  {
    category: 'FORM_VALIDATION',
    test: /(validation|is required|required field|invalid (input|email|format)|error message (is|was) (not )?(shown|displayed|visible))/i,
    cause: 'Form validation did not behave as the scenario expects: a required message is missing or input was wrongly accepted or rejected.',
    hint: 'Check the validation rules and where the error message is rendered.',
  },
  {
    category: 'UI_INTERACTION',
    test: /(not found|could not (find|locate|click|type)|no (such )?element|unable to (find|locate|click)|not (visible|clickable|interactable|enabled)|(button|input|field|link|checkbox).{0,40}(missing|absent|disabled))/i,
    cause: 'Kane could not find or use a control the flow needs. It may be missing, renamed, hidden, disabled, or rendered later than Kane waited.',
    hint: 'Compare the control name in the flow with the visible label in the UI, then check it is rendered and enabled.',
  },
  {
    category: 'NAVIGATION',
    test: /(404|navigat|net::|err_|page (did not|failed to|could not) load|blank page|wrong page|redirect)/i,
    cause: 'A page failed to load or navigation led somewhere unexpected.',
    hint: 'Check the route or URL and the server response for the page that failed.',
  },
  {
    category: 'APPLICATION_ERROR',
    test: /(exception|uncaught|stack trace|500|crash|something went wrong|unexpected error|console error)/i,
    cause: 'The application raised an error while Kane used it.',
    hint: 'Read the console and network logs in the evidence pack, then fix the code path that raised the error.',
  },
];

export const heuristicProvider: AnalysisProvider = {
  name: 'heuristic',
  async analyze(e: TestExecution): Promise<AnalysisDraft> {
    const ev = extractFailureEvidence(e);
    const base = { failedAction: ev.failedAction, failedJourney: ev.failedJourney, expectedBehavior: ev.expectedBehavior, observedBehavior: ev.observedBehavior, errorInfo: ev.errorInfo };
    // ERROR and NOT_RUN say nothing about the application. Never blame the app code for them.
    if (e.status === 'NOT_RUN' || e.status === 'ERROR') {
      const auth = /(sign-?in|not signed in|login to kane|not authenticated|credentials)/i.test(ev.errorInfo);
      const category: FailureCategory = auth ? 'AUTH_SETUP' : 'TEST_ENVIRONMENT';
      return {
        ...base,
        category,
        affectedComponent: COMPONENT_HINT[category],
        rootCause: 'The test did not produce a pass or fail verdict about the application. This is an environment, setup or timeout problem, not evidence of an application bug.',
        confidence: 'high',
        repairHint: auth ? 'Sign in with `kane-cli login`, then run again. No code change is indicated.' : 'Fix the environment (app running, Chrome available, network), then run again. No code change is indicated.',
      };
    }
    const text = `${ev.failedAction} ${ev.errorInfo}`;
    const rule = RULES.find((r) => r.test.test(text));
    if (!rule)
      return {
        ...base,
        category: 'UNKNOWN',
        affectedComponent: COMPONENT_HINT.UNKNOWN,
        rootCause: 'Kane reported a failure that does not match a known pattern. Read the raw log and screenshots.',
        confidence: 'low',
        repairHint: 'Review the failing step and screenshots before changing code.',
      };
    return { ...base, category: rule.category, affectedComponent: COMPONENT_HINT[rule.category], rootCause: rule.cause, confidence: 'medium', repairHint: rule.hint };
  },
};
