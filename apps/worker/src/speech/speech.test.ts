import { LIMITS, LOCALES } from '@portfolio/shared';
import { describe, expect, it, vi } from 'vitest';
import { createApp, createSpeechDeps } from '../app';
import { readConfig, type Env } from '../env';
import { fakeUsage, setup } from '../testing';
import { count, durableSpeechBudget, fits, refreshSpeech, type SpeechBudget } from './budget';
import {
  createSpeechProvider,
  GeminiSpeechProvider,
  GoogleSpeechProvider,
  MockSpeechProvider,
  SpeechError,
  type SpeechProvider,
} from './provider';
import type { SpeechDeps } from './speak';

const HOST = 'https://portfolio.example';
const signal = new AbortController().signal;

function fakeBudget(room = true) {
  return {
    spend: vi.fn(() => Promise.resolve(room)),
    refund: vi.fn(() => Promise.resolve()),
    hasRoom: vi.fn(() => Promise.resolve(room)),
  } satisfies SpeechBudget;
}

function fakeCache() {
  const saved = new Map<string, { value: ArrayBuffer; metadata: unknown }>();
  const cache = {
    getWithMetadata: (key: string) =>
      Promise.resolve(saved.get(key) ?? { value: null, metadata: null }),
    put: (key: string, value: Uint8Array<ArrayBuffer>, { metadata }: { metadata: unknown }) => {
      saved.set(key, { value: value.slice().buffer, metadata });
      return Promise.resolve();
    },
  };
  return { saved, cache: cache as unknown as KVNamespace };
}

function client(speech: Partial<SpeechDeps> = {}, env: Partial<Env> = {}) {
  const provider: SpeechProvider = new MockSpeechProvider();
  const synthesize = vi.spyOn(provider, 'synthesize');
  const budget = fakeBudget();
  const s = setup([]);
  const app = createApp(
    () => s.deps,
    () => ({ provider, budget, cache: undefined, ...speech }),
  );
  const limiter = { limit: () => Promise.resolve({ success: true }) };
  const bindings: Env = {
    RATE_LIMIT_IP: limiter,
    RATE_LIMIT_SESSION: limiter,
    USAGE: fakeUsage(),
    ...env,
  };
  const ctx = {
    waitUntil: () => undefined,
    passThroughOnException: () => undefined,
    props: {},
  } as unknown as ExecutionContext;
  const say = (body: object, headers: Record<string, string> = {}) =>
    app.request(
      `${HOST}/api/speech`,
      {
        method: 'POST',
        body: JSON.stringify({ text: 'Olá, mundo.', locale: 'pt-BR', reusable: false, ...body }),
        headers: { origin: HOST, 'content-type': 'application/json', ...headers },
      },
      bindings,
      ctx,
    );
  const health = async () =>
    (await app.request(`${HOST}/api/health`, {}, bindings, ctx)).json<{ speech: boolean }>();
  return { say, health, synthesize, budget, records: s.records };
}

