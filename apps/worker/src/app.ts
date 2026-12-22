import {
  chatRequestSchema,
  contactRequestSchema,
  getProject,
  knowledge,
  PROJECT_CATEGORIES,
  speechRequestSchema,
  type ErrorCode,
  type ProjectCategory,
} from '@portfolio/shared';
import { Hono, type Context } from 'hono';
import type { AgentDeps } from './agent/model-call';
import { runChat } from './agent/orchestrator';
import { createContactDeps, type ContactDeps } from './contact';
import { readConfig, type Env } from './env';
import { CloudflareAIProvider, type AiRunner } from './providers/cloudflare';
import { FallbackProvider } from './providers/fallback';
import { MockAIProvider } from './providers/mock';
import { durableBudget } from './security/budget';
import { checkRate } from './security/rate-limit';
import { durableSigner } from './security/signature';
import { ApiError, checkOrigin, readJson } from './security/request';
import { durableSpeechBudget } from './speech/budget';
import { createSpeechProvider } from './speech/provider';
import { speak, type SpeechDeps } from './speech/speak';
import { eventStream } from './sse';
import { consoleTelemetry, noopTelemetry } from './telemetry';

type AppContext = Context<{ Bindings: Env }>;

export function createDeps(env: Env): AgentDeps {
  const config = readConfig(env);
  return {
    config,
    provider:
      config.provider === 'mock'
        ? new MockAIProvider()
        : config.provider === 'cloudflare'
          ? new CloudflareAIProvider(env.AI as unknown as AiRunner, config.model)
          : new FallbackProvider(),
    budget: durableBudget(env, config),
    signer: durableSigner(env),
    telemetry: env.TELEMETRY === 'console' ? consoleTelemetry : noopTelemetry,
  };
}

export function createSpeechDeps(env: Env): SpeechDeps {
  const config = readConfig(env);
  return {
    provider: createSpeechProvider(config, env),
    budget: durableSpeechBudget(env, config),
    cache: env.SPEECH_CACHE,
  };
}

const HEADERS = {
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Strict-Transport-Security': 'max-age=31536000',
};

const isCategory = (value: string): value is ProjectCategory =>
  (PROJECT_CATEGORIES as readonly string[]).includes(value);

/** The parameters let tests replace the providers and the budgets. */
export function createApp(
  makeDeps: (env: Env) => AgentDeps = createDeps,
  makeSpeechDeps: (env: Env) => SpeechDeps = createSpeechDeps,
  makeContactDeps: (env: Env) => ContactDeps = createContactDeps,
) {
  const app = new Hono<{ Bindings: Env }>();

  const fail = (c: AppContext, status: ApiError['status'], code: ErrorCode) => {
    c.header('Cache-Control', 'no-store');
    if (status === 429) c.header('Retry-After', '60');
    return c.json({ error: { code } }, status);
  };
  const publicJson = (c: AppContext, data: object) => {
    c.header('Cache-Control', 'public, max-age=300');
    return c.json(data);
  };
  /** Checks shared by the POST endpoints. */
  const guard = async (c: AppContext, scope: string): Promise<AgentDeps> => {
    const deps = makeDeps(c.env);
    checkOrigin(c.req.raw, deps.config);
    const rate = await checkRate(c.req.raw, c.env, scope);
    if (rate === 'limited') throw new ApiError(429, 'rate_limited');
    return rate === 'unknown' ? { ...deps, modelBlocked: 'provider_unavailable' } : deps;
  };
  const cancellation = (c: AppContext) => {
    const controller = new AbortController();
    const { signal } = c.req.raw;
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', () => controller.abort(), { once: true });
    return controller;
  };

  app.use('*', async (c, next) => {
    await next();
    for (const [name, value] of Object.entries(HEADERS)) c.header(name, value);
  });
  app.notFound((c) => fail(c, 404, 'not_found'));
  app.onError((error, c) => {
    if (error instanceof ApiError) return fail(c, error.status, error.code);
    makeDeps(c.env).telemetry.record('error', { 'error.type': error.name, 'url.path': c.req.path });
    return fail(c, 500, 'internal');
  });

  app.get('/api/health', async (c) => {
    const { config, provider, budget } = makeDeps(c.env);
    const limited = provider.source === 'fallback' || (await budget.isExhausted());
    const voice = makeSpeechDeps(c.env);
    const speech = !!voice.provider && (await voice.budget.hasRoom());
    c.header('Cache-Control', 'public, max-age=15');
    return c.json({
      status: 'ok',
      provider: config.provider,
      model: provider.model,
      limited,
      speech,
      contact: !!makeContactDeps(c.env).deliver,
    });
  });

  app.get('/api/profile', (c) => {
    const { profile, about, experience, education, certifications, languages, contact } = knowledge;
    return publicJson(c, {
      profile,
      about,
      experience,
      education,
      certifications,
      languages,
      contact,
    });
  });
  app.get('/api/skills', (c) => publicJson(c, { skills: knowledge.skills }));
  app.get('/api/projects', (c) => {
    const category = c.req.query('category');
    if (category === undefined) return publicJson(c, { projects: knowledge.projects });
    if (!isCategory(category)) throw new ApiError(400, 'invalid_request');
    return publicJson(c, {
      projects: knowledge.projects.filter((p) => p.categories.includes(category)),
    });
  });
  app.get('/api/projects/:id', (c) => {
    const project = getProject(c.req.param('id'));
    if (!project) throw new ApiError(404, 'not_found');
    return publicJson(c, { project });
  });

  app.post('/api/chat', async (c) => {
    const deps = await guard(c, 'chat');
    const request = await readJson(c.req.raw, chatRequestSchema);
    const controller = cancellation(c);
    const { body, done } = eventStream(runChat(request, deps, controller.signal), controller);
    c.executionCtx.waitUntil(done);
    return c.body(body, 200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
    });
  });

  app.post('/api/contact', async (c) => {
    const deps = await guard(c, 'contact');
    const request = await readJson(c.req.raw, contactRequestSchema);
    const { deliver, spend } = makeContactDeps(c.env);
    if (!deliver) throw new ApiError(503, 'provider_unavailable');
    if (!(await spend())) throw new ApiError(429, 'rate_limited');
    const { ok, status } = await deliver(request);
    // Only the outcome: who wrote and what was written never reach the logs.
    deps.telemetry.record('contact', {
      'app.delivered': ok,
      'http.response.status_code': status,
    });
    if (!ok) throw new ApiError(503, 'provider_unavailable');
    c.header('Cache-Control', 'no-store');
    return c.json({ status: 'sent' });
  });

  app.post('/api/speech', async (c) => {
    const deps = await guard(c, 'speech');
    const request = await readJson(c.req.raw, speechRequestSchema);
    // Nobody is counting requests, so nothing that can be charged runs.
    if (deps.modelBlocked) throw new ApiError(503, deps.modelBlocked);
    const audio = await speak(request, makeSpeechDeps(c.env), deps.config, deps.telemetry, (work) =>
      c.executionCtx.waitUntil(work),
    );
    if (!audio) throw new ApiError(503, 'provider_unavailable');
    return c.body(audio.bytes, 200, { 'Content-Type': audio.type, 'Cache-Control': 'no-store' });
  });

  return app;
}
