import { describe, expect, it } from 'vitest';
import type { AssistantState } from './contract';
import { createOrbMotion, FORM, ORB_STATES, stepOrbMotion, targetParam } from './orbState';

const silence = { level: 0, low: 0, mid: 0, high: 0 };
const loud = { level: 1, low: 1, mid: 1, high: 1 };
const states = Object.keys(ORB_STATES) as AssistantState[];

const run = (
  motion: ReturnType<typeof createOrbMotion>,
  state: AssistantState,
  seconds: number,
  fps = 60,
  audio = silence,
) => {
  for (let i = 0; i < Math.round(seconds * fps); i++) stepOrbMotion(motion, state, audio, 1 / fps);
  return motion;
};

describe('orb state machine', () => {
  it('converges to every state', () => {
    for (const state of states) {
      const { params } = run(createOrbMotion('idle'), state, 8);
      expect(params.energy).toBeCloseTo(targetParam(state, 'energy', 8), 2);
      expect(params.grip).toBeCloseTo(targetParam(state, 'grip', 8), 1);
    }
  });

  it('is frame-rate independent', () => {
    const slow = run(createOrbMotion('idle'), 'thinking', 0.5, 30);
    const fast = run(createOrbMotion('idle'), 'thinking', 0.5, 120);
    expect(slow.params.flow).toBeCloseTo(fast.params.flow, 5);
    expect(slow.phase.flow).toBeCloseTo(fast.phase.flow, 2);
  });

  it('never jumps on a state change', () => {
    const motion = run(createOrbMotion('idle'), 'idle', 20);
    const before = { ...motion.params };
    const phase = motion.phase.flow;
    stepOrbMotion(motion, 'thinking', silence, 1 / 60);
    expect(Math.abs(motion.params.energy - before.energy)).toBeLessThan(0.02);
    expect(motion.phase.flow - phase).toBeGreaterThan(0);
    expect(motion.phase.flow - phase).toBeLessThan(0.002);
  });

  it('gives every state a form of its own and moves there gradually', () => {
    expect(new Set(states.map((state) => FORM[state])).size).toBe(states.length);
    const motion = run(createOrbMotion('idle'), 'error', 0.2);
    expect(motion.form).toMatchObject({ from: FORM.idle, to: FORM.error });
    expect(motion.form.blend).toBeGreaterThan(0);
    expect(motion.form.blend).toBeLessThan(0.5);
    expect(run(motion, 'error', 1).form.blend).toBe(1);
  });

  it('remembers sound so it can travel over the orb', () => {
    const motion = run(createOrbMotion('listening'), 'listening', 0.3, 60, loud);
    expect(motion.history[0]).toBeGreaterThan(0.8);
    expect(motion.history[31]).toBe(0);
  });

  it('only lets audio through while listening or speaking', () => {
    expect(run(createOrbMotion('idle'), 'idle', 1, 60, loud).audio.level).toBe(0);
    expect(run(createOrbMotion('idle'), 'listening', 2, 60, loud).audio.level).toBeGreaterThan(0.9);
  });

  it('ignores invalid audio samples', () => {
    const motion = run(createOrbMotion('listening'), 'listening', 1, 60, { ...loud, low: NaN });
    expect(motion.audio.low).toBe(0);
  });

  it('fires exactly one confirmation pulse per tool execution', () => {
    const motion = run(createOrbMotion('idle'), 'executing_tool', 0.5);
    expect(motion.confirm).toBeGreaterThan(0);
    run(motion, 'executing_tool', 4);
    expect(motion.confirm).toBe(-1);
  });

  it('dims on error, then recovers softly', () => {
    const motion = run(createOrbMotion('idle'), 'error', 1.4);
    const dimmed = motion.params.energy;
    expect(dimmed).toBeLessThan(0.65);
    run(motion, 'error', 6);
    expect(motion.params.energy).toBeGreaterThan(dimmed + 0.1);
    expect(motion.params.energy).toBeLessThan(ORB_STATES.idle.energy);
    expect(motion.params.warn).toBeCloseTo(1, 2);
  });

  it('freezes phases and settles under reduced motion', () => {
    const motion = createOrbMotion('idle');
    let settling = true;
    for (let i = 0; i < 300; i++)
      settling = stepOrbMotion(motion, 'executing_tool', loud, 1 / 60, true);
    expect(settling).toBe(false);
    expect(motion.phase.flow).toBe(0);
    expect(motion.confirm).toBe(-1);
  });
});