describe('POST /api/speech', () => {
  it('answers with audio and never logs the text', async () => {
    const c = client();
    const response = await c.say({});
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('audio/wav');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(new TextDecoder().decode((await response.arrayBuffer()).slice(0, 4))).toBe('RIFF');
    expect(c.budget.spend).toHaveBeenCalledWith('Olá, mundo.'.length);
    expect(c.records[0]!.attributes['app.speech.outcome']).toBe('generated');
    expect(JSON.stringify(c.records)).not.toContain('mundo');
  });

  it.each([
    ['long text', { text: 'a'.repeat(LIMITS.speechChars + 1) }, {}, 400],
    ['empty text', { text: ' ' }, {}, 400],
    ['another language', { locale: 'fr-FR' }, {}, 400],
    ['another voice', { voice: 'x' }, {}, 400],
    ['another origin', {}, { origin: 'https://evil.example' }, 403],
  ])('refuses %s', async (_name, body, headers: Record<string, string>, status) => {
    const c = client();
    expect((await c.say(body, headers)).status).toBe(status);
    expect(c.synthesize).not.toHaveBeenCalled();
  });

  it('spends nothing without a provider, a budget or a working limiter', async () => {
    const off = client({ provider: null });
    expect((await off.say({})).status).toBe(503);
    expect(off.budget.spend).not.toHaveBeenCalled();
    expect((await off.health()).speech).toBe(false);

    const poor = client({ budget: fakeBudget(false) });
    expect((await poor.say({})).status).toBe(503);
    expect(poor.synthesize).not.toHaveBeenCalled();
    expect((await poor.health()).speech).toBe(false);

    const broken = { limit: () => Promise.reject(new Error('down')) };
    const blind = client({}, { RATE_LIMIT_IP: broken });
    expect((await blind.say({})).status).toBe(503);
    expect(blind.synthesize).not.toHaveBeenCalled();
    expect((await client().health()).speech).toBe(true);
  });

  it('stores ready-made answers only, one audio per language', async () => {
    const { cache, saved } = fakeCache();
    const c = client({ cache });
    await c.say({});
    expect(saved.size).toBe(0);
    const first = await (await c.say({ reusable: true })).arrayBuffer();
    const spent = c.budget.spend.mock.calls.length;
    const again = await c.say({ reusable: true });
    expect(again.headers.get('content-type')).toBe('audio/wav');
    expect(await again.arrayBuffer()).toEqual(first);
    expect(c.budget.spend).toHaveBeenCalledTimes(spent);
    await c.say({ reusable: true, locale: 'es-ES' });
    expect(saved.size).toBe(2);
    expect([...saved.keys()].join()).not.toContain('mundo');
  });

  it('tries again once after a passing failure, and only then', async () => {
    for (const [status, calls, result] of [
      [503, 2, 200],
      [429, 1, 503],
      [403, 1, 503],
    ] as const) {
      const c = client();
      c.synthesize.mockRejectedValueOnce(new SpeechError(status < 500, status));
      expect((await c.say({})).status).toBe(result);
      expect(c.synthesize).toHaveBeenCalledTimes(calls);
      expect(c.budget.spend).toHaveBeenCalledTimes(1);
    }
  });

  it('gives the characters back only when nothing was synthesized', async () => {
    for (const [rejected, refunds] of [
      [true, 1],
      [false, 0],
    ] as const) {
      const c = client();
      c.synthesize.mockRejectedValue(new SpeechError(rejected));
      expect((await c.say({})).status).toBe(503);
      expect(c.budget.refund).toHaveBeenCalledTimes(refunds);
    }
  });
});

describe('Gemini voice', () => {
  const gemini = (reply: () => Response) => {
    const request = vi.fn<typeof fetch>(() => Promise.resolve(reply()));
    return { request, provider: new GeminiSpeechProvider('secret', 'tts', 'Kore', request) };
  };
  const output = (content: object[]) =>
    Response.json({
      steps: [{ type: 'thought' }, { type: 'model_output', content }],
    });

  it('asks for the accent outside the spoken text, with the key out of the URL', async () => {
    const accents = new Set<string>();
    for (const locale of LOCALES) {
      const { request, provider } = gemini(() => output([{ type: 'audio', data: btoa('RIFF') }]));
      expect(await provider.synthesize('Oi', locale, signal)).toEqual({
        bytes: new TextEncoder().encode('RIFF'),
        type: 'audio/wav',
      });
      const [url, init] = request.mock.calls[0]!;
      expect(url).not.toContain('secret');
      expect(new Headers(init!.headers).get('x-goog-api-key')).toBe('secret');
      const body = JSON.parse(init!.body as string) as {
        input: { content: { text: string; annotations: { style: string }[] }[] }[];
      };
      expect(body).toMatchObject({
        model: 'tts',
        store: false,
        response_format: { type: 'audio', mime_type: 'audio/wav' },
        generation_config: { speech_config: [{ voice: 'Kore' }] },
      });
      const [part] = body.input[0]!.content;
      expect(part!.text).toBe('Oi');
      accents.add(part!.annotations[0]!.style);
    }
    expect(accents.size).toBe(LOCALES.length);
  });

  it('refuses errors and answers without audio', async () => {
    for (const [reply, expected] of [
      [() => new Response('{}', { status: 429 }), { rejected: true, status: 429 }],
      [() => new Response('{}', { status: 500 }), { rejected: false }],
      [() => output([{ type: 'text', text: 'Oi' }]), { rejected: false }],
      [() => Response.json({}), { rejected: false }],
    ] as const) {
      const { provider } = gemini(reply);
      await expect(provider.synthesize('Oi', 'pt-BR', signal)).rejects.toMatchObject(expected);
    }
  });
});

