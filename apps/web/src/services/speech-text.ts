/** Markdown and symbols that sound wrong when read aloud are removed. */
export const speakable = (markdown: string) =>
  markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/^\s*(?:[-*+]|\d+\.)\s+/gm, '')
    .replace(/[*_`#>|~]/g, '')
    .replace(/\s*\n+\s*/g, '. ')
    .replace(/([.!?:;,])\s*\.(?=\s|$)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();

/** Natural blocks: whole sentences, split at commas or spaces only when too long. */
export function splitForSpeech(text: string, max = 180): string[] {
  const blocks: string[] = [];
  let current = '';
  const push = (piece: string) => {
    if (`${current} ${piece}`.trim().length <= max) {
      current = `${current} ${piece}`.trim();
      return;
    }
    if (current) blocks.push(current);
    current = piece;
    while (current.length > max) {
      const comma = current.lastIndexOf(', ', max);
      const space = current.lastIndexOf(' ', max);
      const cut = comma > max / 3 ? comma + 1 : space > 0 ? space : max;
      blocks.push(current.slice(0, cut).trim());
      current = current.slice(cut).trim();
    }
  };
  // A full stop only ends a sentence when followed by a space, so "Node.js" stays whole.
  text.split(/(?<=[.!?])\s+/).forEach(push);
  if (current) blocks.push(current);
  return blocks.filter(Boolean);
}

export function pickVoice<V extends Pick<SpeechSynthesisVoice, 'lang' | 'name' | 'localService'>>(
  voices: readonly V[],
  locale: string,
): V | undefined {
  const tag = (v: V) => v.lang.replace('_', '-').toLowerCase();
  const wanted = locale.toLowerCase();
  const base = wanted.split('-')[0]!;
  const score = (v: V) =>
    (tag(v) === wanted ? 10 : 0) +
    (/natural|neural|online|premium|enhanced/i.test(v.name) ? 4 : 0) +
    (/google/i.test(v.name) ? 2 : 0) +
    (v.localService ? 1 : 0);
  return voices.filter((v) => tag(v).startsWith(base)).sort((a, b) => score(b) - score(a))[0];
}

/** One syllable: when it sounds, how strongly, and where it is in the text. */
export interface Beat {
  at: number;
  strength: number;
  index: number;
}

const SYLLABLE = 0.165;
const WORD_GAP = 0.045;

/** Estimated rhythm of a text read aloud at normal speed: syllables, stress and pauses. */
export function speechBeats(text: string): Beat[] {
  const beats: Beat[] = [];
  let at = 0.05;
  for (const word of text.matchAll(/[\p{L}\p{N}]+|[,;:]|[.!?]+(?=\s|$)/gu)) {
    if (/^[,;:]/.test(word[0])) at += 0.2;
    else if (/^[.!?]/.test(word[0])) at += 0.42;
    else {
      const vowels = [...word[0].matchAll(/[aeiouyà-æè-ïò-öù-ü]+|\p{N}/giu)];
      const syllables = vowels.length ? vowels : [{ index: 0 }];
      const stressed = Math.max(0, syllables.length - 2);
      syllables.forEach((syllable, i) => {
        const strong = i === stressed && word[0].length > 3;
        beats.push({
          at,
          strength: strong ? 1 : 0.45 + ((word.index + i * 3) % 4) * 0.08,
          index: word.index + syllable.index,
        });
        at += SYLLABLE * (strong ? 1.25 : 0.95);
      });
      at += WORD_GAP;
    }
  }
  return beats;
}
