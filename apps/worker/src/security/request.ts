import { LIMITS, type ErrorCode } from '@portfolio/shared';
import type { z } from 'zod';
import type { Config } from '../env';

export class ApiError extends Error {
  constructor(
    readonly status: 400 | 403 | 404 | 413 | 415 | 429 | 500 | 503,
    readonly code: ErrorCode,
  ) {
    super(code);
  }
}

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

/** Browsers always send Origin on POST. Other clients can forge it; the rate limit is for them. */
export function checkOrigin(request: Request, config: Config) {
  const origin = request.headers.get('origin');
  if (!origin || !URL.canParse(origin)) throw new ApiError(403, 'invalid_request');
  const url = new URL(origin);
  const allowed =
    url.origin === new URL(request.url).origin ||
    config.allowedOrigins.includes(url.origin) ||
    (config.allowLocalhost && LOCAL_HOSTS.includes(url.hostname));
  if (!allowed) throw new ApiError(403, 'invalid_request');
}

/** Counts bytes while reading, because Content-Length can be missing or false. */
async function readLimited(request: Request, limit: number): Promise<string> {
  if (Number(request.headers.get('content-length')) > limit) {
    throw new ApiError(413, 'payload_too_large');
  }
  if (!request.body) return '';
  const reader = (request.body as ReadableStream<Uint8Array>).getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => undefined);
      throw new ApiError(413, 'payload_too_large');
    }
    text += decoder.decode(value, { stream: true });
  }
}

export async function readJson<S extends z.ZodType>(
  request: Request,
  schema: S,
): Promise<z.output<S>> {
  if (!/^application\/json\s*(;|$)/i.test(request.headers.get('content-type') ?? '')) {
    throw new ApiError(415, 'invalid_request');
  }
  const body = await readLimited(request, LIMITS.bodyBytes);
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    throw new ApiError(400, 'invalid_request');
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new ApiError(400, 'invalid_request');
  return parsed.data;
}
