import { LIMITS } from '@portfolio/shared';
import { ArrowUp, AudioLines, Mic, Square, X } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { send, setContinuous, startListening, stop } from '../../services/conversation';
import { canListen, canSpeak, stopListening } from '../../services/speech';
import { isBusy, useAssistant } from '../../stores/assistant';

const iconButton =
  'grid size-10 shrink-0 place-items-center rounded-full transition-colors disabled:opacity-40';

/** The only control during a voice conversation. */
function EndCall() {
  const { t } = useTranslation();
  const phase = useAssistant((s) => s.machine.phase);
  const button = useRef<HTMLButtonElement>(null);
  // The control that started the call is gone, so the focus would be lost.
  useEffect(() => button.current?.focus({ preventScroll: true }), []);
  return (
    <div className="call">
      <button
        ref={button}
        type="button"
        data-call={phase}
        aria-label={t('voice.endContinuous')}
        title={t('voice.endContinuous')}
        onClick={() => setContinuous(false)}
        onKeyDown={(event) => event.key === 'Escape' && setContinuous(false)}
        className="call-end"
      >
        <X size={26} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </div>
  );
}

export function Composer() {
  const continuous = useAssistant((s) => s.continuous);
  const [called, setCalled] = useState(false);
  if (continuous && !called) setCalled(true);
  return continuous ? <EndCall /> : <Field returning={called} />;
}

/** `returning`: it comes back from a voice conversation, instead of loading with the page. */
function Field({ returning }: { returning: boolean }) {
  const { t } = useTranslation();
  const { draft, transcript, voiceNotice } = useAssistant();
  const machine = useAssistant((s) => s.machine);
  const field = useRef<HTMLTextAreaElement>(null);
  const [consent, setConsent] = useState<'single' | 'continuous' | null>(null);
  const [supported, setSupported] = useState({ listen: true, speak: true });

  useEffect(() => setSupported({ listen: canListen(), speak: canSpeak() }), []);
  useEffect(() => {
    if (returning && document.activeElement === document.body) {
      field.current?.focus({ preventScroll: true });
    }
  }, [returning]);
  useEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [draft, transcript]);

  const listening = machine.phase === 'listening';
  const answering = useAssistant((s) => s.messages.at(-1)?.status === 'streaming');
  const busy = isBusy(machine) || (machine.phase === 'connecting' && answering);
  const remaining = LIMITS.messageChars - draft.length;

  const submit = () => {
    if (draft.trim()) void send(draft);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
    if (event.key === 'Escape' && busy) stop();
  };
  const begin = (mode: 'single' | 'continuous') => {
    setConsent(null);
    try {
      localStorage.setItem('mic-notice', 'seen');
    } catch {
      /* the notice simply appears again next time */
    }
    if (mode === 'continuous') setContinuous(true);
    else startListening();
  };
  const request = (mode: 'single' | 'continuous') => {
    let seen = false;
    try {
      seen = localStorage.getItem('mic-notice') === 'seen';
    } catch {
      /* storage blocked */
    }
    if (seen) begin(mode);
    else setConsent(mode);
  };

  return (
    <div className={returning ? 'composer-return' : undefined}>
      {consent && (
        <div
          role="group"
          aria-label={t('voice.noticeTitle')}
          className="mb-3 text-[14px] text-soft"
        >
          <p className="font-semibold text-ink">{t('voice.noticeTitle')}</p>
          <p className="mt-1">{t('voice.notice')}</p>
          <div className="mt-2 flex gap-5">
            <button type="button" className="link min-h-9 text-ink" onClick={() => begin(consent)}>
              {t('voice.allow')}
            </button>
            <button
              type="button"
              className="min-h-9 hover:text-ink"
              onClick={() => setConsent(null)}
            >
              {t('voice.cancel')}
            </button>
          </div>
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        data-listening={listening}
        className="composer flex items-end gap-0.5"
      >
        <label htmlFor="composer" className="sr-only">
          {t('assistant.input')}
        </label>
        <textarea
          id="composer"
          ref={field}
          rows={1}
          value={listening ? transcript : draft}
          readOnly={listening}
          maxLength={LIMITS.messageChars}
          placeholder={listening ? t('voice.hint') : t('assistant.placeholder')}
          onChange={(e) => useAssistant.setState({ draft: e.target.value })}
          onKeyDown={onKeyDown}
          className="min-w-0 flex-1 resize-none self-center bg-transparent py-2 text-[16px] leading-6 text-ink outline-none placeholder:text-mute"
        />
        {supported.listen && supported.speak && !busy && !listening && (
          <button
            type="button"
            aria-label={t('voice.continuous')}
            title={t('voice.continuous')}
            onClick={() => request('continuous')}
            className={`${iconButton} text-mute hover:text-ink max-lg:hidden`}
          >
            <AudioLines size={18} />
          </button>
        )}
        {supported.listen && !busy && (
          <button
            type="button"
            aria-pressed={listening}
            aria-label={listening ? t('voice.stop') : t('voice.start')}
            title={listening ? t('voice.stop') : t('voice.start')}
            onClick={() => (listening ? stopListening() : request('single'))}
            className={`${iconButton} text-soft hover:text-ink aria-pressed:bg-cyan aria-pressed:text-void`}
          >
            <Mic size={18} />
          </button>
        )}
        {busy ? (
          <button
            type="button"
            aria-label={t('assistant.stop')}
            title={t('assistant.stop')}
            onClick={stop}
            className={`${iconButton} bg-ink text-void hover:bg-energy`}
          >
            <Square size={14} fill="currentColor" />
          </button>
        ) : (
          <button
            type="submit"
            aria-label={t('assistant.send')}
            title={t('assistant.send')}
            disabled={!draft.trim() || listening}
            className={`${iconButton} bg-ink text-void hover:bg-energy disabled:bg-line disabled:text-soft disabled:opacity-100`}
          >
            <ArrowUp size={18} />
          </button>
        )}
      </form>
      {remaining <= 200 && (
        <p className="mt-2 text-right font-mono text-[12px] text-soft" role="status">
          {t('assistant.remaining', { count: remaining })}
        </p>
      )}
      {(voiceNotice || !supported.listen) && (
        <p className="mt-2 text-[13px] text-mute" role={voiceNotice ? 'status' : undefined}>
          {voiceNotice ?? t('voice.unsupported')}
        </p>
      )}
    </div>
  );
}
