import type { Env } from '../env';

/** "unknown" means a limiter failed: curated answers may go on, model calls may not. */
export type RateResult = 'ok' | 'limited' | 'unknown';

/** The key changes every day and is never logged or stored by the application. */
async function visitorKey(request: Request, env: Env): Promise<string> {
  const ip = request.headers.get('cf-connecting-ip') ?? 'none';
  const day = new Date().toISOString().slice(0, 10);
  const data = new TextEncoder().encode(`${env.IP_HASH_SALT ?? ''}|${day}|${ip}`);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return Array.from(digest.slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * First layer, per Cloudflare location and approximate. The session id comes from
 * the client, so it can only restrict further, never replace the limit by IP.
 */
export async function checkRate(request: Request, env: Env, scope: string): Promise<RateResult> {
  if (!env.RATE_LIMIT_IP || !env.RATE_LIMIT_SESSION) return 'unknown';
  try {
    const byIp = await env.RATE_LIMIT_IP.limit({
      key: `${scope}:${await visitorKey(request, env)}`,
    });
    if (!byIp.success) return 'limited';
    const session = request.headers.get('x-session-id');
    if (!session || !/^[\w-]{8,64}$/.test(session)) return 'ok';
    const bySession = await env.RATE_LIMIT_SESSION.limit({ key: `${scope}:${session}` });
    return bySession.success ? 'ok' : 'limited';
  } catch {
    return 'unknown';
  }
}
