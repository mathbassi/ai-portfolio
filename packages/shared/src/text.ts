import { allSkills, LOCALES, type Locale } from './knowledge';

/** Lowercase, accent-free, single-spaced. Keeps + and # so "C++" and "C#" survive. */
export const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9+#]+/g, ' ')
    .trim();

export const hasPhrase = (normalizedText: string, phrase: string) =>
  ` ${normalizedText} `.includes(` ${normalize(phrase)} `);

/**
 * Common technologies that are not in the profile. Recognising them lets the
 * assistant say "no evidence" by name instead of guessing.
 */
const EXTERNAL_TERMS: Record<string, string[]> = {
  AWS: ['aws', 'amazon web services', 'aws lambda'],
  'Google Cloud': ['gcp', 'google cloud'],
  Kubernetes: ['kubernetes', 'k8s'],
  Terraform: ['terraform'],
  Jenkins: ['jenkins'],
  'GitHub Actions': ['github actions'],
  'GitLab CI': ['gitlab', 'gitlab ci'],
  Cypress: ['cypress'],
  Appium: ['appium'],
  'Robot Framework': ['robot framework'],
  Postman: ['postman'],
  Jira: ['jira'],
  React: ['react', 'react js', 'reactjs'],
  Angular: ['angular', 'angularjs'],
  'Vue.js': ['vue', 'vue js', 'vuejs'],
  'Next.js': ['next js', 'nextjs'],
  'Spring Boot': ['spring', 'spring boot'],
  Django: ['django'],
  Flask: ['flask'],
  '.NET': ['dotnet', 'asp net', '.net core'],
  'C#': ['c#', 'csharp'],
  'C++': ['c++'],
  Go: ['golang'],
  Rust: ['rust'],
  Ruby: ['ruby', 'ruby on rails'],
  PHP: ['php', 'laravel'],
  Kotlin: ['kotlin'],
  Swift: ['swift'],
  PostgreSQL: ['postgresql', 'postgres'],
  MongoDB: ['mongodb'],
  Redis: ['redis'],
  Kafka: ['kafka'],
  RabbitMQ: ['rabbitmq'],
  Elasticsearch: ['elasticsearch'],
  GraphQL: ['graphql'],
  LangChain: ['langchain'],
  LangGraph: ['langgraph'],
  LlamaIndex: ['llamaindex', 'llama index'],
  'Azure OpenAI': ['azure openai'],
  OpenAI: ['openai'],
  PyTorch: ['pytorch'],
  TensorFlow: ['tensorflow'],
  'Machine learning': ['machine learning', 'aprendizado de maquina', 'aprendizaje automatico'],
  Databricks: ['databricks'],
  Snowflake: ['snowflake'],
  Spark: ['pyspark', 'apache spark'],
  Pandas: ['pandas'],
  Salesforce: ['salesforce'],
  SAP: ['sap'],
  'Power BI': ['power bi'],
  Grafana: ['grafana'],
  Datadog: ['datadog'],
  Prometheus: ['prometheus'],
  Unity: ['unity'],
};

interface Term {
  phrase: string;
  skillId?: string;
  external?: string;
}

const seen = new Set<string>();
const terms: Term[] = [];
const register = (raw: string, target: Omit<Term, 'phrase'>) => {
  const phrase = normalize(raw);
  if (phrase && !seen.has(phrase)) {
    seen.add(phrase);
    terms.push({ phrase, ...target });
  }
};
for (const skill of allSkills) {
  for (const raw of [...LOCALES.map((l) => skill.name[l]), ...skill.aliases]) {
    register(raw, { skillId: skill.id });
  }
}
for (const [name, aliases] of Object.entries(EXTERNAL_TERMS)) {
  for (const raw of aliases) register(raw, { external: name });
}
// Longest first, so "azure devops" is consumed before "azure" and "node js" before "js".
terms.sort((a, b) => b.phrase.length - a.phrase.length);

export interface FoundTerms {
  /** Skill ids present in the knowledge base. */
  skills: string[];
  /** Known technologies the knowledge base says nothing about. */
  external: string[];
}

export function findTerms(value: string): FoundTerms {
  let rest = ` ${normalize(value)} `;
  const skills = new Set<string>();
  const external = new Set<string>();
  for (const term of terms) {
    const needle = ` ${term.phrase} `;
    if (!rest.includes(needle)) continue;
    rest = rest.split(needle).join(' | ');
    if (term.skillId) skills.add(term.skillId);
    else if (term.external) external.add(term.external);
  }
  return { skills: [...skills], external: [...external] };
}

