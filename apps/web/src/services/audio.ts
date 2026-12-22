import type { AudioSignal } from '../components/orb/contract';
import type { Beat } from './speech-text';

const signal: AudioSignal = { level: 0, low: 0, mid: 0, high: 0 };

let microphone: { stop: () => void; read: (dt: number) => void } | null = null;
let speech: { beats: readonly Beat[]; start: number; next: number } | null = null;
let beat = 0;
let last = 0;

const seconds = () => performance.now() / 1000;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/**
 * Turns raw loudness into 0..1 for this microphone and this room: it learns the background noise
 * and how loud the person speaks, so a quiet microphone moves the orb as much as a hot one.
 */
export function createLeveler() {
  let floor = 0.004;
  let peak = 0.03;
  return (loudness: number, dt: number): number => {
    floor += (loudness - floor) * (1 - Math.exp(-dt * (loudness < floor ? 6 : 0.12)));
    peak = Math.max(loudness, 0.018, peak * Math.exp(-dt * 0.25));
    const gate = floor * 1.6 + 0.0015;
    return clamp01((loudness - gate) / Math.max(peak * 0.85 - gate, 0.006)) ** 0.7;
  };
}

/** Follows the loudness and the bands of a real sound, once per frame. */
function createMeter(context: AudioContext, source: AudioNode) {
  const analyser = context.createAnalyser();
  analyser.fftSize = 1024;
  analyser.smoothingTimeConstant = 0.4;
  source.connect(analyser);
  const wave = new Float32Array(analyser.fftSize);
  const bins = new Uint8Array(analyser.frequencyBinCount);
  const hertz = context.sampleRate / analyser.fftSize;
  const band = (from: number, to: number) => {
    const [start, end] = [Math.max(1, Math.round(from / hertz)), Math.round(to / hertz)];
    let peak = 0;
    for (let i = start; i <= end; i++) peak = Math.max(peak, bins[i] ?? 0);
    return peak / 255;
  };
  const level = createLeveler();
  return (dt: number) => {
    analyser.getFloatTimeDomainData(wave);
    analyser.getByteFrequencyData(bins);
    let sum = 0;
    for (const sample of wave) sum += sample * sample;
    signal.level = level(Math.sqrt(sum / wave.length), dt);
    signal.low = signal.level * band(80, 400);
    signal.mid = signal.level * band(400, 2000);
    signal.high = signal.level * band(2000, 7000);
  };
}

const VOICE_CAPTURE = {
  audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
};

/** The microphone without what the speakers are playing, to hear somebody over the assistant. */
export const captureVoice = () => navigator.mediaDevices.getUserMedia(VOICE_CAPTURE);

const LOUDNESS_MS = 40;
const wave = new Float32Array(2048);
const loudnessOf = (analyser: AnalyserNode) => {
  analyser.getFloatTimeDomainData(wave);
  let sum = 0;
  for (const sample of wave) sum += sample * sample;
  return Math.sqrt(sum / wave.length);
};

/** Covers the time it takes to notice a voice, so its first words are not lost. */
const PREROLL_SECONDS = 0.5;

export interface Ear {
  /** What the recogniser hears: the microphone a little late, and only while the gate is open. */
  track: MediaStreamTrack | undefined;
  /** Opening it lets through what was said just before, too. */
  setOpen: (open: boolean) => void;
  close: () => void;
}

/** Listens over the answer. `report` gets the loudness of the microphone 25 times per second. */
export function openEar(stream: MediaStream, report: (loudness: number) => void): Ear {
  const context = new AudioContext();
  if (context.state === 'suspended') void context.resume();
  const source = context.createMediaStreamSource(stream);
  const analyser = context.createAnalyser();
  analyser.fftSize = wave.length;
  const delay = context.createDelay(PREROLL_SECONDS);
  delay.delayTime.value = PREROLL_SECONDS;
  const gate = context.createGain();
  const output = context.createMediaStreamDestination();
  source.connect(analyser);
  source.connect(delay).connect(gate).connect(output);
  const timer = setInterval(() => report(loudnessOf(analyser)), LOUDNESS_MS);
  let isOpen = true;
  return {
    track: output.stream.getAudioTracks()[0],
    setOpen: (open) => {
      if (open === isOpen) return;
      isOpen = open;
      gate.gain.setTargetAtTime(open ? 1 : 0, context.currentTime, 0.01);
    },
    close: () => {
      clearInterval(timer);
      source.disconnect();
      void context.close();
    },
  };
}

/**
 * Real analysis of the microphone, only while listening. Audio stays in this AnalyserNode: it is
 * never recorded, stored or sent anywhere by us.
 */
