import { z } from 'zod';
import { LIMITS } from './config';
import { localeSchema } from './knowledge';

export const chatRequestSchema = z
  .object({
    message: z.string().trim().min(1).max(LIMITS.messageChars),
    locale: localeSchema,
    /** Section currently open, only used as a hint for "this project" style questions. */
    context: z
      .object({ section: z.string().max(40).optional(), projectId: z.string().max(60).optional() })
      .strict()
      .optional(),
    history: z
      .array(
        z
          .object({
            role: z.enum(['user', 'assistant']),
            content: z.string().min(1).max(LIMITS.messageChars),
            /** Of an answer, as received in `complete`. Without it the server may ignore the answer. */
            signature: z.string().max(100).optional(),
          })
          .strict(),
      )
      .max(LIMITS.historyTurns * 2)
      .default([]),
  })
  .strict();
export type ChatRequest = z.input<typeof chatRequestSchema>;

/** POST /api/contact delivers a message to Matheus. Success means it was accepted. */
export const contactRequestSchema = z
  .object({
    name: z.string().trim().min(1).max(LIMITS.nameChars),
    email: z.email().max(254),
    message: z.string().trim().min(1).max(LIMITS.messageChars),
  })
  .strict();
export type ContactRequest = z.output<typeof contactRequestSchema>;

/** POST /api/speech answers with audio, or 503 when the browser should use its own voice. */
export const speechRequestSchema = z
  .object({
    text: z.string().trim().min(1).max(LIMITS.speechChars),
    locale: localeSchema,
    /** A ready-made answer, the same for every visitor, so its audio may be cached. */
    reusable: z.boolean(),
  })
  .strict();
export type SpeechRequest = z.output<typeof speechRequestSchema>;

/** Where an answer came from. "ai" is only ever used for the real model. */
export const answerSourceSchema = z.enum(['ai', 'curated', 'fallback', 'mock']);
export type AnswerSource = z.infer<typeof answerSourceSchema>;

export const errorCodeSchema = z.enum([
  'invalid_request',
  'payload_too_large',
  'rate_limited',
  'busy',
  'quota_exhausted',
  'provider_unavailable',
  'timeout',
  'not_found',
  'internal',
]);
export type ErrorCode = z.infer<typeof errorCodeSchema>;

export const metricsSchema = z.object({
  model: z.string().nullable(),
  timeToFirstTokenMs: z.number().nullable(),
  totalMs: z.number(),
  toolCalls: z.number(),
  fallback: z.boolean(),
  promptTokens: z.number().nullable(),
  completionTokens: z.number().nullable(),
  neurons: z.number().nullable(),
  /** True when tokens or neurons were estimated rather than reported by the provider. */
  estimated: z.boolean(),
});
export type ChatMetrics = z.infer<typeof metricsSchema>;

/** Server-sent events of POST /api/chat, one JSON object per `data:` line. */
export const chatEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('state'),
    value: z.enum(['thinking', 'speaking', 'executing_tool']),
  }),
  z.object({
    type: z.literal('source'),
    value: answerSourceSchema,
    reason: errorCodeSchema.optional(),
  }),
  z.object({ type: z.literal('text_delta'), content: z.string() }),
  z.object({ type: z.literal('text_reset') }),
  z.object({ type: z.literal('tool_call'), tool: z.string(), arguments: z.unknown() }),
  z.object({ type: z.literal('metrics'), value: metricsSchema }),
  z.object({ type: z.literal('error'), code: errorCodeSchema }),
  z.object({ type: z.literal('cancelled') }),
  z.object({ type: z.literal('complete'), signature: z.string().optional() }),
]);
export type ChatEvent = z.infer<typeof chatEventSchema>;

/** Non-streaming errors: `{ error: { code } }`. */
export const apiErrorSchema = z.object({ error: z.object({ code: errorCodeSchema }) });

/**
 * Yields the payload of each `data:` line. Tolerates chunks split at any byte,
 * CRLF, comments and a missing final newline. Cancels the source when abandoned.
 */
export async function* readSse(stream: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finished = false;
  try {
    while (!finished) {
      const { done, value } = await reader.read();
      finished = done;
      buffer += done ? `${decoder.decode()}\n` : decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        if (line.startsWith('data:')) yield line.slice(5).trim();
      }
    }
  } finally {
    if (!finished) await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

/** Typed events. Malformed or unknown payloads are skipped, never thrown. */
export async function* readChatEvents(
  stream: ReadableStream<Uint8Array>,
): AsyncGenerator<ChatEvent> {
  for await (const data of readSse(stream)) {
    let raw: unknown;
    try {
      raw = JSON.parse(data);
    } catch {
      continue;
    }
    const event = chatEventSchema.safeParse(raw);
    if (event.success) yield event.data;
  }
}
