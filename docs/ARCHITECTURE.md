# Arquitetura

Um único Worker serve o site estático e a API na mesma origem. Arquivos estáticos não passam pelo código do Worker nem consomem a cota de requisições; só `/api/*` passa.

```mermaid
flowchart LR
  K[knowledge/] -->|valida e gera JSON| S[packages/shared]
  S --> W[apps/web]
  S --> A[apps/worker]
  V[Visitante] --> W
  W -->|SSE /api/chat| A
  A --> AI[Workers AI]
  A --> DO[Durable Object: orçamento de IA e voz]
  A -->|texto da resposta| G[Gemini: voz]
  A --> KV[KV: áudio das respostas prontas]
```

## Fluxo de uma mensagem

```mermaid
sequenceDiagram
  participant V as Visitante
  participant N as Navegador
  participant W as Worker
  participant M as Modelo
  V->>N: pergunta
  N->>N: resolveIntent
  alt comando ou pergunta curada
    N-->>V: resposta verificada e ação, sem requisição
  else pergunta aberta
    N->>W: POST /api/chat
    W->>W: origem, tamanho, limites, intenção
    W-->>N: tool_call, se a intenção já define a tela
    W->>W: reserva orçamento e monta contexto
    W->>M: uma chamada, com streaming
    M-->>W: texto e, talvez, uma ferramenta
    W-->>N: source, text_delta, complete
    N-->>V: texto, tela e estado da esfera
  end
```

Há uma chamada ao modelo por mensagem, ou duas quando a primeira só escolhe uma tela e não escreve nada.

## Ferramentas

As ferramentas agem na interface, então rodam no navegador. O Worker valida e emite `tool_call`; o navegador valida de novo pela mesma allowlist e executa. O item "Aberto: Projetos" só aparece depois que a execução retorna. Links externos, currículo e voz viram um botão, porque dependem de um clique.

O estado das telas vive na URL (`/projects?category=ai-agents`, `/skills?skill=mcp`), o que dá histórico do navegador e links diretos.

## Estados do assistente

`apps/web/src/stores/machine.ts` é uma função pura.

```mermaid
stateDiagram-v2
  [*] --> connecting
  idle --> listening: microfone
  idle --> thinking: pergunta
  listening --> thinking: transcrição
  thinking --> speaking: primeiro texto
  thinking --> executing_tool: ferramenta
  connecting --> idle: API disponível
  connecting --> offline: sem API
  offline --> connecting: rede volta ou nova pergunta
  connecting --> thinking: resposta começa
  speaking --> executing_tool: ferramenta
  executing_tool --> thinking: conclui
  executing_tool --> speaking: conclui
  thinking --> preparing: áudio pedido
  speaking --> preparing: áudio atrasado
  preparing --> speaking: áudio começa
  speaking --> idle: fim
  thinking --> listening: interrupção na chamada
  speaking --> listening: interrupção na chamada
  thinking --> error: falha
  error --> offline: modo limitado
```

O repouso é `idle`, ou `offline` enquanto as respostas vierem do modo limitado. Uma resposta normal devolve o repouso a `idle`.

## Esfera

- Um canvas transparente em tela cheia. A esfera acompanha o retângulo de um elemento âncora, por isso muda de lugar junto com o layout.
- Partículas independentes: cada uma tem posição, velocidade e temperamento próprios, simulados na GPU (`shaders/swarm.ts`) com molas, deriva individual, som e ponteiro. O estado só define para onde cada uma quer ir, e cada uma percebe a mudança no seu tempo.
- Cada estado é uma forma (`preparing` usa a de `connecting`): `idle` gota viva, iluminada de um lado, que nunca repete a forma, `connecting` dois arcos que se perseguem, `listening` um lado da gota se abre e recebe as ondas, `thinking` agentes em órbita de um núcleo, `speaking` lóbulos que incham a cada sílaba, `error` gota partida em âmbar, `offline` só a casca da gota, em pontos cinzas e esparsos, sem luz nem partículas em volta.
- O brilho é calculado no shader, sem pós-processamento, para manter o canvas transparente e leve.
- Qualidade adaptativa: limite de pixel ratio, menos partículas no celular e redução quando o FPS cai de forma persistente. Pausa com a aba oculta.
- Durante a escuta, o áudio do microfone é analisado de verdade. Na fala, a voz do servidor também é analisada de verdade. Já o áudio do SpeechSynthesis não é exposto pelos navegadores, então com ele o movimento é um envelope estimado a partir dos eventos de fala.

## Voz

O navegador divide a resposta em blocos e pede cada um a `POST /api/speech`; o próximo é buscado enquanto o atual toca. O Worker gera o áudio com o Gemini (ou o Chirp 3 HD, conforme `SPEECH_PROVIDER`), na mesma voz nos três idiomas. `/api/health` informa se a voz do servidor está disponível. Sem chave, sem cota ou em caso de falha, a voz do navegador assume do ponto em que a resposta parou.

Na conversa contínua, o reconhecimento segue ativo enquanto o assistente pensa e fala (`watchSpeech`). Com caixas de som o microfone também ouve a resposta. Por isso `barge-in.ts` mede, no começo da fala, quanto do áudio tocado volta, e só reage ao que passa claramente disso. Nesse caso pausa a resposta em cerca de 0,3 s, sem esperar a transcrição. Se o som continua com a resposta em silêncio, é o visitante: as palavras confirmam a interrupção e o novo pedido toma o lugar da resposta. O reconhecimento recebe o microfone com 0,5 s de atraso e só quando há indício de outra voz (`openEar`), então as primeiras palavras do visitante chegam inteiras e sem a resposta por cima. Se o som some, era eco ou ruído: a resposta segue do mesmo ponto e o limiar sobe. Para o assistente não se interromper sozinho, o microfone usa cancelamento de eco (onde o navegador aceita uma faixa em `SpeechRecognition.start`) e `interruption.ts` ignora o que repete, na mesma ordem, o texto em leitura. No Android a chamada continua por turnos, porque o sistema emite um som a cada início e só permite uma captura.

## Modo limitado

`resolveIntent`, em `packages/shared`, responde a partir da base de conhecimento. Ele atende três situações:

1. comandos e perguntas curadas, direto no navegador;
2. falha do modelo, cota esgotada ou resposta inválida, no Worker;
3. API inacessível, no navegador.

Cada resposta mostra sua origem: IA, resposta verificada, modo limitado ou simulação.

## Idiomas, SEO e pré-renderização

`/` é português, `/en` inglês e `/es` espanhol. O build grava um HTML por página e idioma, com título, descrição, Open Graph e JSON-LD. `public/locale.js` leva a primeira visita ao idioma do navegador e ignora robôs de busca.

## Decisões

| Decisão | Motivo |
|---|---|
| `glm-4.7-flash` no lugar do Llama 3.1 8B | O modelo sugerido não aparece mais no catálogo da Cloudflare. O GLM é multilíngue, aceita ferramentas e tem custo próximo |
| Intenções determinísticas antes do modelo | Economizam cota e tornam as ações previsíveis |
| RAG com busca por palavras, sem banco vetorial | A base pública é pequena. `KnowledgeRetriever` é a interface para trocar por busca vetorial |
| `#8090A8` como texto discreto | O `#64748B` sugerido fica abaixo de 4,5:1 sobre o fundo |
