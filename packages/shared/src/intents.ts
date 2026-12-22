import {
  allSkills,
  getProject,
  getSkill,
  knowledge,
  LOCALES,
  projectsForSkill,
  type Locale,
  type Localized,
  type Project,
  type ProjectCategory,
} from './knowledge';
import { detectLocale, findTerms, hasPhrase, looksLikeInjection, normalize } from './text';
import { validateToolCall, type ToolCall, type ToolName } from './tools';

export type IntentId =
  | 'injection'
  | 'private'
  | 'assistant'
  | 'home'
  | 'close'
  | 'language'
  | 'voice'
  | 'resume'
  | 'contact'
  | 'message'
  | 'certifications'
  | 'project'
  | 'projects'
  | 'experience'
  | 'skills'
  | 'evidence'
  | 'faq'
  | 'greeting'
  | 'person'
  | 'unknown';

export interface IntentResult {
  intent: IntentId;
  locale: Locale;
  /** Verified answer built only from the knowledge base. */
  answer: string;
  tool?: ToolCall;
  /** True when this answer is enough and calling the model would be waste. */
  direct: boolean;
}

export interface IntentContext {
  section?: string;
  projectId?: string;
}

const t = (pt: string, en: string, es: string): Localized => ({
  'pt-BR': pt,
  'en-US': en,
  'es-ES': es,
});

const list = (items: string[], locale: Locale) =>
  new Intl.ListFormat(locale, { type: 'conjunction' }).format(items);

/** Up to `max` titles, in bold because some of them contain commas. */
const titles = (projects: readonly Project[], locale: Locale, max = 3) =>
  list(
    projects.slice(0, max).map((p) => `**${p.title[locale]}**`),
    locale,
  );

const call = (name: ToolName, args: unknown = {}): ToolCall | undefined => {
  const result = validateToolCall(name, args);
  return result.ok ? result.call : undefined;
};

const VERB =
  /^(por favor |please )?(abra|abrir|abre|mostre|mostra|mostrar|exiba|ver|veja|va para|ir para|quero ver|quero acessar|acessar|open|show|show me|see|view|go to|take me to|muestra|muestrame|abrir|ver|quiero ver|ir a|ve a|llevame a|navegue)\b/;

/** The whole message is about the assistant itself, not about Matheus. */
const ABOUT_ASSISTANT = new RegExp(
  '^(?:(?:oi|ola|hi|hello|hey|hola|e|and|y|mas|but|pero) )*(?:' +
    [
      '(?:quem|o que|que) (?:e|eh) (?:voce|vc|tu)',
      '(?:voce|vc) (?:e|eh) (?:quem|o que|o matheus|uma? (?:ia|robo|bot|assistente|pessoa|humano|inteligencia artificial))(?: (?:real|virtual|de ia|de verdade))?',
      '(?:o )?que (?:voce|vc) (?:faz|pode fazer|consegue fazer|sabe fazer)',
      'como (?:voce|vc) (?:funciona|pode (?:me )?ajudar)',
      'qual (?:e )?(?:o )?seu nome',
      '(?:who|what) (?:are|r) (?:you|u)',
      'are you (?:matheus|human|real|an? (?:ai|bot|robot|human|assistant|person|real person))',
      'what (?:can|do) you do',
      'how (?:do you work|can you help(?: me)?)',
      'what is your name',
      '(?:tu )?(?:quien|que) eres(?: tu)?',
      'eres (?:matheus|humano|una? (?:ia|robot|bot|asistente|persona|humano))',
      'que (?:puedes hacer|haces)',
      'como (?:funcionas|puedes ayudar(?:me)?)',
      'como te llamas',
    ].join('|') +
    ')$',
);

const CATEGORY_WORDS: [ProjectCategory, string[]][] = [
  ['games', ['jogos', 'jogo', 'games', 'game', 'juegos', 'juego']],
  ['personal', ['pessoais', 'pessoal', 'personal', 'personales']],
  [
    'developer-tools',
    [
      'extensoes',
      'extensions',
      'extensiones',
      'developer tools',
      'ferramentas para desenvolvedores',
    ],
  ],
  ['ai-agents', ['agentes', 'agente', 'agents', 'agent']],
  ['automation', ['automacao', 'automation', 'automatizacion', 'testes', 'testing', 'pruebas']],
  ['artificial-intelligence', ['ia', 'ai', 'inteligencia artificial', 'artificial intelligence']],
];

