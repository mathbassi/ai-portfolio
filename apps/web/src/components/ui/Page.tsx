import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useRoute } from '../../hooks/useLocale';

export function Page({
  title,
  lead,
  children,
}: {
  title: string;
  lead?: string;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const { to } = useRoute();
  return (
    <article className="rise">
      <header className="mb-12 lg:mb-16">
        <div className="flex items-start justify-between gap-6">
          <h1
            tabIndex={-1}
            className="text-[clamp(32px,4vw,52px)] leading-[1.08] font-light tracking-[-0.03em]"
          >
            {title}
          </h1>
          <Link
            to={to()}
            aria-label={t('nav.home')}
            title={t('nav.home')}
            className="-mt-0.5 grid size-11 shrink-0 place-items-center rounded-full text-mute transition-colors hover:bg-surface hover:text-ink"
          >
            <X size={20} />
          </Link>
        </div>
        {lead && <p className="mt-4 max-w-[58ch] text-[17px] text-soft">{lead}</p>}
      </header>
      {children}
    </article>
  );
}

export const Section = ({
  title,
  id,
  children,
}: {
  title: string;
  id?: string;
  children: ReactNode;
}) => (
  <section id={id} className="mt-14 scroll-mt-28">
    <h2 className="mb-5 text-[20px] font-medium tracking-[-0.01em]">{title}</h2>
    {children}
  </section>
);
