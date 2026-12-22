import { describe, expect, it } from 'vitest';
import { messages } from '../i18n/messages';
import { allRoutes, headFor, href, parseRoute } from '../routes';
import { initialMachine, transition, type Machine, type MachineEvent } from '../stores/machine';
import { pickVoice, speakable, splitForSpeech } from './speech-text';
import { suggestionsFor } from './suggestions';

const run = (events: MachineEvent[], from: Machine = initialMachine) =>
  events.reduce(transition, from);

describe('assistant state machine', () => {
  it('returns from a tool to what was happening', () => {
    expect(run([{ type: 'send' }, { type: 'tool' }]).phase).toBe('executing_tool');
    expect(run([{ type: 'send' }, { type: 'tool' }, { type: 'tool_done' }]).phase).toBe('thinking');
  });
  it('does not lose speech or the end of an answer during a tool', () => {
    expect(
      run([{ type: 'send' }, { type: 'tool' }, { type: 'speak' }, { type: 'tool_done' }]).phase,
    ).toBe('speaking');
    expect(
      run([{ type: 'send' }, { type: 'tool' }, { type: 'settle' }, { type: 'tool_done' }]).phase,
    ).toBe('idle');
  });
  it('rests offline while limited and recovers', () => {
    const limited = run([
      { type: 'send' },
      { type: 'availability', limited: true },
      { type: 'fail' },
      { type: 'settle' },
    ]);
    expect(limited.phase).toBe('offline');
    expect(run([{ type: 'availability', limited: false }], limited).phase).toBe('idle');
  });
});

describe('connection', () => {
  it('starts connecting and settles on what it finds', () => {
    expect(initialMachine.phase).toBe('connecting');
    expect(run([{ type: 'availability', limited: false }]).phase).toBe('idle');
    const offline = run([{ type: 'availability', limited: true }]);
    expect(offline.phase).toBe('offline');
    expect(run([{ type: 'connect' }], offline).phase).toBe('connecting');
  });
  it('never interrupts an answer', () => {
    expect(run([{ type: 'send' }, { type: 'availability', limited: true }]).phase).toBe('thinking');
  });
});

describe('routes', () => {
  it('round-trips every pre-rendered URL', () => {
    for (const route of allRoutes) {
      expect(parseRoute(href(route.locale, route.page, route.projectId))).toEqual(route);
      expect(headFor(route).title).toContain('Matheus Bassi');
    }
  });
  it('rejects unknown addresses', () => {
    for (const path of ['/nope', '/projects/nope', '/about/extra', '/en/nope']) {
      expect(parseRoute(path).page).toBe('not-found');
    }
  });
});

describe('translations', () => {
  it('keep the same placeholders in every language', () => {
    const flat = (value: object, prefix = ''): [string, string][] =>
      Object.entries(value).flatMap(([k, v]) =>
        typeof v === 'string' ? [[prefix + k, v]] : flat(v as object, `${prefix}${k}.`),
      );
    const holes = (text: string) => (text.match(/{{\w+}}/g) ?? []).sort().join();
    const pt = new Map(flat(messages['pt-BR']));
    for (const locale of ['en-US', 'es-ES'] as const) {
      for (const [key, text] of flat(messages[locale])) {
        expect(holes(text), `${locale} ${key}`).toBe(holes(pt.get(key)!));
      }
    }
  });
});

describe('speech', () => {
  it('drops markdown and links', () => {
    expect(speakable('**MCP** e `LLM`:\n- [um](https://a.b)\n- dois')).toBe('MCP e LLM: um. dois');
  });
  it('splits long text without losing words', () => {
    const text =
      'Primeira frase curta. ' + 'palavra '.repeat(60) + 'fim. Node.js e v2.0 ficam juntos.';
    const blocks = splitForSpeech(text);
    expect(blocks.every((b) => b.length <= 180)).toBe(true);
    expect(blocks.join(' ').replace(/\s+/g, ' ')).toBe(text.replace(/\s+/g, ' '));
    expect(splitForSpeech('Usa Node.js hoje.')).toEqual(['Usa Node.js hoje.']);
  });
  it('picks the best voice for the language', () => {
    const v = (lang: string, name: string) => ({ lang, name, localService: true });
    const voices = [
      v('en-US', 'A'),
      v('pt-PT', 'B Natural'),
      v('pt_BR', 'C'),
      v('pt-BR', 'D Natural'),
    ];
    expect(pickVoice(voices, 'pt-BR')?.name).toBe('D Natural');
    expect(pickVoice(voices, 'es-ES')).toBeUndefined();
  });
});

describe('suggestions', () => {
  it('follow the page, skip asked ones and hide missing content', () => {
    const text = messages['pt-BR'].suggest;
    const home = suggestionsFor('home', [], text, 9);
    expect(home[0]).toBe('who');
    expect(home).not.toContain('resume');
    expect(suggestionsFor('home', [text.who], text, 3)).not.toContain('who');
    expect(suggestionsFor('project', [], text, 3)[0]).toBe('explain');
  });
});