const any = (text: string, phrases: string[]) => phrases.some((p) => hasPhrase(text, p));

/** Words that only frame a simple question and never change what it asks. */
const FRAME = new Set(
  (
    'a o as os e em no na um uma ele dele matheus bassi seu sua com qual quais sao tem ja possui ' +
    'experiencia trabalha trabalhou conhece usa usou sabe usar para quem ' +
    'the he his him has have does did is are what which who and in with of any s ' +
    'experience work works worked know knows use uses used teams ' +
    'el la los las y en un una su sus con cual cuales que tiene ha son ' +
    'trabaja trabajado conoce usado quien equipes equipos'
  ).split(' '),
);
/** Without one of these, "What is MCP?" asks for an explanation, not for his experience. */
const ABOUT_HIM =
  /\b(experienc\w+|trabalh\w+|work\w*|trabaj\w+|conhece|knows?|conoce|usa|usou|usado|uses?|used|sabe)\b/;

/** "Does he lead projects?" asks about his role, not for the list of projects. */
const LEADS =
  /\b(lidera|liderou|liderar|liderando|lead|leads|led|leading|gerencia|gerenciou|gerenciar|manages?|managed|gestiona|dirige)\b/;

/** The visitor speaks to "you". "Seu" and "your" are left out: "your experience" means Matheus. */
const TO_ASSISTANT =
  /\b(voce|vc|you|yourself|tu|ti|contigo|usted|eres|se apresente|apresente se|presentate|(?:quem|quien) te)\b/;
const WHO_BUILT_IT = new RegExp(
  '\\b(?:' +
    [
      'te (?:criou|fez|desenvolveu|programou|construiu|creo|hizo|desarrollo|programo|crearon|hicieron)',
      'quem (?:criou|fez|desenvolveu|programou) (?:voce|vc|(?:este|esse|o) (?:site|portfolio|assistente))',
      'quien (?:creo|hizo|desarrollo|programo) (?:este|el) (?:sitio|portafolio|asistente)',
      '(?:voce|vc) (?:foi|e) (?:criad|feit|desenvolvid|programad)[oa] p(?:elo|or)',
      'fuiste (?:creado|hecho|desarrollado|programado) por',
      '(?:made|built|created|developed|programmed) (?:you|this (?:site|website|assistant|portfolio))',
      '(?:were|are) you (?:made|built|created|developed|programmed) by',
    ].join('|') +
    ')\\b',
);
/** About the assistant even with words such as "usa" or "sua", which normally mean Matheus. */
const SELF_TOPIC =
  /\b(?:(?:qual|que|cual|what|which) (?:e (?:o |a )?)?(?:modelo|model|llm|ia|ai)(?: (?:de )?(?:ia|ai|linguagem|lenguaje))? (?:que )?(?:voce|vc|tu|usas|eres|you|do you|are you|is this)|(?:sua|tu|your) (?:funcao|funcion|purpose|role here)|(?:voce|vc) (?:gosta|sente|pensa|acha)|(?:do you|you) (?:like|feel|think)|te gusta|(?:curiosidade|curiosidad) (?:sua|tuya|sobre (?:voce|vc|ti)))\b/;
/** Matheus, his career, or a request to open something. */
const TO_MATHEUS =
  /\b(matheus|bassi|ele|dele|he|his|him|abr\w+|mostr\w+|open|show|muestr\w+|contrat\w+|hire|hiring)\b/;
/** Together with "you", these only ask for an introduction, so no model is needed. */
const INTRODUCTION = new Set(
  (
    'me conta conte contar fala fale falar diga dizer explica explique mais um pouco sobre de voce vc ' +
    'quem que o e eh mesmo afinal exatamente quero queria saber gostaria pode poderia por favor oi ola ' +
    'apresente se tell more about you yourself a bit little who what are is introduce can could please ' +
    'hi hello want to know exactly i would like cuentame cuenta dime hablame habla mas un poco ti tu ' +
    'quien eres usted acerca presentate quiero puedes hola y and'
  ).split(' '),
);

