import { contactRequestSchema, LIMITS, normalize, type Locale } from '@portfolio/shared';
import type { Messages } from '../i18n/messages';

/** A message to Matheus, written one answer at a time. It never goes to the model. */
export interface ContactDraft {
  step: 'message' | 'name' | 'email' | 'confirm';
  locale: Locale;
  message: string;
  name: string;
  email: string;
}

export interface ContactStep {
  /** Null when the conversation goes back to normal. */
  draft: ContactDraft | null;
  reply: keyof Messages['relay'];
  submit?: boolean;
}

export const startContact = (locale: Locale): ContactDraft => ({
  step: 'message',
  locale,
  message: '',
  name: '',
  email: '',
});

// The three languages together: the visitor may not write in the language of the site.
const CANCEL =
  /^(cancel|cancela|cancelar|cancele|desisto|desistir|deixa pra la|never mind|nevermind|dejalo)$/;
const REFUSE = /^(nao|no|nao envi(ar|e)|no enviar|no lo envies|don t send|do not send)$/;
const REDO = /^(corrigir|refazer|editar|mudar|edit|redo|change|corregir|rehacer|cambiar)$/;
const ACCEPT =
  /^(sim|si|yes|ok|okay|confirmo|confirmar|confirm|((sim|si|yes) )?(pode |puedes )?(enviar|envie|envia|envialo|mandar|manda|send|send it))$/;
const EMAIL = /[^\s<>,;:()]+@[^\s<>,;:()]+/;

export function advanceContact(draft: ContactDraft, answer: string): ContactStep {
  const text = normalize(answer);
  if (CANCEL.test(text)) return { draft: null, reply: 'cancelled' };
  switch (draft.step) {
    case 'message':
      return { draft: { ...draft, step: 'name', message: answer }, reply: 'name' };
    case 'name':
      return {
        draft: { ...draft, step: 'email', name: answer.slice(0, LIMITS.nameChars).trim() },
        reply: 'email',
      };
    case 'email': {
      const found = (EMAIL.exec(answer)?.[0] ?? '').replace(/[.!?]+$/, '');
      const email = contactRequestSchema.shape.email.safeParse(found);
      return email.success
        ? { draft: { ...draft, step: 'confirm', email: email.data }, reply: 'confirm' }
        : { draft, reply: 'invalidEmail' };
    }
    case 'confirm':
      if (ACCEPT.test(text)) return { draft: null, reply: 'sent', submit: true };
      if (REFUSE.test(text)) return { draft: null, reply: 'cancelled' };
      if (REDO.test(text)) return { draft: startContact(draft.locale), reply: 'redo' };
      return { draft, reply: 'confirmAgain' };
  }
}
