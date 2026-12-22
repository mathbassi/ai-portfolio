import type { AssistantState, AudioSignal } from './contract';

/** Shapes the swarm knows how to build. The numbers are shared with shaders/swarm.ts. */
export const FORM: Readonly<Record<AssistantState, number>> = {
  idle: 0,
  connecting: 1,
  listening: 2,
  thinking: 3,
  speaking: 4,
  executing_tool: 5,
  error: 6,
  offline: 7,
  joking: 8,
};

/** Continuous parameters every visual state is described by. */
export interface OrbParams {
  /** Speed of particles along their own path. */
  flow: number;
  spin: number;
  /** Speed of each particle's private wandering and of the slow deformation. */
  churn: number;
  /** How far particles stray from their place. */
  wander: number;
  /** How firmly particles hold their place. */
  grip: number;
  energy: number;
  /** Strength of the glow that gives the sphere a body. */
  body: number;
  scale: number;
  /** How strongly audio drives the form. */
  audio: number;
  /** 0 = brand colours, 1 = the warning amber. */
  warn: number;
  saturation: number;
  /** 0 = brand colours, 1 = the colours of the easter egg. */
  festive: number;
}

export type OrbParamKey = keyof OrbParams;

const IDLE: OrbParams = {
  flow: 0.05,
  spin: 0.07,
  churn: 0.35,
  wander: 0.5,
  grip: 22,
  energy: 0.86,
  body: 1,
  scale: 1,
  audio: 0,
  warn: 0,
  saturation: 1,
  festive: 0,
};

export const ORB_STATES: Readonly<Record<AssistantState, Readonly<OrbParams>>> = {
  idle: IDLE,
  connecting: { ...IDLE, flow: 0.42, spin: 0.35, churn: 0.6, grip: 16, energy: 0.95, body: 0.35 },
  listening: {
    ...IDLE,
    flow: 0.1,
    churn: 0.5,
    wander: 0.3,
    grip: 260,
    energy: 0.95,
    audio: 1,
    body: 0.45,
  },
  thinking: {
    ...IDLE,
    flow: 0.3,
    spin: 0.75,
    churn: 0.8,
    wander: 0.45,
    grip: 26,
    energy: 1.05,
    body: 0.4,
  },
  speaking: {
    ...IDLE,
    flow: 0.12,
    spin: 0.16,
    churn: 0.6,
    wander: 0.3,
    grip: 260,
    energy: 1,
    audio: 1,
    body: 0.75,
  },
  executing_tool: {
    ...IDLE,
    flow: 0.3,
    spin: 0.5,
    wander: 0.3,
    grip: 34,
    energy: 1.05,
    scale: 0.96,
  },
  error: {
    ...IDLE,
    flow: 0.02,
    spin: 0,
    churn: 0.5,
    wander: 0.35,
    grip: 30,
    energy: 0.62,
    body: 0.5,
    warn: 1,
  },
  offline: {
    ...IDLE,
    flow: 0.012,
    spin: 0.012,
    churn: 0.16,
    wander: 0.03,
    // Many particles share each dot: a loose grip would smear it.
    grip: 260,
    energy: 0.6,
    body: 0,
    saturation: 0,
  },
  // A firm grip, or the laughter would be too fast for the particles.
  joking: {
    ...IDLE,
    spin: 0.16,
    churn: 0.5,
    wander: 0.1,
    grip: 260,
    energy: 1.05,
    audio: 1,
    body: 0.75,
    festive: 1,
  },
};

const KEYS = Object.keys(IDLE) as OrbParamKey[];
const ERROR_HOLD = 1.4;
const ERROR_RECOVERY = 3;
/** Share of the way back to idle an unresolved error settles at. */
const ERROR_RECOVERED = 0.6;
const CONFIRM_DURATION = 1.5;
/** Seconds a change of form takes to reach every particle: each one leaves at its own moment. */
const MORPH_DURATION = 0.8;
/** Recent sound levels, newest first. They travel over the orb as waves. */
export const HISTORY = 32;
const HISTORY_STEP = 1 / 36;
/** Reacting to sound takes a firm grip, but gathering into a new form should stay gentle. */
const GATHERING = 0.9;
const GATHERING_GRIP = 34;