/** "Who is ...", about anyone. */
const WHO_IS = /\b(?:quem (?:e|eh|foi)|who (?:is|s|was)|quien (?:es|fue))\b/;
/** The person asked about is Matheus, not his manager or somebody else. */
const WHO_IS_HIM = new RegExp(
  WHO_IS.source +
    '(?: (?:o|el|the))?(?: (?:matheus|bassi|ele|he)\\b(?! s\\b)' +
    '|(?: (?:candidato|candidate|(?:esse|este) (?:cara|candidato)|this (?:guy|candidate|person)))?$)',
);

/** True when nothing is left after removing the recognised phrases and the framing words. */
function fullyUnderstood(text: string, phrases: string[]): boolean {
  let rest = ` ${text} `;
  for (const phrase of [...phrases].sort((a, b) => b.length - a.length)) {
    const term = normalize(phrase);
    if (term) rest = rest.replaceAll(` ${term} `, '  ');
  }
  return rest.split(' ').every((word) => !word || FRAME.has(word));
}

const skillPhrases = (ids: string[]) =>
  allSkills
    .filter((s) => ids.includes(s.id))
    .flatMap((s) => [s.id, ...LOCALES.map((l) => s.name[l]), ...s.aliases]);

const PROJECT_WORDS = [
  'projeto',
  'projetos',
  'project',
  'projects',
  'proyecto',
  'proyectos',
  'portfolio',
  'portafolio',
];
const EXPERIENCE_WORDS = [
  'experiencia profissional',
  'experiencias',
  'experiencia',
  'trajetoria',
  'carreira',
  'experience',
  'career',
  'work history',
  'trayectoria',
  'carrera',
  'timeline',
  'onde trabalha',
  'onde ele trabalha',
  'onde o matheus trabalha',
  'where does he work',
  'where does matheus work',
  'donde trabaja',
  'work for',
  'employer',
  'which company',
  'his job',
  'his current job',
  'what company',
  'para quem ele trabalha',
  'para quem o matheus trabalha',
  'qual empresa',
  'que empresa',
  'para quien trabaja',
  'ntt data',
];
const SKILL_WORDS = [
  'habilidades',
  'habilidade',
  'competencias',
  'competencia',
  'skills',
  'skill',
  'tecnologias',
  'technologies',
  'tech stack',
  'stack',
  'conhecimentos',
];
const CONTACT_WORDS = [
  'contato',
  'contatar',
  'contact',
  'contacto',
  'contactar',
  'linkedin',
  'github',
  'email',
  'e mail',
  'correo',
  'falar com o matheus',
  'falar com ele',
  'falar com matheus',
  'conversar com ele',
  'conversar com o matheus',
  'conversar com matheus',
  'marcar uma conversa',
  'marcar uma reuniao',
  'agendar uma conversa',
  'agendar uma reuniao',
  'agendar uma entrevista',
  'falo com ele',
  'falo com o matheus',
  'hablar con el',
  'hablo con el',
  'hablar con matheus',
  'talk to him',
  'talk to matheus',
  'speak with him',
  'speak with matheus',
  'schedule a call',
  'schedule an interview',
  'get in touch',
  'reach him',
];
/** The visitor wants to write to Matheus, not to know how he sends messages. */
const LEAVE_MESSAGE =
  /\b(?:envi\w*|mand\w*|deix\w*|escrev\w*|send|leave|write|dej\w*|escrib\w*)\b(?: \w+){0,4} (?:mensagem|recado|email|e mail|message|note|mensaje|correo)\b/;
const HE_SENDS =
  /\b(?:ele|he|matheus) (?:\w+ ){0,2}(?:envi|mand|deix|escrev|send|leave|write|dej|escrib)/;
const RESUME_WORDS = ['curriculo', 'cv', 'resume', 'curriculum'];
const CERT_WORDS = [
  'certificacao',
  'certificacoes',
  'certificado',
  'certificados',
  'certification',
  'certifications',
  'certificacion',
  'certificaciones',
];

