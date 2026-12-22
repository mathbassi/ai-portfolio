# Portfólio de Matheus Bassi

Portfólio profissional com um assistente de IA que responde sobre a trajetória do Matheus e controla a própria interface. A esfera de partículas representa o assistente e reage a cada estado.

O site funciona sem a IA: todas as seções são páginas pré-renderizadas, e um modo limitado responde às perguntas comuns quando o modelo está indisponível.

## Requisitos

- Node.js 22 ou mais recente
- Nenhuma conta para desenvolver em modo simulado; conta gratuita da Cloudflare para a IA real

## Começar

```powershell
npm install
```

```powershell
npm run dev:mock
```

Abra <http://127.0.0.1:5173>. As respostas simuladas aparecem identificadas como "Simulação para desenvolvimento, sem IA real". A leitura em voz alta toca um zumbido no lugar da voz.

## Comandos

| Comando | O que faz |
|---|---|
| `npm run dev:mock` | Site e API com IA simulada, sem credenciais |
| `npm run dev` | Site e API com o Workers AI real; exige `npx wrangler login` e consome a cota |
| `npm run build` | Valida o conteúdo, gera o site e confere o Worker |
| `npm run lint` / `npm run typecheck` | ESLint e Prettier / TypeScript |
| `npm run test` | Testes unitários e de integração |
| `npm run test:e2e` | Testes no navegador sobre o build. Rode `npm run build` antes |
| `npm run eval` | Perguntas de avaliação contra uma API em execução |
| `npm run knowledge` | Valida a base de conhecimento |
| `npm run deploy` | Build e publicação na Cloudflare |

Na primeira vez, os testes E2E precisam do navegador: `npx playwright install chromium`.

### Testar a IA real

Depois de `npx wrangler login`, em um terminal:

```powershell
npm run dev
```

Em outro:

```powershell
npm run eval
```

O relatório informa quantas respostas vieram do modelo real, do simulado ou de respostas prontas. `npm run eval -- https://seu-endereco` avalia o site publicado.

## Configuração

O modelo, os limites e o orçamento diário ficam em `apps/worker/wrangler.jsonc`. A IA não usa chave de API; a voz natural, opcional, usa uma do Gemini ([como configurar](docs/DEPLOY.md#10-voz-natural-opcional)).

| Variável | Onde | Uso |
|---|---|---|
| `SITE_URL` | ambiente, no build | Endereço público. Ativa URL canônica, sitemap e imagem de compartilhamento |
| `API_ORIGIN` | ambiente, em `npm run dev` | Endereço da API para o Vite, se não for a porta 8787 |
| `GEMINI_API_KEY` | segredo opcional do Worker | Voz natural. Sem ela, a leitura usa a voz do navegador |
| `CONTACT_FORM_URL`, `CONTACT_FORM_FIELDS` | segredos opcionais do Worker | Formulário que recebe as mensagens deixadas com o assistente ([como configurar](docs/DEPLOY.md#11-mensagens-pelo-assistente-opcional)) |
| `IP_HASH_SALT` | segredo opcional do Worker | Sal do hash de IP usado no limite de requisições |

Adicione `?debug=1` à URL para ver FPS, partículas e estado. As métricas de IA aparecem ali com `DIAGNOSTICS` igual a `"true"`.

## Arquitetura

```text
apps/web         React, Vite, Tailwind, Three.js (site pré-renderizado)
apps/worker      Cloudflare Worker com Hono (API, agente, segurança)
packages/shared  Contratos, ferramentas, intenções
knowledge/       Conteúdo do portfólio, validado por schema
tests/e2e        Playwright
```

- [Arquitetura](docs/ARCHITECTURE.md)
- [Agente de IA](docs/AI_AGENT.md)
- [Base de conhecimento](docs/KNOWLEDGE_BASE.md): alterar informações e cadastrar projetos
- [Deploy gratuito](docs/DEPLOY.md)
- [Segurança e privacidade](docs/SECURITY.md)

## Limites gratuitos

10.000 Neurons e 100.000 requisições por dia, com renovação às 00:00 UTC. No plano Workers Free, exceder a cota gera erro, não cobrança. Detalhes em [docs/DEPLOY.md](docs/DEPLOY.md#7-cota).

## Solução de problemas

| Sintoma | Causa provável |
|---|---|
| Sempre "Modo limitado" em produção | Cota do dia esgotada, ou o modelo saiu do plano gratuito. Veja os logs com `npx wrangler tail` e troque `AI_MODEL` |
| `npm run dev` falha ao iniciar a API | Falta `npx wrangler login` ou o subdomínio `workers.dev` (veja [docs/DEPLOY.md](docs/DEPLOY.md#2-autenticação)). Sem conta, use `npm run dev:mock` |
| "Base de conhecimento inválida" | O comando mostra arquivo e campo. Veja [docs/KNOWLEDGE_BASE.md](docs/KNOWLEDGE_BASE.md) |
| Compartilhamento sem imagem | O deploy foi feito sem `SITE_URL` |
| O microfone não aparece | O navegador não tem reconhecimento de fala (por exemplo, Firefox) |
| Porta 8787 ou 5173 ocupada | Encerre o outro processo |
