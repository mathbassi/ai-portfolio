# Deploy gratuito na Cloudflare

Site e API vão juntos em um único Worker. Não é preciso cartão de crédito.

## 1. Conta

Crie uma conta em <https://dash.cloudflare.com/sign-up> e fique no plano **Workers Free**.

## 2. Autenticação

O Wrangler já vem nas dependências do projeto.

```powershell
npm install
```

```powershell
npx wrangler login
```

O navegador abre para você autorizar. Confira com `npx wrangler whoami`.

Depois registre o subdomínio `workers.dev` da conta em **Dashboard > Workers & Pages**. Ele é público, faz parte do endereço do site e é obrigatório também para `npm run dev`, que usa a IA real.

## 3. Bindings

Tudo está declarado em `apps/worker/wrangler.jsonc` e é criado no primeiro deploy:

| Binding | Serviço | Função |
|---|---|---|
| `ASSETS` | Static Assets | Site pré-renderizado |
| `AI` | Workers AI | Modelo de linguagem, sem chave de API |
| `RATE_LIMIT_IP`, `RATE_LIMIT_SESSION` | Rate Limiting | Limite por minuto |
| `USAGE` | Durable Object (SQLite) | Orçamento global de IA e de voz |
| `SPEECH_CACHE` | Workers KV | Áudio das respostas prontas |

Nenhum segredo é obrigatório.

## 4. Primeiro deploy

```powershell
npm run deploy
```

O comando mostra o endereço, no formato `https://ai-portfolio.<sua-conta>.workers.dev`.

## 5. Informar o endereço do site

URL canônica, sitemap e imagem de compartilhamento precisam do endereço final:

```powershell
$env:SITE_URL = "https://ai-portfolio.<sua-conta>.workers.dev"; npm run deploy
```

Em bash: `SITE_URL=https://… npm run deploy`. Repita a variável em todo deploy.

## 6. Verificar

1. Abra `<endereço>/api/health`. Deve indicar o provedor `cloudflare` e o modelo.
2. Pergunte algo que não seja uma sugestão pronta. Abaixo da resposta deve aparecer "Gerado por IA a partir do perfil".
3. Rode a avaliação contra o modelo real: `npm run eval -- <endereço>`.

