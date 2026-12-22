import { getSkill, knowledge, projectsForSkill, type Skill } from '@portfolio/shared';
import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { Page } from '../components/ui/Page';
import { useRoute } from '../hooks/useLocale';

function Evidence({ skill }: { skill: Skill }) {
  const { t } = useTranslation();
  const { locale, to } = useRoute();
  const projects = projectsForSkill(skill.id);
  const experience = knowledge.experience.filter((e) => e.skills.includes(skill.id));
  return (
    <m.div
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto' }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
      className="overflow-hidden"
      role="status"
    >
      <div className="mt-4 border-l-2 border-cyan pl-5">
        <p className="font-medium">{skill.name[locale]}</p>
        {projects.length + experience.length > 0 ? (
          <ul className="mt-1 text-[15px]" aria-label={t('skills.evidence')}>
            {projects.map((p) => (
              <li key={p.id}>
                <Link
                  to={to('project', p.id)}
                  className="link inline-block py-1 text-soft hover:text-ink"
                >
                  {p.title[locale]}
                </Link>
              </li>
            ))}
            {experience.map((e) => (
              <li key={e.id}>
                <Link
                  to={to('experience')}
                  className="link inline-block py-1 text-soft hover:text-ink"
                >
                  {e.company}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-[15px] text-soft">{t('skills.declared')}</p>
        )}
      </div>
    </m.div>
  );
}

export function Skills() {
  const { t } = useTranslation();
  const { locale } = useRoute();
  const [params, setParams] = useSearchParams();
  const selected = getSkill(params.get('skill') ?? '');
  const toggle = (id: string) =>
    setParams(selected?.id === id ? {} : { skill: id }, {
      replace: true,
      preventScrollReset: true,
    });

  return (
    <Page title={t('skills.title')} lead={t('skills.lead')}>
      <div>
        {knowledge.skills.map((domain) => (
          <section
            key={domain.id}
            className="grid gap-3 border-t border-line py-7 sm:grid-cols-[13rem_1fr] sm:gap-8"
          >
            <h2 className="text-[16px] text-soft">{domain.name[locale]}</h2>
            <div>
              <ul className="-mx-2 flex flex-wrap gap-y-1">
                {domain.skills.map((skill) => {
                  const count = projectsForSkill(skill.id).length;
                  return (
                    <li key={skill.id}>
                      <button
                        type="button"
                        aria-expanded={selected?.id === skill.id}
                        onClick={() => toggle(skill.id)}
                        className="min-h-9 rounded-md px-2 text-[17px] transition-colors hover:text-cyan aria-expanded:text-cyan"
                      >
                        {skill.name[locale]}
                        {count > 0 && (
                          <>
                            <sup
                              aria-hidden="true"
                              className="ml-1 font-mono text-[11px] text-mute"
                            >
                              {count}
                            </sup>
                            <span className="sr-only">, {t('skills.projects', { count })}</span>
                          </>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
              <AnimatePresence mode="wait" initial={false}>
                {selected?.domain === domain.id && <Evidence key={selected.id} skill={selected} />}
              </AnimatePresence>
            </div>
          </section>
        ))}
      </div>
    </Page>
  );
}
