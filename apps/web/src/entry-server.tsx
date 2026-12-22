import { knowledge, LOCALES } from '@portfolio/shared';
import { StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router';
import { App } from './App';
import { allRoutes, headFor, href, parseRoute, type Route } from './routes';

const escape = (value: string) =>
  value.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

const pathOf = (r: Route) => href(r.locale, r.page, r.projectId);

export const paths = allRoutes.map(pathOf);

function structuredData(route: Route, site: string): string {
  const { profile, contact } = knowledge;
  const data = {
    '@context': 'https://schema.org',
    '@type': 'Person',
    name: profile.name,
    jobTitle: profile.headline,
    description: profile.summary[route.locale],
    worksFor: { '@type': 'Organization', name: profile.company },
    knowsAbout: knowledge.skills.flatMap((d) => d.skills.map((s) => s.name[route.locale])),
    ...(site ? { url: site + href(route.locale) } : {}),
    sameAs: [contact.linkedin, contact.github].filter(Boolean),
  };
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

export function render(path: string, site: string) {
  const route = parseRoute(path);
  const { title, description } = headFor(route);
  const missing = route.page === 'not-found';
  const tags = [
    `<title>${escape(title)}</title>`,
    `<meta name="description" content="${escape(description)}">`,
    `<meta property="og:type" content="profile">`,
    `<meta property="og:title" content="${escape(title)}">`,
    `<meta property="og:description" content="${escape(description)}">`,
    `<meta property="og:locale" content="${route.locale.replace('-', '_')}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${escape(title)}">`,
    `<meta name="twitter:description" content="${escape(description)}">`,
  ];
  if (missing) tags.push('<meta name="robots" content="noindex">');
  if (!missing) {
    tags.push(`<script type="application/ld+json">${structuredData(route, site)}</script>`);
    if (site) {
      const url = site + href(route.locale, route.page, route.projectId);
      tags.push(
        `<link rel="canonical" href="${url}">`,
        `<meta property="og:url" content="${url}">`,
        `<meta property="og:image" content="${site}/og.png">`,
        `<meta name="twitter:image" content="${site}/og.png">`,
        ...LOCALES.map(
          (l) =>
            `<link rel="alternate" hreflang="${l}" href="${site + href(l, route.page, route.projectId)}">`,
        ),
        `<link rel="alternate" hreflang="x-default" href="${site + href('pt-BR', route.page, route.projectId)}">`,
      );
    }
  }
  const html = renderToString(
    <StrictMode>
      <StaticRouter location={path}>
        <App />
      </StaticRouter>
    </StrictMode>,
  );
  return { html, head: tags.join('\n    '), lang: route.locale };
}
