import {
  detectLocale,
  LIMITS,
  resolveIntent,
  validateToolCall,
  type AnswerSource,
  type ErrorCode,
  type Locale,
  type ToolCall,
} from '@portfolio/shared';
import { messages as ui } from '../i18n/messages';
import { parseRoute } from '../routes';
import { EMPTY_CONTACT, isBusy, useAssistant } from '../stores/assistant';
import { executeTool } from '../tools/execute';
import { ApiError, sendContact, streamChat } from './api';
import { playbackLoudness, pulse, unlockPlayback } from './audio';
import { createBargeIn } from './barge-in';
import { advanceContact, startContact, type ContactDraft } from './contact';
import { isTest, nextJoke } from './easter-egg';
import { heardFrom, interruptionStart, isCommand } from './interruption';
import {
  listen,
  pauseSpeaking,
  resumeSpeaking,
  speak,
  stopListening,
  stopSpeaking,
  stopWatching,
  watchSpeech,
  type ListenError,
} from './speech';
import { speakable } from './speech-text';

const store = useAssistant;
let active: AbortController | null = null;
/** What is being read aloud, to tell its echo from the visitor. */
let spoken = '';
let timers: ReturnType<typeof setTimeout>[] = [];

const later = (fn: () => void, ms: number) => timers.push(setTimeout(fn, ms));
const clearTimers = () => {
  timers.forEach(clearTimeout);
  timers = [];
};

const LAUGH_MS = 6000;
/** The orb laughs for a while, or until the joke has been read aloud. */
function laugh(): void {
  store.setState({ joking: true });
  const calm = () =>
    isBusy(store.getState().machine) ? later(calm, 300) : store.setState({ joking: false });
  later(calm, LAUGH_MS);
}
const uiLocale = () => parseRoute(location.pathname).locale;

function history() {
  return store
    .getState()
    .messages.filter((m) => m.text && !m.relay && m.status !== 'streaming')
    .slice(-LIMITS.historyTurns * 2)
    .map(({ role, text, signature }) => ({
      role,
      content: text.slice(0, LIMITS.historyMessageChars),
      ...(signature ? { signature } : {}),
    }));
}

function runTool(id: string, call: ToolCall): void {
  const { dispatch, patch } = store.getState();
  const { status } = executeTool(call);
  patch(id, (m) => ({ actions: [...m.actions, { call, status }] }));
  if (status === 'done') {
    dispatch({ type: 'tool' });
    later(() => dispatch({ type: 'tool_done' }), 900);
  }
}

function finish(id: string, locale: Locale): void {
  const { dispatch, patch, speechOn, messages } = store.getState();
  patch(id, () => ({ status: 'done' }));
  const { text = '', source, relay } = messages.find((m) => m.id === id) ?? {};
  store.setState({ announcement: speakable(text) });
  if (speechOn && text) {
    const reusable = relay || source === 'curated' || source === 'fallback';
    spoken = speakable(text);
    speak(text, locale, reusable, {
      onWait: () => dispatch({ type: 'prepare' }),
      onSpeak: () => dispatch({ type: 'speak' }),
      onEnd: () => {
        dispatch({ type: 'settle' });
        if (store.getState().continuous) startListening();
      },
    });
  } else {
    dispatch({ type: 'settle' });
  }
}

const contactTools = (locale: Locale): ToolCall[] =>
  [
    validateToolCall('prepareContactEmail', { subject: ui[locale].contact.subject }),
    validateToolCall('openLinkedIn', {}),
  ].flatMap((result) => (result.ok ? [result.call] : []));

/** One answer of the visitor while writing to Matheus. Everything said here is a fixed text. */
async function relay(id: string, draft: ContactDraft, answer: string, signal: AbortSignal) {
  const { patch } = store.getState();
  const { locale } = draft;
  const texts = ui[locale].relay;
  const step = advanceContact(draft, answer);
  if (!step.submit) {
    await new Promise<void>((resolve) => later(resolve, 420));
    if (signal.aborted) return;
    active = null;
    store.setState({ contact: step.draft });
    // The contact page follows the conversation. Only what was just answered changes there.
    if (step.draft && step.draft.step !== draft.step && draft.step !== 'confirm') {
      const { contactFields } = store.getState();
      store.setState({ contactFields: { ...contactFields, [draft.step]: step.draft[draft.step] } });
    }
    patch(id, () => ({
      text: texts[step.reply],
      ...(step.draft?.step === 'confirm' ? { review: step.draft } : {}),
    }));
    pulse(1);
    finish(id, locale);
    return;
  }

  // From here on it cannot be taken back, so stopping only hides the wait, never the outcome.
  store.setState({ contact: null });
  const { name, email, message } = draft;
  const sent = await sendContact({ name, email, message }).then(
    () => true,
    () => false,
  );
  if (sent) store.setState({ contactFields: EMPTY_CONTACT });
  // The visitor may have started another conversation meanwhile.
  if (!store.getState().messages.some((m) => m.id === id)) return;
  patch(id, () => ({ text: sent ? texts.sent : texts.failed, status: 'done' }));
  if (!sent) {
    contactTools(locale).forEach((call) => runTool(id, call));
    // Nothing typed is lost: "send" tries again.
    if (!signal.aborted) {
      store.setState({ contact: draft });
      patch(id, () => ({ review: draft }));
    }
  }
  if (signal.aborted) return;
  active = null;
  pulse(1);
  finish(id, locale);
}