export const smoothing = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

const smoothstep = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

export function targetParam(state: AssistantState, key: OrbParamKey, elapsed: number): number {
  const value = ORB_STATES[state][key];
  if (key === 'grip' && elapsed < GATHERING) return Math.min(value, GATHERING_GRIP);
  if (state !== 'error') return value;
  const recovery = smoothstep((elapsed - ERROR_HOLD) / ERROR_RECOVERY) * ERROR_RECOVERED;
  // It calms down, but stays broken and amber until the state changes.
  if (key !== 'energy' && key !== 'wander') return value;
  return value + (IDLE[key] - value) * recovery;
}

export interface OrbMotion {
  state: AssistantState;
  elapsed: number;
  params: OrbParams;
  audio: AudioSignal;
  phase: { flow: number; spin: number; churn: number; wave: number };
  /** Particles move from one form to the next as `blend` goes from 0 to 1. */
  form: { from: number; to: number; blend: number };
  history: Float32Array<ArrayBuffer>;
  /** Time since the newest history entry, in entries (0..1). */
  historyAge: number;
  /** Progress (0..1) of the one-shot confirmation pulse, or -1 when at rest. */
  confirm: number;
  breath: number;
}

export function createOrbMotion(state: AssistantState): OrbMotion {
  return {
    state,
    elapsed: 0,
    params: { ...ORB_STATES[state] },
    audio: { level: 0, low: 0, mid: 0, high: 0 },
    phase: { flow: 0, spin: 0, churn: 0, wave: 0 },
    form: { from: FORM[state], to: FORM[state], blend: 1 },
    history: new Float32Array(HISTORY),
    historyAge: 0,
    confirm: state === 'executing_tool' ? 0 : -1,
    breath: 0,
  };
}

const AUDIO_KEYS = ['level', 'low', 'mid', 'high'] as const;

/**
 * Advances the simulation in place. Speeds are integrated into phases, so changing a speed never
 * makes the pattern jump. Returns true while parameters are still settling.
 */
export function stepOrbMotion(
  motion: OrbMotion,
  state: AssistantState,
  audio: AudioSignal,
  dt: number,
  reducedMotion = false,
): boolean {
  if (state !== motion.state) {
    motion.state = state;
    motion.elapsed = 0;
    motion.form = { from: motion.form.to, to: FORM[state], blend: 0 };
    if (state === 'executing_tool' && motion.confirm < 0) motion.confirm = 0;
  }
  motion.elapsed += dt;

  const { params, phase, form, history } = motion;
  form.blend = reducedMotion ? 1 : Math.min(1, form.blend + dt / MORPH_DURATION);
  const k = smoothing(3.4, dt);
  let distance = 0;
  for (const key of KEYS) {
    const delta = targetParam(state, key, motion.elapsed) - params[key];
    params[key] += delta * k;
    distance = Math.max(distance, Math.abs(delta));
  }
  const settling = distance > 0.002 || (state === 'error' && motion.elapsed < 5);

  if (reducedMotion) {
    motion.confirm = -1;
    motion.breath = 0;
    history.fill(0);
    for (const key of AUDIO_KEYS) motion.audio[key] = 0;
    return settling;
  }

  for (const key of AUDIO_KEYS) {
    const raw = audio[key];
    const target = (Number.isFinite(raw) ? Math.min(1, Math.max(0, raw)) : 0) * params.audio;
    const current = motion.audio[key];
    motion.audio[key] = current + (target - current) * smoothing(target > current ? 45 : 16, dt);
  }

  phase.flow += params.flow * dt;
  phase.spin += params.spin * dt;
  phase.churn += params.churn * dt;
  phase.wave += (2.2 + 5 * motion.audio.level) * dt;

  motion.historyAge += dt / HISTORY_STEP;
  while (motion.historyAge >= 1) {
    history.copyWithin(1, 0);
    history[0] = motion.audio.level;
    motion.historyAge--;
  }

  if (motion.confirm >= 0) {
    motion.confirm += dt / CONFIRM_DURATION;
    if (motion.confirm >= 1) motion.confirm = -1;
  }
  motion.breath = Math.sin(phase.churn * 2.6) * Math.min(1, params.churn / IDLE.churn);
  return true;
}
