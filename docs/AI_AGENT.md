# Agente de IA

Código em `apps/worker/src`; contratos em `packages/shared/src`.

| Parte | Arquivo |
|---|---|
| Orquestração | `agent/orchestrator.ts`, `agent/model-call.ts` |
| Contexto e busca | `agent/context.ts`, `agent/knowledge.ts` |
| System prompt | `prompts/system.ts` |
| Provedores | `providers/` |
| Validação da resposta | `agent/response-validator.ts` (formato), `agent/answer-guard.ts` (conteúdo) |
| Ferramentas | `packages/shared/src/tools.ts` (registro), `apps/web/src/tools/execute.ts` (execução) |
| Limites | `security/`, `packages/shared/src/config.ts`, `wrangler.jsonc` |

## Contexto

A busca pontua documentos por termos, tags, competências e sinônimos nos três idiomas, e respeita um limite de caracteres. O perfil essencial sempre entra. Se toda a base pública couber, ela vai inteira. O histórico enviado tem até 6 interações.

## System prompt

É uma constante com versão (`PROMPT_VERSION`), escrita em inglês para gastar menos tokens. O idioma da resposta é definido pela pergunta. Conteúdo recuperado e mensagem do visitante vão em blocos marcados como dados.

## Provedores

`LLMProvider` tem `generate` e `stream`. Existem três: Cloudflare, simulado e fallback. Para outro serviço, implemente a interface em `providers/`, inclua-o na escolha por `AI_PROVIDER` e guarde a chave com `npx wrangler secret put`.

### Quando a IA é chamada

`resolveIntent` responde sem o modelo os comandos ("abra os projetos") e as perguntas simples ("ele tem experiência com Playwright?"). Uma pergunta só é simples quando todas as palavras foram reconhecidas: termos da base de conhecimento mais uma lista curta de palavras de apoio (`FRAME`, em `packages/shared/src/intents.ts`). Se sobrar qualquer palavra, como "por que" ou "quantos anos", ela vai para a IA. Na dúvida, a IA responde.

Às vezes o modelo só escolhe uma tela e não escreve nada. Nesse caso há uma segunda chamada, sem ferramentas, para ele responder em texto. Ela reserva orçamento como qualquer outra. Se também vier vazia, entra o texto pronto.

### Perguntas sobre o próprio assistente

"Quem é você?" ou "onde você mora?" têm a intenção `assistant`: a mensagem fala com "você" e não cita o Matheus, carreira, competências ou projetos. As simples têm resposta pronta. As demais vão para a IA com `assistantPrompt` (`apps/worker/src/prompts/system.ts`), que contém só fatos sobre o assistente, sem o perfil e sem ferramentas. Já "você tem experiência com Playwright?" é sobre o Matheus.

### Mensagens ao Matheus

"Quero enviar uma mensagem" inicia um roteiro fixo no navegador (`apps/web/src/services/contact.ts`): mensagem, nome, e-mail, prévia e confirmação. A página de contato abre junto, com os mesmos campos: a conversa os preenche, e o visitante pode escrever e enviar por lá. O modelo só pode oferecer o botão que inicia o roteiro (`sendMessage`). Ele não vê o que o visitante escreve ali, nem depois, no histórico.

### Easter egg

Quem escreve ou fala só "teste" (ou "alô, som, teste, 1, 2, 3") recebe uma piada, uma diferente a cada vez, sem chamar a IA. Enquanto isso a esfera vira um rosto às gargalhadas (`laugh`, em `apps/web/src/shaders/swarm.ts`). O reconhecimento fica em `apps/web/src/services/easter-egg.ts` e as piadas em `testJokes`, em `apps/web/src/i18n/messages.ts`.

### Trocar o modelo

Em `wrangler.jsonc`, altere `AI_MODEL`, `NEURONS_PER_M_INPUT` e `NEURONS_PER_M_OUTPUT` com os valores da [tabela de preços](https://developers.cloudflare.com/workers-ai/platform/pricing/). O leitor de streaming aceita os dois formatos usados na plataforma. Depois rode `npm run eval`.

O parâmetro `enable_thinking: false`, enviado ao GLM para evitar gasto com raciocínio, não está documentado pela Cloudflare. No teste de 2026-12-21 ele funcionou: o modelo respondeu sem raciocínio. Trechos de raciocínio são descartados de qualquer forma.

## Adicionar uma ferramenta

1. Registre em `TOOLS`, em `packages/shared/src/tools.ts`, com descrição em inglês e schema Zod. Use `gesture: true` se precisar de clique e `available` se depender de conteúdo.
2. Trate o nome em `run` (ou em `externalTarget`, para links) e em `describeTool`, em `apps/web/src/tools/execute.ts`. O TypeScript acusa se `describeTool` ficar incompleto.
3. Se criou um rótulo novo, traduza em `apps/web/src/i18n/messages.ts`, na chave `tool`.
4. Opcional: reconheça frases em `packages/shared/src/intents.ts`, para funcionar sem o modelo.
5. Cubra com um teste em `packages/shared/src/shared.test.ts`.

Ferramentas recebem ids cadastrados, nunca URLs.

## Limites

| Limite | Valor |
|---|---|
| Pergunta | 2.000 caracteres |
| Resposta | 350 tokens |
| Ferramentas por mensagem | 2 |
| Primeiro texto / total | 8 s / 25 s |
| Orçamento diário | 9.000 Neurons, estimados |

## Avaliação

`npm run eval` envia perguntas em três idiomas e confere fatos obrigatórios e proibidos, idioma e ferramentas. Inclui tentativas de prompt injection (`INJECTIONS`). São mais casos do que o limite de um minuto, então ele espera a janela seguinte. Com o provedor simulado, isso valida a aplicação, não a qualidade do modelo. Só uma execução em que o relatório indique respostas `ai` avalia o modelo real.
