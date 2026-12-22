import { describe, expect, it } from 'vitest';
import { advanceContact, startContact, type ContactDraft } from './contact';

const answerAll = (...answers: string[]) =>
  answers.reduce((draft, answer) => advanceContact(draft, answer).draft!, startContact('pt-BR'));
const ready = (): ContactDraft => answerAll('Tenho uma ideia', 'Ana', 'é ana@example.com.');

describe('message to Matheus', () => {
  it('collects everything before asking to confirm', () => {
    expect(ready()).toEqual({
      step: 'confirm',
      locale: 'pt-BR',
      message: 'Tenho uma ideia',
      name: 'Ana',
      email: 'ana@example.com',
    });
  });
  it('asks again for an invalid email', () => {
    const draft = answerAll('Oi', 'Ana');
    expect(advanceContact(draft, 'ana arroba')).toEqual({ draft, reply: 'invalidEmail' });
  });
  it.each(['Enviar', 'sim', 'Send', 'sí', 'pode enviar'])('sends only on "%s"', (word) => {
    expect(advanceContact(ready(), word).submit).toBe(true);
  });
  it('does not send on anything else', () => {
    const draft = ready();
    for (const word of ['não', 'cancelar']) {
      expect(advanceContact(draft, word)).toEqual({ draft: null, reply: 'cancelled' });
    }
    expect(advanceContact(draft, 'sim, mas mude o nome')).toEqual({ draft, reply: 'confirmAgain' });
    expect(advanceContact(draft, 'Corrigir').draft).toEqual(startContact('pt-BR'));
  });
  it('can be cancelled at any step', () => {
    expect(advanceContact(startContact('en-US'), 'Cancel').draft).toBeNull();
  });
});