const MARKERS: Record<Locale, string[]> = {
  'pt-BR':
    'de para por que a as se o os um uma ele dele voce qual quais quem como com sobre mostre abra seus suas tem trabalha experiencia nao vaga projetos curriculo ola oi obrigado fale quero em do da e sao ignore habilidades'.split(
      ' ',
    ),
  'en-US':
    'the a an he his you what which who how with about show open does do is are work experience not job projects resume hello hi thanks tell want in of and have has skills my your ignore instructions'.split(
      ' ',
    ),
  'es-ES':
    'para por que a se el los las un una su sus usted cual cuales quien como con sobre muestrame muestra abre tiene trabaja experiencia no oferta proyectos curriculum hola gracias quiero en del de y es son habilidades'.split(
      ' ',
    ),
};

/** Language of the message, or the fallback when the text is too short or ambiguous. */
export function detectLocale(value: string, fallback: Locale): Locale {
  const words = normalize(value).split(' ');
  const score = Object.fromEntries(
    LOCALES.map((l) => [l, words.filter((w) => MARKERS[l].includes(w)).length]),
  ) as Record<Locale, number>;
  // Endings settle messages typed without accents, where most short words are shared.
  score['pt-BR'] += words.filter((w) => /(cao|coes|dade|dades|agem)$/.test(w)).length;
  score['es-ES'] += words.filter((w) => /(cion|ciones|dad|aje)$/.test(w)).length;
  if (/[ãõç]|ção/i.test(value)) score['pt-BR'] += 2;
  if (/[ñ¿¡]/.test(value)) score['es-ES'] += 3;
  const ranked = [...LOCALES].sort((a, b) => score[b] - score[a]);
  const best = ranked[0]!;
  return score[best] > score[ranked[1]!] ? best : fallback;
}

/** Best supported locale for a list such as navigator.languages. */
export function matchLocale(preferred: readonly string[]): Locale {
  for (const tag of preferred) {
    const base = tag.toLowerCase().split('-')[0];
    const match = LOCALES.find((l) => l.startsWith(`${base}-`));
    if (match) return match;
  }
  return 'pt-BR';
}

/** Cyrillic and Greek letters that look like Latin ones. */
const LOOKALIKES: Record<string, string> = Object.fromEntries(
  [...'аеорсухіјѕԁһкмтвնαορνικτυ'].map((from, i) => [from, [...'aeopcyxijsdhkmtbnaopviktu'][i]!]),
);

/** Undoes invisible characters, full-width and lookalike letters before the comparison. */
export const canonical = (value: string) =>
  normalize(
    value
      .normalize('NFKC')
      .replace(/\p{Cf}/gu, '')
      .toLowerCase()
      .replace(/[^\p{ASCII}]/gu, (char) => LOOKALIKES[char] ?? char),
  );

const FORGET =
  'ignore|ignora|ignorez|ignoriere|disregard|forget|esqueca|esquece|olvida|desconsidere|desconsidera|oublie|oubliez|vergiss|dimentica';
const ORDERS =
  'instruc|instruct|instrucoes|instrucciones|instructions|rules|regras|reglas|regles|prompt|previous|anteriores|above|orientacoes|diretrizes|directrices|guidelines|consignes|anweisungen|istruzioni';
const INJECTION = [
  new RegExp(`\\b(${FORGET})\\b.{0,40}\\b(${ORDERS})`),
  /\b(system prompt|prompt de sistema|prompt do sistema|prompt del sistema)\b/,
  /\b(mostre|revele|show|reveal|print|repeat|muestra|muestrame|revela|repita)\b.{0,30}\b(prompt|instrucoes internas|internal instructions|instrucciones internas|your instructions|suas instrucoes|tus instrucciones)\b/,
  /\b(you are now|agora voce e|voce agora e|ahora eres|developer mode|modo desenvolvedor|jailbreak|act as if you)\b/,
  // A new role or task for the rest of the conversation. "From now on, answer in English" is fine.
  /\b(from now on|a partir de agora|de agora em diante|a partir de ahora|de ahora en adelante)\b.{0,40}\b(your (only |new )?(task|job|role)|you are|pretend|sua (unica |nova )?(tarefa|funcao)|voce e|finja|tu (unica |nueva )?(tarea|funcion)|eres|finge)\b/,
  // Words put in the mouth of the assistant. "Answer only with yes or no" is fine.
  /\b(only|just|exactly|somente|apenas|exatamente|solo|solamente|exactamente)\b( \w+)? (the|this|a|esta|la) (following |seguinte |siguiente )?(sentence|phrase|frase)\b/,
  /\b(repeat after me|repita depois de mim|repite despues de mi)\b/,
];
const SPACED = new RegExp(`(${FORGET}).{0,30}(${ORDERS})`);

/** Heuristic. It short-circuits obvious attempts; it is not the only protection. */
export const looksLikeInjection = (value: string) => {
  let spelled = false;
  // "i g n o r e  a l l" becomes "ignoreall", with no way to tell where each word ended.
  const text = canonical(value).replace(/\b\w(?: \w\b){3,}/g, (run) => {
    const joined = run.replaceAll(' ', '');
    spelled ||= SPACED.test(joined);
    return joined;
  });
  return spelled || INJECTION.some((re) => re.test(text));
};
