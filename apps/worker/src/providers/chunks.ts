import { ProviderError, type LLMUsage } from './types';

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export interface ToolFragment {
  index: number;
  name?: string;
  arguments?: unknown;
}
export interface ParsedChunk {
  text: string;
  tools: ToolFragment[];
  usage?: LLMUsage;
}

/**
 * Codes from developers.cloudflare.com/workers-ai/platform/errors: 3036 daily
 * free allocation used, 3040 out of capacity, 3007 timeout.
 */
export function toProviderError(error: unknown): ProviderError {
  if (error instanceof ProviderError) return error;
  const message = error instanceof Error ? error.message : JSON.stringify(error ?? '');
  if (/\b3036\b|daily free allocation/i.test(message)) return new ProviderError('quota_exhausted');
  if (/\b3040\b|capacity|\b429\b/i.test(message)) return new ProviderError('busy');
  if (/\b(3007|408)\b|time(d )?\s?out/i.test(message)) return new ProviderError('timeout');
  return new ProviderError('provider_unavailable');
}

function readTools(value: unknown): ToolFragment[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isObject).map((item, position) => {
    const source = isObject(item.function) ? item.function : item;
    return {
      index: typeof item.index === 'number' ? item.index : position,
      ...(typeof source.name === 'string' && source.name ? { name: source.name } : {}),
      ...(source.arguments != null ? { arguments: source.arguments } : {}),
    };
  });
}

function readUsage(value: unknown): LLMUsage | undefined {
  if (!isObject(value)) return undefined;
  const { prompt_tokens: input, completion_tokens: output } = value;
  if (typeof input !== 'number' || typeof output !== 'number') return undefined;
  return { promptTokens: input, completionTokens: output };
}

/**
 * The stream format is not documented per model. Workers AI uses either
 * `{ response, tool_calls, usage }` or OpenAI style `choices[].delta`, so both are
 * read. Reasoning fields are ignored on purpose.
 */
export function parseChunk(raw: unknown): ParsedChunk {
  if (!isObject(raw)) return { text: '', tools: [] };
  const failure =
    raw.error ?? (Array.isArray(raw.errors) && raw.errors.length ? raw.errors : undefined);
  if (failure) throw toProviderError(failure);
  const choice: unknown = Array.isArray(raw.choices) ? raw.choices[0] : undefined;
  let source: Json = raw;
  let text = raw.response;
  if (isObject(choice)) {
    source = isObject(choice.delta) ? choice.delta : isObject(choice.message) ? choice.message : {};
    text = source.content;
  }
  const usage = readUsage(raw.usage);
  return {
    text: typeof text === 'string' ? text : typeof text === 'number' ? String(text) : '',
    tools: readTools(source.tool_calls),
    ...(usage ? { usage } : {}),
  };
}

/** Joins tool calls whose arguments arrive in pieces. */
export class ToolCallBuffer {
  private calls = new Map<number, { name: string; json: string; value?: unknown }>();

  add(fragments: ToolFragment[]) {
    for (const fragment of fragments) {
      const call = this.calls.get(fragment.index) ?? { name: '', json: '' };
      if (fragment.name) call.name = fragment.name;
      if (typeof fragment.arguments === 'string') call.json += fragment.arguments;
      else if (fragment.arguments !== undefined) call.value = fragment.arguments;
      this.calls.set(fragment.index, call);
    }
  }

  finish(): { name: string; arguments: unknown }[] {
    return [...this.calls.values()].map(({ name, json, value }) => {
      if (value !== undefined) return { name, arguments: value };
      try {
        return { name, arguments: json.trim() ? (JSON.parse(json) as unknown) : {} };
      } catch {
        // Not an object, so validateToolCall refuses it.
        return { name, arguments: json };
      }
    });
  }
}

const OPEN = '<think>';
const CLOSE = '</think>';

/** Removes `<think>` blocks even when the tags are split across chunks. */
export class ThinkFilter {
  private buffer = '';
  private thinking = false;

  /** `reset` is true when a lone closing tag shows that earlier text was reasoning. */
  push(chunk: string, last = false): { text: string; reset: boolean } {
    this.buffer += chunk;
    let text = '';
    let reset = false;
    for (;;) {
      const open = this.thinking ? -1 : this.buffer.indexOf(OPEN);
      const close = this.buffer.indexOf(CLOSE);
      if (close >= 0 && (open < 0 || close < open)) {
        if (!this.thinking) {
          text = '';
          reset = true;
        }
        this.thinking = false;
        this.buffer = this.buffer.slice(close + CLOSE.length);
      } else if (open >= 0) {
        text += this.buffer.slice(0, open);
        this.thinking = true;
        this.buffer = this.buffer.slice(open + OPEN.length);
      } else break;
    }
    const keep = last ? 0 : partialTag(this.buffer);
    if (!this.thinking) text += this.buffer.slice(0, this.buffer.length - keep);
    this.buffer = this.buffer.slice(this.buffer.length - keep);
    return { text, reset };
  }
}

/** Length of the longest suffix that could be the beginning of a tag. */
function partialTag(value: string): number {
  for (let size = Math.min(CLOSE.length - 1, value.length); size > 0; size -= 1) {
    const suffix = value.slice(-size);
    if (OPEN.startsWith(suffix) || CLOSE.startsWith(suffix)) return size;
  }
  return 0;
}
