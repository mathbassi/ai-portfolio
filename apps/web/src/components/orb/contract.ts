export type AssistantState =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'executing_tool'
  | 'error'
  | 'offline'
  /** Easter egg: the orb laughs at its own joke. */
  | 'joking';

/** Audio signal sampled once per frame, without React renders. All values are 0..1. */
export interface AudioSignal {
  level: number;
  low: number;
  mid: number;
  high: number;
}

export interface OrbProps {
  state: AssistantState;
  /** Element the orb follows. Its on-screen rect defines position and size. */
  anchor: React.RefObject<HTMLElement | null>;
  /** Microphone analysis while listening, procedural speech envelope while speaking. */
  sampleAudio: () => AudioSignal;
  reducedMotion: boolean;
  /** Called at most once per second. */
  onStats?: (stats: { fps: number; particles: number; dpr: number }) => void;
}