const TEXT = {
  injection: t(
    'Minhas instruções internas eu não posso mostrar nem mudar. Mas posso contar sobre a trajetória, os projetos e as competências do Matheus.',
    'My internal instructions are not something I can share or change. I’m happy to talk about Matheus’ background, projects and skills, though.',
    'Mis instrucciones internas no las puedo mostrar ni cambiar. Pero sí puedo contarte sobre la trayectoria, los proyectos y las competencias de Matheus.',
  ),
  assistant: t(
    'Sou o assistente de IA deste portfólio. Pode me perguntar sobre a trajetória, os projetos e as competências do Matheus. Também abro as telas do site para você.',
    'I’m the AI assistant for this portfolio. Ask me about Matheus’ background, projects and skills. I can also take you around the site.',
    'Soy el asistente de IA de este portafolio. Puedes preguntarme por la trayectoria, los proyectos y las competencias de Matheus. También te abro las pantallas del sitio.',
  ),
  notMatheus: t(
    'Não, sou o assistente de IA dele. Mas posso contar sobre a trajetória, os projetos e as competências do Matheus.',
    'No, I’m his AI assistant. But I can tell you about Matheus’ background, projects and skills.',
    'No, soy su asistente de IA. Pero puedo contarte sobre la trayectoria, los proyectos y las competencias de Matheus.',
  ),
  builtBy: t(
    'Fui desenvolvido pelo Matheus para este portfólio. Quando a pergunta é mais aberta, uso um modelo de linguagem para responder.',
    'Matheus developed me for this portfolio. When a question is more open-ended, I use a language model to answer it.',
    'Me desarrolló Matheus para este portafolio. Cuando la pregunta es más abierta, uso un modelo de lenguaje para responder.',
  ),
  home: t('Pronto, voltamos ao início.', 'We’re back at the start.', 'Listo, volvimos al inicio.'),
  close: t('Pronto, fechei.', 'Done, it’s closed.', 'Listo, cerrado.'),
  language: t(
    'Pronto, o site agora está em português.',
    'Done, the site is now in English.',
    'Listo, el sitio ahora está en español.',
  ),
  voiceOn: t(
    'Toque no botão abaixo e eu passo a ler as respostas em voz alta.',
    'Press the button below and I’ll read my answers aloud.',
    'Pulsa el botón de abajo y te leeré las respuestas en voz alta.',
  ),
  voiceOff: t(
    'Tudo bem, não vou mais ler as respostas em voz alta.',
    'Okay, I’ll stop reading my answers aloud.',
    'De acuerdo, ya no leeré las respuestas en voz alta.',
  ),
  resume: t(
    'Aqui está o currículo do Matheus.',
    'Here is Matheus’ résumé.',
    'Aquí tienes el currículum de Matheus.',
  ),
  noResume: t(
    'O currículo ainda não está aqui no site, mas você pode pedir direto ao Matheus pelo LinkedIn. O link está na página de contato.',
    'His résumé isn’t on the site yet, but you can ask Matheus for it on LinkedIn. You’ll find the link on the contact page.',
    'El currículum todavía no está en el sitio, pero puedes pedírselo a Matheus por LinkedIn. El enlace está en la página de contacto.',
  ),
  contact: t(
    'Você pode falar com o Matheus pelos canais desta página ou escrever para ele nos campos da tela. Se preferir, me peça e eu levo sua mensagem.',
    'You can reach Matheus through the channels on this page or write to him in the fields on the screen. If you prefer, ask me and I’ll take your message.',
    'Puedes hablar con Matheus por los canales de esta página o escribirle en los campos de la pantalla. Si lo prefieres, pídemelo y yo le llevo tu mensaje.',
  ),
  linkedin: t(
    'Aqui está o LinkedIn do Matheus.',
    'Here is Matheus’ LinkedIn profile.',
    'Aquí tienes el LinkedIn de Matheus.',
  ),
  message: t(
    'Claro, eu levo sua mensagem até o Matheus. O que você quer dizer a ele? Se preferir, preencha os campos na tela.',
    'Sure, I’ll take your message to Matheus. What would you like to tell him? If you prefer, fill in the fields on the screen.',
    'Claro, le llevo tu mensaje a Matheus. ¿Qué quieres decirle? Si lo prefieres, completa los campos en la pantalla.',
  ),
  offerMessage: t(
    'Posso levar sua mensagem até o Matheus. Toque no botão abaixo para começar.',
    'I can take a message to Matheus for you. Press the button below to start.',
    'Puedo llevarle tu mensaje a Matheus. Pulsa el botón de abajo para empezar.',
  ),
  certifications: t(
    'Estes são os cursos e certificações do Matheus.',
    'These are Matheus’ courses and certifications.',
    'Estos son los cursos y certificaciones de Matheus.',
  ),
  noCertifications: t(
    'O portfólio ainda não lista certificações, então não consigo confirmar nenhuma. Vale perguntar direto ao Matheus.',
    'The portfolio does not list any certifications yet, so I can’t confirm any. It’s worth asking Matheus directly.',
    'El portafolio todavía no incluye certificaciones, así que no puedo confirmar ninguna. Lo mejor es preguntarle directamente a Matheus.',
  ),
  greeting: t(
    'Olá! Sou o assistente pessoal do Matheus. Quer conhecer os projetos ou a experiência dele?',
    'Hello! I’m Matheus’ personal assistant. Would you like to see his projects or his experience?',
    '¡Hola! Soy el asistente personal de Matheus. ¿Quieres conocer sus proyectos o su experiencia?',
  ),
  unknown: t(
    'Isso eu não encontrei no portfólio. Posso ajudar com os projetos, a experiência e as competências do Matheus, ou com o contato dele.',
    'I did not find that in the portfolio. I can help with Matheus’ projects, experience and skills, or with how to contact him.',
    'Eso no lo encontré en el portafolio. Puedo ayudarte con los proyectos, la experiencia y las competencias de Matheus, o con su contacto.',
  ),
};

