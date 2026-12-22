import {
  findTerms,
  LIMITS,
  LOCALES,
  looksLikeInjection,
  resolveIntent,
  type chatRequestSchema,
  type Locale,
} from '@portfolio/shared';
import type { z } from 'zod';
import { assistantPrompt, systemPrompt } from '../prompts/system';
import type { LLMMessage } from '../providers/types';
import type { AnswerSigner } from '../security/signature';
import type { KnowledgeRetriever } from './knowledge';

export type ParsedChatRequest = z.output<typeof chatRequestSchema>;

/** Without angle brackets the visitor cannot close a delimiter or forge a chat token. */
const asData = (value: string) => value.replaceAll('<', '‹').replaceAll('>', '›');
const asVisitorMessage = (value: string) =>
  `<visitor_message>\n${asData(value)}\n</visitor_message>`;

/**
 * The browser keeps the conversation, so anyone can write the turns of the assistant.
 * An answer counts only if it carries our signature or is the ready-made answer to the
 * question before it, which the browser composes by itself.
 */
async function isOurs(
  question: string,
  answer: string,
  signature: string | undefined,
  context: ParsedChatRequest['context'],
  signer: AnswerSigner,
): Promise<boolean> {
  if (signature && (await signer.verify(question, answer, signature))) return true;
  const { section, projectId } = context ?? {};
  const open = { ...(section ? { section } : {}), ...(projectId ? { projectId } : {}) };
  return LOCALES.some((locale) =>
    [{}, open].some(
      (c) =>
        resolveIntent(question, locale, c).answer.slice(0, LIMITS.historyMessageChars) === answer,
    ),
  );
}

/** Last turns only, shortened, starting with the visitor, without forged answers or injections. */
export async function trimHistory(
  { history, context }: Pick<ParsedChatRequest, 'history' | 'context'>,
  signer: AnswerSigner,
): Promise<LLMMessage[]> {
  const recent = history
    .slice(-LIMITS.historyTurns * 2)
    .map((m) => ({ ...m, content: m.content.slice(0, LIMITS.historyMessageChars) }));
  const messages: LLMMessage[] = [];
  for (const [index, { role, content, signature }] of recent.entries()) {
    if (role === 'user') {
      if (!looksLikeInjection(content)) messages.push({ role, content: asVisitorMessage(content) });
      continue;
    }
    const question = recent[index - 1];
    if (question?.role !== 'user' || looksLikeInjection(question.content)) continue;
    if (await isOurs(question.content, content, signature, context, signer)) {
      messages.push({ role, content: asData(content) });
    }
  }
  return messages;
}

export const buildAssistantMessages = async (
  request: ParsedChatRequest,
  locale: Locale,
  model: string,
  signer: AnswerSigner,
): Promise<LLMMessage[]> => [
  { role: 'system', content: assistantPrompt(locale, model) },
  ...(await trimHistory(request, signer)),
  { role: 'user', content: asVisitorMessage(request.message) },
];

export async function buildMessages(
  request: ParsedChatRequest,
  locale: Locale,
  retriever: KnowledgeRetriever,
  signer: AnswerSigner,
): Promise<LLMMessage[]> {
  const { external } = findTerms(request.message);
  // Names come from a fixed list, never from the visitor's text.
  const note = external.length ? `No public record about: ${external.join(', ')}.` : '';
  const projectId = request.context?.projectId;
  const documents = await retriever.retrieve({
    text: request.message,
    locale,
    maxChars: LIMITS.contextChars - note.length - 2,
    ...(projectId ? { projectId } : {}),
  });
  const knowledge = [...documents.map((d) => d.text), note].filter(Boolean).join('\n\n');
  return [
    { role: 'system', content: systemPrompt(locale, knowledge) },
    ...(await trimHistory(request, signer)),
    { role: 'user', content: asVisitorMessage(request.message) },
  ];
}
