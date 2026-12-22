import { knowledge, LOCALES, type Locale } from '@portfolio/shared';
import { Menu, Volume2, VolumeX, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, NavLink } from 'react-router';
import { useRoute } from '../../hooks/useLocale';
import { visibleSections } from '../../routes';
import { setSpeech } from '../../services/conversation';
import { useAssistant } from '../../stores/assistant';
import { executeTool } from '../../tools/execute';
import { Monogram } from '../ui/Monogram';

const NAMES: Record<Locale, [string, string]> = {
  'pt-BR': ['PT', 'Português'],
  'en-US': ['EN', 'English'],
  'es-ES': ['ES', 'Español'],
};

function LanguageSwitch() {
  const { t } = useTranslation();
  const { locale } = useRoute();
  return (
    <div role="group" aria-label={t('nav.language')} className="flex text-[13px]">
      {LOCALES.map((l) => (
        <button
          key={l}
          type="button"
          lang={l}
          aria-pressed={l === locale}
          aria-label={NAMES[l].join(', ')}
          onClick={() => executeTool({ tool: 'changeLanguage', arguments: { language: l } })}
          className="min-h-9 px-2 text-mute transition-colors hover:text-ink aria-pressed:text-ink aria-pressed:underline aria-pressed:decoration-cyan aria-pressed:decoration-2 aria-pressed:underline-offset-[6px]"
        >
          {NAMES[l][0]}
        </button>
      ))}
    </div>
  );
}

export function Header() {
  const { t } = useTranslation();
  const { to, page } = useRoute();
  const speechOn = useAssistant((s) => s.speechOn);
  const menu = useRef<HTMLDialogElement>(null);
  const { resume } = knowledge.contact;

  useEffect(() => menu.current?.close(), [page]);

  const links = visibleSections.map((section) => (
    <NavLink
      key={section}
      to={to(section)}
      className="py-2 text-soft transition-colors hover:text-ink aria-[current=page]:text-ink"
    >
      {t(`nav.${section}`)}
    </NavLink>
  ));

  return (
    <header className="fixed inset-x-0 top-0 z-10 flex h-18 items-center justify-between bg-gradient-to-b from-void from-40% to-transparent px-5 lg:px-[clamp(32px,4vw,80px)]">
      <Link to={to()} aria-label={`${knowledge.profile.name}, ${t('nav.home')}`} className="py-2">
        <Monogram />
      </Link>

      <nav
        aria-label={t('nav.main')}
        className="absolute left-1/2 hidden w-max -translate-x-1/2 gap-5 text-[14px] whitespace-nowrap lg:flex xl:gap-8"
      >
        {links}
      </nav>

      <div className="flex items-center gap-1 lg:gap-3">
        <LanguageSwitch />
        <button
          type="button"
          aria-pressed={speechOn}
          aria-label={speechOn ? t('voice.off') : t('voice.on')}
          title={speechOn ? t('voice.off') : t('voice.on')}
          onClick={() => setSpeech(!speechOn)}
          className="grid size-10 place-items-center text-soft transition-colors hover:text-ink aria-pressed:text-cyan"
        >
          {speechOn ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
        {resume && (
          <a
            href={resume}
            download
            className="hidden text-[14px] text-soft hover:text-ink lg:block"
          >
            {t('nav.resume')}
          </a>
        )}
        <button
          type="button"
          aria-label={t('nav.menu')}
          aria-haspopup="dialog"
          onClick={() => menu.current?.showModal()}
          className="-mr-2 grid size-10 place-items-center text-ink lg:hidden"
        >
          <Menu size={20} />
        </button>
      </div>

      <dialog
        ref={menu}
        aria-label={t('nav.main')}
        className="m-0 h-dvh max-h-none w-full max-w-none bg-void/97 p-5 text-ink"
      >
        <div className="flex justify-end">
          <button
            type="button"
            aria-label={t('nav.closeMenu')}
            onClick={() => menu.current?.close()}
            className="-mr-2 grid size-10 place-items-center"
          >
            <X size={22} />
          </button>
        </div>
        {/* Choosing the page already open changes no route, so the click closes it too. */}
        <nav
          aria-label={t('nav.main')}
          onClick={() => menu.current?.close()}
          className="mt-6 flex flex-col gap-2 text-[28px] font-light"
        >
          {links}
          {resume && (
            <a href={resume} download className="py-2 text-soft">
              {t('nav.resume')}
            </a>
          )}
        </nav>
      </dialog>
    </header>
  );
}
