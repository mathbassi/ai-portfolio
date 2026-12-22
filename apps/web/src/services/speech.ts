import type { Locale } from '@portfolio/shared';
import { requestSpeech } from './api';
import {
  canPlay,
  captureVoice,
  closeMicrophone,
  decodeSpeech,
  endSpeech,
  openEar,
  openMicrophone,
  pausePlayback,
  playSpeech,
  pulse,
  resumePlayback,
  startSpeech,
  stopPlayback,
  syncSpeech,
  type Ear,
} from './audio';
import { pickVoice, speakable, speechBeats, splitForSpeech } from './speech-text';

interface RecognitionResultEvent extends Event {
  resultIndex: number;
  results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
}
interface Recognition extends EventTarget {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  /** Browsers that do not know the track ignore it and open the microphone themselves. */
  start(track?: MediaStreamTrack): void;
  stop(): void;
  abort(): void;
  onresult: ((e: RecognitionResultEvent) => void) | null;
  onerror: ((e: Event & { error: string }) => void) | null;
  onend: (() => void) | null;
}
type RecognitionCtor = new () => Recognition;

const recognitionCtor = (): RecognitionCtor | undefined => {
  if (typeof window === 'undefined') return undefined;
  const w = window as unknown as Record<string, RecognitionCtor | undefined>;
  return w['SpeechRecognition'] ?? w['webkitSpeechRecognition'];
};

export const canListen = () => !!recognitionCtor();

export type ListenError = 'denied' | 'noMic' | 'silence' | 'failed' | 'unsupported';
interface ListenHandlers {
  onInterim: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (error: ListenError) => void;
  /** Always called last, whatever happened. */
  onEnd: () => void;
}

const isAndroid = () => /android/i.test(navigator.userAgent);
const SILENCE_MS = 8000;
let stopListeningNow: (() => void) | null = null;

export function listen(locale: Locale, handlers: ListenHandlers): void {
  const Ctor = recognitionCtor();
  if (!Ctor) {
    handlers.onError('unsupported');
    handlers.onEnd();
    return;
  }
  stopListeningNow?.();
  const recognition = new Ctor();
  recognition.lang = locale;
  recognition.interimResults = true;
  recognition.continuous = false;
  let text = '';
  let settled = false;
  let cancelled = false;
  const silence = setTimeout(() => recognition.stop(), SILENCE_MS);

  const finish = (error?: ListenError) => {
    if (settled) return;
    settled = true;
    clearTimeout(silence);
    closeMicrophone();
    stopListeningNow = null;
    if (!cancelled) {
      if (error) handlers.onError(error);
      else if (text.trim()) handlers.onFinal(text.trim());
      else handlers.onError('silence');
    }
    handlers.onEnd();
  };

  recognition.onresult = (event) => {
    clearTimeout(silence);
    text = Array.from(event.results, (r) => r[0]?.transcript ?? '').join('');
    pulse(0.35);
    handlers.onInterim(text);
  };
  recognition.onerror = ({ error }) =>
    finish(
      error === 'not-allowed' || error === 'service-not-allowed'
        ? 'denied'
        : error === 'audio-capture'
          ? 'noMic'
          : error === 'no-speech'
            ? 'silence'
            : 'failed',
    );
  recognition.onend = () => finish();
  stopListeningNow = () => {
    cancelled = !text.trim();
    recognition.stop();
    // Some engines never fire `end` after an early stop.
    setTimeout(() => finish(), 600);
  };

  try {
    recognition.start();
  } catch {
    finish('failed');
    return;
  }
  // On Android a second capture silences the recogniser, so the orb falls back to pulses there.
  if (!isAndroid() && navigator.mediaDevices) {
    openMicrophone()
      .then(() => settled && closeMicrophone())
      .catch(() => undefined);
  }
}

export const stopListening = () => stopListeningNow?.();

interface WatchHandlers {
  onInterim: (text: string) => void;
  /** The end of each utterance. Watching goes on until `stopWatching`. */
  onFinal: (text: string) => void;
  /** How loud the microphone is, about 25 times per second. Answers whether to transcribe it. */
  onLoudness: (loudness: number) => boolean;
}

