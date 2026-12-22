import { canonical, knowledge } from '@portfolio/shared';

/**
 * What models add to make a profile sound better: duties, people, other employers and
 * degrees of skill. Harmless in tone, but untrue unless the knowledge base says it.
 * Registering it there ("lidera projetos") is enough to allow it here.
 */
const GROUP =
  '(?:times?|equipes?|equipos?|teams?|pessoas|personas|people|profissionais|profesionales|professionals|engenheiros|ingenieros|engineers|developers|desenvolvedores)';
const SKILL =
  '(?:experienc\\w+|background|foundation|base|knowledge|conhecimentos?|conocimientos?|understanding|expertise|especializac\\w+|skills?|habilidades?|competencias?|formac\\w+|capacidad\\w*|capacidade|visao|vision|leadership|lideranca|liderazgo|perspectiv\\w+|dominio|command|track record|trajetoria|trayectoria|focus|foco|enfoque)';
const DEGREE =
  '(?:solid[ao]?s?|strong|vast[ao]?|ampl[ao]|extens[ao]|extensive|deep|profund[ao]s?|avancad[ao]s?|avanzad[ao]s?|advanced|unique|unic[ao]|exceptional|excepcional|proven|comprovad[ao]|robust[ao]?|estrategic[ao]|strategic|rich|rica|broad|wide|considerable|significant|forte|fuerte)';

const PATTERNS = [
  // Leading or managing projects and people. The "Lead" of his title is not the verb.
  // Up to the first object: "lidera times em projetos" is about the teams. Coordinating agents is what his projects do.
  `(?:lider(?:a|ou|o|ar|ando|ado)|(?<!technical )leads?|led|leading|manag(?:es?|ed|ing)|gerenci(?:a|ou|ar|ando)|gestion(?:a|o|ar|ando)|gerir|gere|dirig(?:e|iu|ir|io)|coorden(?:a|ou|ar|ando)|coordin(?:a|o|ar|ates?|ated|ating)|supervis\\w+|oversees|heads|mentor(?:s|a|ou|ing|ed)?)(?: \\w+){0,4}? (?:projetos?|projects?|proyectos?|iniciativas?|initiatives?|${GROUP})`,
  // Working with groups the portfolio does not mention.
  `(?:colabor\\w+|collabor\\w+|interag\\w+|interac\\w+|work(?:s|ed|ing)?(?: closely)? with|trabalh(?:a|ou|ar|ando) (?:com|junto)|trabaj(?:a|o|ar|ando) con|alinhamento|alignment)(?: \\w+){0,5} (?:${GROUP}|clientes|clients|customers)`,
  'stakeholders?',
  '(?:outras?|otras?|other|several|varias|diversas|multiple|previous)(?: \\w+)? (?:empresas?|companies|company|employers?|empregadores)',
  `${DEGREE}(?: \\w+){0,3} ${SKILL}`,
  `${SKILL}(?: \\w+){0,2} ${DEGREE}`,
  'experts?|expert[ao]|expertise|especialista|specialist|proficient|highly skilled|altamente \\w+',
  // Results and abilities nobody measured.
  'ensur(?:es?|ed|ing)|guarantee\\w*|garant\\w+|asegur\\w+|scalab\\w+|escalab\\w+|escalav\\w+|reliab\\w+|confiabl\\w+|confiabil\\w+|confiave\\w+',
  '(?:his|sua|su) (?:abilit(?:y|ies)|capacidade|capacidad|aptidao|aptitud)|apto',
].map((pattern) => new RegExp(`\\b(?:${pattern})\\b`, 'g'));

/** First and last word, shortened: "lidera projetos" and "liderou um projeto" are the same. */
const key = (match: string) => {
  const parts = match.split(' ');
  return `${parts[0]!.slice(0, 4)} ${parts.at(-1)!.slice(0, 4)}`;
};
const keysIn = (text: string) =>
  PATTERNS.flatMap((pattern) => [...text.matchAll(pattern)].map((m) => key(m[0])));

/** One text at a time, so that words of neighbouring fields never form a phrase. */
export function supportedBy(base: unknown): Set<string> {
  if (typeof base === 'string') return new Set(keysIn(canonical(base)));
  if (typeof base !== 'object' || base === null) return new Set();
  return new Set(Object.values(base).flatMap((value) => [...supportedBy(value)]));
}
const registered = supportedBy(knowledge);

/** `text` is one canonical sentence about Matheus. */
export const isUnsupported = (text: string, supported = registered) =>
  keysIn(text).some((k) => !supported.has(k));
