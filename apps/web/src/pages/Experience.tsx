import { getProject, knowledge } from '@portfolio/shared';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Page } from '../components/ui/Page';
import { SkillLinks } from '../components/ui/SkillLinks';
import { useRoute } from '../hooks/useLocale';

export function Experience() {
  const { t } = useTranslation();
  const { locale, to } = useRoute();
  return (
    <Page title={t('experience.title')}>
      <ol className="space-y-20 border-l border-line pl-7 sm:pl-10">
        {knowledge.experience.map((e) => {
          const period = [e.start, e.end ?? (e.current ? t('experience.current') : undefined)]
            .filter(Boolean)
            .join(' – ');
          return (
            <li key={e.id} className="relative">
              <span
                aria-hidden="true"
                className="absolute top-3 -left-[33px] size-[11px] rounded-full bg-cyan ring-4 ring-void sm:-left-[45px]"
              />
              <h2 className="text-[26px] font-medium tracking-[-0.02em]">{e.company}</h2>
              <p className="text-soft">
                {e.title[locale]}
                {period && <span className="ml-3 font-mono text-[13px] text-mute">{period}</span>}
              </p>
              <p className="mt-5 max-w-[62ch] text-soft">{e.body[locale]}</p>

              {e.results.length > 0 && (
                <>
                  <h3 className="mt-10 mb-3 font-medium">{t('experience.results')}</h3>
                  <ul className="list-disc space-y-1 pl-5 text-soft">
                    {e.results.map((r, i) => (
                      <li key={i}>{r[locale]}</li>
                    ))}
                  </ul>
                </>
              )}
              {e.projects.length > 0 && (
                <>
                  <h3 className="mt-10 mb-3 font-medium">{t('experience.work')}</h3>
                  <ul className="grid gap-x-10 sm:grid-cols-2">
                    {e.projects.map((id) => (
                      <li key={id}>
                        <Link
                          to={to('project', id)}
                          className="link inline-block py-1.5 text-soft hover:text-ink"
                        >
                          {getProject(id)?.title[locale]}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <h3 className="mt-10 mb-3 font-medium">{t('experience.skills')}</h3>
              <SkillLinks ids={e.skills} />
            </li>
          );
        })}
      </ol>
    </Page>
  );
}
