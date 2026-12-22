/**
 * Validates /knowledge and writes the public subset consumed by web and worker.
 * Fails the build on schema errors, duplicated ids or broken references.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(root, 'knowledge');
const target = join(root, 'packages/shared/src/generated/knowledge.json');
const locales = ['pt-BR', 'en-US', 'es-ES'];

// knowledge.ts imports the generated file, so it must exist before the schemas load.
mkdirSync(dirname(target), { recursive: true });
if (!existsSync(target)) {
  writeFileSync(target, '{"skills":[],"projects":[]}');
}
const { knowledgeSchema } = await import('../packages/shared/src/knowledge.ts');

const json = (file: string): unknown => JSON.parse(readFileSync(join(source, file), 'utf8'));

function splitHeadings(content: string, level: number): Record<string, string> {
  const marker = `${'#'.repeat(level)} `;
  const out: Record<string, string> = {};
  let key = '';
  for (const line of content.split(/\r?\n/)) {
    if (line.startsWith(marker)) {
      key = line.slice(marker.length).trim();
      out[key] = '';
    } else if (key) out[key] += `${line}\n`;
  }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.trim()]));
}

function markdown(file: string, sections: boolean): Record<string, unknown> {
  const raw = readFileSync(join(source, file), 'utf8');
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(raw);
  if (!match) throw new Error(`${file}: frontmatter ausente`);
  const byLocale = splitHeadings(match[2]!, 1);
  for (const locale of locales) {
    if (!(locale in byLocale)) throw new Error(`${file}: falta a seção "# ${locale}"`);
  }
  const body = sections
    ? Object.fromEntries(Object.entries(byLocale).map(([l, c]) => [l, splitHeadings(c, 2)]))
    : byLocale;
  return { ...(parse(match[1]!) as Record<string, unknown>), body };
}

const folder = (name: string, sections: boolean) =>
  readdirSync(join(source, name))
    .filter((f) => f.endsWith('.md'))
    .map((f) => markdown(`${name}/${f}`, sections));

const parsed = knowledgeSchema.safeParse({
  profile: json('profile.json'),
  about: markdown('about.md', false),
  experience: folder('experience', false),
  projects: folder('projects', true),
  skills: json('skills.json'),
  education: json('education.json'),
  certifications: json('certifications.json'),
  languages: json('languages.json'),
  contact: json('contact.json'),
  faq: json('faq.json'),
});
if (!parsed.success) {
  console.error('Base de conhecimento inválida:');
  for (const issue of parsed.error.issues) {
    console.error(`  ${issue.path.join('.')}: ${issue.message}`);
  }
  process.exit(1);
}

const all = parsed.data;
const errors: string[] = [];
if (all.profile.visibility !== 'public' || all.about.visibility !== 'public') {
  errors.push('profile.json e about.md precisam ser públicos');
}
const isPublic = <T extends { visibility: string }>(items: T[]) =>
  items.filter((i) => i.visibility === 'public');

const projects = isPublic(all.projects).sort((a, b) => a.order - b.order);
const skillIds = new Set(all.skills.flatMap((d) => d.skills.map((s) => s.id)));
const knownProjects = new Set(all.projects.map((p) => p.id));
const publicProjects = new Set(projects.map((p) => p.id));

const unique = (label: string, ids: string[]) => {
  const repeated = ids.filter((value, i) => ids.indexOf(value) !== i);
  if (repeated.length) errors.push(`${label}: ids repetidos: ${repeated.join(', ')}`);
};
unique(
  'projects',
  all.projects.map((p) => p.id),
);
unique(
  'experience',
  all.experience.map((e) => e.id),
);
unique(
  'faq',
  all.faq.map((f) => f.id),
);
unique(
  'skills',
  all.skills.flatMap((d) => d.skills.map((s) => s.id)),
);

for (const doc of [...all.projects, ...all.experience]) {
  const technologies = 'technologies' in doc ? doc.technologies : [];
  for (const s of [...doc.skills, ...technologies]) {
    if (!skillIds.has(s)) errors.push(`${doc.id}: competência desconhecida "${s}"`);
  }
  for (const p of 'related' in doc ? doc.related : doc.projects) {
    if (!knownProjects.has(p)) errors.push(`${doc.id}: projeto desconhecido "${p}"`);
  }
}
for (const p of all.projects) {
  const keys = locales.map((l) =>
    Object.keys(p.body[l as 'pt-BR'])
      .sort()
      .join(),
  );
  if (new Set(keys).size > 1) errors.push(`${p.id}: seções diferentes entre idiomas`);
}
const resume = all.contact.resume;
if (resume && !existsSync(join(root, 'apps/web/public', resume))) {
  errors.push(`contact.json: currículo não encontrado em apps/web/public${resume}`);
}
if (errors.length) {
  console.error(`Base de conhecimento inválida:\n  ${errors.join('\n  ')}`);
  process.exit(1);
}

const output = {
  ...all,
  projects: projects.map((p) => ({
    ...p,
    related: p.related.filter((r) => publicProjects.has(r)),
  })),
  experience: isPublic(all.experience)
    .sort(
      (a, b) =>
        Number(b.current) - Number(a.current) || (b.start ?? '').localeCompare(a.start ?? ''),
    )
    .map((e) => ({ ...e, projects: e.projects.filter((p) => publicProjects.has(p)) })),
  education: isPublic(all.education),
  certifications: isPublic(all.certifications),
  languages: isPublic(all.languages),
  faq: isPublic(all.faq),
};
writeFileSync(target, `${JSON.stringify(output, null, 2)}\n`);
console.log(
  `Base de conhecimento válida: ${projects.length} projetos, ${skillIds.size} competências.`,
);