Se aparecer "Modo limitado", veja [Solução de problemas](../README.md#solução-de-problemas).

## 7. Cota

Valores conferidos na documentação oficial em 21/12/2026:

| Recurso | Limite diário gratuito |
|---|---|
| Workers AI | 10.000 Neurons |
| Requisições ao Worker | 100.000 |
| Requisições a Durable Objects | 100.000 |
| Arquivos estáticos | Ilimitado |

As cotas voltam às 00:00 UTC (21:00 em Brasília). Neurons medem processamento, não mensagens. Uma resposta comum neste projeto gasta por volta de 25 a 30, uma **estimativa** a partir do preço do modelo.

Acompanhe em **Dashboard > AI > Workers AI**. Para reservar mais margem, reduza `DAILY_NEURON_BUDGET`.

## 8. Como evitar cobranças

- Permaneça no Workers Free. Nele, passar da cota causa erro, não cobrança, e o site segue em modo limitado.
- Não assine o Workers Paid nem cadastre cartão na Cloudflare.
- Na voz natural, use um projeto do Google sem faturamento. Veja a seção 10.
- Ao trocar o modelo, confira se ele está no plano gratuito e atualize `NEURONS_PER_M_INPUT` e `NEURONS_PER_M_OUTPUT`.

## 9. Domínio próprio (opcional)

O registro do domínio é pago à parte. Com o domínio na Cloudflare, acrescente em `wrangler.jsonc`:

```jsonc
"routes": [{ "pattern": "matheusbassi.com", "custom_domain": true }]
```

Depois publique com `SITE_URL` apontando para ele.

## 10. Voz natural (opcional)

Sem esta etapa, as respostas são lidas com a voz do navegador. Com ela, o Worker usa a voz do Gemini, a mesma em português, inglês e espanhol, no nível gratuito da API.

1. Crie uma chave em <https://aistudio.google.com/apikey>. Não ative o faturamento no projeto: assim, passar da cota causa erro, não cobrança.
2. Para testar localmente, copie `apps/worker/.dev.vars.example` para `apps/worker/.dev.vars`, preencha `GEMINI_API_KEY` e reinicie `npm run dev`.
3. Em produção, na pasta `apps/worker`:

```powershell
npx wrangler secret put GEMINI_API_KEY --env=""
```

`<endereço>/api/health` mostra `"speech": true` quando há chave e saldo. Isso não garante que a chave seja válida: faça uma pergunta e ouça a resposta.

**Cota.** Em 21/12/2026 a API informou 3 pedidos por minuto e **10 por dia** no nível gratuito, somando todos os visitantes. Cada trecho de até 280 caracteres é um pedido. O valor atual aparece em <https://aistudio.google.com/rate-limit> e renova à meia-noite do Pacífico. Ao acabar, o site volta para a voz do navegador. As respostas prontas ficam em cache por 60 dias e só gastam cota na primeira vez. Nos logs, `speech` com status 429 indica cota esgotada.

**Privacidade.** No nível gratuito, o Google pode usar os textos enviados para melhorar os produtos dele.

**Trocar a voz.** Mude `SPEECH_VOICE` em `wrangler.jsonc`. As vozes estão na [documentação do Gemini](https://aistudio.google.com/docs/speech-generation).

### Alternativa: Chirp 3 HD

O Google Cloud Text-to-Speech tem cota maior, mas exige uma conta de faturamento com cartão. Ative a Cloud Text-to-Speech API, crie uma chave restrita a ela, grave-a em `GOOGLE_TTS_API_KEY` e mude `SPEECH_PROVIDER` para `"google"`.

A tabela conferida em 21/12/2026 dá 1 milhão de caracteres por mês e cobra US$ 30 por milhão adicional. O Worker para em 900 mil por mês e 60 mil por dia (`SPEECH_MONTHLY_CHARS` e `SPEECH_DAILY_CHARS`), contando só o uso deste site.

## 11. Mensagens pelo assistente (opcional)

O assistente pergunta a mensagem, o nome e o e-mail, mostra uma prévia e só envia depois da confirmação. O Worker repassa os três campos a um formulário seu. Sem esta etapa, o assistente indica o e-mail e o LinkedIn.

### Google Forms

1. Crie um formulário em <https://forms.google.com> com três perguntas, nesta ordem: **Nome** (resposta curta), **E-mail** (resposta curta) e **Mensagem** (parágrafo). Em Configurações, não exija login nem ative a coleta automática de e-mails, e publique o formulário para qualquer pessoa com o link.
2. Em **Respostas**, no menu de três pontos, ative as notificações por e-mail.
3. No menu do formulário, escolha a opção de **link preenchido automaticamente**, preencha os três campos e copie o link. Ele tem este formato: `https://docs.google.com/forms/d/e/ID/viewform?usp=pp_url&entry.111=…&entry.222=…&entry.333=…`.
4. `CONTACT_FORM_URL` é o endereço com `formResponse` no lugar de `viewform` e sem nada depois. `CONTACT_FORM_FIELDS` são os três códigos, na ordem nome, e-mail e mensagem: `entry.111,entry.222,entry.333`.

Outro serviço que aceite `POST` de formulário também serve, com os nomes dos campos dele.

### Configurar

Para testar localmente, preencha as duas variáveis em `apps/worker/.dev.vars` e reinicie `npm run dev`. O modo simulado nunca envia ao formulário. Em produção, na pasta `apps/worker`:

```powershell
npx wrangler secret put CONTACT_FORM_URL --env=""
```

```powershell
npx wrangler secret put CONTACT_FORM_FIELDS --env=""
```

`<endereço>/api/health` mostra `"contact": true` quando há um formulário configurado. Isso não prova a entrega: envie uma mensagem de teste e confira se ela chegou.
