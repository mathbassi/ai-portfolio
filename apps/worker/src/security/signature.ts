import { LIMITS } from '@portfolio/shared';
import type { Env } from '../env';

/**
 * The conversation lives in the browser, so the server signs its answers to recognise
 * them when they come back as history. Bound to the question, so an answer cannot be
 * moved to another one.
 */
export interface AnswerSigner {
  /** Undefined when there is no key: the answer is then left out of later turns. */
  sign(question: string, answer: string): Promise<string | undefined>;
  verify(question: string, answer: string, signature: string): Promise<boolean>;
}

const encoder = new TextEncoder();
const HEX = /^[0-9a-f]{64}$/;

/** The browser sends back shortened messages, so only that part is signed. */
const payload = (question: string, answer: string) =>
  encoder.encode(
    JSON.stringify([question, answer].map((v) => v.slice(0, LIMITS.historyMessageChars))),
  );

export function hmacSigner(readSecret: () => Promise<string>): AnswerSigner {
  let cached: Promise<CryptoKey> | undefined;
  const key = () => {
    cached ??= readSecret().then((secret) =>
      crypto.subtle.importKey(
        'raw',
        encoder.encode(secret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign', 'verify'],
      ),
    );
    // A failure is not remembered: the next request tries again.
    cached.catch(() => (cached = undefined));
    return cached;
  };
  return {
    async sign(question, answer) {
      try {
        const mac = await crypto.subtle.sign('HMAC', await key(), payload(question, answer));
        return Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, '0')).join('');
      } catch {
        return undefined;
      }
    },
    async verify(question, answer, signature) {
      if (!HEX.test(signature)) return false;
      const mac = Uint8Array.from(signature.match(/../g)!, (b) => parseInt(b, 16));
      try {
        return await crypto.subtle.verify('HMAC', await key(), mac, payload(question, answer));
      } catch {
        return false;
      }
    },
  };
}

/** The Durable Object creates the key once and keeps it, so there is no secret to configure. */
export const durableSigner = (env: Env): AnswerSigner =>
  hmacSigner(async () => {
    if (!env.USAGE) throw new Error('missing USAGE binding');
    return env.USAGE.get(env.USAGE.idFromName('global')).signingSecret();
  });
