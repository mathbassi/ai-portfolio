import type { SpeechRequest } from '@portfolio/shared';
import type { Config } from '../env';
import type { Telemetry } from '../telemetry';
import type { SpeechBudget } from './budget';
import { SpeechError, type SpeechAudio, type SpeechProvider } from './provider';

export interface SpeechDeps {
  provider: SpeechProvider | null;
  budget: SpeechBudget;
  cache: KVNamespace | undefined;
}

const CACHE_SECONDS = 60 * 60 * 24 * 60;

const RETRY_MS = 600;
/** A hiccup at Google. A 429 is not one: the free tier asks to wait up to a minute, or a day. */
const isPassing = (error: unknown) => error instanceof SpeechError && (error.status ?? 0) >= 500;

async function cacheKey(voice: string, text: string): Promise<string> {
  const data = new TextEncoder().encode(`${voice}|${text}`);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return `speech:${Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/** Null means "use the voice of the browser", whatever the reason. */
export async function speak(
  { text, locale, reusable }: SpeechRequest,
  { provider, budget, cache }: SpeechDeps,
  config: Config,
  telemetry: Telemetry,
  background: (work: Promise<unknown>) => void,
): Promise<SpeechAudio | null> {
  if (!provider) return null;
  const started = Date.now();
  const report = (outcome: string, status?: number) =>
    telemetry.record('speech', {
      'app.speech.outcome': outcome,
      'http.response.status_code': status,
      'app.speech.chars': text.length,
      'app.locale': locale,
      'app.duration_ms': Date.now() - started,
    });

  // Only ready-made answers are kept. Audio of a conversation is never stored.
  const key = reusable && cache ? await cacheKey(provider.voice(locale), text) : null;
  if (key && cache) {
    const saved = await cache
      .getWithMetadata<{ type: SpeechAudio['type'] }>(key, 'arrayBuffer')
      .catch(() => null);
    if (saved?.value && saved.metadata) {
      report('cached');
      return { bytes: new Uint8Array(saved.value), type: saved.metadata.type };
    }
  }

  if (!(await budget.spend(text.length))) {
    report('no_budget');
    return null;
  }
  try {
    const signal = AbortSignal.timeout(config.speechTimeoutMs);
    const audio = await provider.synthesize(text, locale, signal).catch(async (error: unknown) => {
      if (!isPassing(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
      return provider.synthesize(text, locale, signal);
    });
    if (key && cache) {
      const options = { expirationTtl: CACHE_SECONDS, metadata: { type: audio.type } };
      background(cache.put(key, audio.bytes, options).catch(() => undefined));
    }
    report('generated');
    return audio;
  } catch (error) {
    // After a timeout Google may still charge, so those characters stay counted.
    const refusal = error instanceof SpeechError ? error : undefined;
    if (refusal?.rejected) await budget.refund(text.length);
    // 429 is the end of the free quota, for the minute or for the day.
    report('failed', refusal?.status);
    return null;
  }
}
