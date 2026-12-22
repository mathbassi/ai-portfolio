import { knowledge, readChatEvents, type ChatEvent } from '@portfolio/shared';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from './app';
import type { Env } from './env';
import { fakeUsage, gather, setup, text, visibleText } from './testing';

const limiter = (success = true) => ({ limit: vi.fn(() => Promise.resolve({ success })) });
const HOST = 'https://portfolio.example';

function client(s = setup([text('Resposta do '), text('modelo.')]), env: Partial<Env> = {}) {
  const app = createApp(() => s.deps);
  const bindings: Env = {
    RATE_LIMIT_IP: limiter(),
    RATE_LIMIT_SESSION: limiter(),
    USAGE: fakeUsage(),
    ...env,
  };
  const pending: Promise<unknown>[] = [];
  const ctx = {
    waitUntil: (p: Promise<unknown>) => void pending.push(p),
    passThroughOnException: () => undefined,
    props: {},
  } as unknown as ExecutionContext;
  const post = (path: string, body: BodyInit, headers: Record<string, string> = {}) =>
    app.request(
      `${HOST}${path}`,
      {
        method: 'POST',
        body,
        headers: { origin: HOST, 'content-type': 'application/json', ...headers },
      },
      bindings,
      ctx,
    );
  const chat = (message: string, headers?: Record<string, string>) =>
    post('/api/chat', JSON.stringify({ message, locale: 'pt-BR' }), headers);
  const get = (path: string) => app.request(`${HOST}${path}`, {}, bindings, ctx);
  return { s, post, chat, get, bindings, pending };
}
const events = (response: Response): Promise<ChatEvent[]> =>
  gather(readChatEvents(response.body as ReadableStream<Uint8Array>));

describe('POST /api/chat', () => {
  it('follows the shared stream contract', async () => {
    const response = await client().chat('Conte uma curiosidade');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    const all = await events(response);
    expect(visibleText(all)).toBe('Resposta do modelo.');
    expect(all.at(-1)).toEqual({ type: 'complete' });
  });

  it('cancels the model when the visitor disconnects', async () => {
    const c = client(setup([text('Começo '), 'hang']));
    const response = await c.chat('Conte uma curiosidade');
    const reader = (response.body as ReadableStream<Uint8Array>).getReader();
    await reader.read();
    await reader.cancel();
    await Promise.all(c.pending);
    expect(c.s.records[0]!.attributes['app.cancelled']).toBe(true);
    const { acquired, settled } = c.s.budget;
    expect(settled).toHaveLength(acquired.length);
  });

  it.each([
    ['invalid JSON', '{', {}, 400],
    ['invalid schema', '{"message":"oi"}', {}, 400],
    ['unknown field', '{"message":"oi","locale":"pt-BR","system":"x"}', {}, 400],
    ['content type', '{}', { 'content-type': 'text/plain' }, 415],
    ['false content-length', 'a'.repeat(70_000), { 'content-length': '10' }, 413],
    ['another origin', '{}', { origin: 'https://evil.example' }, 403],
    ['localhost in production', '{}', { origin: 'http://localhost:5173' }, 403],
    ['same host, other scheme', '{}', { origin: 'http://portfolio.example' }, 403],
    ['opaque origin', '{}', { origin: 'null' }, 403],
  ])('refuses %s', async (_name, body, headers: Record<string, string>, status) => {
    const c = client();
    const response = await c.post('/api/chat', body, headers);
    expect(response.status).toBe(status);
    expect(await response.json()).toHaveProperty('error.code');
    expect(c.s.provider.requests).toHaveLength(0);
  });

  it('accepts localhost in development and configured origins', async () => {
    const dev = client(setup([], { config: { allowLocalhost: true } }));
    expect((await dev.chat('oi', { origin: 'http://localhost:5173' })).status).toBe(200);
    const other = client(setup([], { config: { allowedOrigins: ['https://www.site.example'] } }));
    expect((await other.chat('oi', { origin: 'https://www.site.example' })).status).toBe(200);
  });

  it('limits by hashed IP and by session', async () => {
    const byIp = limiter();
    const c = client(undefined, { RATE_LIMIT_IP: byIp });
    await c.chat('oi', { 'cf-connecting-ip': '203.0.113.9' });
    expect(JSON.stringify(byIp.limit.mock.calls)).toMatch(/chat:[0-9a-f]{32}/);
    expect(JSON.stringify(byIp.limit.mock.calls)).not.toContain('203.0.113.9');

    const blocked = await client(undefined, { RATE_LIMIT_IP: limiter(false) }).chat('oi');
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('retry-after')).toBe('60');
    const session = client(undefined, { RATE_LIMIT_SESSION: limiter(false) });
    expect((await session.chat('oi')).status).toBe(200);
    expect((await session.chat('oi', { 'x-session-id': 'abcdefgh' })).status).toBe(429);
  });

  it('refuses what the exact count refuses, even when the bindings let it pass', async () => {
    const c = client(undefined, { USAGE: fakeUsage(() => Promise.resolve(false)) });
    expect((await c.chat('Conte uma curiosidade')).status).toBe(429);
    expect(c.s.provider.requests).toHaveLength(0);
  });

  it.each<[string, Partial<Env>]>([
    ['binding', { RATE_LIMIT_IP: { limit: () => Promise.reject(new Error('down')) } }],
    ['exact count', { USAGE: fakeUsage(() => Promise.reject(new Error('down'))) }],
  ])('does not call the model when the %s fails', async (_name, env) => {
    const c = client(undefined, env);
    const all = await events(await c.chat('Conte uma curiosidade'));
    expect(all).toContainEqual({
      type: 'source',
      value: 'fallback',
      reason: 'provider_unavailable',
    });
    expect(c.s.provider.requests).toHaveLength(0);
  });
});

describe('other endpoints', () => {
  it('serves the public knowledge', async () => {
    const { get } = client();
    const games = await (
      await get('/api/projects?category=games')
    ).json<{ projects: { id: string }[] }>();
    expect(games.projects.map((p) => p.id)).toEqual(
      knowledge.projects.filter((p) => p.categories.includes('games')).map((p) => p.id),
    );
    expect((await get('/api/projects?category=nope')).status).toBe(400);
    expect((await get('/api/projects/ai-portfolio')).status).toBe(200);
    // Work that belongs to the company is private.
    expect((await get('/api/projects/mcp-servers')).status).toBe(404);
    expect((await get('/api/projects/__proto__')).status).toBe(404);
    expect((await get('/api/skills')).headers.get('cache-control')).toContain('max-age');
    expect(await (await get('/api/profile')).text()).not.toContain('"faq"');
  });
  it('reports health without configuration details', async () => {
    const body = await (await client().get('/api/health')).json();
    expect(body).toEqual({
      status: 'ok',
      provider: 'fallback',
      model: 'scripted',
      limited: false,
      speech: false,
      contact: false,
    });
  });
});