const RESTART_MS = 50;
const SHORT_SESSION_MS = 1000;
const MAX_SHORT_SESSIONS = 5;
let stopWatchingNow: (() => void) | null = null;

function startWith(session: Recognition, track: MediaStreamTrack | undefined): void {
  if (track) {
    try {
      session.start(track);
      return;
    } catch {
      /* this browser only listens to the microphone itself */
    }
  }
  session.start();
}

/** Keeps an ear open while the assistant thinks and speaks. Failing is silent: turns still work. */
export function watchSpeech(locale: Locale, handlers: WatchHandlers): void {
  stopWatching();
  const Ctor = recognitionCtor();
  // Android beeps at every start and allows a single capture.
  if (!Ctor || isAndroid()) return;
  let watching = true;
  let stream: MediaStream | undefined;
  let ear: Ear | undefined;
  let recognition: Recognition | undefined;
  let restart: ReturnType<typeof setTimeout> | undefined;
  let shortSessions = 0;

  const stopThis = () => {
    watching = false;
    clearTimeout(restart);
    if (recognition) {
      recognition.onresult = recognition.onerror = recognition.onend = null;
      recognition.abort();
    }
    ear?.close();
    stream?.getTracks().forEach((track) => track.stop());
    if (stopWatchingNow === stopThis) stopWatchingNow = null;
  };
  stopWatchingNow = stopThis;

  const begin = () => {
    const started = performance.now();
    /** Words of the current utterance, not final yet. */
    let text = '';
    let heard = false;
    let blocked = false;
    const session = (recognition = new Ctor());
    session.lang = locale;
    session.interimResults = true;
    // One long session: every restart is a moment of deafness.
    session.continuous = true;
    session.onresult = (event) => {
      heard = true;
      const results = Array.from(event.results).slice(event.resultIndex);
      const join = (final: boolean) =>
        results
          .filter((r) => r.isFinal === final)
          .map((r) => r[0]?.transcript ?? '')
          .join(' ')
          .trim();
      text = join(false);
      const final = join(true);
      if (final) handlers.onFinal(final);
      if (text && watching) handlers.onInterim(text);
    };
    session.onerror = ({ error }) => {
      blocked = ['not-allowed', 'service-not-allowed', 'audio-capture'].includes(error);
    };
    session.onend = () => {
      if (text) handlers.onFinal(text);
      if (!watching) return;
      const short = !heard && performance.now() - started < SHORT_SESSION_MS;
      shortSessions = short ? shortSessions + 1 : 0;
      if (blocked || shortSessions >= MAX_SHORT_SESSIONS) stopThis();
      else restart = setTimeout(begin, RESTART_MS);
    };
    try {
      startWith(session, ear?.track);
    } catch {
      stopThis();
    }
  };

  const capture = navigator.mediaDevices ? captureVoice() : Promise.reject(new Error('no capture'));
  capture
    .then((opened) => {
      if (watching) {
        stream = opened;
        ear = openEar(opened, (loudness) => ear?.setOpen(handlers.onLoudness(loudness)));
      } else opened.getTracks().forEach((track) => track.stop());
    })
    .catch(() => undefined)
    .then(() => watching && begin());
}

export const stopWatching = () => stopWatchingNow?.();

/** Set by the health check: whether the server has a natural voice to offer. */
let serverVoice = false;
/** After a failure the browser takes over for a while, instead of making every answer wait. */
let pausedUntil = 0;
const PAUSE_MS = 60_000;
export const setServerVoice = (available: boolean) => {
  serverVoice = available;
  pausedUntil = 0;
};

const hasBrowserVoice = () => typeof window !== 'undefined' && 'speechSynthesis' in window;
export const canSpeak = () => hasBrowserVoice() || canPlay();

/** Longer blocks sound better, and the next one is fetched while the current one plays. */
const SERVER_BLOCK = 280;
const LATE_MS = 150;

let currentRun = 0;
let requests: AbortController | null = null;

