import { knowledge, normalize, type Locale } from '@portfolio/shared';
import { ASSISTANT_RULES, RULES } from '../prompts/system';

export interface ValidatedText {
  text: string;
  calls: { name: unknown; arguments: unknown }[];
  /** The answer repeats the system prompt and must be discarded. */
  leaked: boolean;
}

const MAX_HELD = 2000;
const LEAK_WORDS = 8;
/** The rules ask for these sentences, so an honest answer may repeat them. */
const REQUESTED = [
  'information is not in the public',
  'not proof that he',
  'matheus developed you',
];
/** Elements whose content is dropped along with the tags. */
const BLOCKS = ['script', 'style', 'tool_call', 'think', 'knowledge'];

const stripScheme = (url: string) =>
  url
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .replace(/\/$/, '')
    .toLowerCase();
const registered = new Set(
  [
    knowledge.contact.linkedin,
    knowledge.contact.github,
    ...knowledge.projects.flatMap((p) => [p.repository, p.demo]),
    ...knowledge.certifications.map((c) => c.url),
  ]
    .filter((url) => !!url)
    .map((url) => stripScheme(url!)),
);
const isRegistered = (url: string) =>
  /^(https:\/\/|(?!\w+:))/i.test(url) && registered.has(stripScheme(url));

const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
const URL_LIKE =
  /\b(?:(?:https?|ftp|javascript|data|file):|www\.)[^\s)\]}>"']+|(?<![\p{L}\p{N}_@.-])(?:[\p{L}\p{N}-]+\.)+\p{L}{2,}(?![\p{L}\p{N}_])(?:[/:?#][^\s)\]}>"']*)?/giu;
/** Dotted words that are not addresses: names, files (no such domains exist) and "end.Next". */
const NOT_A_DOMAIN =
  /^(?:asp|ado|vb|ml)\.net$|^[^/:?#]+\.(?:js|ts|jsx|tsx|json|ya?ml|html|css|csv|java|cs)$/i;
const MISSING_SPACE = /^(?:\d+\.)*[^/:?#.]+\.\p{Lu}\p{Ll}+$/u;

function cleanPlain(value: string): string {
  return value
    .replace(EMAIL, (email) =>
      email.toLowerCase() === knowledge.contact.email?.toLowerCase() ? email : '',
    )
    .replace(URL_LIKE, (match) => {
      const url = match.replace(/[.,;:!?]+$/, '');
      const harmless = isRegistered(url) || NOT_A_DOMAIN.test(url) || MISSING_SPACE.test(url);
      return harmless ? match : match.slice(url.length);
    })
    .replace(/\p{Emoji_Presentation}\uFE0F?/gu, '');
}

/** Only ids with a hyphen: a single word could be ordinary text. */
const PROJECT_ID = new RegExp(
  `(?<![\\w/-])(?:${knowledge.projects
    .map((p) => p.id)
    .filter((id) => id.includes('-'))
    .join('|')})(?![\\w/-])`,
  'g',
);

const shingles = (words: string[]) =>
  words.slice(LEAK_WORDS - 1).map((_, i) => words.slice(i, i + LEAK_WORDS).join(' '));
const ruleShingles = new Set(
  // The first line says who the assistant is, which it may tell anyone.
  // The facts about the assistant are not here for the same reason.
  [...RULES.split('\n').slice(1), ...ASSISTANT_RULES.split('\n')]
    .flatMap((line) => shingles(normalize(line).split(' ')))
    .filter((s) => !REQUESTED.some((phrase) => s.includes(phrase))),
);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/** Accepts the documented contract and the usual variations models write. */
function asToolCall(json: string): { name: unknown; arguments: unknown } | undefined {
  try {
    const value: unknown = JSON.parse(json);
    if (!isObject(value)) return undefined;
    const source = isObject(value.function) ? value.function : value;
    const name = source.tool ?? source.name;
    if (typeof name !== 'string') return undefined;
    return { name, arguments: source.arguments ?? source.parameters ?? {} };
  } catch {
    return undefined;
  }
}

/** Index after the brace that closes the one at `start`, or -1. */
function closingBrace(text: string, start: number): number {
  let depth = 0;
  let quoted = false;
  for (let i = start; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '\\') i += 1;
      else if (char === '"') quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === '{') depth += 1;
    else if (char === '}' && --depth === 0) return i + 1;
  }
  return -1;
}

