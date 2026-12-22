import { canonical } from '@portfolio/shared';
import { describe, expect, it } from 'vitest';
import { AnswerGuard } from './answer-guard';
import { isUnsupported, supportedBy } from './unsupported';

const check = (answer: string, question = 'x?') => {
  const guard = new AnswerGuard([question], 'pt-BR');
  return { text: guard.push(answer) + guard.end(), dropped: guard.dropped, blocked: guard.blocked };
};

describe('embellishments', () => {
  // All written by the real model.
  it.each([
    'Ele lidera equipes internacionais na NTT DATA.',
    'Além disso, ele atua como AI Technical Lead na NTT DATA, gerenciando projetos internacionais.',
    'Lidera equipos internacionales en NTT DATA.',
    'O que envolve colaboração constante do Matheus com equipes técnicas e de produto.',
    'O Matheus já atuou em outras empresas além da NTT DATA.',
    'Matheus tem uma base sólida em engenharia de qualidade.',
    'Matheus combina una sólida experiencia en ingeniería de calidad.',
    'His background in test automation gives him a unique perspective on agents.',
    'Matheus has extensive experience in test automation.',
    'Su experiencia demuestra su capacidad para liderar equipos técnicos.',
    'Ele possui expertise em engenharia de software.',
    'Ele colabora com stakeholders.',
    'Matheus lidera times técnicos em projetos internacionais na NTT DATA.',
    'He leads engineering teams on international projects.',
    'His background in test automation ensures that AI systems are reliable.',
    'His work on AI observability supports scalable AI platforms.',
  ])('leaves out %j', (sentence) => {
    expect(check(`Ele cria agentes. ${sentence} Ele usa MCP.`)).toEqual({
      text: 'Ele cria agentes. Ele usa MCP.',
      dropped: 1,
      blocked: undefined,
    });
  });

  it.each([
    'Ele é AI Technical Lead na NTT DATA e trabalha em projetos internacionais.',
    'He works in AI technical leadership at NTT DATA.',
    'Um orquestrador coordena agentes especializados.',
    'O portfólio não diz se ele lidera equipes.',
    // Registered in the experience at NTT DATA.
    'Ele lidera projetos internacionais de IA.',
    'He leads international AI projects.',
    'Lidera proyectos internacionales de IA.',
    'The portfolio does not list other companies besides NTT DATA.',
    'O LLM Gateway é uma camada única de acesso aos modelos.',
    'He works with AI agents and MCP servers.',
    'He is an AI Technical Lead working on international projects.',
  ])('keeps %j', (sentence) => expect(check(sentence).text).toBe(sentence));

  it('does not start with "also" when the first sentence was left out', () => {
    const bad = 'Ele lidera equipes internacionais. ';
    expect(check(`${bad}Ele também usa MCP. Também usa Java.`).text).toBe(
      'Ele usa MCP. Também usa Java.',
    );
    expect(check(`${bad}Além disso, ele usa MCP.`).text).toBe('Ele usa MCP.');
  });

  it('keeps the opening that repeats the question', () => {
    const answer = 'Fatos sobre ele para liderar um time:\n- Cria agentes de IA.';
    expect(check(answer, 'O que ele tem para liderar um time?').text).toBe(answer);
  });

  it('allows what is registered in the knowledge base, and only that', () => {
    const supported = supportedBy({ about: { body: 'Lidera projetos internacionais.' } });
    const said = (value: string) => isUnsupported(canonical(value), supported);
    expect(said('Ele liderou um projeto internacional')).toBe(false);
    expect(said('Ele lidera equipes')).toBe(true);
    expect(said('Ele gerencia projetos')).toBe(true);
  });
});
