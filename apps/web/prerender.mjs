// Writes one HTML file per route and language, plus robots.txt and sitemap.xml.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, 'dist');
const { render, paths } = await import(pathToFileURL(join(here, 'dist-ssr/entry-server.js')).href);
const site = (process.env.SITE_URL ?? '').replace(/\/+$/, '');
if (site && !/^https:\/\/[^/]+$/.test(site))
  throw new Error('SITE_URL deve ser como https://exemplo.com');

const template = readFileSync(join(dist, 'index.html'), 'utf8');
const page = (path) => {
  const { html, head, lang } = render(path, site);
  return template
    .replace('<html lang="pt-BR">', `<html lang="${lang}">`)
    .replace('<!--head-->', () => head)
    .replace('<!--app-->', () => html);
};
const write = (file, content) => {
  mkdirSync(dirname(join(dist, file)), { recursive: true });
  writeFileSync(join(dist, file), content);
};

for (const path of paths) write(path === '/' ? 'index.html' : `${path.slice(1)}.html`, page(path));
write('404.html', page('/404'));
write(
  'robots.txt',
  `User-agent: *\nAllow: /\nDisallow: /api/\n${site ? `\nSitemap: ${site}/sitemap.xml\n` : ''}`,
);
if (site) {
  const urls = paths.map((p) => `  <url><loc>${site}${p}</loc></url>`).join('\n');
  write(
    'sitemap.xml',
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
  );
} else {
  console.warn('SITE_URL não definida: sem sitemap, URL canônica e imagem de compartilhamento.');
}
rmSync(join(here, 'dist-ssr'), { recursive: true });
console.log(`${paths.length + 1} páginas pré-renderizadas.`);