describe('Google voice', () => {
  it('asks for the same speaker in each language, with the key out of the URL', async () => {
    for (const locale of LOCALES) {
      const request = vi.fn<typeof fetch>(() =>
        Promise.resolve(Response.json({ audioContent: btoa('ID3') })),
      );
      const audio = await new GoogleSpeechProvider('secret', 'Kore', request).synthesize(
        'Oi',
        locale,
        signal,
      );
      expect(audio).toEqual({ bytes: new TextEncoder().encode('ID3'), type: 'audio/mpeg' });
      const [url, init] = request.mock.calls[0]!;
      expect(url).not.toContain('secret');
      expect(new Headers(init!.headers).get('x-goog-api-key')).toBe('secret');
      expect(JSON.parse(init!.body as string)).toEqual({
        input: { text: 'Oi' },
        voice: { languageCode: locale, name: `${locale}-Chirp3-HD-Kore` },
        audioConfig: { audioEncoding: 'MP3' },
      });
    }
  });

  it('tells a refusal from a failure', async () => {
    for (const [status, rejected] of [
      [403, true],
      [500, false],
    ] as const) {
      const provider = new GoogleSpeechProvider('k', 'Kore', () =>
        Promise.resolve(new Response('{}', { status })),
      );
      await expect(provider.synthesize('Oi', 'pt-BR', signal)).rejects.toMatchObject({ rejected });
    }
  });

  it('is off without a key or without configuration', () => {
    const google = readConfig({ SPEECH_PROVIDER: 'google' });
    const gemini = readConfig({ SPEECH_PROVIDER: 'gemini' });
    const [googleKey, geminiKey] = [{ GOOGLE_TTS_API_KEY: 'k' }, { GEMINI_API_KEY: 'k' }];
    expect(createSpeechProvider(google, geminiKey)).toBeNull();
    expect(createSpeechProvider(google, googleKey)).toBeInstanceOf(GoogleSpeechProvider);
    expect(createSpeechProvider(gemini, googleKey)).toBeNull();
    expect(createSpeechProvider(gemini, geminiKey)).toBeInstanceOf(GeminiSpeechProvider);
    expect(createSpeechDeps({ ...googleKey, ...geminiKey }).provider).toBeNull();
  });
});

describe('speech budget', () => {
  const limits = { monthlyChars: 100, dailyChars: 60 };
  it('has a daily and a monthly limit, in Pacific time', () => {
    const evening = Date.parse('2026-12-31T20:00:00Z');
    let state = refreshSpeech(undefined, evening);
    count(state, 60);
    expect(fits(state, 1, limits)).toBe(false);
    // Already January in UTC, still December for the bill.
    state = refreshSpeech(state, Date.parse('2027-01-01T07:00:00Z'));
    expect(state).toMatchObject({ daily: 60, monthly: 60 });
    state = refreshSpeech(state, Date.parse('2027-01-01T08:00:00Z'));
    expect(state).toMatchObject({ daily: 0, monthly: 0 });
  });
  it('keeps the month when the day changes', () => {
    let state = refreshSpeech(undefined, Date.parse('2026-12-10T20:00:00Z'));
    count(state, 60);
    state = refreshSpeech(state, Date.parse('2026-12-11T20:00:00Z'));
    expect(fits(state, 40, limits)).toBe(true);
    expect(fits(state, 41, limits)).toBe(false);
    count(state, -100);
    expect(state).toMatchObject({ daily: 0, monthly: 0 });
  });
  it('refuses when the Durable Object is unavailable', async () => {
    const budget = durableSpeechBudget({}, readConfig({}));
    expect(await budget.spend(1)).toBe(false);
    expect(await budget.hasRoom()).toBe(false);
    await expect(budget.refund(1)).resolves.toBeUndefined();
  });
});
