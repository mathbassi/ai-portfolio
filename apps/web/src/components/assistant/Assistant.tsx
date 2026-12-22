import { ChevronDown, ChevronUp, RotateCcw } from 'lucide-react';
import { useRef, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { useFlip } from '../../hooks/useFlip';
import { useRoute } from '../../hooks/useLocale';
import { messages as ui } from '../../i18n/messages';
import { restart, send } from '../../services/conversation';
import { suggestionsFor } from '../../services/suggestions';
import OrbFallback from '../orb/OrbFallback';
import { useAssistant } from '../../stores/assistant';
import { orbStateOf } from '../../stores/machine';
import { Composer } from './Composer';
import { Transcript } from './Transcript';

function Status() {
  const { t } = useTranslation();
  const phase = useAssistant((s) => s.machine.phase);
  const tone = phase === 'error' ? 'bg-warn' : phase === 'offline' ? 'bg-mute' : 'bg-cyan';
  return (
    <p className="flex items-center gap-2 font-mono text-[12px] text-soft" data-phase={phase}>
      <span
        className={`size-1.5 rounded-full ${tone} ${phase === 'preparing' ? 'motion-safe:animate-pulse' : ''}`}
        aria-hidden="true"
      />
      {t(`state.${phase}`)}
    </p>
  );
}

function Suggestions() {
  const { t } = useTranslation();
  const { page, locale } = useRoute();
  const messages = useAssistant((s) => s.messages);
  const asked = messages.filter((m) => m.role === 'user').map((m) => m.text);
  const text = ui[locale].suggest;
  const items = suggestionsFor(page, asked, text, page === 'home' ? 5 : 3);
  return (
    <ul
      aria-label={t('assistant.suggestions')}
      className={`suggestions mb-4 flex text-[14px] ${
        page === 'home'
          ? 'gap-x-6 gap-y-1 max-lg:-mx-5 max-lg:overflow-x-auto max-lg:px-5 max-lg:[scrollbar-width:none] lg:-mx-40 lg:flex-wrap lg:justify-center'
          : 'flex-col items-start'
      }`}
    >
      {items.map((id) => (
        <li key={id} className="shrink-0">
          <button
            type="button"
            onClick={() => void send(text[id])}
            className="min-h-8 text-left text-soft underline decoration-transparent underline-offset-[6px] transition-colors hover:text-ink hover:decoration-cyan/60"
          >
            {text[id]}
          </button>
        </li>
      ))}
    </ul>
  );
}

export function Assistant({ anchor }: { anchor: RefObject<HTMLDivElement | null> }) {
  const { t } = useTranslation();
  const { page } = useRoute();
  const { messages, sheetOpen, announcement, orbStatic, machine, continuous, contact } =
    useAssistant();
  const dock = useRef<HTMLDivElement>(null);
  const voice = useRef<HTMLDivElement>(null);
  const view = page === 'home' ? 'home' : 'panel';
  useFlip(dock, view);
  useFlip(voice, view);
  const started = messages.length > 0;

  return (
    <aside className="assistant" aria-label={t('assistant.label')}>
      <div ref={anchor} className="anchor" aria-hidden="true">
        <div
          className={`size-full transition-opacity duration-700 ${orbStatic ? '' : 'opacity-0'}`}
        >
          <OrbFallback state={orbStateOf(machine.phase)} />
        </div>
      </div>

      <div
        ref={voice}
        className="voice flex flex-col"
        data-open={sheetOpen && started}
        id="conversation"
      >
        <div className="mb-3 flex min-h-8 items-center justify-between">
          <Status />
          {started && (
            <button
              type="button"
              onClick={restart}
              className="flex min-h-8 items-center gap-1.5 text-[13px] text-mute hover:text-ink"
            >
              <RotateCcw size={13} aria-hidden="true" />
              {t('assistant.restart')}
            </button>
          )}
        </div>
        <Transcript />
      </div>

      <div ref={dock} className="dock">
        {view === 'panel' && started && !continuous && (
          <button
            type="button"
            aria-expanded={sheetOpen}
            aria-controls="conversation"
            onClick={() => useAssistant.setState({ sheetOpen: !sheetOpen })}
            className="mb-1 flex min-h-8 items-center gap-1.5 text-[13px] text-soft lg:hidden"
          >
            {sheetOpen ? (
              <ChevronDown size={15} aria-hidden="true" />
            ) : (
              <ChevronUp size={15} aria-hidden="true" />
            )}
            {sheetOpen ? t('assistant.hide') : t('assistant.show')}
          </button>
        )}
        {!continuous && !contact && <Suggestions />}
        <Composer />
      </div>

      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>
    </aside>
  );
}
