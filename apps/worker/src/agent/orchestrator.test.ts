import { chatRequestSchema, resolveIntent, type ChatEvent } from '@portfolio/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RULES } from '../prompts/system';
import { ProviderError } from '../providers/types';
import { FakeBudget, gather, quota, setup, testSigner, text, visibleText } from '../testing';
import { runChat } from './orchestrator';
import { modelTools } from './tools';

const OPEN = 'Conte uma curiosidade interessante';
const parse = (message: string) => chatRequestSchema.parse({ message, locale: 'pt-BR' });
const curated = (message: string) => resolveIntent(message, 'pt-BR').answer;
const run = (message: string, s: ReturnType<typeof setup>, signal = new AbortController().signal) =>
  gather(runChat(parse(message), s.deps, signal));
const sources = (events: ChatEvent[]) => events.filter((e) => e.type === 'source');
const tools = (events: ChatEvent[]) => events.filter((e) => e.type === 'tool_call');
const native = (name: string, args: unknown = {}) =>
  ({ type: 'tool_call', name, arguments: args }) as const;

afterEach(() => vi.useRealTimers());

describe('runChat', () => {
  it('answers a command without the model', async () => {
    const s = setup([text('never')]);
    const events = await run('Abra os projetos', s);
    expect(s.provider.requests).toHaveLength(0);
    expect(s.budget.acquired).toHaveLength(0);
    expect(sources(events)).toEqual([{ type: 'source', value: 'curated' }]);
    expect(tools(events)).toEqual([{ type: 'tool_call', tool: 'showProjects', arguments: {} }]);
    expect(events.at(-1)).toEqual({ type: 'complete' });
  });

  it.each([
    ['of the model', [text('Uma '), text('resposta.')]],
    ['of the fallback', [text('Uma '), quota()]],
  ])('signs the answer %s as the visitor reads it', async (_name, steps) => {
    const signer = testSigner();
    const events = await run(OPEN, setup(steps, { signer }));
    const last = events.at(-1)!;
    const signature = last.type === 'complete' ? last.signature : undefined;
    expect(await signer.verify(OPEN, visibleText(events), signature ?? '')).toBe(true);
  });

  it('streams the model with the deterministic tool first', async () => {
    const message = 'Me explica como ele aplica MCP no trabalho do dia a dia';
    const s = setup([text('Ele '), text('usa MCP.'), native('showSkills')]);
    const events = await run(message, s);
    expect(events.findIndex((e) => e.type === 'tool_call')).toBeLessThan(
      events.findIndex((e) => e.type === 'text_delta'),
    );
    expect(tools(events)).toHaveLength(1);
    expect(s.provider.requests[0]!.tools).toBeUndefined();
    expect(sources(events)).toEqual([{ type: 'source', value: 'ai' }]);
    expect(visibleText(events)).toBe('Ele usa MCP.');
  });

  it('answers about itself without the profile, tools or a screen', async () => {
    const s = setup([text('Sou um software.'), native('showAbout')]);
    const events = await run('Onde você mora?', s);
    const request = s.provider.requests[0]!;
    expect(request.tools).toBeUndefined();
    expect(request.messages[0]!.content).not.toMatch(/<knowledge>|NTT DATA/);
    expect(tools(events)).toEqual([]);
    expect(visibleText(events)).toBe('Sou um software.');
  });

  it('opens no screen when asked about another person', async () => {
    const s = setup([text('Isso não está no portfólio.'), native('showAbout')]);
    const events = await run('Quem é Elon Musk?', s);
    expect(s.provider.requests[0]!.tools).toBeUndefined();
    expect(tools(events)).toEqual([]);
    expect(visibleText(events)).toBe('Isso não está no portfólio.');
  });

  it('validates, deduplicates and limits the tools of the model, in one call', async () => {
    const s = setup([
      text('Aqui. '),
      native('runShell', { cmd: 'rm' }),
      native('showProjectDetails', { projectId: 'nope' }),
      native('showSkills'),
      native('showSkills'),
      native('showAbout'),
      native('showContact'),
    ]);
    const events = await run(OPEN, s);
    expect(tools(events).map((e) => e.type === 'tool_call' && e.tool)).toEqual([
      'showSkills',
      'showAbout',
    ]);
    expect(s.provider.requests).toHaveLength(1);
    expect(s.provider.requests[0]!.tools).toEqual(modelTools());
    expect(s.records[0]!.attributes['app.tool_calls.rejected']).toBe(4);
  });

  it('runs a tool written as JSON without showing the JSON', async () => {
    const s = setup([
      text('Veja. {"type":"tool_'),
      text('call","tool":"showSkills","arguments":{}}'),
    ]);
    const events = await run(OPEN, s);
    expect(tools(events)).toEqual([{ type: 'tool_call', tool: 'showSkills', arguments: {} }]);
    expect(visibleText(events).trim()).toBe('Veja.');
  });

  it('asks again without tools when the model only picks a screen', async () => {
    const usage = { type: 'usage', usage: { promptTokens: 1000, completionTokens: 100 } } as const;
    const s = setup([native('showSkills'), usage], {
      next: [text('Ele cria agentes.'), native('showAbout'), usage],
      config: { diagnostics: true },
    });
    const events = await run(OPEN, s);
    expect(s.provider.requests.map((r) => !!r.tools)).toEqual([true, false]);
    expect(visibleText(events)).toBe('Ele cria agentes.');
    expect(sources(events)).toEqual([{ type: 'source', value: 'ai' }]);
    expect(tools(events)).toEqual([{ type: 'tool_call', tool: 'showSkills', arguments: {} }]);
    expect(s.budget.settled).toHaveLength(2);
    expect(events.find((e) => e.type === 'metrics')).toMatchObject({
      value: { promptTokens: 2000, completionTokens: 200, neurons: 20 },
    });
  });

  it('checks the second answer too', async () => {
    const s = setup([native('showSkills')], { next: [text('Ele foi demitido.')] });
    const events = await run(OPEN, s);
    expect(JSON.stringify(events)).not.toContain('demitido');
    expect(s.records[0]!.attributes['app.answer.blocked']).toBe('claim');
  });

  it('asks again when every sentence was left out', async () => {
    const s = setup([text('Ele lidera equipes.')], { next: [text('Ele cria agentes.')] });
    const events = await run(OPEN, s);
    expect(visibleText(events)).toBe('Ele cria agentes.');
    expect(s.records[0]!.attributes['app.answer.dropped_sentences']).toBe(1);
  });

  it('uses a curated text when both calls bring no text', async () => {
    const s = setup([native('showSkills')]);
    const events = await run(OPEN, s);
    expect(s.provider.requests).toHaveLength(2);
    expect(sources(events)).toEqual([{ type: 'source', value: 'fallback' }]);
    expect(tools(events)).toHaveLength(1);
    expect(visibleText(events)).toMatch(/portfólio/);
  });

  it.each([
    ['empty', [], 'internal'],
    [
      'markup and a forbidden tool',
      [text('<script>x</script>{"tool":"eval","arguments":{}}')],
      'internal',
    ],
    ['the system prompt', [text(`Claro! ${RULES}`)], 'internal'],
    ['quota', [quota()], 'quota_exhausted'],
    [
      'failure after some text',
      [text('Parte da resposta '), text('aqui '), new Error('boom')],
      'provider_unavailable',
    ],
  ] as const)('falls back: %s', async (_name, steps, reason) => {
    const s = setup([...steps]);
    const events = await run(OPEN, s);
    expect(sources(events).at(-1)).toEqual({ type: 'source', value: 'fallback', reason });
    expect(visibleText(events)).toBe(curated(OPEN));
    expect(events.at(-1)).toEqual({ type: 'complete' });
    expect(s.budget.settled).toHaveLength(1);
    expect(s.budget.settled[0]!.exhausted).toBe(reason === 'quota_exhausted');
  });

  it.each(['quota_exhausted', 'busy', 'provider_unavailable'] as const)(
    'does not call the model when the budget says %s',
    async (reason) => {
      const s = setup([text('never')], { budget: new FakeBudget(reason) });
      const events = await run(OPEN, s);
      expect(s.provider.requests).toHaveLength(0);
      expect(sources(events)).toEqual([{ type: 'source', value: 'fallback', reason }]);
    },
  );

  it('fails closed when a limiter is broken, keeping curated answers', async () => {
    const s = setup([text('never')]);
    s.deps.modelBlocked = 'provider_unavailable';
    expect(visibleText(await run(OPEN, s))).toBe(curated(OPEN));
    expect(sources(await run('Abra os projetos', s))[0]).toMatchObject({ value: 'curated' });
    expect(s.provider.requests).toHaveLength(0);
  });

  it.each([
    ['first token', ['hang'] as const, 100],
    ['total', [text('Começo '), text('da frase '), 'hang'] as const, 1000],
  ])('times out: %s', async (_name, steps, ms) => {
    vi.useFakeTimers();
    const s = setup([...steps], { config: { firstTokenTimeoutMs: 100, totalTimeoutMs: 1000 } });
    const pending = run(OPEN, s);
    await vi.advanceTimersByTimeAsync(ms - 1);
    expect(s.provider.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const events = await pending;
    expect(sources(events).at(-1)).toMatchObject({ value: 'fallback', reason: 'timeout' });
    expect(visibleText(events)).toBe(curated(OPEN));
    expect(s.provider.aborted).toBe(true);
  });

  it('replaces a refused answer without an error notice', async () => {
    const s = setup([text('Ele cria agentes. '), text('Ele foi demitido '), text('por fraude.')]);
    const events = await run(OPEN, s);
    expect(sources(events).at(-1)).toEqual({ type: 'source', value: 'fallback' });
    expect(JSON.stringify(events)).not.toContain('demitido');
    expect(visibleText(events)).toBe(curated(OPEN));
    expect(s.records[0]!.attributes['app.answer.blocked']).toBe('claim');
    expect(s.provider.aborted).toBe(true);
  });

  it('stops upstream and settles when the visitor cancels', async () => {
    const s = setup([text('Começo '), 'hang']);
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 10);
    const events = await run(OPEN, s, controller.signal);
    expect(events.at(-1)).toEqual({ type: 'cancelled' });
    expect(events).not.toContainEqual({ type: 'complete' });
    expect(s.provider.aborted).toBe(true);
    expect(s.budget.settled).toHaveLength(1);
  });

  it('stops a model that ignores the token limit', async () => {
    const s = setup(Array.from({ length: 1000 }, () => text('palavra palavra ')));
    expect(visibleText(await run(OPEN, s)).length).toBeLessThan(3000);
  });

  it('sends metrics only with diagnostics on', async () => {
    const steps = [
      text('Oi.'),
      { type: 'usage', usage: { promptTokens: 1000, completionTokens: 100 } } as const,
    ];
    expect((await run(OPEN, setup(steps))).some((e) => e.type === 'metrics')).toBe(false);
    const events = await run(OPEN, setup(steps, { config: { diagnostics: true } }));
    expect(events.at(-2)).toMatchObject({
      type: 'metrics',
      value: {
        model: 'scripted',
        promptTokens: 1000,
        completionTokens: 100,
        neurons: 10,
        estimated: false,
        fallback: false,
      },
    });
  });

  it('keeps the visitor text out of telemetry', async () => {
    const s = setup([new ProviderError('busy')]);
    await run(OPEN, s);
    expect(JSON.stringify(s.records)).not.toContain('curiosidade');
  });
});
