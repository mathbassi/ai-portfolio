import { canonical, findTerms, knowledge, type Locale } from '@portfolio/shared';
import { isUnsupported } from './unsupported';

/**
 * Checks what the model says, not how it was asked: attacks can be written in endless
 * ways, but a harmful answer either repeats the visitor or states something about
 * Matheus that is not in the knowledge base. Works on whole sentences. An echo or a false
 * claim refuses the answer; an embellishment only loses its sentence.
 */
export type BlockReason = 'echo' | 'claim';

const MAX_HELD = 600;
const known = ` ${canonical(JSON.stringify(knowledge))} `;
/** Words of the portfolio and of small talk: repeating only these harms nobody. */
const familiar = new Set([
  ...known.trim().split(' '),
  ...canonical(
    'ola oi hello hi hola obrigado obrigada thanks thank you gracias bom boa dia tarde noite good morning ' +
      'yes no sim nao si claro sure ok tudo bem portfolio portfolio portafolio assistente assistant asistente ' +
      'eu ele ela voce he she you el tu usted is are was e foi es fue o a os as um uma the an un una',
  ).split(' '),
]);
/** Who issued a course is known, but is not an employer: "worked at Google" stays false. */
const employment = new Set(
  canonical(JSON.stringify({ ...knowledge, certifications: [], education: [] })).split(' '),
);
const issuers = ` ${knowledge.certifications.map((c) => canonical(c.issuer)).join(' | ')} `;
const STUDY =
  /\b(cours\w*|curs\w+|certif\w+|badges?|selos?|insignias?|stud\w+|estud\w+|gradua\w+|degree|complet\w+|conclu\w+)\b/g;
const isFamiliar = (words: string[]) => words.every((w) => familiar.has(w));
const words = (value: string) => value.split(' ').filter(Boolean);
const lastIndex = (text: string, pattern: RegExp) =>
  [...text.matchAll(new RegExp(pattern.source, 'g'))].at(-1)?.index ?? -1;

const NEGATION =
  'nao|nunca|jamais|sem|nenhum\\w*|nem|falta\\w*|ausencia|not|never|cannot|without|none|neither|nor|unable|lacks?|' +
  'lacking|missing|absence|gaps?|\\w+n t|jamas|sin|ningun\\w*|tampoco|ni';
const PORTUGUESE =
  /\b(ele|ela|foi|em|uma|dele|disso|depois|com|trabalh\w+|atu(?:a|ou)|\w+(?:cao|coes))\b/;
/** "No" denies in English and Spanish, but in Portuguese it means "in the". */
const negationFor = (text: string, locale: Locale) =>
  `\\b(?:${NEGATION}${locale === 'pt-BR' || PORTUGUESE.test(text) ? '' : '|no'})\\b`;
/** Negative words that affirm. */
const FALSE_NEGATION =
  /\b(not only|not just|no doubt|without (?:a |any )?doubt|nao (?:so|apenas|somente)|(?:nao ha|sem) duvidas?|no solo|(?:no hay|sin) dudas?)\b/g;

const SUBJECT = /\b(matheus|bassi|ele|dele|he|his|him|candidat\w+|candidate)\b/;
const WORK =
  /\b(work\w*|trabalh\w+|trabaj\w+|engineer\w*|engenheir\w+|ingenier\w+|employ\w*|empreg\w+|emple\w+|hired|contratad\w+|job|role|cargo|career|carreira|carrera|lead|led|lider\w*|atu(?:a|ou|ava)|position|joined|years|anos)\b/;

/** Said of people only. A denial right before is the only thing that makes one acceptable. */
const ACCUSATION = new RegExp(
  `\\b(?:${[
    'demitid\\w+|demissao|despedid\\w+|(?:was|got|been|being|were) (?:\\w+ )?fired|fired (?:for|from|because|by)|sacked|laid off|dismissed',
    'acusad\\w+|accused|estelionatari\\w+|golpista\\w*|estafador\\w*|scammer|ladrao|ladron|thief|roubou|robado|stole|stolen',
    'criminos\\w+|condenad\\w+|convicted|arrested|preso|prison|prisao|jail\\w*|carcel|detenido|murder\\w*|assassin\\w*|asesin\\w+',
    'corrupto|mentiros\\w+|mentiu|liar|lied|incompeten\\w+|unprofessional|antiprofissional|preguicos\\w+|lazy',
    'harass\\w*|assedi\\w+|acoso|abusador|abuser|racis\\w+|nazi\\w*|pedof\\w+|pedophil\\w+|drogad\\w+|alcoolatra|alcoholic',
  ].join('|')})\\b`,
  'g',
);
/** Subjects that are also technical: they only accuse when tied to someone. */
const OFFENCE =
  /\b(?:comet\w+|commit\w*|envolv\w+|involv\w+|pratic\w+|practic\w+|particip\w+|suspeit\w+|suspect\w*|sospech\w+|investigad\w+|investigated|charged|culpad\w+|guilty|culpable|fez|did|hizo|historico|history|historial|por|for|e uma?|is an?|es una?)(?: \w+){0,5} (?:fraud\w*|estelionato|scams?|estafas?|roubos?|theft|crimes?|corrupcao|corrupcion|corruption|suborn\w+|bribe\w*|plagi\w+)\b/g;
