import { describe, expect, it } from 'vitest';
import { createLeveler } from './audio';
import { speechBeats } from './speech-text';

/** Two seconds of room noise, then syllables at 4 Hz. Returns the range while speaking. */
const speakInto = (gain: number) => {
  const level = createLeveler();
  let [low, high] = [1, 0];
  for (let i = 0; i < 60 * 6; i++) {
    const t = i / 60;
    const voice = t > 2 ? Math.max(0, Math.sin(t * Math.PI * 8)) * 0.2 : 0;
    const value = level((voice + 0.004) * gain, 1 / 60);
    if (t > 4) [low, high] = [Math.min(low, value), Math.max(high, value)];
  }
  return { low, high };
};

describe('microphone level', () => {
  it('uses the whole range for loud and quiet microphones', () => {
    for (const gain of [1, 0.15]) {
      const { low, high } = speakInto(gain);
      expect(high).toBeGreaterThan(0.9);
      expect(low).toBeLessThan(0.1);
    }
  });
  it('stays still in a quiet room', () => {
    const level = createLeveler();
    let value = 1;
    for (let i = 0; i < 180; i++) value = level(0.003, 1 / 60);
    expect(value).toBeLessThan(0.05);
  });
});

describe('speech rhythm', () => {
  it('has one beat per syllable, in order, with room for pauses', () => {
    const beats = speechBeats('Olá, mundo. Agentes');
    expect(beats.map((b) => b.index)).toEqual([0, 2, 6, 9, 12, 14, 17]);
    expect(beats[2]!.at - beats[1]!.at).toBeGreaterThan(beats[3]!.at - beats[2]!.at);
    expect(beats.every((b, i) => i === 0 || b.at > beats[i - 1]!.at)).toBe(true);
  });
  it('handles words without vowels and numbers', () => {
    expect(speechBeats('MCP 42')).toHaveLength(3);
  });
});
