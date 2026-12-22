import { describe, expect, it } from 'vitest';
import { ThinkFilter, toProviderError } from './chunks';
import { CloudflareAIProvider, type AiRunner } from './cloudflare';
import type { LLMRequest } from './types';

const request: LLMRequest = {
  messages: [{ role: 'user', content: 'hi' }],
  maxTokens: 350,
  temperature: 0.3,
  question: 'hi',
  curated: 'curated',
};

function sse(chunks: unknown[], size = 7, done = true) {
  const payload =
    chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join('') + (done ? 'data: [DONE]\n\n' : '');
  const bytes = new TextEncoder().encode(payload);
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < bytes.length; i += size) controller.enqueue(bytes.slice(i, i + size));
      controller.close();
    },
  });
}
const provider = (result: unknown, seen: Record<string, unknown>[] = []) => {
  const ai: AiRunner = {
    run: (_model, inputs) => {
      seen.push(inputs);
      return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
    },
  };
  return new CloudflareAIProvider(ai, 'model');
};

describe('CloudflareAIProvider', () => {
  it('reads the Workers AI format', async () => {
    const response = await provider(
      sse([
        { response: 'Olá, ' },
        { response: 'você' },
        { response: '', tool_calls: [{ name: 'showSkills', arguments: {} }] },
        { response: '', usage: { prompt_tokens: 10, completion_tokens: 4 } },
      ]),
    ).generate(request);
    expect(response).toEqual({
      text: 'Olá, você',
      toolCalls: [{ name: 'showSkills', arguments: {} }],
      usage: { promptTokens: 10, completionTokens: 4 },
    });
  });

  it('reads the OpenAI format, joins tool arguments and ignores reasoning', async () => {
    const delta = (value: object) => ({ choices: [{ index: 0, delta: value }] });
    const response = await provider(
      sse([
        delta({ role: 'assistant', reasoning_content: 'secret plan' }),
        delta({ content: 'Hello' }),
        delta({
          content: null,
          tool_calls: [{ index: 0, function: { name: 'showProjects', arguments: '{"cat' } }],
        }),
        delta({ tool_calls: [{ index: 0, function: { arguments: 'egory":"games"}' } }] }),
        { choices: [], usage: { prompt_tokens: 5, completion_tokens: 2 } },
      ]),
    ).generate(request);
    expect(response.text).toBe('Hello');
    expect(response.toolCalls).toEqual([
      { name: 'showProjects', arguments: { category: 'games' } },
    ]);
    expect(response.usage).toEqual({ promptTokens: 5, completionTokens: 2 });
  });

  it('accepts a response that is not a stream', async () => {
    const response = await provider({ choices: [{ message: { content: 'Whole' } }] }).generate(
      request,
    );
    expect(response.text).toBe('Whole');
  });

  it('turns off reasoning and limits the output', async () => {
    const seen: Record<string, unknown>[] = [];
    await provider(sse([{ response: 'x' }]), seen).generate(request);
    expect(seen[0]).toMatchObject({
      stream: true,
      max_completion_tokens: 350,
      chat_template_kwargs: { enable_thinking: false },
    });
  });

  it.each([
    [
      new Error('3036: You have used up your daily free allocation of 10,000 neurons'),
      'quota_exhausted',
    ],
    [new Error('3040: Capacity temporarily exceeded, please try again.'), 'busy'],
    [new Error('3007: Request timeout'), 'timeout'],
    [new Error('anything else'), 'provider_unavailable'],
  ])('maps %s', async (error, code) => {
    await expect(provider(error).generate(request)).rejects.toMatchObject({ code });
  });

  it('maps an error sent inside the stream', async () => {
    const stream = sse([
      { response: 'a' },
      { errors: [{ code: 3036, message: 'daily free allocation' }] },
    ]);
    await expect(provider(stream).generate(request)).rejects.toMatchObject({
      code: 'quota_exhausted',
    });
    expect(toProviderError(undefined).code).toBe('provider_unavailable');
  });
});

describe('ThinkFilter', () => {
  const run = (chunks: string[]) => {
    const filter = new ThinkFilter();
    let output = '';
    for (const [i, chunk] of [...chunks, ''].entries()) {
      const { text, reset } = filter.push(chunk, i === chunks.length);
      output = (reset ? '' : output) + text;
    }
    return output;
  };
  it('removes the block at every possible split', () => {
    const value = 'A<think>hidden < x</think>B';
    for (let i = 0; i <= value.length; i += 1) {
      for (let j = i; j <= value.length; j += 1) {
        expect(run([value.slice(0, i), value.slice(i, j), value.slice(j)])).toBe('AB');
      }
    }
  });
  it('discards what came before a lone closing tag', () => {
    expect(run(['reasoning ', 'text</th', 'ink>Answer'])).toBe('Answer');
  });
  it('drops an unfinished block and keeps ordinary angle brackets', () => {
    expect(run(['ok <think>never ends'])).toBe('ok ');
    expect(run(['a <', ' b <t'])).toBe('a < b <t');
  });
});