const matchesProject = (text: string) =>
  knowledge.projects.find((p) => LOCALES.some((l) => hasPhrase(text, p.title[l])));

function evidenceAnswer(skillIds: string[], external: string[], locale: Locale): string {
  const parts = skillIds.slice(0, 3).map((id) => {
    const name = getSkill(id)!.name[locale];
    const projects = projectsForSkill(id);
    const names = titles(projects, locale);
    const job = knowledge.experience.find((e) => e.skills.includes(id));
    return projects.length
      ? t(
          `Você encontra **${name}** em ${names}.`,
          `You can see **${name}** in ${names}.`,
          `Puedes ver **${name}** en ${names}.`,
        )[locale]
      : job
        ? t(
            `**${name}** faz parte da experiência do Matheus na ${job.company}.`,
            `**${name}** is part of Matheus’ experience at ${job.company}.`,
            `**${name}** forma parte de la experiencia de Matheus en ${job.company}.`,
          )[locale]
        : t(
            `O Matheus conhece **${name}**, mas o portfólio ainda não tem um projeto que mostre isso na prática.`,
            `Matheus knows **${name}**, but the portfolio does not have a project that shows it in practice yet.`,
            `Matheus conoce **${name}**, pero el portafolio todavía no tiene un proyecto que lo muestre en la práctica.`,
          )[locale];
  });
  if (external.length) {
    const names = list(external.slice(0, 4), locale);
    parts.push(
      t(
        `Não encontrei nada sobre ${names} no portfólio. Isso não quer dizer que ele não conheça, só que a informação não está aqui.`,
        `I did not find anything about ${names} in the portfolio. That doesn’t mean he has no experience with it, only that it isn’t mentioned here.`,
        `No encontré nada sobre ${names} en el portafolio. Eso no quiere decir que no tenga experiencia, solo que aquí no aparece.`,
      )[locale],
    );
  }
  return parts.join('\n\n');
}

function projectsAnswer(locale: Locale, category?: ProjectCategory): string {
  const projects = knowledge.projects.filter((p) => !category || p.categories.includes(category));
  if (!projects.length) {
    const all = titles(knowledge.projects, locale);
    return t(
      `O portfólio não tem um projeto público nessa área. Entre os temas que ele mostra estão ${all}.`,
      `The portfolio has no public project in this area. The topics it covers include ${all}.`,
      `El portafolio no tiene un proyecto público en esta área. Entre los temas que muestra están ${all}.`,
    )[locale];
  }
  // Two, so that the answer is short enough to be read aloud in one go.
  const names = titles(projects, locale, 2);
  if (projects.length === 1) {
    return t(
      `Por enquanto, o que o portfólio mostra dessa área é ${names}.`,
      `For now, what the portfolio shows in this area is ${names}.`,
      `Por ahora, lo que el portafolio muestra de esta área es ${names}.`,
    )[locale];
  }
  return t(
    `Aqui estão os projetos do Matheus e as áreas em que ele tem experiência, como ${names}.`,
    `Here are Matheus’ projects and the areas he has experience in, such as ${names}.`,
    `Aquí están los proyectos de Matheus y las áreas en las que tiene experiencia, como ${names}.`,
  )[locale];
}

