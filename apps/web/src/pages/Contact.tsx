import { knowledge } from '@portfolio/shared';
import { ArrowUpRight, Download, Mail } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ContactForm } from '../components/contact/ContactForm';
import { CONTACT_GRID } from '../components/contact/grid';
import { Page } from '../components/ui/Page';
import { useAssistant } from '../stores/assistant';

export function Contact() {
  const { t } = useTranslation();
  const canMessage = useAssistant((s) => s.canMessage);
  const { linkedin, github, email, resume } = knowledge.contact;
  const onlyLinkedIn = !!linkedin && !github && !email;
  const channels = [
    { name: 'LinkedIn', value: t('contact.profile'), url: linkedin, Icon: ArrowUpRight },
    { name: 'GitHub', value: t('contact.profile'), url: github, Icon: ArrowUpRight },
    { name: t('contact.email'), value: email, url: email && `mailto:${email}`, Icon: Mail },
    { name: 'PDF', value: t('contact.resume'), url: resume, Icon: Download },
  ];
  return (
    <Page
      title={t('contact.title')}
      lead={onlyLinkedIn ? t('contact.lead') : t('contact.leadMany')}
    >
      <ul className={CONTACT_GRID}>
        {channels.map(
          ({ name, value, url, Icon }) =>
            url && (
              <li key={name}>
                <a
                  href={url}
                  {...(Icon === ArrowUpRight && { target: '_blank', rel: 'noopener noreferrer' })}
                  {...(Icon === Download && { download: true })}
                  className="group flex h-full items-center justify-between gap-4 rounded-xl bg-surface/80 p-4 ring-1 ring-line transition-shadow hover:ring-blue"
                >
                  <span className="min-w-0">
                    <span className="block text-[14px] text-soft">{name}</span>{' '}
                    <span className="block text-[16px] [overflow-wrap:anywhere]">{value}</span>
                  </span>
                  <Icon
                    size={20}
                    className="shrink-0 text-mute transition-colors group-hover:text-cyan"
                    aria-hidden="true"
                  />
                  {Icon === ArrowUpRight && (
                    <span className="sr-only">({t('contact.newTab')})</span>
                  )}
                </a>
              </li>
            ),
        )}
      </ul>
      {canMessage && <ContactForm />}
    </Page>
  );
}