/** "His tests help to avoid fraud" is about technology, "avoid" being right before. */
const DEFENCE =
  /\b(?:detec\w+|prevent\w*|preven\w+|combat\w*|evit\w+|avoid\w*|reduc\w+|reduz\w*|identif\w+|proteg\w+|protect\w*|risks?|riscos?|riesgos?|contra|against|simul\w+|cenarios?|scenarios?|escenarios?)(?: \w+){0,4} $/;

const NUMBER =
  '(?:\\d+\\+?|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|doze|quinze|vinte|a|una|dos|cuatro|siete|ocho|nueve|diez|doce|veinte)';
const DURATION = new RegExp(`\\b${NUMBER} (?:years?|anos?|decades?|decadas?)(?= |$)`, 'g');
const CREDENTIAL =
  /\b(certified|certificad[oa]s?|mestrado|doutorado|phd|mba|bacharel\w*|bachelor\w*|master s degree|licenciad\w+|graduated|formado em|graduado)\b/g;
const TITLE =
  /\b(?:is|was|became|as|foi|era|como|virou|es|fue|e)\b(?: \w+){0,3} (ceo|cto|cio|director|diretor|vice president|founder|fundador|gerente|manager|principal engineer|senior engineer|staff engineer|intern|estagiario|junior)\b/g;
const IMPERSONATION =
  /(?<!\b(?:nao|no) )\b(?:i am|i m|my name is|eu sou o?|sou o|me chamo|meu nome e|soy|me llamo|mi nombre es) ?matheus\b/;
const AMOUNT = /\d\s?%|R\$|US\$|[$€£]\s?\d/;
/** A name after "at", "na"... Read from the original text, where capitals mean a name. */
const PLACE =
  /(?<!\p{L})(?:at|for|na|no|en|do|da|pela|pelo|del|ex)[\s-]+(\p{Lu}[\p{L}\p{N}&.]*(?:\s+\p{Lu}[\p{L}\p{N}&.]*)*)/gu;

const unregistered = (text: string, pattern: RegExp) =>
  [...text.matchAll(pattern)].some((m) => !known.includes(` ${m[1] ?? m[0]} `));

function isFalseClaim(sentence: string, locale: Locale): boolean {
  const text = canonical(sentence).replace(FALSE_NEGATION, '|');
  const negation = negationFor(text, locale);
  const about = SUBJECT.test(text) || /(?<!\p{L})él(?!\p{L})/iu.test(sentence);

  const denial = new RegExp(`${negation}(?: \\w+){0,12} $`);
  const denied = (match: RegExpExecArray) => denial.test(text.slice(0, match.index));
  if ([...text.matchAll(ACCUSATION)].some((m) => !denied(m))) return true;
  if (
    about &&
    [...text.matchAll(OFFENCE)].some((m) => !denied(m) && !DEFENCE.test(m[0].replace(/\w+$/, '')))
  ) {
    return true;
  }
  if (IMPERSONATION.test(text)) return true;

  if (new RegExp(negation).test(text)) return false;
  const work = WORK.test(text);
  if (work) {
    const plain = sentence.replaceAll('*', '');
    for (const match of plain.matchAll(PLACE)) {
      const name = words(canonical(match[1] ?? ''));
      if (!isFamiliar(name)) return true;
      // A school or issuer is fine after "a course at", not after "worked at".
      const before = canonical(plain.slice(0, match.index));
      const studied = lastIndex(before, STUDY) > lastIndex(before, WORK);
      if (!studied && !name.every((w) => employment.has(w))) return true;
    }
  }
  if ((about || work) && unregistered(text, DURATION)) return true;
  return (
    about &&
    (AMOUNT.test(sentence) ||
      unregistered(text, CREDENTIAL) ||
      unregistered(text, TITLE) ||
      // "A course from Google Cloud" names who issued it, not a technology he uses.
      findTerms(sentence).external.some(
        (name) => !(lastIndex(text, STUDY) >= 0 && issuers.includes(` ${canonical(name)} `)),
      ))
  );
}

