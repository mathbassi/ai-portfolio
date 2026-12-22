import type { Locale } from '@portfolio/shared';
import type { Config, Env } from '../env';

/** `rejected` means nothing was synthesized, so the reserved characters can be given back. */
export class SpeechError extends Error {
  constructor(
    readonly rejected: boolean,
    readonly status?: number,
  ) {
    super('speech_unavailable');
  }
}

export interface SpeechAudio {
  bytes: Uint8Array<ArrayBuffer>;
  type: 'audio/mpeg' | 'audio/wav';
}

export interface SpeechProvider {
  /** Identifies the sound: the same text with another voice is another audio. */
  voice(locale: Locale): string;
  synthesize(text: string, locale: Locale, signal: AbortSignal): Promise<SpeechAudio>;
}

const GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const CLOUD_ENDPOINT = 'https://texttospeech.googleapis.com/v1/text:synthesize';

type NativeDecoder = { fromBase64?: (value: string) => Uint8Array<ArrayBuffer> };

/** The native decoder matters: a block of WAV is about 1 MB and the free plan has 10 ms of CPU. */
const fromBase64 = (value: string) => {
  const native = (Uint8Array as NativeDecoder).fromBase64;
  if (native) return native.call(Uint8Array, value);
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
};

async function refuseErrors(response: Response): Promise<void> {
  if (response.ok) return;
  await response.body?.cancel();
  throw new SpeechError(response.status < 500, response.status);
}

/** The language is detected from the text; only the accent has to be asked for. */
const ACCENT: Record<Locale, string> = {
  'pt-BR': 'Brazilian Portuguese accent',
  'en-US': 'American English accent',
  'es-ES': 'Castilian Spanish accent, from Spain',
};

interface Interaction {
  steps?: { type?: string; content?: { type?: string; data?: string }[] }[];
}

/** Gemini API, which has a free tier. The same speaker exists in every language. */
export class GeminiSpeechProvider implements SpeechProvider {
  constructor(
    private readonly key: string,
    private readonly model: string,
    private readonly speaker: string,
    private readonly request: typeof fetch = (...args) => fetch(...args),
  ) {}

  voice(locale: Locale) {
    return `${locale}-${this.model}-${this.speaker}`;
  }

  async synthesize(text: string, locale: Locale, signal: AbortSignal): Promise<SpeechAudio> {
    // The text is read word for word. Directions go in `style`, which is never spoken.
    const annotations = [{ type: 'speech_metadata', style: ACCENT[locale] }];
    const response = await this.request(GEMINI_ENDPOINT, {
      method: 'POST',
      // In a header, never in the URL, which ends up in logs.
      headers: { 'content-type': 'application/json', 'x-goog-api-key': this.key },
      body: JSON.stringify({
        model: this.model,
        input: [{ type: 'user_input', content: [{ type: 'text', text, annotations }] }],
        response_format: { type: 'audio', mime_type: 'audio/wav' },
        generation_config: { speech_config: [{ voice: this.speaker }] },
        // Not kept as a conversation in the Google account.
        store: false,
      }),
      signal,
    });
    await refuseErrors(response);
    const { steps = [] } = await response.json<Interaction>();
    const audio = steps
      .filter((step) => step.type === 'model_output')
      .flatMap((step) => step.content ?? [])
      .findLast((part) => part.type === 'audio')?.data;
    if (!audio) throw new SpeechError(false);
    return { bytes: fromBase64(audio), type: 'audio/wav' };
  }
}

/** Google Cloud Text-to-Speech, Chirp 3 HD. The same speaker exists in every language. */
export class GoogleSpeechProvider implements SpeechProvider {
  constructor(
    private readonly key: string,
    private readonly speaker: string,
    private readonly request: typeof fetch = (...args) => fetch(...args),
  ) {}

  voice(locale: Locale) {
    return `${locale}-Chirp3-HD-${this.speaker}`;
  }

  async synthesize(text: string, locale: Locale, signal: AbortSignal): Promise<SpeechAudio> {
    const response = await this.request(CLOUD_ENDPOINT, {
      method: 'POST',
      // In a header, never in the URL, which ends up in logs.
      headers: { 'content-type': 'application/json', 'x-goog-api-key': this.key },
      body: JSON.stringify({
        input: { text },
        voice: { languageCode: locale, name: this.voice(locale) },
        // MP3 is the format every browser decodes, Safari included.
        audioConfig: { audioEncoding: 'MP3' },
      }),
      signal,
    });
    await refuseErrors(response);
    const { audioContent } = await response.json<{ audioContent?: string }>();
    if (!audioContent) throw new SpeechError(false);
    return { bytes: fromBase64(audioContent), type: 'audio/mpeg' };
  }
}

const RATE = 8000;

/** A soft hum with one swell per word, clearly not a voice. For development and tests. */
export class MockSpeechProvider implements SpeechProvider {
  voice(locale: Locale) {
    return `${locale}-mock`;
  }

  synthesize(text: string): Promise<SpeechAudio> {
    const words = Math.min(40, text.split(/\s+/).length);
    const samples = Math.round(words * 0.25 * RATE);
    const bytes = new Uint8Array(44 + samples * 2);
    const view = new DataView(bytes.buffer);
    const ascii = (at: number, value: string) =>
      [...value].forEach((char, i) => view.setUint8(at + i, char.charCodeAt(0)));
    ascii(0, 'RIFF');
    view.setUint32(4, 36 + samples * 2, true);
    ascii(8, 'WAVEfmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, RATE, true);
    view.setUint32(28, RATE * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    ascii(36, 'data');
    view.setUint32(40, samples * 2, true);
    for (let i = 0; i < samples; i++) {
      const t = i / RATE;
      const swell = Math.sin(Math.PI * ((t / 0.25) % 1)) ** 2;
      view.setInt16(44 + i * 2, Math.sin(2 * Math.PI * 180 * t) * swell * 4000, true);
    }
    return Promise.resolve({ bytes, type: 'audio/wav' });
  }
}

/** Null when there is no key: the browser then reads aloud with its own voice. */
export function createSpeechProvider(config: Config, env: Env): SpeechProvider | null {
  if (config.speechProvider === 'mock') return new MockSpeechProvider();
  if (config.speechProvider === 'gemini' && env.GEMINI_API_KEY) {
    return new GeminiSpeechProvider(env.GEMINI_API_KEY, config.speechModel, config.speechVoice);
  }
  if (config.speechProvider === 'google' && env.GOOGLE_TTS_API_KEY) {
    return new GoogleSpeechProvider(env.GOOGLE_TTS_API_KEY, config.speechVoice);
  }
  return null;
}
