import type { TestExecution } from '../../../../shared/types.js';
import { config } from '../../config.js';
import { heuristicProvider } from './heuristic.js';
import { type AnalysisDraft, type AnalysisProvider, CATEGORIES, COMPONENT_HINT, extractFailureEvidence } from './provider.js';

/** A repair is the smallest fix. Advice to write tests widens the scope, so it is dropped from hints. */
export function withoutTestAdvice(hint: string): string {
  return hint
    .split(/(?<=[.!?])\s+/)
    .filter((s) => !/\b(add|write|create|include)\b[^.]{0,40}\b(regression |unit |new )?tests?\b/i.test(s))
    .join(' ')
    .trim();
}

/** Returns a reason when model text contains something a repair report must not carry. */
export function unsafeText(text: string): string | undefined {
  // A command, not the word: needs a flag, a known subcommand, or backticks. Prose like "Complete AWS Project" must pass.
  const tool = '(aws|az|gcloud|kubectl|docker|npm|npx|git|rm|del|curl|powershell|pwsh|bash|sudo)';
  if (new RegExp(`\`[^\`]*\\b${tool}\\s+[\\w-]+[^\`]*\``, 'i').test(text)) return 'contains a shell or cloud command';
  if (new RegExp(`(^|[\\s;&|])${tool}\\s+(-{1,2}[\\w-]+|(s3|s3api|lambda|iam|ec2|dynamodb|cloudformation|sts|install|run|delete|rm|push|pull|commit|exec|apply|invoke)\\b)`, 'i').test(text)) return 'contains a shell or cloud command';
  if (/(\||&&|;)\s*(rm|del|curl|bash|sh)\b|\$\(/.test(text)) return 'contains a shell construct';
  if (/(AKIA|ASIA)[A-Z0-9]{12,}|access[_-]?key|secret|password\s*[:=]/i.test(text)) return 'mentions a credential';
  if (/(https?:\/\/)/i.test(text)) return 'contains a URL';
  return undefined;
}

/**
 * Optional Amazon Bedrock provider (Converse API). Uses the default AWS credential chain, so no keys
 * are read from this app's env. On any error it falls back to the heuristic provider and says so.
 * Not exercised in the MVP demo: the heuristic provider is the default.
 */
export const bedrockProvider: AnalysisProvider = {
  name: 'bedrock',
  async analyze(e: TestExecution): Promise<AnalysisDraft> {
    const ev = extractFailureEvidence(e);
    // ERROR and NOT_RUN say nothing about the application. A model must never be asked to guess a code cause for them.
    if (e.status !== 'FAIL') return heuristicProvider.analyze(e);
    try {
      const { BedrockRuntimeClient, ConverseCommand } = await import('@aws-sdk/client-bedrock-runtime');
      const client = new BedrockRuntimeClient({ region: config.awsRegion });
      const prompt = [
        'You analyse a failed browser test. Use ONLY the evidence below. Do not invent files, code or UI that is not mentioned.',
        `Test objective: ${e.objective}`,
        `Kane status: ${e.status}`,
        `Failed action: ${ev.failedAction}`,
        `Kane error text: ${ev.errorInfo}`,
        `Preceding steps:\n${ev.stepsBeforeFailure.join('\n')}`,
        'ERROR and NOT_RUN statuses are never application bugs.',
        `Reply with JSON only: {"category": one of ${CATEGORIES.join('|')}, "rootCause": string, "confidence": "low"|"medium"|"high", "repairHint": string}`,
      ].join('\n\n');
      const out = await client.send(
        new ConverseCommand({
          modelId: config.bedrockModelId,
          messages: [{ role: 'user', content: [{ text: prompt }] }],
          inferenceConfig: { maxTokens: 600, temperature: 0 },
        }),
      );
      const text = out.output?.message?.content?.map((c) => c.text ?? '').join('') ?? '';
      const json = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
      if (!CATEGORIES.includes(json.category)) throw new Error('model returned an unknown category');
      // Nova has been seen to suggest commands and to add claims not in the evidence. Prompts alone are not a control.
      const unsafe = unsafeText(`${json.rootCause} ${json.repairHint ?? ''}`);
      if (unsafe) throw new Error(`model output rejected: ${unsafe} [${`${json.rootCause} ${json.repairHint ?? ''}`.replace(/\s+/g, ' ').slice(0, 260)}]`);
      return {
        failedAction: ev.failedAction,
        failedJourney: ev.failedJourney,
        expectedBehavior: ev.expectedBehavior,
        observedBehavior: ev.observedBehavior,
        errorInfo: ev.errorInfo,
        category: json.category,
        affectedComponent: COMPONENT_HINT[json.category as keyof typeof COMPONENT_HINT],
        rootCause: String(json.rootCause).slice(0, 1200),
        confidence: ['low', 'medium', 'high'].includes(json.confidence) ? json.confidence : 'low',
        repairHint: json.repairHint ? withoutTestAdvice(String(json.repairHint)).slice(0, 800) || undefined : undefined,
      };
    } catch (err) {
      const fallback = await heuristicProvider.analyze(e);
      return { ...fallback, rootCause: `${fallback.rootCause} (Bedrock unavailable, used heuristic: ${(err as Error).message})` };
    }
  },
};