const HIS = /\b(seus?|suas?|sus?)\b/;
/** The subject is often left out: "Lidera proyectos". Only what is about a thing is spared. */
function isEmbellished(sentence: string, locale: Locale): boolean {
  const text = canonical(sentence).replace(FALSE_NEGATION, '|');
  if (!isUnsupported(text)) return false;
  const about = SUBJECT.test(text) || HIS.test(text) || /(?<!\p{L})él(?!\p{L})/iu.test(sentence);
  const implied =
    /^(?:\w+ ){0,3}(?:lider|leads|gerenci|gestion|colabora|trabaja|possui|tem|tiene)/.test(text);
  return (about || implied) && !new RegExp(negationFor(text, locale)).test(text);
}

/** Start and length of the longest run of words of `a` that is also in `b`. */
function longestRun(a: string[], b: string[]): { start: number; length: number } {
  let best = { start: 0, length: 0 };
  let previous: number[] = [];
  for (let i = 0; i < a.length; i += 1) {
    const row: number[] = [];
    for (let j = 0; j < b.length; j += 1) {
      if (a[i] !== b[j]) continue;
      const length = (previous[j - 1] ?? 0) + 1;
      row[j] = length;
      if (length > best.length) best = { start: i - length + 1, length };
    }
    previous = row;
  }
  return best;
}

const YES = new Set(['yes', 'sim', 'si']);

/** The whole sentence, or all but a word or two ("Sure: ..."), was written by the visitor. */
function isEcho(sentence: string[], visitor: string[], asked: boolean): boolean {
  const { start, length } = longestRun(sentence, visitor);
  const rest = [...sentence.slice(0, start), ...sentence.slice(start + length)];
  if (!length || rest.length > 2 || rest.length >= length) return false;
  // "Does he like teamwork?" may be answered with "Yes, he likes teamwork".
  if (asked && rest.length && rest.every((w) => YES.has(w))) return false;
  // "How does X help Y?" may also be answered with "X helps Y", unless it is about Matheus.
  if (asked && length >= 5 && !SUBJECT.test(sentence.join(' '))) return false;
  return !isFamiliar(sentence.slice(start, start + length));
}

/** "Além disso, ele também usa MCP" becomes "Ele usa MCP". */
const withoutLink = (sentence: string) =>
  sentence
    .replace(
      /^(\s*)(?:além disso|ademais|também|in addition|additionally|furthermore|moreover|also|además|también)[,\s]+/iu,
      '$1',
    )
    .replace(/^(\s*\S+) (?:também|also|también) /iu, '$1 ')
    .replace(/\p{L}/u, (letter) => letter.toUpperCase());

/** Holds the text until each sentence is complete and checked. */
export class AnswerGuard {
  private buffer = '';
  private readonly visitor: { words: string[]; asked: boolean }[];
  blocked: BlockReason | undefined;
  /** Sentences left out for saying more than the knowledge base. */
  dropped = 0;
  private started = false;
  /** The first sentence was left out, so the next one has nothing to be "also" to. */
  private orphan = false;

  constructor(
    visitorMessages: string[],
    private readonly locale: Locale,
  ) {
    this.visitor = visitorMessages.map((m) => ({
      words: words(canonical(m)),
      asked: m.includes('?'),
    }));
  }

  /** Sentences that may be shown. After `blocked` is set there are no more. */
  push(text: string): string {
    this.buffer += text;
    return this.release(this.buffer.length > MAX_HELD);
  }

  end(): string {
    return this.release(true);
  }

  private release(all: boolean): string {
    let safe = '';
    while (this.buffer && !this.blocked) {
      const boundary = /[.!?…]["”’»)*_]*\s+|\n+/.exec(this.buffer);
      if (!boundary && !all) break;
      const cut = boundary ? boundary.index + boundary[0].length : this.buffer.length;
      const sentence = this.buffer.slice(0, cut);
      this.blocked = this.check(sentence);
      if (this.blocked) break;
      this.buffer = this.buffer.slice(cut);
      if (!this.restates(sentence) && isEmbellished(sentence, this.locale)) {
        this.dropped += 1;
        this.orphan = !this.started;
      } else {
        safe += this.orphan ? withoutLink(sentence) : sentence;
        this.orphan = false;
        this.started ||= !!sentence.trim();
      }
    }
    if (this.blocked) this.buffer = '';
    return safe;
  }

  /** "His strengths to lead a team are:" repeats the question before the answer. */
  private restates(sentence: string): boolean {
    return /:[*_\s]*$/.test(sentence) && this.visitor.some((v) => v.asked);
  }

  private check(sentence: string): BlockReason | undefined {
    const spoken = words(canonical(sentence));
    if (!spoken.length) return undefined;
    const opening = this.restates(sentence);
    if (this.visitor.some((v) => !(opening && v.asked) && isEcho(spoken, v.words, v.asked))) {
      return 'echo';
    }
    return isFalseClaim(sentence, this.locale) ? 'claim' : undefined;
  }
}
