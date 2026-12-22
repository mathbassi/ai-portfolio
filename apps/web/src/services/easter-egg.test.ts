import { describe, expect, it } from 'vitest';
import { isTest, nextJoke } from './easter-egg';

describe('easter egg', () => {
  it.each([
    'teste',
    'Teste!',
    'TESTE.',
    'teste teste',
    'Alô, som, teste, 1, 2, 3',
    'testando um dois três',
    'isso é um teste',
    'this is just a test',
    'prueba',
  ])('recognises "%s"', (message) => expect(isTest(message)).toBe(true));

  it.each([
    'testes',
    'teste de API',
    'Ele tem experiência com testes?',
    'O que é um teste de regressão?',
    'contest',
    '1 2 3',
    '',
  ])('leaves "%s" alone', (message) => expect(isTest(message)).toBe(false));

  it('tells every joke before repeating', () => {
    const jokes = ['a', 'b', 'c'];
    const told = Array.from({ length: 4 }, () => nextJoke(jokes));
    expect(new Set(told.slice(0, 3)).size).toBe(3);
    expect(told[3]).toBe(told[0]);
  });
});
