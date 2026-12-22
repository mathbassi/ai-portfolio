import { collect, ProviderError, type LLMEvent, type LLMProvider, type LLMRequest } from './types';

/**
 * Deterministic provider for development and tests. Triggers in the message:
 * [[quota]] and [[error]] fail before the first word, [[midstream]] fails after a
 * few, [[slow]] streams slowly, [[invalid]] returns markup and a forbidden tool,
 * [[tool]] returns only a tool call.
 */
export class MockAIProvider implements LLMProvider {
  readonly source = 'mock';
  readonly model = 'mock';

  constructor(private readonly delayMs = 25) {}

  generate(request: LLMRequest) {
    return collect(this.stream(request));
  }

  async *stream(request: LLMRequest): AsyncGenerator<LLMEvent> {
    const has = (name: string) => request.question.includes(`[[${name}]]`);
    const delay = has('slow') ? 200 : this.delayMs;
    await sleep(delay, request.signal);
    if (has('quota')) throw new ProviderError('quota_exhausted');
    if (has('error')) throw new ProviderError('provider_unavailable');
    if (has('invalid')) {
      yield { type: 'text', text: '<script>alert(1)</script>{"type":"tool_call","tool":"eval",' };
      yield { type: 'text', text: '"arguments":{"code":"1"}}' };
      return;
    }
    if (has('tool')) {
      yield { type: 'tool_call', name: 'showSkills', arguments: {} };
      return;
    }
    const words = request.curated.match(/\S+\s*/g) ?? [];
    for (const [index, word] of words.entries()) {
      if (index === 3 && has('midstream')) throw new ProviderError('provider_unavailable');
      if (index) await sleep(delay, request.signal);
      yield { type: 'text', text: word };
    }
  }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(new ProviderError('provider_unavailable', 'aborted'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort);
      resolve();
    }, ms);
    if (signal?.aborted) abort();
    else signal?.addEventListener('abort', abort, { once: true });
  });
}