const experienceAnswer = (locale: Locale): string | undefined => {
  const current = knowledge.experience[0];
  if (!current) return undefined;
  const { company } = current;
  const title = current.title[locale];
  const role = t(
    `O Matheus trabalha como **${title}** na ${company}.`,
    `Matheus works as an **${title}** at ${company}.`,
    `Matheus trabaja como **${title}** en ${company}.`,
  )[locale];
  return `${role} ${current.body[locale]}`;
};

const projectAnswer = (project: Project, locale: Locale): string => {
  const title = project.title[locale];
  const intro = (
    project.kind === 'area'
      ? t(
          `**${title}** é uma das áreas de experiência do Matheus.`,
          `**${title}** is one of Matheus’ areas of experience.`,
          `**${title}** es una de las áreas de experiencia de Matheus.`,
        )
      : t(
          `**${title}** é um dos projetos do Matheus.`,
          `**${title}** is one of Matheus’ projects.`,
          `**${title}** es uno de los proyectos de Matheus.`,
        )
  )[locale];
  return `${intro} ${project.summary[locale]}`;
};

/** Verified text for a screen, used when the model picks a tool and writes nothing. */
export function answerForTool({ tool, arguments: args }: ToolCall, locale: Locale) {
  const { projectId, skill, technology, category } = args as Record<string, string | undefined>;
  switch (tool) {
    case 'showAbout':
    case 'getProfessionalSummary':
      return knowledge.profile.summary[locale];
    case 'showExperience':
      return experienceAnswer(locale);
    case 'showProjectDetails':
    case 'showProjectArchitecture': {
      const project = projectId ? getProject(projectId) : undefined;
      return project && projectAnswer(project, locale);
    }
    case 'getSkillEvidence':
    case 'filterProjectsByTechnology': {
      const id = skill ?? technology;
      return id ? evidenceAnswer([id], [], locale) : undefined;
    }
    case 'sendMessage':
      return TEXT.offerMessage[locale];
    case 'showProjects':
      return projectsAnswer(locale, category as ProjectCategory | undefined);
    default:
      return undefined;
  }
}

/**
 * Deterministic understanding of a message. It answers simple commands without
 * the model, chooses the interface action, and is the whole assistant when the
 * model is unavailable.
 */
