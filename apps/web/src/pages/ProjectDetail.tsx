import { getProject, type ProjectSectionKey } from '@portfolio/shared';
import { ArrowLeft, ArrowUpRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { FlowDiagram } from '../components/portfolio/Flow';
import { Page, Section } from '../components/ui/Page';
import { SkillLinks } from '../components/ui/SkillLinks';
import { useRoute } from '../hooks/useLocale';

const SECTIONS: ProjectSectionKey[] = ['problem', 'solution', 'role', 'challenges', 'results'];

export function ProjectDetail({ id }: { id: string }) {
  const { t } = useTranslation();
  const { locale, to } = useRoute();
  const project = getProject(id);
  if (!project) return null;
  const body = project.body[locale];
  const facts = [
    project.kind && t(`projects.${project.kind}`),
    ...project.categories.filter((c) => c !== 'personal').map((c) => t(`category.${c}`)),
    project.status?.[locale],
  ].filter(Boolean);
  const written = SECTIONS.filter((key) => body[key]);

  return (
    <Page title={project.title[locale]} lead={project.summary[locale]}>
      <p className="-mt-6 text-[14px] text-mute lg:-mt-10">{facts.join(', ')}</p>
      {written.length > 0 && (
        <div className="mt-12 grid gap-10 sm:grid-cols-2">
          {written.map((key) => (
            <section key={key}>
              <h2 className="mb-2 text-[17px] font-medium">{t(`projects.${key}`)}</h2>
              <p className="text-soft">{body[key]}</p>
            </section>
          ))}
        </div>
      )}
      {project.flow.length > 0 && (
        <Section title={t('projects.flow')} id="flow">
          <FlowDiagram steps={project.flow} />
          <p className="mt-6 text-[13px] text-mute">{t('projects.flowNote')}</p>
        </Section>
      )}
      <Section title={t('projects.skills')}>
        <SkillLinks ids={[...new Set([...project.skills, ...project.technologies])]} />
      </Section>
      {(project.repository || project.demo) && (
        <p className="mt-10 flex gap-6">
          {(
            [
              ['repository', project.repository],
              ['demo', project.demo],
            ] as const
          ).map(
            ([key, url]) =>
              url && (
                <a
                  key={key}
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="link inline-flex items-center gap-1"
                >
                  {t(`projects.${key}`)}
                  <ArrowUpRight size={15} aria-hidden="true" />
                  <span className="sr-only">({t('contact.newTab')})</span>
                </a>
              ),
          )}
        </p>
      )}
      {project.related.length > 0 && (
        <Section title={t('projects.related')} id="related">
          <ul className="space-y-1">
            {project.related.map((r) => (
              <li key={r}>
                <Link
                  to={to('project', r)}
                  className="link inline-block py-1.5 text-soft hover:text-ink"
                >
                  {getProject(r)?.title[locale]}
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <p className="mt-16">
        <Link
          to={to('projects')}
          className="inline-flex min-h-10 items-center gap-2 text-soft hover:text-ink"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          {t('projects.back')}
        </Link>
      </p>
    </Page>
  );
}
