import { getProject, knowledge, LOCALES, type Locale, type SectionId } from '@portfolio/shared';
import { messages } from './i18n/messages';

export const PREFIX: Record<Locale, string> = { 'pt-BR': '', 'en-US': '/en', 'es-ES': '/es' };

export type Page = 'home' | SectionId | 'project' | 'not-found';

export interface Route {
  locale: Locale;
  page: Page;
  projectId?: string;
}

/** Sections with something to show. Certifications only appear once they exist. */
export const visibleSections: SectionId[] = [
  'about',
  'experience',
  'projects',
  'skills',
  ...(knowledge.certifications.length ? (['certifications'] as const) : []),
  'contact',
];

export function href(locale: Locale, page: Page = 'home', projectId?: string): string {
  const path =
    page === 'home' ? '' : page === 'project' ? `/projects/${projectId ?? ''}` : `/${page}`;
  return `${PREFIX[locale]}${path}` || '/';
}

export function parseRoute(pathname: string): Route {
  const parts = pathname.split('/').filter(Boolean);
  let locale: Locale = 'pt-BR';
  if (parts[0] === 'en' || parts[0] === 'es') {
    locale = parts.shift() === 'en' ? 'en-US' : 'es-ES';
  }
  const [section, projectId, extra] = parts;
  if (!section) return { locale, page: 'home' };
  if (section === 'projects' && projectId && !extra) {
    return getProject(projectId)
      ? { locale, page: 'project', projectId }
      : { locale, page: 'not-found' };
  }
  const known: string[] = visibleSections;
  return known.includes(section) && !projectId
    ? { locale, page: section as SectionId }
    : { locale, page: 'not-found' };
}

/** Every URL that is pre-rendered. */
export const allRoutes: Route[] = LOCALES.flatMap((locale) => [
  { locale, page: 'home' as const },
  ...visibleSections.map((page) => ({ locale, page })),
  ...knowledge.projects.map((p) => ({ locale, page: 'project' as const, projectId: p.id })),
]);

export interface Head {
  title: string;
  description: string;
}

export function headFor({ locale, page, projectId }: Route): Head {
  const { profile } = knowledge;
  const m = messages[locale];
  const base = `${profile.name}, ${profile.headline}`;
  const project = projectId ? getProject(projectId) : undefined;
  if (project) {
    return {
      title: `${project.title[locale]} | ${profile.name}`,
      description: project.summary[locale],
    };
  }
  if (page === 'home' || page === 'project') {
    return {
      title: `${base} | ${profile.disciplines.join(', ')}`,
      description: profile.summary[locale],
    };
  }
  if (page === 'not-found') {
    return { title: `${m.notFound.title} | ${profile.name}`, description: m.notFound.text };
  }
  return { title: `${m.nav[page]} | ${base}`, description: m.meta[page] };
}