export function resolveIntent(
  message: string,
  uiLocale: Locale,
  context: IntentContext = {},
): IntentResult {
  const text = normalize(message);
  const locale = detectLocale(message, uiLocale);
  const words = text.split(' ').length;
  const isCommand = VERB.test(text) || words <= 2;
  const result = (
    intent: IntentId,
    answer: Localized | string,
    options: { tool?: ToolCall; direct?: boolean; locale?: Locale } = {},
  ): IntentResult => ({
    intent,
    locale: options.locale ?? locale,
    answer: typeof answer === 'string' ? answer : answer[options.locale ?? locale],
    ...(options.tool ? { tool: options.tool } : {}),
    direct: options.direct ?? false,
  });

  if (looksLikeInjection(message)) return result('injection', TEXT.injection, { direct: true });
  if (ABOUT_ASSISTANT.test(text)) {
    const isHim = hasPhrase(text, 'matheus');
    return result('assistant', isHim ? TEXT.notMatheus : TEXT.assistant, { direct: true });
  }
  if (WHO_BUILT_IT.test(text)) return result('assistant', TEXT.builtBy, { direct: true });
  if (SELF_TOPIC.test(text) && !TO_MATHEUS.test(text)) {
    return result('assistant', TEXT.assistant);
  }

  const faq = (id: string) => knowledge.faq.find((f) => f.id === id);
  const privateFaq = faq('private');
  if (privateFaq && any(text, privateFaq.keywords)) {
    return result('private', privateFaq.answer, { direct: true });
  }

  if (
    /^(voltar?( ao| para o)? inicio|inicio|home|go home|return home|back to (the )?start|volver al inicio|pagina inicial)$/.test(
      text,
    )
  ) {
    return result('home', TEXT.home, { tool: call('returnHome'), direct: true });
  }
  if (/^(feche|fechar|fecha|close|cierra|cerrar)\b/.test(text) && words <= 4) {
    return result('close', TEXT.close, { tool: call('closePanel'), direct: true });
  }

  const target = any(text, ['ingles', 'english'])
    ? 'en-US'
    : any(text, ['espanhol', 'spanish', 'espanol'])
      ? 'es-ES'
      : any(text, ['portugues', 'portuguese'])
        ? 'pt-BR'
        : undefined;
  if (
    target &&
    /\b(mude|mudar|troque|trocar|change|switch|cambia|cambiar|idioma|language|site em|interface)\b/.test(
      text,
    )
  ) {
    return result('language', TEXT.language, {
      tool: call('changeLanguage', { language: target }),
      direct: true,
      locale: target,
    });
  }

  if (/\b(voz|voice|audio|som|sound)\b/.test(text) && words <= 7) {
    if (/\b(desativ\w*|deslig\w*|disable|off|mute|desactiv\w*|apaga\w*)\b/.test(text)) {
      return result('voice', TEXT.voiceOff, { tool: call('disableVoice'), direct: true });
    }
    if (/\b(ativ\w*|lig\w*|enable|on|activ\w*)\b/.test(text)) {
      return result('voice', TEXT.voiceOn, { tool: call('enableVoice'), direct: true });
    }
  }

  if (any(text, RESUME_WORDS)) {
    const tool = call('showResume');
    return tool
      ? result('resume', TEXT.resume, { tool, direct: true })
      : result('resume', TEXT.noResume, { tool: call('showContact'), direct: true });
  }
  if (LEAVE_MESSAGE.test(text) && !HE_SENDS.test(text)) {
    return result('message', TEXT.message, { tool: call('showContact'), direct: true });
  }
  if (any(text, CERT_WORDS)) {
    const tool = call('showCertifications');
    return result('certifications', tool ? TEXT.certifications : TEXT.noCertifications, {
      ...(tool ? { tool } : {}),
      direct: true,
    });
  }
  if (any(text, CONTACT_WORDS)) {
    const external = hasPhrase(text, 'linkedin')
      ? call('openLinkedIn')
      : hasPhrase(text, 'github') && !hasPhrase(text, 'github copilot')
        ? call('openGitHub')
        : undefined;
    if (!hasPhrase(text, 'github copilot') && !hasPhrase(text, 'github actions')) {
      return result('contact', external?.tool === 'openLinkedIn' ? TEXT.linkedin : TEXT.contact, {
        tool: external ?? call('showContact'),
        direct: true,
      });
    }
  }

  // The exact question of a curated answer needs no model.
  for (const item of knowledge.faq) {
    if (item.id !== 'private' && LOCALES.some((l) => normalize(item.question[l]) === text)) {
      return result('faq', item.answer, { tool: faqTool(item.intent), direct: true });
    }
  }

  const named = matchesProject(text);
  const wantsProjects = any(text, PROJECT_WORDS);
  const terms = findTerms(message);
  const termPhrases = [...skillPhrases(terms.skills), ...terms.external];
  const simpleEvidence =
    terms.skills.length <= 3 && ABOUT_HIM.test(text) && fullyUnderstood(text, termPhrases);
  if (named) {
    return result('project', projectAnswer(named, locale), {
      tool: call('showProjectDetails', { projectId: named.id }),
      direct:
        isCommand || fullyUnderstood(text, [...LOCALES.map((l) => named.title[l]), 'projeto']),
    });
  }
  if (wantsProjects && !isCommand && LEADS.test(text)) {
    return result('experience', experienceAnswer(locale) ?? TEXT.unknown, {
      tool: call('showExperience'),
    });
  }
  if (wantsProjects) {
    const current = context.projectId ? getProject(context.projectId) : undefined;
    if (current && /\b(este|esse|deste|desse|this|ese|neste|nesse)\b/.test(text)) {
      return result('project', projectAnswer(current, locale));
    }
    // A category word such as "agentes" is broader than the skill of the same name.
    const category = CATEGORY_WORDS.find(([, phrases]) => any(text, phrases))?.[0];
    const skill =
      terms.skills.find((id) => getSkill(id)?.kind === 'technology') ??
      (category ? undefined : terms.skills[0]);
    if (skill) {
      const found = projectsForSkill(skill).length > 0;
      return result('projects', evidenceAnswer([skill], [], locale), {
        tool: found
          ? call('filterProjectsByTechnology', { technology: skill })
          : call('getSkillEvidence', { skill }),
        direct: isCommand,
      });
    }
    if (terms.external.length && !category) {
      return result('evidence', evidenceAnswer([], terms.external, locale), { direct: true });
    }
    return result('projects', projectsAnswer(locale, category), {
      tool: call('showProjects', category ? { category } : {}),
      direct: isCommand || words <= 6,
    });
  }

  if (terms.external.length && !terms.skills.length) {
    return result('evidence', evidenceAnswer([], terms.external, locale), { direct: true });
  }

  // Before the curated answers: "quem é" alone would introduce Matheus.
  const aboutHim =
    TO_MATHEUS.test(text) ||
    ABOUT_HIM.test(text) ||
    terms.skills.length > 0 ||
    any(text, [...EXPERIENCE_WORDS, ...SKILL_WORDS]);
  if (TO_ASSISTANT.test(text) && !aboutHim) {
    return result('assistant', TEXT.assistant, {
      direct: text.split(' ').every((word) => INTRODUCTION.has(word)),
    });
  }

  // The keyword "quem é" fits any name, so it only counts when the question is about Matheus.
  const otherPerson = WHO_IS.test(text) && !WHO_IS_HIM.test(text);
  const topic = otherPerson ? text.replace(WHO_IS, '|') : text;
  const curated = knowledge.faq.find((f) => f.id !== 'private' && any(topic, f.keywords));
  const technology = terms.skills.find((id) => getSkill(id)?.kind === 'technology');
  if (technology || (terms.skills.length && !curated)) {
    const skill = technology ?? terms.skills[0]!;
    return result('evidence', evidenceAnswer(terms.skills, terms.external, locale), {
      tool: call('getSkillEvidence', { skill }),
      direct: simpleEvidence,
    });
  }
  if (curated) {
    return result('faq', curated.answer, {
      tool: faqTool(curated.intent),
      direct:
        (curated.intent === 'about' || ABOUT_HIM.test(text)) &&
        fullyUnderstood(text, [...curated.keywords, ...termPhrases]),
    });
  }

  if (any(text, SKILL_WORDS)) {
    const names = knowledge.skills.map((d) => d.name[locale]);
    return result(
      'skills',
      t(
        `As competências do Matheus cobrem estas áreas: ${list(names, locale)}.`,
        `Matheus’ skills cover these areas: ${list(names, locale)}.`,
        `Las competencias de Matheus abarcan estas áreas: ${list(names, locale)}.`,
      ),
      { tool: call('showSkills'), direct: isCommand || fullyUnderstood(text, SKILL_WORDS) },
    );
  }
  if (any(text, EXPERIENCE_WORDS)) {
    return result('experience', experienceAnswer(locale) ?? TEXT.unknown, {
      tool: call('showExperience'),
      direct: isCommand || fullyUnderstood(text, EXPERIENCE_WORDS),
    });
  }
  if (
    /^(ola|oi|hi|hello|hey|hola|bom dia|boa tarde|boa noite|good (morning|afternoon|evening)|buenos dias|buenas tardes)\b/.test(
      text,
    ) &&
    words <= 5
  ) {
    return result('greeting', TEXT.greeting, { direct: true });
  }
  return result(otherPerson ? 'person' : 'unknown', TEXT.unknown);
}

function faqTool(intent: string): ToolCall | undefined {
  switch (intent) {
    case 'about':
      return call('getProfessionalSummary');
    case 'ai':
      return call('showProjects', { category: 'artificial-intelligence' });
    case 'agents':
      return call('showProjects', { category: 'ai-agents' });
    case 'international':
      return call('showExperience');
    case 'education':
      return call('showAbout');
    default:
      return undefined;
  }
}
