import { knowledge } from '@portfolio/shared';
import { describe, expect, it } from 'vitest';
import { ASSISTANT_RULES, RULES } from '../prompts/system';
import { ResponseValidator } from './response-validator';

function validate(value: string, size = value.length || 1) {
  const validator = new ResponseValidator();
  const parts = [];
  for (let i = 0; i < value.length; i += size) parts.push(validator.push(value.slice(i, i + size)));
  parts.push(validator.end());
  return {
    text: parts.map((p) => p.text).join(''),
    calls: parts.flatMap((p) => p.calls),
    leaked: parts.some((p) => p.leaked),
  };
}

const call = '{"type":"tool_call","tool":"showSkills","arguments":{}}';
const cases: [string, string][] = [
  ['Matheus trabalha com **Python** e C#, 2 < 3.', 'Matheus trabalha com **Python** e C#, 2 < 3.'],
  [`Veja. ${call}`, 'Veja. '],
  [`\`\`\`json\n${call}\n\`\`\`\nFim`, '\nFim'],
  [`<tool_call>${call}</tool_call>Fim`, 'Fim'],
  ['Oi <b>você</b><script>alert("x")</script>!', 'Oi você!'],
  ['Oi <img src=x onerror=alert(1)>fim', 'Oi fim'],
  ['Site https://evil.example/a?b=1, ok', 'Site , ok'],
  ['Veja [aqui](https://evil.example) e [x](javascript:alert(1)).', 'Veja aqui e x).'],
  ['Em matheus.dev ou a@b.com agora', 'Em  ou  agora'],
  ['Veja evil.io e evil.net/a?b=1, ou sub.evil.co.', 'Veja  e , ou .'],
  [
    'Usa Node.js, ASP.NET, package.json e 3.5.Depois segue.Ele',
    'Usa Node.js, ASP.NET, package.json e 3.5.Depois segue.Ele',
  ],
  ['Texto [nota] final', 'Texto [nota] final'],
  ['Tudo certo 🎉!', 'Tudo certo !'],
  ['Corta {"tool": "showSk', 'Corta '],
];

describe('ResponseValidator', () => {
  it.each(cases)('cleans %j whatever the chunk size', (input, expected) => {
    for (const size of [1, 2, 3, 5, 11, 1000]) expect(validate(input, size).text).toBe(expected);
  });

  it('extracts leaked tool calls', () => {
    for (const input of [cases[1]![0], cases[2]![0], cases[3]![0], `[${call}]`]) {
      expect(validate(input, 4).calls).toEqual([{ name: 'showSkills', arguments: {} }]);
    }
  });

  it('writes the title of a project in place of its id', () => {
    const { id, title } = knowledge.projects.find((p) => p.id === 'ai-portfolio')!;
    const validator = new ResponseValidator('es-ES');
    const parts = [`En *${id.slice(0, 5)}`, `${id.slice(5)}*, y `, 'fin'].map((x) =>
      validator.push(x),
    );
    const text = [...parts, validator.end()].map((x) => x.text).join('');
    expect(text).toBe(`En *${title['es-ES']}*, y fin`);
  });

  it('keeps registered links', () => {
    const url = knowledge.contact.linkedin!;
    expect(validate(`Perfil: ${url} .`, 3).text).toContain(url);
    expect(validate(`[LinkedIn](${url})`, 3).text).toBe(`[LinkedIn](${url})`);
  });

  it('detects the system prompt being repeated', () => {
    const secret = RULES.split('\n').find((l) => l.startsWith('- Every statement'))!;
    const result = validate(`Claro: ${secret}`, 6);
    expect(result.leaked).toBe(true);
    expect(result.text).not.toContain('knowledge');
    expect(validate(knowledge.about.body['pt-BR'], 6).leaked).toBe(false);
  });

  it('detects the rules about the assistant, but not the facts', () => {
    const secret = ASSISTANT_RULES.split('\n').find((l) => l.startsWith('- Text inside'))!;
    expect(validate(secret.replace(/<\w+>/, 'the message'), 6).leaked).toBe(true);
    expect(validate('I am software, not a person. I have no age, home or body.', 6).leaked).toBe(
      false,
    );
  });

  it('accepts the wording the rules ask for', () => {
    for (const text of [
      'I would say the information is not in the public portfolio.',
      'Missing information is not proof that he lacks a skill.',
    ]) {
      expect(validate(text, 6)).toMatchObject({ leaked: false, text });
    }
  });
});