export async function send(raw: string): Promise<void> {
  const message = raw.trim().slice(0, LIMITS.messageChars);
  if (!message) return;
  // Speech starts on, so this gesture may be the only one before the first answer.
  if (store.getState().speechOn) unlockPlayback();
  stop();
  const { dispatch, add, patch } = store.getState();
  const locale = uiLocale();
  const route = parseRoute(location.pathname);
  const context = {
    section: route.page,
    ...(route.projectId ? { projectId: route.projectId } : {}),
  };
  const past = history();

  store.setState({ draft: '', transcript: '', voiceNotice: null, sheetOpen: true });
  const { contact } = store.getState();
  // Inside a message to Matheus, "teste" is just what the visitor wrote.
  const testing = !contact && isTest(message);
  const mark = contact || testing ? { relay: true } : {};
  add({ role: 'user', text: message, status: 'done', ...mark });
  const id = add({ role: 'assistant', text: '', status: 'streaming', ...mark });
  dispatch({ type: 'send' });
  spoken = '';
  if (store.getState().continuous) watchForInterruption();

  const controller = new AbortController();
  active = controller;
  const { signal } = controller;
  if (contact) return relay(id, contact, message, signal);
  if (testing) {
    await new Promise<void>((resolve) => later(resolve, 420));
    if (signal.aborted) return;
    active = null;
    patch(id, () => ({ text: nextJoke(ui[locale].testJokes) }));
    laugh();
    finish(id, locale);
    return;
  }
  const intent = resolveIntent(message, locale, context);

  // Navigation and curated questions are answered here: no request, no quota.
  if (intent.direct) {
    await new Promise<void>((resolve) => later(resolve, 420));
    if (signal.aborted) return;
    // The answer is complete: from here on only the speech can be interrupted.
    active = null;
    const writing = intent.intent === 'message';
    const { canMessage } = store.getState();
    if (writing && canMessage) {
      store.setState({ contact: startContact(intent.locale) });
      patch(id, () => ({ text: intent.answer, relay: true }));
    } else if (writing) {
      patch(id, () => ({ text: ui[intent.locale].relay.unavailable, relay: true }));
      contactTools(intent.locale).forEach((call) => runTool(id, call));
    } else {
      patch(id, () => ({ text: intent.answer, source: 'curated' }));
    }
    pulse(1);
    if (intent.tool) runTool(id, intent.tool);
    finish(id, intent.locale);
    return;
  }

  const fallback = (code: ErrorCode) => {
    const { actions } = store.getState().messages.find((m) => m.id === id) ?? { actions: [] };
    patch(id, () => ({ text: intent.answer, source: 'fallback', notice: ui[locale].error[code] }));
    dispatch({ type: 'availability', limited: true });
    dispatch({ type: 'fail' });
    if (intent.tool && !actions.length) runTool(id, intent.tool);
    later(() => finish(id, intent.locale), 900);
  };

  // Coming back from the limited mode is a new connection until the server says something.
  if (store.getState().machine.rest === 'offline') dispatch({ type: 'connect' });

  try {
    let completed = false;
    for await (const event of streamChat({ message, locale, context, history: past }, signal)) {
      if (signal.aborted) return;
      if (store.getState().machine.phase === 'connecting') dispatch({ type: 'send' });
      switch (event.type) {
        case 'text_delta':
          patch(id, (m) => ({ text: m.text + event.content }));
          dispatch({ type: 'speak' });
          pulse(0.25);
          break;
        case 'text_reset':
          patch(id, () => ({ text: '' }));
          break;
        case 'source': {
          const source: AnswerSource = event.value;
          const { reason } = event;
          patch(id, () => ({ source, ...(reason ? { notice: ui[locale].error[reason] } : {}) }));
          if (source !== 'curated') {
            dispatch({ type: 'availability', limited: source === 'fallback' && !!reason });
          }
          break;
        }
        case 'tool_call': {
          const result = validateToolCall(event.tool, event.arguments);
          const { actions } = store.getState().messages.find((m) => m.id === id)!;
          if (result.ok && actions.length < LIMITS.toolCallsPerTurn) runTool(id, result.call);
          break;
        }
        case 'metrics':
          store.setState({ metrics: event.value });
          break;
        case 'error':
          throw new ApiError(event.code);
        case 'complete':
          completed = true;
          if (event.signature) patch(id, () => ({ signature: event.signature! }));
          break;
        case 'cancelled':
        case 'state':
          break;
      }
    }
    if (signal.aborted) return;
    const answer = store.getState().messages.find((m) => m.id === id)?.text;
    if (!completed || !answer) throw new ApiError('provider_unavailable');
    finish(id, detectLocale(message, locale));
  } catch (error) {
    if (signal.aborted) return;
    fallback(error instanceof ApiError ? error.code : 'provider_unavailable');
  } finally {
    if (active === controller) active = null;
  }
}

