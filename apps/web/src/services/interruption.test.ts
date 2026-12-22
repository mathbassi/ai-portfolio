import { describe, expect, it } from 'vitest';
import { heardFrom, interruptionStart, isCommand } from './interruption';

const ANSWER =
  'Matheus é AI Technical Lead na NTT DATA. Trabalha com agentes de IA, servidores MCP e os projetos de automação.';

describe('interruption', () => {
  it('ignores the voice of the assistant itself', () => {
    for (const echo of [
      'Matheus é',
      'trabalha com agentes de ia',
      'agentes de ia servidores',
      'na ntt data trabalha com a gente',
    ]) {
      expect(interruptionStart(echo, ANSWER, false), echo).toBeNull();
      expect(interruptionStart(echo, ANSWER, true), echo).toBeNull();
    }
  });
  it('notices a new request before it ends', () => {
    expect(interruptionStart('quais certificações ele possui', ANSWER, false)).toBe(0);
    expect(interruptionStart('hum', ANSWER, false)).toBeNull();
  });
  it('separates the request from the echo before it', () => {
    const heard = 'trabalha com agentes de IA quero ver todas certificações';
    const start = interruptionStart(heard, ANSWER, false)!;
    expect(heardFrom(heard, start)).toBe('quero ver todas certificações');
  });
  it('does not trust a few misheard words over the speakers', () => {
    for (const final of [false, true]) {
      expect(interruptionStart('agentes de ya servidor emecepe', ANSWER, final)).toBeNull();
    }
  });
  it('accepts a finished request that shares words with the answer', () => {
    expect(interruptionStart('mostre os projetos dele', ANSWER, true, true)).toBe(0);
  });
  it('accepts anything while the assistant is still silent', () => {
    expect(interruptionStart('contato', '', false)).toBeNull();
    expect(interruptionStart('contato', '', true)).toBe(0);
    expect(interruptionStart('', '', true)).toBeNull();
  });
  it('needs less proof once a voice has silenced the answer', () => {
    expect(interruptionStart('contato', ANSWER, false)).toBeNull();
    expect(interruptionStart('contato', ANSWER, false, true)).toBe(0);
    expect(interruptionStart('projetos', ANSWER, false, true)).toBeNull();
    expect(interruptionStart('projetos', ANSWER, true, true)).toBe(0);
  });
  it('keeps the first words of a request, even when the answer has them', () => {
    const heard = 'os projetos dele em detalhe';
    expect(interruptionStart(heard, ANSWER, false, true)).toBe(0);
    expect(interruptionStart(heard, ANSWER, true, true)).toBe(0);
    const echoed = 'trabalha com agentes de IA mostre os projetos';
    expect(heardFrom(echoed, interruptionStart(echoed, ANSWER, true, true)!)).toBe(
      'mostre os projetos',
    );
  });
  it('stops on a single command word', () => {
    expect(interruptionStart('Espera!', ANSWER, true)).toBe(0);
    expect(isCommand('pare, espera')).toBe(true);
    expect(isCommand('para quem ele trabalha')).toBe(false);
  });
});
