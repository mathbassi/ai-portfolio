/** Said alone, these only silence the assistant: they are not a question. */
const COMMANDS = new Set(
  (
    'para pare parar espera espere chega pausa silencio calma obrigado obrigada ' +
    'stop wait pause quiet enough thanks ' +
    'detente alto basta callate gracias'
  ).split(' '),
);

/** So many words in the order of the answer are its echo, and not a coincidence. */
const LONG_ECHO = 3;

const tokens = (text: string) => text.split(/\s+/).filter((t) => /[\p{L}\p{N}]/u.test(t));
const normal = (token: string) =>
  token
    .normalize('NFD')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .toLowerCase();

export const isCommand = (text: string) => {
  const words = tokens(text).map(normal);
  return words.length > 0 && words.every((word) => COMMANDS.has(word));
};

/** What was heard from this word on. */
export const heardFrom = (text: string, start: number) => tokens(text).slice(start).join(' ');

/**
 * Whether somebody is talking over the assistant, and from which word. The microphone may also pick
 * up the voice of the assistant, so words that follow the text being read, in the same order, are
 * taken as an echo. `silenced`: somebody kept talking after the answer paused, so less proof is
 * enough. Null means nobody interrupted.
 */
export function interruptionStart(
  heard: string,
  spoken: string,
  final: boolean,
  silenced = false,
): number | null {
  const words = tokens(heard).map(normal);
  if (!words.length) return null;
  const read = tokens(spoken).map(normal);
  if (!read.length) return final || words.length >= 2 || isCommand(heard) ? 0 : null;

  const known = new Set(read);
  if (isCommand(heard) && (final || silenced) && !words.some((word) => known.has(word))) return 0;

  const pairs = new Set(read.slice(1).map((word, i) => `${read[i]} ${word}`));
  const follows = (i: number) => pairs.has(`${words[i - 1]} ${words[i]}`);
  const echo = words.map((word, i) =>
    words.length === 1 ? known.has(word) : follows(i) || follows(i + 1),
  );

  // The stretch at the end that looks least like the answer.
  let start = words.length;
  let best = 0;
  let sum = 0;
  for (let i = words.length - 1; i >= 0; i--) {
    const word = words[i]!;
    // Words of the answer out of order, and very short ones, prove less.
    sum += echo[i] ? -1 : known.has(word) || word.length < 3 ? 0.5 : 1;
    if (sum >= best && !echo[i]) [best, start] = [sum, i];
  }
  // Over the speakers an echo is often misheard, and a few strange words prove nothing.
  if (!silenced) return best >= (final ? 3 : 4) ? start : null;
  if (!final && best < 1) return null;
  // Cutting the first words of the request is worse than letting in a stray word of the echo.
  const own = echo.indexOf(false);
  return own >= LONG_ECHO ? own : 0;
}