export async function openMicrophone(): Promise<void> {
  closeMicrophone();
  const stream = await captureVoice();
  const context = new AudioContext();
  // Contexts created after a permission prompt may start suspended, which reads as silence.
  if (context.state === 'suspended') void context.resume();
  const source = context.createMediaStreamSource(stream);
  microphone = {
    read: createMeter(context, source),
    stop: () => {
      source.disconnect();
      stream.getTracks().forEach((track) => track.stop());
      void context.close();
    },
  };
}

export function closeMicrophone(): void {
  microphone?.stop();
  microphone = null;
}

let player: {
  context: AudioContext;
  output: GainNode;
  loudness: AnalyserNode;
  read: (dt: number) => void;
} | null = null;
let playing: AudioBufferSourceNode | null = null;
/** Somebody spoke over the answer: it waits at this exact point. */
let paused = false;

export const canPlay = () => typeof window !== 'undefined' && 'AudioContext' in window;

/** Browsers only let a page make sound after a gesture, so this runs inside the click. */
export function unlockPlayback(): void {
  if (!canPlay()) return;
  if (!player) {
    const context = new AudioContext();
    const output = context.createGain();
    output.connect(context.destination);
    const loudness = context.createAnalyser();
    loudness.fftSize = wave.length;
    output.connect(loudness);
    player = { context, output, loudness, read: createMeter(context, output) };
  }
  if (!paused && player.context.state !== 'running')
    void player.context.resume().catch(() => undefined);
}

const UNLOCK_MS = 500;

/** Rejects when the browser cannot decode the audio or refuses to make sound. */
export async function decodeSpeech(data: ArrayBuffer): Promise<AudioBuffer> {
  unlockPlayback();
  if (!player) throw new Error('no audio output');
  return player.context.decodeAudioData(data);
}

/** Resolves true at the end of the audio, false when the browser does not let it start. */
export async function playSpeech(buffer: AudioBuffer, stopped: () => boolean): Promise<boolean> {
  unlockPlayback();
  if (!player) return false;
  const { context, output } = player;
  if (context.state !== 'running') {
    const patience = new Promise((resolve) => setTimeout(resolve, UNLOCK_MS));
    await Promise.race([context.resume().catch(() => undefined), patience]);
    // Read again: resuming changes it.
    if ((context.state as AudioContextState) !== 'running') return false;
  }
  if (stopped()) return true;
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(output);
  playing = source;
  await new Promise<void>((resolve) => {
    source.onended = () => resolve();
    source.start();
  });
  source.disconnect();
  if (playing === source) playing = null;
  return true;
}

/** How loud our own audio is now. Null for the voice of the browser, which cannot be measured. */
export const playbackLoudness = () =>
  speech ? null : playing && player ? loudnessOf(player.loudness) : 0;

export function pausePlayback(): void {
  paused = true;
  void player?.context.suspend().catch(() => undefined);
}

export function resumePlayback(): void {
  if (!paused) return;
  paused = false;
  void player?.context.resume().catch(() => undefined);
}

export function stopPlayback(): void {
  playing?.stop();
  playing = null;
  resumePlayback();
}

/** Browsers do not expose SpeechSynthesis audio, so the orb follows the syllables of the text. */
export function startSpeech(beats: readonly Beat[]): void {
  speech = { beats, start: seconds(), next: 0 };
}

/** The voice reached this character: catch up with it. */
export function syncSpeech(index: number): void {
  if (!speech) return;
  const next = speech.beats.findIndex((b) => b.index >= index);
  if (next < 0) return;
  speech.next = next;
  speech.start = seconds() - speech.beats[next]!.at;
}

export function endSpeech(): void {
  speech = null;
}

/** A piece of streamed text or an interim transcription arrived. */
export function pulse(strength = 0.7): void {
  // Pieces can arrive faster than syllables; merging them would freeze the orb at full volume.
  if (beat < 0.35) beat = Math.min(1, 0.45 + strength * (0.4 + 0.6 * Math.random()));
}

/** Called once per frame by the orb. Reuses one object to avoid allocations. */
export function sampleAudio(): AudioSignal {
  const now = seconds();
  const dt = Math.min(0.1, now - last);
  last = now;
  if (microphone) {
    microphone.read(dt);
    return signal;
  }
  if (playing && player && !paused) {
    player.read(dt);
    return signal;
  }
  beat *= Math.exp(-dt * 7);
  if (speech && !paused) {
    const { beats, start } = speech;
    while (speech.next < beats.length && beats[speech.next]!.at <= now - start) {
      beat = beats[speech.next]!.strength;
      speech.next++;
    }
  }
  signal.level += (beat - signal.level) * (1 - Math.exp(-dt * 40));
  signal.low = signal.level * 0.9;
  signal.mid = signal.level * 0.75;
  signal.high = signal.level * signal.level * 0.6;
  return signal;
}
