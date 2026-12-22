import { describe, expect, it, vi } from 'vitest';
import { createApp } from './app';
import { DAILY_MESSAGES, formDelivery, takeMessage, type ContactDeps } from './contact';
import { fakeUsage, setup } from './testing';

const REQUEST = { name: 'Ana', email: 'ana@example.com', message: 'Olá & até logo' };
const HOST = 'https://portfolio.example';

describe('form delivery', () => {
  const answer = (status: number) =>
    vi.fn<typeof fetch>(() => Promise.resolve(new Response(null, { status })));

  it('posts the configured fields', async () => {
    const send = answer(200);
    const deliver = formDelivery('https://form.example/x', 'entry.1, entry.2, entry.3', send)!;
    expect(await deliver(REQUEST)).toEqual({ ok: true, status: 200 });
    const body = send.mock.calls[0]![1]!.body as URLSearchParams;
    expect(Object.fromEntries(body)).toEqual({
      'entry.1': 'Ana',
      'entry.2': 'ana@example.com',
      'entry.3': 'Olá & até logo',
    });
  });
  it('is not a delivery when the form refuses, redirects or is unreachable', async () => {
    for (const status of [302, 400, 500]) {
      const deliver = formDelivery('https://form.example/x', undefined, answer(status))!;
      expect(await deliver(REQUEST)).toEqual({ ok: false, status });
    }
    const down = vi.fn<typeof fetch>(() => Promise.reject(new Error('down')));
    expect(await formDelivery('https://form.example/x', undefined, down)!(REQUEST)).toEqual({
      ok: false,
    });
  });
  it('refuses a broken configuration', () => {
    expect(formDelivery('form.example', undefined)).toBeNull();
    expect(formDelivery('http://form.example', undefined)).toBeNull();
    expect(formDelivery('https://form.example', 'entry.1,entry.2')).toBeNull();
  });
});

it('limits the messages of a day and starts again on the next', () => {
  const now = Date.UTC(2026, 11, 21, 12);
  let state = takeMessage(undefined, now);
  for (let i = 1; i < DAILY_MESSAGES; i++) state = takeMessage(state!, now);
  expect(state!.sent).toBe(DAILY_MESSAGES);
  expect(takeMessage(state!, now)).toBeNull();
  expect(takeMessage(state!, now + 86_400_000)!.sent).toBe(1);
});

describe('POST /api/contact', () => {
  const post = (deps: Partial<ContactDeps>, body: object = REQUEST, success = true) => {
    const s = setup([]);
    const limiter = { limit: () => Promise.resolve({ success }) };
    const app = createApp(
      () => s.deps,
      undefined,
      () => ({
        deliver: () => Promise.resolve({ ok: true }),
        spend: () => Promise.resolve(true),
        ...deps,
      }),
    );
    const response = app.request(
      `${HOST}/api/contact`,
      {
        method: 'POST',
        body: JSON.stringify(body),
        headers: { origin: HOST, 'content-type': 'application/json' },
      },
      { RATE_LIMIT_IP: limiter, RATE_LIMIT_SESSION: limiter, USAGE: fakeUsage() },
    );
    return { response, s };
  };

  it('delivers and logs nothing about the visitor', async () => {
    const deliver = vi.fn(() => Promise.resolve({ ok: true }));
    const { response, s } = post({ deliver });
    expect((await response).status).toBe(200);
    expect(deliver).toHaveBeenCalledWith(REQUEST);
    expect(JSON.stringify(s.records)).not.toMatch(/Ana|ana@|logo/);
  });
  it('never claims success without a delivery', async () => {
    expect((await post({ deliver: null }).response).status).toBe(503);
    expect((await post({ deliver: () => Promise.resolve({ ok: false }) }).response).status).toBe(
      503,
    );
    expect((await post({ spend: () => Promise.resolve(false) }).response).status).toBe(429);
    expect((await post({}, REQUEST, false).response).status).toBe(429);
  });
  it.each([
    { ...REQUEST, email: 'ana' },
    { ...REQUEST, name: ' ' },
    { ...REQUEST, message: 'a'.repeat(2001) },
    { ...REQUEST, to: 'outra@example.com' },
  ])('refuses invalid data %#', async (body) => {
    expect((await post({}, body).response).status).toBe(400);
  });
});
