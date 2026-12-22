import { knowledge } from '@portfolio/shared';
import { useTranslation } from 'react-i18next';
import { Page, Section } from '../components/ui/Page';
import { useRoute } from '../hooks/useLocale';

export function About() {
  const { t } = useTranslation();
  const { locale } = useRoute();
  const { about, profile, education, languages } = knowledge;
  return (
    <Page title={t('about.title')} lead={profile.summary[locale]}>
      <div className="max-w-[64ch] space-y-5 text-[16px] text-soft">
        {about.body[locale].split(/\n\n+/).map((p) => (
          <p key={p}>{p}</p>
        ))}
      </div>
      {about.stages.length > 0 && (
        <Section title={t('about.path')}>
          <ol className="grid gap-4 sm:grid-cols-3">
            {about.stages.map((stage, i) => (
              <li
                key={i}
                className="border-t-2 pt-3"
                style={{
                  borderColor: `color-mix(in srgb, var(--color-cyan) ${((i + 1) / about.stages.length) * 100}%, var(--color-line))`,
                }}
              >
                {stage[locale]}
              </li>
            ))}
          </ol>
        </Section>
      )}
      <Section title={t('about.specialties')}>
        <dl>
          {profile.specialties.map((s) => (
            <div
              key={s.id}
              className="grid gap-1 border-t border-line py-5 sm:grid-cols-[15rem_1fr]"
            >
              <dt>{s.title[locale]}</dt>
              <dd className="text-soft">{s.text[locale]}</dd>
            </div>
          ))}
        </dl>
      </Section>
      {education.length > 0 && (
        <Section title={t('about.education')}>
          <ul className="space-y-3">
            {education.map((e) => (
              <li key={e.id}>
                {e.course[locale]}
                <span className="block text-soft">
                  {[e.institution, [e.start, e.end].filter(Boolean).join(' – ')]
                    .filter(Boolean)
                    .join(', ')}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {languages.length > 0 && (
        <Section title={t('about.languages')}>
          <ul className="space-y-1">
            {languages.map((l) => (
              <li key={l.id}>
                {l.name[locale]} <span className="text-soft">{l.level[locale]}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </Page>
  );
}
