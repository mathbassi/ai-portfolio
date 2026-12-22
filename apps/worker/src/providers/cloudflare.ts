import { readSse } from '@portfolio/shared';
import { parseChunk, ThinkFilter, ToolCallBuffer, toProviderError } from './chunks';
import { collect, type LLMEvent, type LLMProvider, type LLMRequest } from './types';

/** The part of the Workers AI binding in use, for any model name. */
export interface AiRunner {
  run(
    model: string,
    inputs: Record<string, unknown>,
    options?: { signal?: AbortSignal },
  ): Promise<unknown>;
}

export class CloudflareAIProvider implements LLMProvider {
  readonly source = 'ai';

  constructor(
    private readonly ai: AiRunner,
    readonly model: string,
  ) {}

  generate(request: LLMRequest) {
    return collect(this.stream(request));
  }

  async *stream(request: LLMRequest): AsyncGenerator<LLMEvent> {
    const think = new ThinkFilter();
    const tools = new ToolCallBuffer();
    let usage: LLMEvent | undefined;

    const read = function* (raw: unknown): Generator<LLMEvent> {
      const chunk = parseChunk(raw);
      tools.add(chunk.tools);
      if (chunk.usage) usage = { type: 'usage', usage: chunk.usage };
      const { text, reset } = think.push(chunk.text);
      if (reset) yield { type: 'reset' };
      if (text) yield { type: 'text', text };
    };

    try {
      const result = await this.ai.run(
        this.model,
        {
          messages: request.messages,
          ...(request.tools?.length ? { tools: request.tools, tool_choice: 'auto' } : {}),
          max_completion_tokens: request.maxTokens,
          temperature: request.temperature,
          stream: true,
          stream_options: { include_usage: true },
          // Present in @cloudflare/workers-types but not explained in the public docs.
          // Reasoning would use most of the token limit. If it is ignored, the
          // reasoning fields and <think> blocks are still dropped by the parser.
          chat_template_kwargs: { enable_thinking: false },
        },
        request.signal ? { signal: request.signal } : {},
      );
      if (result instanceof ReadableStream) {
        for await (const data of readSse(result as ReadableStream<Uint8Array>)) {
          if (data === '[DONE]') break;
          let raw: unknown;
          try {
            raw = JSON.parse(data);
          } catch {
            continue;
          }
          yield* read(raw);
        }
      } else {
        yield* read(result);
      }
      const { text } = think.push('', true);
      if (text) yield { type: 'text', text };
      for (const call of tools.finish()) yield { type: 'tool_call', ...call };
      if (usage) yield usage;
    } catch (error) {
      throw toProviderError(error);
    }
  }
}
