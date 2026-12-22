import { readConfig, type Env } from '../env';

/** "unknown" means a limiter failed: curated answers may go on, model calls may not. */
export type RateResult = 'ok' | 'limited' | 'unknown';

/** Requests of each visitor in the current minute. Kept in memory only, and dropped with it. */
export class MinuteCounter {
  private minute = 0;
  private hits = new Map<string, number>();

  take(key: string, limit: number, now: number): boolean {
    const minute = Math.floor(now / 60_000);
    if (minute !== this.minute) {
      this.minute = minute;
      this.hits.clear();
    }
    const hits = (this.hits.get(key) ?? 0) + 1;
    this.hits.set(key, hits);
    return hits <= limit;
  }
}

/** One IPv6 connection owns a whole /64, so changing the last half is the same visitor. */
export function network(ip: string): string {
  if (!ip.includes(':') || ip.includes('.')) return ip;
  const [head = '', tail] = ip.toLowerCase().split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const zeros = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length);
  return [...left, ...Array<string>(zeros).fill('0'), ...right]
    .slice(0, 4)
    .map((part) => part.replace(/^0+(?=.)/, ''))
    .join(':');
}

/** The key changes every day and is never logged or stored by the application. */
async function visitorKey(request: Request, env: Env): Promise<string> {
  const ip = network(request.headers.get('cf-connecting-ip') ?? 'none');
  const day = new Date().toISOString().slice(0, 10);
  const data = new TextEncoder().encode(`${env.IP_HASH_SALT ?? ''}|${day}|${ip}`);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return Array.from(digest.slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * The rate limit bindings come first: cheap, but each Cloudflare machine counts on its own.
 * The Durable Object then counts every request that is left. The session id comes from the
 * client, so it can only restrict further, never replace the limit by IP.
 */
export async function checkRate(request: Request, env: Env, scope: string): Promise<RateResult> {
  if (!env.RATE_LIMIT_IP || !env.RATE_LIMIT_SESSION || !env.USAGE) return 'unknown';
  try {
    const key = `${scope}:${await visitorKey(request, env)}`;
    if (!(await env.RATE_LIMIT_IP.limit({ key })).success) return 'limited';
    const session = request.headers.get('x-session-id');
    if (session && /^[\w-]{8,64}$/.test(session)) {
      const bySession = await env.RATE_LIMIT_SESSION.limit({ key: `${scope}:${session}` });
      if (!bySession.success) return 'limited';
    }
    const usage = env.USAGE.get(env.USAGE.idFromName('global'));
    return (await usage.takeRequest(key, readConfig(env).visitorPerMinute)) ? 'ok' : 'limited';
  } catch {
    return 'unknown';
  }
}