/** Stops whatever is happening: request, timers, speech and the wait for an interruption. */
export function stop(): void {
  stopWatching();
  stopAnswer();
}

function stopAnswer(): void {
  active?.abort();
  active = null;
  clearTimers();
  store.setState({ joking: false });
  stopSpeaking();
  const { messages, patch, dispatch } = store.getState();
  for (const m of messages)
    if (m.status === 'streaming') patch(m.id, () => ({ status: 'stopped' }));
  dispatch({ type: 'tool_done' });
  dispatch({ type: 'settle' });
}

export function restart(): void {
  store.setState({ continuous: false });
  stopListening();
  stop();
  store.setState({
    messages: [],
    contact: null,
    draft: '',
    transcript: '',
    voiceNotice: null,
    sheetOpen: false,
    announcement: '',
    metrics: null,
  });
}

export function startListening(): void {
  if (store.getState().speechOn) unlockPlayback();
  stop();
  const { dispatch } = store.getState();
  const locale = uiLocale();
  const inCall = store.getState().continuous;
  store.setState({ transcript: '', voiceNotice: null });
  dispatch({ type: 'listen' });
  let final = '';
  listen(locale, {
    onInterim: (transcript) => store.setState({ transcript }),
    onFinal: (text) => {
      final = text;
    },
    onError: (error: ListenError) =>
      store.setState({ voiceNotice: ui[locale].voice[error], continuous: false }),
    onEnd: () => {
      store.setState({ transcript: '' });
      dispatch({ type: 'settle' });
      // Leaving the call discards a half-spoken question.
      if (final && (!inCall || store.getState().continuous)) void send(final);
    },
  });
}

const bargeIn = createBargeIn();
/** People pause in the middle of a sentence, so a request ends a little after the last word. */
const TURN_END_MS = 700;

/** In a call the visitor can talk over the answer: it stops and the new request takes its place. */
function watchForInterruption(): void {
  const { dispatch } = store.getState();
  let start: number | null = null;
  let said = '';
  let utterance = 0;
  /** Finished words that came before it was clear that somebody was talking. */
  let early = '';
  bargeIn.reset();

  const hear = (text: string, final: boolean) => {
    utterance += 1;
    if (start !== null) return;
    start = interruptionStart(text, spoken, final, bargeIn.holding());
    if (start === null) return;
    bargeIn.confirm();
    stopAnswer();
    dispatch({ type: 'listen' });
  };
  /** Only the first utterance may begin with an echo. */
  const request = (text: string) => `${said} ${heardFrom(text, said ? 0 : (start ?? 0))}`.trim();

  const endUtterance = (text: string) => {
    hear(text, true);
    if (start === null) {
      if (bargeIn.probing()) early = text;
      return;
    }
    said = request(text);
    early = '';
    store.setState({ transcript: said });
    const last = utterance;
    later(() => {
      if (last !== utterance) return;
      if (said && !isCommand(said)) void send(said);
      else startListening();
    }, TURN_END_MS);
  };

  watchSpeech(uiLocale(), {
    onLoudness: (loudness) => {
      if (start !== null) return true;
      const audible = !!spoken && store.getState().machine.phase === 'speaking';
      switch (bargeIn.step(loudness, performance.now(), audible, playbackLoudness())) {
        case 'pause':
          pauseSpeaking();
          break;
        case 'hold':
          dispatch({ type: 'listen' });
          if (early) endUtterance(early);
          break;
        case 'resume':
          early = '';
          resumeSpeaking();
          dispatch({ type: 'speak' });
          break;
      }
      return start !== null || bargeIn.worthHearing();
    },
    onInterim: (latest) => {
      const text = `${early} ${latest}`.trim();
      hear(text, false);
      if (start === null) return;
      pulse(0.35);
      store.setState({ transcript: request(text) });
    },
    onFinal: (text) => endUtterance(`${early} ${text}`.trim()),
  });
}

export function setContinuous(on: boolean): void {
  if (on) unlockPlayback();
  store.setState(on ? { continuous: true, speechOn: true } : { continuous: false });
  if (on) startListening();
  else {
    stopListening();
    stop();
  }
}

export function setSpeech(on: boolean): void {
  if (on) unlockPlayback();
  store.setState({ speechOn: on });
  if (!on) {
    stopSpeaking();
    const inCall = store.getState().continuous;
    store.setState({ continuous: false });
    stopWatching();
    if (inCall) stopListening();
    if (!active) store.getState().dispatch({ type: 'settle' });
  }
}
