import {
  availableCategories,
  getSkill,
  knowledge,
  projectsForSkill,
  type Project,
} from '@portfolio/shared';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { FlowMark } from '../components/portfolio/Flow';
import { Page } from '../components/ui/Page';
import { useRoute } from '../hooks/useLocale';

function Row({ project }: { project: Project }) {
  const { t } = useTranslation();
  const { locale, to } = useRoute();
  return (
    <li className="border-t border-line last:border-b">
      <Link
        to={to('project', project.id)}
        className="group grid gap-x-8 gap-y-2 py-7 transition-[padding] duration-500 ease-(--ease-out) hover:pl-3 sm:grid-cols-[1fr_auto]"
      >
        <h2 className="text-[22px] leading-snug font-medium tracking-[-0.015em]">
          {project.title[locale]}
        </h2>
        <span className="flex items-center sm:row-span-2 sm:justify-end">
          <FlowMark steps={project.flow.length} />
        </span>
        <p className="max-w-[56ch] text-soft">
          {project.summary[locale]}
          {project.kind && (
            <span className={`ml-2 ${project.kind === 'personal' ? 'text-cyan' : 'text-mute'}`}>
              {t(`projects.${project.kind}`)}
            </span>
          )}
        </p>
      </Link>
    </li>
  );
}

export function Projects() {
  const { t } = useTranslation();
  const { locale } = useRoute();
  const [params, setParams] = useSearchParams();
  const category = availableCategories.find((c) => c === params.get('category'));
  const skill = getSkill(params.get('skill') ?? '');
  const shown = (skill ? projectsForSkill(skill.id) : knowledge.projects).filter(
    (p) => !category || p.categories.includes(category),
  );
  const choose = (value?: string) =>
    setParams(value ? { category: value } : {}, { preventScrollReset: true });

  return (
    <Page title={t('projects.title')} lead={t('projects.lead')}>
      <div>
        <div
          role="group"
          aria-label={t('projects.filter')}
          className="-ml-3 flex flex-wrap text-[14px]"
        >
          {[undefined, ...availableCategories].map((c) => (
            <button
              key={c ?? 'all'}
              type="button"
              aria-pressed={c === category && !skill}
              onClick={() => choose(c)}
              className="min-h-10 rounded-full px-3 text-mute transition-colors hover:text-ink aria-pressed:bg-surface aria-pressed:text-ink"
            >
              {t(`category.${c ?? 'all'}`)}
            </button>
          ))}
        </div>
        <p className="mt-3 mb-6 text-[14px] text-mute" role="status">
          {skill && (
            <>
              <span className="text-ink">
                {t('projects.bySkill', { name: skill.name[locale] })}
              </span>{' '}
              <button type="button" className="link mr-3 min-h-8" onClick={() => choose()}>
                {t('projects.clear')}
              </button>
            </>
          )}
          {t('projects.count', { count: shown.length })}
        </p>
      </div>
      {shown.length ? (
        <ul>
          {shown.map((p) => (
            <Row key={p.id} project={p} />
          ))}
        </ul>
      ) : (
        <p className="text-soft">{t('projects.empty')}</p>
      )}
    </Page>
  );
}