interface SpeakHandlers {
  /** Silence while the audio is made: before the first block and whenever the next one is late. */
  onWait: () => void;
  onSpeak: () => void;
  onEnd: () => void;
}

/** `reusable`: a ready-made answer, whose audio the server may cache. */
export function speak(
  markdown: string,
  locale: Locale,
  reusable: boolean,
  handlers: SpeakHandlers,
): void {
  stopSpeaking();
  const run = ++currentRun;
  const text = speakable(markdown);
  if (serverVoice && canPlay() && Date.now() >= pausedUntil) {
    handlers.onWait();
    void speakWithServer(text, locale, reusable, run, handlers);
  } else speakWithBrowser(text, locale, run, handlers);
}

async function speakWithServer(
  text: string,
  locale: Locale,
  reusable: boolean,
  run: number,
  handlers: SpeakHandlers,
): Promise<void> {
  const blocks = splitForSpeech(text, SERVER_BLOCK);
  const { signal } = (requests = new AbortController());
  const stopped = () => run !== currentRun;
  /** Null instead of a rejection: a block may fail while the previous one still plays. */
  const load = (block: string | undefined) =>
    block === undefined
      ? null
      : requestSpeech({ text: block, locale, reusable }, signal)
          .then(decodeSpeech)
          .catch(() => null);

  let loading = load(blocks[0]);
  for (let index = 0; index < blocks.length; index++) {
    // A next block that is already here must not flash the loading state.
    const late = setTimeout(() => !stopped() && handlers.onWait(), LATE_MS);
    const audio = await loading;
    clearTimeout(late);
    if (stopped()) return;
    if (audio) {
      handlers.onSpeak();
      loading = load(blocks[index + 1]);
      const played = await playSpeech(audio, stopped);
      if (stopped()) return;
      if (played) continue;
    }
    // The voice of the browser finishes the answer, and the next ones during the pause.
    pausedUntil = Date.now() + PAUSE_MS;
    requests?.abort();
    speakWithBrowser(blocks.slice(index).join(' '), locale, run, handlers);
    return;
  }
  handlers.onEnd();
}

function speakWithBrowser(
  text: string,
  locale: Locale,
  run: number,
  { onSpeak, onEnd }: SpeakHandlers,
): void {
  if (!hasBrowserVoice()) {
    onEnd();
    return;
  }
  onSpeak();
  const synth = window.speechSynthesis;
  const blocks = splitForSpeech(text);
  const voice = pickVoice(synth.getVoices(), locale);
  const next = (index: number) => {
    if (run !== currentRun) return;
    const block = blocks[index];
    if (!block) {
      endSpeech();
      onEnd();
      return;
    }
    const utterance = new SpeechSynthesisUtterance(block);
    utterance.lang = locale;
    if (voice) utterance.voice = voice;
    utterance.onstart = () => run === currentRun && startSpeech(speechBeats(block));
    utterance.onboundary = ({ charIndex }) => run === currentRun && syncSpeech(charIndex);
    utterance.onend = () => next(index + 1);
    utterance.onerror = () => next(blocks.length);
    synth.speak(utterance);
  };
  next(0);
}

let browserPaused = false;

/** Silence at once, keeping the place in the answer. */
export function pauseSpeaking(): void {
  pausePlayback();
  if (!hasBrowserVoice()) return;
  browserPaused = true;
  window.speechSynthesis.pause();
}

export function resumeSpeaking(): void {
  resumePlayback();
  if (!browserPaused) return;
  browserPaused = false;
  window.speechSynthesis.resume();
}

export function stopSpeaking(): void {
  currentRun += 1;
  requests?.abort();
  requests = null;
  stopPlayback();
  endSpeech();
  if (hasBrowserVoice()) window.speechSynthesis.cancel();
  // Cancelling does not undo a pause, and the next answer would be silent.
  resumeSpeaking();
}

/** Voices load asynchronously in Chrome; asking early makes the first answer sound right. */
export const warmVoices = () => hasBrowserVoice() && window.speechSynthesis.getVoices();
