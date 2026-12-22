import { describe, expect, it } from 'vitest';
import { createBargeIn } from './barge-in';

const FRAME = 40;
const syllables = (ms: number) => (Math.sin(ms / 40) > -0.5 ? 1 : 0.05);
/** The voice of the assistant: its own rhythm, louder and softer sentences. */
const answer = (ms: number) =>
  ms < 0 ? 0 : (Math.sin(ms / 55) > -0.4 ? 0.15 : 0.01) * (0.6 + 0.4 * Math.sin(ms / 900));

interface Room {
  /** How much of the played sound the microphone picks up, and how late. */
  echo?: number;
  delay?: number;
  /** The browser does not say how loud its voice is. */
  blind?: boolean;
  visitor?: (ms: number) => number;
  noise?: number;
}

/** Plays an answer in a room and lists the decisions, with their time. */
const play = (duration: number, room: Room, bargeIn = createBargeIn()) => {
  const { echo = 0, delay = 200, blind, visitor = () => 0, noise = 0.003 } = room;
  const events: { at: number; action: string }[] = [];
  /** Since when the recogniser is listening, or null. */
  let hearing: number | null = null;
  const sound: number[] = [];
  let silent = false;
  let position = 0;
  bargeIn.reset();
  for (let at = 0; at < duration; at += FRAME) {
    if (!silent) position += FRAME;
    sound.push(silent ? 0 : answer(position));
    const heard = (sound.at(-1 - Math.round(delay / FRAME)) ?? 0) * echo;
    const loudness = Math.hypot(heard, visitor(at), noise);
    const action = bargeIn.step(loudness, at, !silent, blind ? null : sound.at(-1)!);
    if (action) events.push({ at, action });
    hearing = bargeIn.worthHearing() ? (hearing ?? at) : null;
    if (action === 'pause') silent = true;
    if (action === 'resume') silent = false;
  }
  return Object.assign(events, { hearing });
};
const speaksFrom =
  (start: number, loudness: number, end = Infinity) =>
  (ms: number) =>
    ms > start && ms < end ? loudness * syllables(ms) : 0;
const actions = (events: { action: string }[]) => events.map((e) => e.action);

describe('barge-in', () => {
  it('silences the answer soon after the voice starts', () => {
    const [pause, hold] = play(5000, { visitor: speaksFrom(3000, 0.06) });
    expect(pause?.action).toBe('pause');
    expect(pause!.at - 3000).toBeLessThanOrEqual(360);
    expect(hold?.action).toBe('hold');
  });

  for (const blind of [false, true]) {
    for (const echo of [0.1, 0.4, 1]) {
      for (const delay of [80, 200, 360]) {
        const room = { blind, echo, delay };
        it(`never stops for its own voice: ${JSON.stringify(room)}`, () => {
          const bargeIn = createBargeIn();
          for (let i = 0; i < 3; i++) {
            const events = play(30_000, room, bargeIn);
            expect([...events]).toEqual([]);
            expect(events.hearing).toBeNull();
          }
        });
      }
    }
  }

  it('still hears a person over the speakers', () => {
    const visitor = speaksFrom(4000, 0.12);
    expect(actions(play(6000, { echo: 0.25, visitor }))).toEqual(['pause', 'hold']);
    expect(actions(play(6000, { echo: 0.25, blind: true, visitor }))).toEqual(['pause', 'hold']);
  });
  it('goes on by itself when the echo grows, and gives up pausing', () => {
    const louder = (ms: number) => (ms > 3000 ? 1 : 0);
    const bargeIn = createBargeIn();
    let silent = false;
    let quietFor = 0;
    const seen: string[] = [];
    for (let at = 0; at < 20_000; at += FRAME) {
      quietFor = silent ? quietFor + FRAME : 0;
      const echo = quietFor > 360 ? 0.002 : louder(at) ? 0.1 : 0.004;
      const action = bargeIn.step(echo, at, !silent, silent ? 0 : 0.1);
      if (action) seen.push(action);
      if (action) silent = action !== 'resume';
    }
    expect(seen).toEqual(['pause', 'resume', 'pause', 'resume']);
  });
  it('starts to transcribe in time for the first word', () => {
    for (const echo of [0, 0.1, 0.25]) {
      const { hearing } = play(6000, { echo, visitor: speaksFrom(4000, 0.12) });
      // The recogniser hears half a second into the past.
      expect(hearing).not.toBeNull();
      expect(hearing! - 4000).toBeLessThan(400);
    }
  });
  it('ignores a click and steady background noise', () => {
    expect([...play(5000, { visitor: speaksFrom(3000, 0.3, 3090) })]).toEqual([]);
    expect([...play(5000, { noise: 0.01 })]).toEqual([]);
  });
  it('goes on when the voice stops without a request', () => {
    const events = play(8000, { visitor: speaksFrom(2000, 0.06, 3500) });
    expect(actions(events)).toEqual(['pause', 'hold', 'resume']);
  });
});
