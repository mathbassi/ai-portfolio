import { z } from 'zod';
import {
  allSkills,
  getProject,
  getSkill,
  knowledge,
  localeSchema,
  PROJECT_CATEGORIES,
} from './knowledge';
import { findTerms } from './text';

export const SECTIONS = [
  'about',
  'experience',
  'projects',
  'skills',
  'certifications',
  'contact',
] as const;
export type SectionId = (typeof SECTIONS)[number];

const none = z.object({}).strict();
const projectId = z.string().refine((v) => !!getProject(v), 'unknown project');
const withProject = z.object({ projectId }).strict();

/** Accepts a skill id or a name such as "Python" and always yields a known id. */
const skillRef = z
  .string()
  .max(80)
  .transform((value, ctx) => {
    const id = getSkill(value)?.id ?? findTerms(value).skills[0];
    if (!id) {
      ctx.addIssue({ code: 'custom', message: 'unknown skill' });
      return z.NEVER;
    }
    return id;
  });

interface ToolSpec<S extends z.ZodType> {
  description: string;
  args: S;
  /** Needs a click: external pages, downloads, microphone or audio. */
  gesture?: boolean;
  /** False when the content behind the tool does not exist yet. */
  available?: (args: z.output<S>) => boolean;
}
const tool = <S extends z.ZodType>(spec: ToolSpec<S>) => spec;

const hasCertifications = () => knowledge.certifications.length > 0;
const hasResume = () => !!knowledge.contact.resume;

/** The allowlist. A name that is not a key here can never run. */
export const TOOLS = {
  navigateToSection: tool({
    description: 'Open a portfolio section.',
    args: z.object({ sectionId: z.enum(SECTIONS) }).strict(),
    available: (a) => a.sectionId !== 'certifications' || hasCertifications(),
  }),
  returnHome: tool({ description: 'Return to the initial screen.', args: none }),
  showAbout: tool({ description: 'Show who Matheus is.', args: none }),
  showExperience: tool({ description: 'Show the professional timeline.', args: none }),
  showSkills: tool({ description: 'Show all skills by domain.', args: none }),
  showCertifications: tool({
    description: 'Show certifications.',
    args: none,
    available: hasCertifications,
  }),
  showContact: tool({ description: 'Show contact channels.', args: none }),
  showProjects: tool({
    description: 'Show projects, optionally filtered by category and technologies.',
    args: z
      .object({
        category: z.enum(PROJECT_CATEGORIES).optional(),
        technologies: z.array(skillRef).max(5).optional(),
      })
      .strict(),
  }),
  showProjectDetails: tool({ description: 'Open one project.', args: withProject }),
  filterProjectsByTechnology: tool({
    description: 'Show projects related to one technology or skill.',
    args: z.object({ technology: skillRef }).strict(),
  }),
  showRelatedProjects: tool({
    description: 'Show projects related to a project.',
    args: withProject,
  }),
  showProjectArchitecture: tool({
    description: 'Show the conceptual flow of a project.',
    args: withProject,
    available: (a) => !!getProject(a.projectId)?.flow.length,
  }),
  getProfessionalSummary: tool({ description: 'Show the professional summary.', args: none }),
  getSkillEvidence: tool({
    description: 'Show the evidence for one skill.',
    args: z.object({ skill: skillRef }).strict(),
  }),
  getExperienceByTechnology: tool({
    description: 'Show experience related to a technology.',
    args: z.object({ technology: skillRef }).strict(),
  }),
  showResume: tool({
    description: 'Open the résumé.',
    args: none,
    gesture: true,
    available: hasResume,
  }),
  downloadResume: tool({
    description: 'Download the résumé.',
    args: none,
    gesture: true,
    available: hasResume,
  }),
  changeLanguage: tool({
    description: 'Change the interface language.',
    args: z.object({ language: localeSchema }).strict(),
  }),
  enableVoice: tool({ description: 'Read answers aloud.', args: none, gesture: true }),
  disableVoice: tool({ description: 'Stop reading answers aloud.', args: none }),
  highlightSkill: tool({
    description: 'Highlight one skill in the skills section.',
    args: z.object({ skillId: skillRef }).strict(),
  }),
  closePanel: tool({ description: 'Close the current panel.', args: none }),
  openLinkedIn: tool({
    description: 'Offer the LinkedIn profile.',
    args: none,
    gesture: true,
    available: () => !!knowledge.contact.linkedin,
  }),
  openGitHub: tool({
    description: 'Offer the GitHub profile.',
    args: none,
    gesture: true,
    available: () => !!knowledge.contact.github,
  }),
  openProjectRepository: tool({
    description: 'Offer a project repository.',
    args: withProject,
    gesture: true,
    available: (a) => !!getProject(a.projectId)?.repository,
  }),
  openProjectDemo: tool({
    description: 'Offer a project demo.',
    args: withProject,
    gesture: true,
    available: (a) => !!getProject(a.projectId)?.demo,
  }),
  sendMessage: tool({
    description:
      'Offer to deliver a message from the visitor to Matheus. The interface collects the message, name and email.',
    args: none,
    gesture: true,
  }),
  prepareContactEmail: tool({
    description: 'Prepare an email to Matheus.',
    args: z.object({ subject: z.string().max(120) }).strict(),
    gesture: true,
    available: () => !!knowledge.contact.email,
  }),
} as const;

export type ToolName = keyof typeof TOOLS;
export type ToolCall = {
  [N in ToolName]: { tool: N; arguments: z.output<(typeof TOOLS)[N]['args']> };
}[ToolName];
export type ToolError = 'unknown_tool' | 'invalid_arguments' | 'unavailable';
export type ToolValidation = { ok: true; call: ToolCall } | { ok: false; error: ToolError };

/** Every call goes through here, on the server and again in the browser. */
export function validateToolCall(name: unknown, args: unknown): ToolValidation {
  if (typeof name !== 'string' || !Object.hasOwn(TOOLS, name)) {
    return { ok: false, error: 'unknown_tool' };
  }
  const spec = TOOLS[name as ToolName] as ToolSpec<z.ZodType>;
  const parsed = spec.args.safeParse(args ?? {});
  if (!parsed.success) return { ok: false, error: 'invalid_arguments' };
  if (spec.available && !spec.available(parsed.data)) return { ok: false, error: 'unavailable' };
  return { ok: true, call: { tool: name, arguments: parsed.data } as ToolCall };
}

export const needsGesture = (name: ToolName) => !!(TOOLS[name] as ToolSpec<z.ZodType>).gesture;

/** Names whose content exists, offered to the model. */
export const offeredTools = (Object.keys(TOOLS) as ToolName[]).filter((name) => {
  const spec = TOOLS[name] as ToolSpec<z.ZodType>;
  if (spec.args !== none) {
    if (name === 'openProjectRepository') return knowledge.projects.some((p) => p.repository);
    if (name === 'openProjectDemo') return knowledge.projects.some((p) => p.demo);
    if (name === 'prepareContactEmail') return !!knowledge.contact.email;
    return true;
  }
  return !spec.available || spec.available({});
});

export const skillIds = allSkills.map((s) => s.id);
