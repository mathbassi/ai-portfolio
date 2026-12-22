import { z } from 'zod';
import generated from './generated/knowledge.json';

export const LOCALES = ['pt-BR', 'en-US', 'es-ES'] as const;
export type Locale = (typeof LOCALES)[number];
export const localeSchema = z.enum(LOCALES);

const text = z.string().trim().min(1);
export const localizedSchema = z.object({ 'pt-BR': text, 'en-US': text, 'es-ES': text }).strict();
export type Localized = z.infer<typeof localizedSchema>;

const id = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'use kebab-case');
const visibility = z.enum(['public', 'private']);
const httpsUrl = z.url({ protocol: /^https$/ });
const yearMonth = z.string().regex(/^\d{4}(-\d{2})?$/, 'use AAAA ou AAAA-MM');

export const PROJECT_CATEGORIES = [
  'artificial-intelligence',
  'ai-agents',
  'automation',
  'cloud',
  'developer-tools',
  'personal',
  'games',
] as const;
export type ProjectCategory = (typeof PROJECT_CATEGORIES)[number];

export const profileSchema = z
  .object({
    id,
    visibility,
    name: text,
    monogram: text,
    headline: text,
    disciplines: z.array(text),
    company: text,
    location: localizedSchema,
    summary: localizedSchema,
    specialties: z.array(z.object({ id, title: localizedSchema, text: localizedSchema }).strict()),
  })
  .strict();

export const aboutSchema = z
  .object({
    id,
    title: localizedSchema,
    category: text,
    tags: z.array(text),
    visibility,
    /** Career path, oldest first. No dates implied. */
    stages: z.array(localizedSchema).default([]),
    body: localizedSchema,
  })
  .strict();

export const experienceSchema = z
  .object({
    id,
    title: localizedSchema,
    company: text,
    category: text,
    current: z.boolean().default(false),
    start: yearMonth.optional(),
    end: yearMonth.optional(),
    tags: z.array(text).default([]),
    skills: z.array(id).default([]),
    projects: z.array(id).default([]),
    results: z.array(localizedSchema).default([]),
    visibility,
    body: localizedSchema,
  })
  .strict();

const projectSectionsSchema = z
  .object({
    problem: text.optional(),
    solution: text.optional(),
    role: text.optional(),
    challenges: text.optional(),
    results: text.optional(),
  })
  .strict();
export type ProjectSectionKey = keyof z.infer<typeof projectSectionsSchema>;

export const projectSchema = z
  .object({
    id,
    order: z.number().int(),
    title: localizedSchema,
    summary: localizedSchema,
    categories: z.array(z.enum(PROJECT_CATEGORIES)).min(1),
    /** `area`: a general area of experience, not a specific project or product. */
    kind: z.enum(['professional', 'personal', 'area']).optional(),
    status: localizedSchema.optional(),
    tags: z.array(text).default([]),
    /** Skills this project is direct evidence of. */
    skills: z.array(id).default([]),
    /** Technologies confirmed as used in the project (ids from skills.json). */
    technologies: z.array(id).default([]),
    related: z.array(id).default([]),
    flow: z.array(localizedSchema).default([]),
    repository: httpsUrl.optional(),
    demo: httpsUrl.optional(),
    visibility,
    body: z
      .object({
        'pt-BR': projectSectionsSchema,
        'en-US': projectSectionsSchema,
        'es-ES': projectSectionsSchema,
      })
      .strict(),
  })
  .strict();

export const skillDomainSchema = z
  .object({
    id,
    name: localizedSchema,
    skills: z.array(
      z
        .object({
          id,
          name: localizedSchema,
          aliases: z.array(text).default([]),
          kind: z.enum(['technology', 'practice']),
        })
        .strict(),
    ),
  })
  .strict();

export const certificationSchema = z
  .object({
    id,
    name: text,
    issuer: text,
    date: yearMonth.optional(),
    credentialId: text.optional(),
    url: httpsUrl.optional(),
    image: text.optional(),
    visibility,
  })
  .strict();
export const educationSchema = z
  .object({
    id,
    course: localizedSchema,
    institution: text,
    start: yearMonth.optional(),
    end: yearMonth.optional(),
    visibility,
  })
  .strict();
export const languageSchema = z
  .object({ id, name: localizedSchema, level: localizedSchema, visibility })
  .strict();
export const contactSchema = z
  .object({
    linkedin: httpsUrl.nullable(),
    github: httpsUrl.nullable(),
    email: z.email().nullable(),
    /** Path of a file inside apps/web/public, e.g. "/resume.pdf". */
    resume: z
      .string()
      .regex(/^\/[\w./-]+$/)
      .nullable(),
  })
  .strict();
export const faqSchema = z
  .object({
    id,
    intent: text,
    visibility,
    keywords: z.array(text).min(1),
    question: localizedSchema,
    answer: localizedSchema,
  })
  .strict();

export const knowledgeSchema = z
  .object({
    profile: profileSchema,
    about: aboutSchema,
    experience: z.array(experienceSchema),
    projects: z.array(projectSchema),
    skills: z.array(skillDomainSchema),
    education: z.array(educationSchema),
    certifications: z.array(certificationSchema),
    languages: z.array(languageSchema),
    contact: contactSchema,
    faq: z.array(faqSchema),
  })
  .strict();

export type Knowledge = z.infer<typeof knowledgeSchema>;
export type Project = z.infer<typeof projectSchema>;
export type Experience = z.infer<typeof experienceSchema>;
export type SkillDomain = z.infer<typeof skillDomainSchema>;
export type Skill = SkillDomain['skills'][number];
export type Contact = z.infer<typeof contactSchema>;

/**
 * Public documents only. scripts/build-knowledge.ts validates every source file
 * against the schemas above and strips anything not marked `visibility: public`.
 */
export const knowledge = generated as unknown as Knowledge;

const skillIndex = new Map(
  knowledge.skills.flatMap((d) => d.skills.map((s) => [s.id, { ...s, domain: d.id }] as const)),
);
const projectIndex = new Map(knowledge.projects.map((p) => [p.id, p]));

export const allSkills = [...skillIndex.values()];
export const getSkill = (skillId: string) => skillIndex.get(skillId);
export const getProject = (projectId: string) => projectIndex.get(projectId);
export const projectsForSkill = (skillId: string) =>
  knowledge.projects.filter((p) => p.skills.includes(skillId) || p.technologies.includes(skillId));
export const availableCategories = PROJECT_CATEGORIES.filter((c) =>
  knowledge.projects.some((p) => p.categories.includes(c)),
);
