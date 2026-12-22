import type { ContactRequest } from '@portfolio/shared';
import type { Env } from './env';

/** Free forms have their own quotas, and nobody should be able to flood the inbox. */
export const DAILY_MESSAGES = 30;
const TIMEOUT_MS = 8000;

export interface ContactLedger {
  day: string;
  sent: number;
}

export function takeMessage(state: ContactLedger | undefined, now: number): ContactLedger | null {
  const day = new Date(now).toISOString().slice(0, 10);
  const sent = state?.day === day ? state.sent : 0;
  return sent < DAILY_MESSAGES ? { day, sent: sent + 1 } : null;
}

/** `status` is what the form answered. Without it, the form was not reached in time. */
export interface Delivery {
  ok: boolean;
  status?: number;
}

export interface ContactDeps {
  /** Null when no form is configured. Resolves to whether the form accepted the message. */
  deliver: ((request: ContactRequest) => Promise<Delivery>) | null;
  /** Counts the message before the delivery. False means there is no room, or nobody is counting. */
  spend: () => Promise<boolean>;
}

/** Posts like a browser form, which Google Forms and services such as Formspree accept. */
export function formDelivery(
  url: string,
  fields: string | undefined,
  send: typeof fetch = (...args) => fetch(...args),
): ContactDeps['deliver'] {
  const [name, email, message, ...rest] = (fields || 'name,email,message')
    .split(',')
    .map((f) => f.trim());
  if (!URL.canParse(url) || new URL(url).protocol !== 'https:') return null;
  if (!name || !email || !message || rest.length) return null;
  return async (request) => {
    try {
      const response = await send(url, {
        method: 'POST',
        headers: { accept: 'application/json' },
        body: new URLSearchParams({
          [name]: request.name,
          [email]: request.email,
          [message]: request.message,
        }),
        // A form that requires a login answers with a redirect. That is not a delivery.
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      await response.body?.cancel();
      return { ok: response.ok, status: response.status };
    } catch {
      return { ok: false };
    }
  };
}

export function createContactDeps(env: Env): ContactDeps {
  return {
    // The mock environment never reaches the real form, even with the secret set.
    deliver:
      env.ENVIRONMENT === 'mock'
        ? () => Promise.resolve({ ok: true })
        : env.CONTACT_FORM_URL
          ? formDelivery(env.CONTACT_FORM_URL, env.CONTACT_FORM_FIELDS)
          : null,
    async spend() {
      try {
        if (!env.USAGE) return false;
        return await env.USAGE.get(env.USAGE.idFromName('global')).spendMessage();
      } catch {
        return false;
      }
    },
  };
}
