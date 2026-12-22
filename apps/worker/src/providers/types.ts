import type { ErrorCode } from '@portfolio/shared';

export interface LLMMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LLMTool {
  type: 'function';
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

export interface LLMRequest {
  messages: LLMMessage[];
  tools?: LLMTool[];
  maxTokens: number;
  temperature: number;
  signal?: AbortSignal;
  /** Visitor's question as typed. Only the mock reads it, for its test triggers. */
  question: string;
  /** Verified answer from the knowledge base, used by the mock and the fallback. */
  curated: string;
}

export interface LLMUsage {
  promptTokens: number;
  completionTokens: number;
}

export type LLMEvent =
  | { type: 'text'; text: string }
  /** What was sent so far turned out to be reasoning and must be discarded. */
  | { type: 'reset' }
  | { type: 'tool_call'; name: string; arguments: unknown }
  | { type: 'usage'; usage: LLMUsage };

export interface LLMResponse {
  text: string;
  toolCalls: { name: string; arguments: unknown }[];
  usage?: LLMUsage;
}

export interface LLMProvider {
  readonly source: 'ai' | 'mock' | 'fallback';
  readonly model: string | null;
  generate(request: LLMRequest): Promise<LLMResponse>;
  stream(request: LLMRequest): AsyncIterable<LLMEvent>;
}

export class ProviderError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string = code,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

export async function collect(events: AsyncIterable<LLMEvent>): Promise<LLMResponse> {
  const response: LLMResponse = { text: '', toolCalls: [] };
  for await (const event of events) {
    if (event.type === 'text') response.text += event.text;
    else if (event.type === 'reset') response.text = '';
    else if (event.type === 'usage') response.usage = event.usage;
    else response.toolCalls.push({ name: event.name, arguments: event.arguments });
  }
  return response;
}
