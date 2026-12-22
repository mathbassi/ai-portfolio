import type { ChatEvent } from '@portfolio/shared';
import { readConfig, type Config, type Env } from './env';
import type { AgentDeps } from './agent/model-call';
import {
  ProviderError,
  collect,
  type LLMEvent,
  type LLMProvider,
  type LLMRequest,
} from './providers/types';
import type { AcquireResult, ModelBudget } from './security/budget';
import { hmacSigner, type AnswerSigner } from './security/signature';
import type { Attributes } from './telemetry';

/** Test helpers. Not imported by the application. */
type Step = LLMEvent | Error | 'hang';
export const text = (value: string): LLMEvent => ({ type: 'text', text: value });

/** Pretends to be the real model, so the "ai" paths can be tested without calling it. */
export class ScriptedProvider implements LLMProvider {
  readonly source = 'ai';
  readonly model = 'scripted';
  requests: LLMRequest[] = [];
  aborted = false;

  /** `next` is what the second call answers. Without it, every call repeats `steps`. */
  constructor(
    private readonly steps: Step[],
    private readonly next: Step[] = steps,
  ) {}

  generate(request: LLMRequest) {
    return collect(this.stream(request));
  }

  async *stream(request: LLMRequest): AsyncGenerator<LLMEvent> {
    this.requests.push(request);
    request.signal?.addEventListener('abort', () => (this.aborted = true));
    for (const step of this.requests.length > 1 ? this.next : this.steps) {
      await Promise.resolve();
      if (step === 'hang') await new Promise(() => undefined);
      else if (step instanceof Error) throw step;
      else yield step;
    }
  }
}

export class FakeBudget implements ModelBudget {
  acquired: number[] = [];
  settled: { neurons: number; exhausted: boolean }[] = [];
  constructor(private readonly refusal?: Extract<AcquireResult, { ok: false }>['reason']) {}
  acquire(neurons: number): Promise<AcquireResult> {
    if (this.refusal) return Promise.resolve({ ok: false, reason: this.refusal });
    this.acquired.push(neurons);
    return Promise.resolve({ ok: true, id: 'lease' });
  }
  settle(_id: string, neurons: number, exhausted: boolean) {
    this.settled.push({ neurons, exhausted });
    return Promise.resolve();
  }
  isExhausted() {
    return Promise.resolve(this.refusal === 'quota_exhausted');
  }
}

/** The exact count of requests, which lets everything pass unless told otherwise. */
export const fakeUsage = (takeRequest: () => Promise<boolean> = () => Promise.resolve(true)) =>
  ({ idFromName: () => 'id', get: () => ({ takeRequest }) }) as unknown as Env['USAGE'];

export const testSigner = () => hmacSigner(() => Promise.resolve('test-secret'));
const noSigner: AnswerSigner = {
  sign: () => Promise.resolve(undefined),
  verify: () => Promise.resolve(false),
};

export function setup(
  steps: Step[],
  options: {
    config?: Partial<Config>;
    budget?: FakeBudget;
    signer?: AnswerSigner;
    next?: Step[];
  } = {},
) {
  const provider = new ScriptedProvider(steps, options.next);
  const budget = options.budget ?? new FakeBudget();
  const records: { name: string; attributes: Attributes }[] = [];
  const deps: AgentDeps = {
    provider,
    budget,
    signer: options.signer ?? noSigner,
    config: { ...readConfig({}), ...options.config },
    telemetry: { record: (name, attributes) => records.push({ name, attributes }) },
  };
  return { provider, budget, deps, records };
}

export async function gather(events: AsyncIterable<ChatEvent>): Promise<ChatEvent[]> {
  const all: ChatEvent[] = [];
  for await (const event of events) all.push(event);
  return all;
}

/** What the visitor ends up reading. */
export const visibleText = (events: ChatEvent[]) =>
  events.reduce(
    (value, e) =>
      e.type === 'text_reset' ? '' : e.type === 'text_delta' ? value + e.content : value,
    '',
  );

export const quota = () => new ProviderError('quota_exhausted');
