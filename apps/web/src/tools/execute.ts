import { getProject, getSkill, knowledge, needsGesture, type ToolCall } from '@portfolio/shared';
import { stopSpeaking } from '../services/speech';
import { useAssistant } from '../stores/assistant';
import { href, parseRoute } from '../routes';

type Navigate = (to: string) => void;
let navigate: Navigate = () => undefined;

/** The router registers itself here so tools can move the interface. */
export const connectNavigation = (fn: Navigate) => {
  navigate = fn;
};

export interface ToolOutcome {
  status: 'done' | 'pending' | 'failed';
}

const go = (page: Parameters<typeof href>[1], id?: string, suffix = '') =>
  navigate(href(parseRoute(location.pathname).locale, page, id) + suffix);

/** Runs an already validated call. "done" is only returned after the effect happened. */
export function executeTool(call: ToolCall): ToolOutcome {
  if (needsGesture(call.tool)) return { status: 'pending' };
  try {
    run(call);
    return { status: 'done' };
  } catch {
    return { status: 'failed' };
  }
}

function run(call: ToolCall): void {
  switch (call.tool) {
    case 'navigateToSection':
      return go(call.arguments.sectionId);
    case 'returnHome':
    case 'closePanel':
      return go('home');
    case 'showAbout':
    case 'getProfessionalSummary':
      return go('about');
    case 'showExperience':
    case 'getExperienceByTechnology':
      return go('experience');
    case 'showSkills':
      return go('skills');
    case 'showCertifications':
      return go('certifications');
    case 'showContact':
      return go('contact');
    case 'showProjects': {
      const query = new URLSearchParams();
      if (call.arguments.category) query.set('category', call.arguments.category);
      const skill = call.arguments.technologies?.[0];
      if (skill) query.set('skill', skill);
      return go('projects', undefined, query.size ? `?${query}` : '');
    }
    case 'filterProjectsByTechnology':
      return go('projects', undefined, `?skill=${call.arguments.technology}`);
    case 'showProjectDetails':
      return go('project', call.arguments.projectId);
    case 'showRelatedProjects':
      return go('project', call.arguments.projectId, '#related');
    case 'showProjectArchitecture':
      return go('project', call.arguments.projectId, '#flow');
    case 'getSkillEvidence':
      return go('skills', undefined, `?skill=${call.arguments.skill}`);
    case 'highlightSkill':
      return go('skills', undefined, `?skill=${call.arguments.skillId}`);
    case 'changeLanguage': {
      const route = parseRoute(location.pathname);
      try {
        localStorage.setItem('locale', call.arguments.language);
      } catch {
        /* storage blocked: the URL still carries the language */
      }
      return navigate(
        href(
          call.arguments.language,
          route.page === 'not-found' ? 'home' : route.page,
          route.projectId,
        ) +
          location.search +
          location.hash,
      );
    }
    case 'disableVoice':
      stopSpeaking();
      useAssistant.setState({ speechOn: false, continuous: false });
      return;
    default:
      throw new Error('needs a gesture');
  }
}

/** Destinations always come from the knowledge base, never from the model. */
export function externalTarget(call: ToolCall): string | null {
  const { contact } = knowledge;
  switch (call.tool) {
    case 'openLinkedIn':
      return contact.linkedin;
    case 'openGitHub':
      return contact.github;
    case 'showResume':
    case 'downloadResume':
      return contact.resume;
    case 'openProjectRepository':
      return getProject(call.arguments.projectId)?.repository ?? null;
    case 'openProjectDemo':
      return getProject(call.arguments.projectId)?.demo ?? null;
    case 'prepareContactEmail':
      return contact.email
        ? `mailto:${contact.email}?subject=${encodeURIComponent(call.arguments.subject)}`
        : null;
    default:
      return null;
  }
}

export type ToolLabel =
  | {
      key: 'opened';
      section: 'about' | 'experience' | 'projects' | 'skills' | 'certifications' | 'contact';
    }
  | { key: 'filtered' | 'evidence'; skill?: string; category?: string }
  | { key: 'project'; project: string }
  | {
      key:
        | 'home'
        | 'closed'
        | 'language'
        | 'voiceOff'
        | 'enableVoice'
        | 'linkedin'
        | 'github'
        | 'repository'
        | 'demo'
        | 'resume'
        | 'download'
        | 'email'
        | 'message';
    };

export function describeTool(call: ToolCall): ToolLabel {
  switch (call.tool) {
    case 'navigateToSection':
      return { key: 'opened', section: call.arguments.sectionId };
    case 'returnHome':
      return { key: 'home' };
    case 'closePanel':
      return { key: 'closed' };
    case 'showAbout':
    case 'getProfessionalSummary':
      return { key: 'opened', section: 'about' };
    case 'showExperience':
    case 'getExperienceByTechnology':
      return { key: 'opened', section: 'experience' };
    case 'showSkills':
      return { key: 'opened', section: 'skills' };
    case 'showCertifications':
      return { key: 'opened', section: 'certifications' };
    case 'showContact':
      return { key: 'opened', section: 'contact' };
    case 'showProjects': {
      const { category, technologies } = call.arguments;
      if (category) return { key: 'filtered', category };
      return technologies?.[0]
        ? { key: 'filtered', skill: technologies[0] }
        : { key: 'opened', section: 'projects' };
    }
    case 'filterProjectsByTechnology':
      return { key: 'filtered', skill: call.arguments.technology };
    case 'showProjectDetails':
    case 'showRelatedProjects':
    case 'showProjectArchitecture':
      return { key: 'project', project: call.arguments.projectId };
    case 'getSkillEvidence':
      return { key: 'evidence', skill: getSkill(call.arguments.skill)?.id };
    case 'highlightSkill':
      return { key: 'evidence', skill: call.arguments.skillId };
    case 'changeLanguage':
      return { key: 'language' };
    case 'enableVoice':
      return { key: 'enableVoice' };
    case 'disableVoice':
      return { key: 'voiceOff' };
    case 'openLinkedIn':
      return { key: 'linkedin' };
    case 'openGitHub':
      return { key: 'github' };
    case 'openProjectRepository':
      return { key: 'repository' };
    case 'openProjectDemo':
      return { key: 'demo' };
    case 'showResume':
      return { key: 'resume' };
    case 'downloadResume':
      return { key: 'download' };
    case 'prepareContactEmail':
      return { key: 'email' };
    case 'sendMessage':
      return { key: 'message' };
  }
}
