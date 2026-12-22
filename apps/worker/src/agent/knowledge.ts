import {
  findTerms,
  knowledge,
  LOCALES,
  normalize,
  type Locale,
  type Localized,
} from '@portfolio/shared';

export interface KnowledgeDocument {
  id: string;
  /** Text given to the model, in the visitor's language. */
  text: string;
  /** Always part of the context. */
  essential: boolean;
}

export interface KnowledgeQuery {
  text: string;
  locale: Locale;
  maxChars: number;
  /** Project open in the interface. */
  projectId?: string;
}

/** Asynchronous so that a vector index can replace the keyword search later. */
export interface KnowledgeRetriever {
  retrieve(query: KnowledgeQuery): Promise<KnowledgeDocument[]>;
}

interface IndexedDocument {
  id: string;
  essential: boolean;
  skills: string[];
  tags: string[];
  text: Localized;
  /** Words in the three languages, so a question matches whatever its language. */
  title: Set<string>;
  words: Set<string>;
}

const localized = (build: (locale: Locale) => string): Localized => ({
  'pt-BR': build('pt-BR'),
  'en-US': build('en-US'),
  'es-ES': build('es-ES'),
});
const wordsOf = (value: string) =>
  normalize(value)
    .split(' ')
    .filter((w) => w.length > 3);
const lines = (...items: (string | false | null | undefined)[]) => items.filter(Boolean).join('\n');

function buildIndex(): IndexedDocument[] {
  const { profile, about, experience, projects, skills, contact, faq } = knowledge;
  const document = (
    id: string,
    title: Localized,
    text: Localized,
    extra: Partial<Pick<IndexedDocument, 'essential' | 'skills' | 'tags'>> = {},
  ): IndexedDocument => ({
    id,
    essential: false,
    skills: [],
    tags: [],
    ...extra,
    text,
    title: new Set(wordsOf(LOCALES.map((l) => title[l]).join(' '))),
    words: new Set(wordsOf(LOCALES.map((l) => text[l]).join(' '))),
  });
  const plain = (value: string) => localized(() => value);
  const titles = (areas: boolean, l: Locale) =>
    projects
      .filter((p) => (p.kind === 'area') === areas)
      .map((p) => `${p.id}: ${p.title[l]}`)
      .join('; ');

  const missing = [
    !knowledge.certifications.length && 'certifications',
    !knowledge.education.length && 'education',
    !knowledge.languages.length && 'language levels',
    !contact.github && 'GitHub profile',
    !contact.email && 'email',
    !contact.resume && 'résumé file',
  ].filter(Boolean);

  return [
    document(
      'profile',
      plain(profile.name),
      localized((l) =>
        lines(
          `Profile: ${profile.name}, ${profile.headline}, ${profile.company}, ${profile.location[l]}.`,
          profile.summary[l],
          ...skills.map(
            (d) => `Skills, ${d.name[l]}: ${d.skills.map((s) => s.name[l]).join(', ')}.`,
          ),
          `Personal projects (id: title): ${titles(false, l)}.`,
          `Areas of experience, not projects (id: title): ${titles(true, l)}.`,
          ...knowledge.certifications.map(
            (c) => `Completed course or certification: ${c.name}, ${c.issuer}.`,
          ),
          ...knowledge.education.map((e) => `Education: ${e.course[l]}, ${e.institution}.`),
          ...knowledge.languages.map((x) => `Language: ${x.name[l]}, ${x.level[l]}.`),
          missing.length > 0 && `Not in the public portfolio: ${missing.join(', ')}.`,
          contact.linkedin && 'Contact: LinkedIn, available on the contact page.',
          contact.email && `Contact email: ${contact.email}.`,
          'The assistant can also deliver a message from the visitor to Matheus.',
        ),
      ),
      { essential: true },
    ),
    ...experience.map((e) =>
      document(
        `experience-${e.id}`,
        plain(`${e.company} experiencia experience carreira career carrera trajetoria trayectoria`),
        localized((l) =>
          lines(
            `Experience: ${e.title[l]}, ${e.company}${e.start ? `, ${e.start} to ${e.end ?? 'today'}` : ''}. ${e.body[l]}`,
            ...e.results.map((r) => `- ${r[l]}`),
          ),
        ),
        { skills: e.skills, tags: e.tags },
      ),
    ),
    document(
      'about',
      about.title,
      localized((l) =>
        lines(`About: ${about.body[l]}`, `Path: ${about.stages.map((s) => s[l]).join(', ')}.`),
      ),
      { tags: about.tags },
    ),
    ...profile.specialties.map((s) =>
      document(
        `specialty-${s.id}`,
        s.title,
        localized((l) => `Specialty, ${s.title[l]}: ${s.text[l]}`),
      ),
    ),
    ...projects.map((p) =>
      document(
        p.id,
        p.title,
        localized((l) =>
          lines(
            `${p.kind === 'area' ? 'Area of experience' : 'Project'} ${p.id}, ${p.title[l]}: ${p.summary[l]}`,
            ...Object.values(p.body[l]),
            p.status && `Status: ${p.status[l]}`,
            p.flow.length > 0 && `Flow: ${p.flow.map((f) => f[l]).join(' > ')}`,
          ),
        ),
        { skills: [...p.skills, ...p.technologies], tags: [...p.tags, ...p.categories] },
      ),
    ),
    ...faq
      .filter((f) => f.id !== 'private')
      .map((f) =>
        document(
          `faq-${f.id}`,
          f.question,
          localized((l) => `${f.question[l]} ${f.answer[l]}`),
          {
            tags: f.keywords,
          },
        ),
      ),
  ];
}

let index: IndexedDocument[] | undefined;

export class KeywordRetriever implements KnowledgeRetriever {
  async retrieve({
    text,
    locale,
    maxChars,
    projectId,
  }: KnowledgeQuery): Promise<KnowledgeDocument[]> {
    index ??= buildIndex();
    const pick = (d: IndexedDocument) => ({
      id: d.id,
      text: d.text[locale],
      essential: d.essential,
    });
    const size = (docs: IndexedDocument[]) =>
      docs.reduce((total, d) => total + d.text[locale].length + 2, 0);
    if (size(index) <= maxChars) return index.map(pick);

    const { skills } = findTerms(text);
    const query = ` ${normalize(text)} `;
    const queryWords = new Set(wordsOf(text));
    const score = (d: IndexedDocument) => {
      let total = d.id === projectId ? 10 : 0;
      total += 5 * d.skills.filter((s) => skills.includes(s)).length;
      total += 3 * d.tags.filter((tag) => query.includes(` ${normalize(tag)} `)).length;
      for (const word of queryWords) {
        if (d.title.has(word)) total += 5;
        else if (d.words.has(word)) total += 1;
      }
      return total;
    };
    const selected = index.filter((d) => d.essential);
    let used = size(selected);
    const ranked = index
      .filter((d) => !d.essential)
      .map((d) => ({ d, score: score(d) }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score);
    for (const { d } of ranked) {
      const cost = size([d]);
      if (used + cost > maxChars) continue;
      used += cost;
      selected.push(d);
    }
    return selected.map(pick);
  }
}
