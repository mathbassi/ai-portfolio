import {
  apiErrorSchema,
  readChatEvents,
  type ChatEvent,
  type ChatRequest,
  type ContactRequest,
  type ErrorCode,
  type SpeechRequest,
} from '@portfolio/shared';

export class ApiError extends Error {
  constructor(readonly code: ErrorCode) {
    super(code);
  }
}

/** Past this, silence is worse than the voice of the browser. */
const SPEECH_TIMEOUT = 14000;
const CONTACT_TIMEOUT = 15000;

/** Random and kept only for this tab. It identifies a session for rate limiting, not a person. */
function sessionId(): string {
  try {
    const saved = sessionStorage.getItem('session');
    if (saved) return saved;
    const id = crypto.randomUUID();
    sessionStorage.setItem('session', id);
    return id;
  } catch {
    return 'anonymous';
  }
}

async function post(path: string, body: unknown, signal: AbortSignal): Promise<Response> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-session-id': sessionId() },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) {
    const parsed = apiErrorSchema.safeParse(await response.json().catch(() => null));
    throw new ApiError(parsed.success ? parsed.data.error.code : 'provider_unavailable');
  }
  return response;
}

export async function* streamChat(
  request: ChatRequest,
  signal: AbortSignal,
): AsyncGenerator<ChatEvent> {
  const response = await post('/api/chat', request, signal);
  if (!response.body) throw new ApiError('provider_unavailable');
  yield* readChatEvents(response.body);
}

export async function requestSpeech(
  request: SpeechRequest,
  signal: AbortSignal,
): Promise<ArrayBuffer> {
  const limit = AbortSignal.any([signal, AbortSignal.timeout(SPEECH_TIMEOUT)]);
  const response = await post('/api/speech', request, limit);
  return response.arrayBuffer();
}

/** Resolves only when the message was accepted. */
export async function sendContact(request: ContactRequest): Promise<void> {
  await post('/api/contact', request, AbortSignal.timeout(CONTACT_TIMEOUT));
}
