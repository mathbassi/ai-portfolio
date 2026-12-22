import type { ErrorCode } from '@portfolio/shared';
import { estimateNeurons, type Config } from '../env';
import {
  ProviderError,
  type LLMEvent,
  type LLMProvider,
  type LLMRequest,
  type LLMUsage,
} from '../providers/types';
import type { ModelBudget } from '../security/budget';
import type { AnswerSigner } from '../security/signature';
import type { Telemetry } from '../telemetry';

export interface AgentDeps {
  provider: LLMProvider;
  budget: ModelBudget;
  signer: AnswerSigner;
  config: Config;
  telemetry: Telemetry;
  /** Set when a limiter failed: nobody is counting, so the model is not called. */
  modelBlocked?: ErrorCode;
}

/** Filled while the call runs, read by metrics and telemetry. */
export interface ModelRun {
  called: boolean;
  firstTokenMs: number | null;
  usage: LLMUsage | null;
  usageReported: boolean;
  neurons: number;
}
export const newRun = (): ModelRun => ({
  called: false,
  firstTokenMs: null,
  usage: null,
  usageReported: false,
  neurons: 0,
});

/** Adds the cost of a second call for the same message. */
export function addRun(run: ModelRun, extra: ModelRun): void {
  if (!extra.called) return;
  run.neurons += extra.neurons;
  run.usageReported &&= extra.usageReported;
  run.usage = {
    promptTokens: (run.usage?.promptTokens ?? 0) + (extra.usage?.promptTokens ?? 0),
    completionTokens: (run.usage?.completionTokens ?? 0) + (extra.usage?.completionTokens ?? 0),
  };
}

/** Portuguese and Spanish use more tokens per character than English. */
export const estimateTokens = (chars: number) => Math.ceil(chars / 3.5);

/**
 * One guarded model call: reserves budget, applies both timeouts, cancels upstream
 * and settles the real cost. Throws ProviderError for anything that went wrong.
 */
export async function* callModel(
  deps: AgentDeps,
  request: LLMRequest,
  run: ModelRun,
  signal: AbortSignal,
): AsyncGenerator<LLMEvent> {
  const { provider, budget, config } = deps;
  if (deps.modelBlocked) throw new ProviderError(deps.modelBlocked);
  if (provider.source === 'fallback') throw new ProviderError('provider_unavailable');
  if (signal.aborted) return;

  const promptChars = request.messages.reduce((total, m) => total + m.content.length, 0);
  const promptTokens = estimateTokens(
    promptChars + (request.tools ? JSON.stringify(request.tools).length : 0),
  );
  const lease = await budget.acquire(
    estimateNeurons(config, { promptTokens, completionTokens: request.maxTokens }),
  );
  if (!lease.ok) throw new ProviderError(lease.reason);

  const started = Date.now();
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener('abort', abort, { once: true });
  let completionChars = 0;
  let exhausted = false;
  run.called = true;
  let events: AsyncIterator<LLMEvent> | undefined;
  try {
    events = provider.stream({ ...request, signal: controller.signal })[Symbol.asyncIterator]();
    for (;;) {
      const elapsed = Date.now() - started;
      const total = config.totalTimeoutMs - elapsed;
      const limit =
        run.firstTokenMs === null ? Math.min(config.firstTokenTimeoutMs - elapsed, total) : total;
      const next = await nextEvent(events, limit, controller.signal);
      if (!next || next.done) break;
      const event = next.value;
      if (event.type !== 'usage') run.firstTokenMs ??= Date.now() - started;
      if (event.type === 'usage') {
        run.usage = event.usage;
        run.usageReported = true;
        continue;
      }
      if (event.type === 'text') completionChars += event.text.length;
      yield event;
      // The provider should stop at maxTokens; this is the guarantee.
      if (completionChars > request.maxTokens * 8) break;
    }
  } catch (error) {
    if (signal.aborted) return;
    exhausted =
      provider.source === 'ai' &&
      error instanceof ProviderError &&
      error.code === 'quota_exhausted';
    throw error;
  } finally {
    signal.removeEventListener('abort', abort);
    controller.abort();
    // Not awaited: a provider that ignores the signal could keep it pending.
    events?.return?.()?.catch(() => undefined);
    run.usage ??= { promptTokens, completionTokens: estimateTokens(completionChars) };
    run.neurons = estimateNeurons(config, run.usage);
    await budget.settle(lease.id, run.neurons, exhausted);
  }
}

/** Resolves to undefined on abort and throws when the time is over. */
function nextEvent(
  events: AsyncIterator<LLMEvent>,
  ms: number,
  signal: AbortSignal,
): Promise<IteratorResult<LLMEvent> | undefined> {
  return new Promise((resolve, reject) => {
    const abort = () => finish(() => resolve(undefined));
    const timer = setTimeout(
      () => finish(() => reject(new ProviderError('timeout'))),
      Math.max(0, ms),
    );
    const finish = (done: () => void) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      done();
    };
    if (signal.aborted) return abort();
    signal.addEventListener('abort', abort, { once: true });
    events.next().then(
      (value) => finish(() => resolve(value)),
      (error: unknown) =>
        finish(() =>
          reject(
            error instanceof ProviderError ? error : new ProviderError('provider_unavailable'),
          ),
        ),
    );
  });
}