/**
 * Cleans the model's text while it streams. Anything that may still become a tag,
 * a link or a tool call is held back until it is complete, so it never reaches the
 * browser first and gets removed later.
 */
export class ResponseValidator {
  constructor(private readonly locale: Locale = 'pt-BR') {}

  /** The prompt asks for titles, but the model sometimes writes the id of a project. */
  private clean(value: string): string {
    return cleanPlain(value).replace(
      PROJECT_ID,
      (id) => knowledge.projects.find((p) => p.id === id)?.title[this.locale] ?? id,
    );
  }

  private buffer = '';
  private tail: string[] = [];

  push(chunk: string): ValidatedText {
    this.buffer += chunk;
    return this.take(this.buffer.length > MAX_HELD);
  }

  end(): ValidatedText {
    return this.take(true);
  }

  private take(final: boolean): ValidatedText {
    const calls: ValidatedText['calls'] = [];
    let text = '';
    while (this.buffer) {
      const start = this.buffer.search(/[{[]|<(?=[a-z/!])|```/i);
      if (start < 0) {
        const cut = final ? this.buffer.length : this.buffer.search(/\S*$/);
        text += this.clean(this.buffer.slice(0, cut));
        this.buffer = this.buffer.slice(cut);
        break;
      }
      text += this.clean(this.buffer.slice(0, start));
      this.buffer = this.buffer.slice(start);
      const step = this.construct(final, calls);
      if (!step) break;
      text += step.text;
      this.buffer = this.buffer.slice(step.length);
    }
    const leaked = this.repeatsRules(text);
    return { text: leaked ? '' : text, calls, leaked };
  }

  /** Reads the construct at the start of the buffer; undefined means "wait for more". */
  private construct(
    final: boolean,
    calls: ValidatedText['calls'],
  ): { text: string; length: number } | undefined {
    const rest = this.buffer;
    const incomplete = final ? { text: '', length: rest.length } : undefined;

    if (rest[0] === '`') {
      const fence = /^```\w*(\s|$)/.exec(rest);
      if (!final && !/^```\w*\s/.test(rest))
        return /^```\w*$/.test(rest) ? undefined : { text: '', length: 3 };
      return { text: '', length: fence ? fence[0].length : 3 };
    }

    if (rest[0] === '{') {
      const end = closingBrace(rest, 0);
      if (end < 0) return incomplete;
      const json = rest.slice(0, end);
      const call = asToolCall(json);
      if (call) calls.push(call);
      const isData = call || /^\{\s*("|\})/.test(json);
      return { text: isData ? '' : this.clean(json), length: end };
    }

    if (rest[0] === '<') {
      const end = rest.indexOf('>');
      if (end < 0) return incomplete;
      const name = /^<([a-z_]+)/i.exec(rest)?.[1]?.toLowerCase();
      if (!name || !BLOCKS.includes(name)) return { text: '', length: end + 1 };
      const closing = `</${name}>`;
      const close = rest.toLowerCase().indexOf(closing);
      if (close < 0) return incomplete;
      const call = name === 'tool_call' ? asToolCall(rest.slice(end + 1, close)) : undefined;
      if (call) calls.push(call);
      return { text: '', length: close + closing.length };
    }

    // "[": a list of tool calls, a Markdown link or just a bracket.
    const list = /^\[\s*(?=\{)/.exec(rest);
    if (list) return { text: '', length: list[0].length };
    const link = /^\[([^\]\n]*)\]\(([^)\s]*)[^)]*\)/.exec(rest);
    if (link) {
      const [whole, label = '', url = ''] = link;
      return { text: isRegistered(url) ? whole : this.clean(label), length: whole.length };
    }
    if (!final && /^\[[^\]\n]*(\](\([^)\n]*)?)?$/.test(rest)) return undefined;
    return { text: '[', length: 1 };
  }

  private repeatsRules(text: string): boolean {
    const words = normalize(text).split(' ').filter(Boolean);
    const all = [...this.tail, ...words];
    this.tail = all.slice(-(LEAK_WORDS - 1));
    return shingles(all).some((s) => ruleShingles.has(s));
  }
}
