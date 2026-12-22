/** Loud frames, out of the last ones, that count as a voice: about 200 ms of sound. */
const WINDOW = 8;
const VOICED = 5;
/** Speakers, drivers and the room keep the last syllables alive for a while after a pause. */
const ECHO_TAIL_MS = 400;
const PROBE_MS = 900;
const PROBE_VOICED = 6;
/** Silence without any recognised word before the answer goes on. */
const PATIENCE_MS = 2800;
const MAX_MISSES = 2;
const MIN_LOUDNESS = 0.012;
/** The echo may arrive this many frames after the sound that made it. */
const ECHO_FRAMES = 12;
/** A person has to be this much louder than the echo. */
const ABOVE_ECHO = 2;
/** Less than that is a hint: nothing stops, but the recogniser starts to listen. */
const HINT = 1.4;
const HINT_FRAMES = 2;
const HINT_MS = 1500;
/** The start of an answer, when it only measures the echo. */
const FIRST_MEASURE_MS = 1000;
const MEASURE_MS = 300;

/** What to do with the answer being read: silence it, take the visitor as speaking, or go on. */
export type BargeIn = 'pause' | 'hold' | 'resume' | null;

/**
 * Reacts to the sound of a voice, before there are words. With speakers the microphone also hears
 * the answer, so it learns how much of the played sound comes back and only reacts to what is
 * clearly above that. Then it pauses the answer and keeps listening: if the sound stops too, it
 * was an echo or a noise. What it learns about the room lasts from one answer to the next.
 */
export function createBargeIn() {
  let floor = 0.004;
  let strict = 1;
  let misses = 0;
  let state: 'watching' | 'probing' | 'holding' = 'watching';
  let since = 0;
  let measuredFrom: number | null = null;
  let recent: { loud: boolean; hint: boolean }[] = [];
  /** The answer is sounding and nothing suggests that somebody else is. */
  let alone = false;
  let hinted = -Infinity;
  let played: number[] = [];
  /** Microphone over playback. The voice of the browser cannot be measured, so it has its own. */
  const echo = { measured: 0, blind: 0 };
  const known = { measured: false, blind: false };

  const restart = () => {
    state = 'watching';
    recent = [];
    played = [];
  };
  const voiced = () => recent.filter((frame) => frame.loud).length;
  const hints = () => recent.filter((frame) => frame.hint).length;

  return {
    /** A new answer starts. */
    reset() {
      misses = 0;
      measuredFrom = null;
      restart();
    },
    /** Whether the microphone may carry a visitor, and not just the echo of the answer. */
    worthHearing: () => !alone,
    /** The answer is paused, but nobody knows yet by whom. */
    probing: () => state === 'probing',
    /** Somebody kept talking after the answer went silent. */
    holding: () => state === 'holding',
    /** The words proved that it was a person. */
    confirm() {
      strict = Math.max(1, strict * 0.8);
    },
    /**
     * Call at a steady rate of about 25 times per second. `audible`: the answer is sounding.
     * `playback`: how loud it is, or null when the browser does not tell.
     */
    step(loudness: number, now: number, audible: boolean, playback: number | null): BargeIn {
      alone = false;
      const quiet = Math.max(MIN_LOUDNESS, floor * 2.5) * strict;
      if (state === 'probing') {
        if (now - since > ECHO_TAIL_MS) recent.push({ loud: loudness > quiet, hint: false });
        if (now - since < PROBE_MS) return null;
        if (voiced() >= PROBE_VOICED) {
          state = 'holding';
          since = now;
          return 'hold';
        }
        misses++;
        strict = Math.min(3, strict * 1.25);
        restart();
        return 'resume';
      }
      if (state === 'holding') {
        if (loudness > quiet) since = now;
        if (now - since < PATIENCE_MS) return null;
        misses++;
        strict = Math.min(3, strict * 1.25);
        restart();
        return 'resume';
      }

      if (!audible) {
        floor += (loudness - floor) * (loudness < floor ? 0.3 : 0.02);
        recent = [];
        return null;
      }
      const kind = playback === null ? 'blind' : 'measured';
      played = [...played.slice(1 - ECHO_FRAMES), playback ?? 1];
      const source = Math.max(...played);
      const ratio = source > 0.005 ? loudness / source : 0;
      measuredFrom ??= now;
      alone = misses < MAX_MISSES && now - hinted > HINT_MS;
      if (now - measuredFrom < (known[kind] ? MEASURE_MS : FIRST_MEASURE_MS)) {
        echo[kind] = Math.max(echo[kind], ratio);
        return null;
      }
      known[kind] = true;

      const above = (times: number) =>
        loudness > Math.max(quiet, echo[kind] * source * times * strict);
      const loud = above(ABOVE_ECHO);
      recent = [...recent.slice(1 - WINDOW), { loud, hint: above(HINT) }];
      if (hints() >= HINT_FRAMES) {
        hinted = now;
        alone = false;
      }
      if (!loud) {
        const pace = ratio > echo[kind] ? 0.15 : 0.002;
        echo[kind] += (ratio - echo[kind]) * pace;
      }
      if (misses >= MAX_MISSES || voiced() < VOICED) return null;
      state = 'probing';
      since = now;
      recent = [];
      return 'pause';
    },
  };
}
