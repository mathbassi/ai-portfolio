import { knowledge } from '@portfolio/shared';
import type { Messages } from '../i18n/messages';
import type { Page } from '../routes';

export type SuggestionId = keyof Messages['suggest'];

const BY_PAGE: Partial<Record<Page, SuggestionId[]>> = {
  home: ['who', 'projects', 'ai', 'agents', 'resume'],
  about: ['international', 'ai', 'projects', 'contact'],
  experience: ['international', 'agents', 'projects'],
  projects: ['agents', 'mcp', 'games', 'skills'],
  project: ['explain', 'agents', 'projects'],
  skills: ['mcp', 'ai', 'projects'],
  contact: ['message', 'resume', 'who'],
};

/** Follows the open section, skips what was already asked and what has no content. */
export function suggestionsFor(
  page: Page,
  asked: readonly string[],
  text: Messages['suggest'],
  limit: number,
): SuggestionId[] {
  const pool = [...(BY_PAGE[page] ?? []), ...BY_PAGE.home!, 'mcp', 'skills', 'contact'] as const;
  return [...new Set(pool)]
    .filter((id) => id !== 'resume' || knowledge.contact.resume)
    .filter((id) => !asked.includes(text[id]))
    .slice(0, limit);
}
