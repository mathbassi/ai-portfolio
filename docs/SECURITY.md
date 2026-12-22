# Segurança e privacidade

## Agente

- Só a base pública entra no contexto. Documentos privados são removidos no build.
- Tentativas óbvias de injeção recebem uma resposta fixa, sem chamar o modelo. É uma heurística; as proteções abaixo não dependem dela.
- O histórico vem do navegador e pode ser forjado. Uma resposta anterior só vai para o modelo se tiver a assinatura do servidor (HMAC da pergunta e da resposta, em `security/signature.ts`) ou se for a resposta pronta daquela pergunta. A chave é criada e guardada no Durable Object.
- A resposta é filtrada durante o streaming: HTML, JSON de ferramenta, links e domínios não cadastrados e trechos do system prompt não chegam ao navegador.
- Cada frase só aparece depois de conferida (`agent/answer-guard.ts`). A resposta é trocada pela pronta se repete o que o visitante escreveu ou se afirma sobre o Matheus algo fora da base: acusações, empresas, cargos, tempo de experiência, certificações, tecnologias ou valores. Negar continua permitido. O motivo vai para a telemetria em `app.answer.blocked`, sem o texto.
- Exageros não derrubam a resposta: só a frase é cortada (`agent/unsupported.ts`). Vale para liderar pessoas ou gerenciar projetos, trabalhar com grupos não citados, outras empresas, graus ("sólida", "especialista") e resultados que a base não declara. Cadastrar a informação na base basta para ela ser permitida. A quantidade cortada vai para `app.answer.dropped_sentences`.
- O navegador renderiza um Markdown restrito, sem links, imagens ou HTML.
- Ferramentas passam por allowlist e schema no servidor e no navegador, com no máximo duas por mensagem. O resultado de uma ferramenta nunca gera outra chamada.
- Destinos externos vêm da base de conhecimento, nunca do modelo.

## Limites de uso

| Camada | Alcance |
|---|---|
| 30 requisições por minuto por IP, em cada endpoint | Global e exato, na memória do Durable Object. Em IPv6 vale a rede /64. Antes dele, o Rate Limiting da Cloudflare barra parte do excesso |
| 20 por minuto por sessão | Complementar: o identificador vem do navegador e pode ser trocado |
| 9.000 Neurons por dia e chamadas simultâneas | Global, em um Durable Object |
| 60 mil caracteres falados por dia e 900 mil por mês | Global, no mesmo Durable Object |
| 30 mensagens ao Matheus por dia | Global, no mesmo Durable Object |

O orçamento é reservado antes da chamada e ajustado depois. Ao acabar, o site responde em modo limitado. Se um limitador falhar, o modelo e a voz do servidor não são chamados.

`POST /api/speech` aceita qualquer texto de até 400 caracteres, porque as respostas prontas são montadas no navegador. Quem abusar dele gasta a cota de voz, e o site volta para a voz do navegador.

## Navegador e transporte

- Content Security Policy sem scripts inline, em `apps/web/public/_headers`.
- `POST` só da própria origem, com corpo limitado durante a leitura.
- Nenhum segredo no frontend ou no repositório. A chave do Google fica só no Worker.

## Privacidade

- Conversas não são armazenadas. A conversa fica na memória da aba.
- A exceção é a mensagem que o visitante pede para levar ao Matheus. Nome, e-mail e mensagem só saem do navegador depois da prévia e da confirmação, e ficam no serviço de formulário configurado. Não vão para o modelo, a voz do servidor nem os logs.
- O navegador guarda idioma, aviso de microfone visto e um identificador aleatório de sessão, apagado ao fechar a aba.
- O IP é usado apenas como hash para o limite de requisições e não vai para os logs. Os logs não têm conteúdo de mensagens.
- O site não grava áudio. O reconhecimento de fala é do navegador, e alguns enviam o áudio a um serviço próprio. O visitante é avisado antes do primeiro uso.
- Perguntas abertas são processadas pela Cloudflare Workers AI.
- Com a leitura em voz alta ligada (o padrão a cada visita) e a voz natural configurada, o texto das respostas vai para a API do Gemini, que no nível gratuito pode usá-lo para melhorar os produtos do Google. As perguntas não são enviadas, mas uma resposta pode repetir algo que o visitante escreveu. O áudio das respostas prontas fica em cache por 60 dias; o das respostas da IA não é guardado.

## Limitações conhecidas

- Nenhum filtro reconhece todas as formas de injeção. A conferência das frases usa listas de termos: uma ofensa ou empresa escrita de um jeito não previsto ainda pode passar, mas só na conversa de quem a pediu. Ela também pode recusar uma resposta correta; o visitante recebe então o texto pronto. `npm run eval` inclui ataques.
- Quem controla muitos IPs pode gastar o orçamento do dia. O efeito é o modo limitado, não cobrança. O próximo passo seria o Cloudflare Turnstile, que não foi implementado para não atrapalhar o uso normal.
- O consumo em Neurons é estimado. O painel da Cloudflare tem o valor oficial.
- Os endpoints `GET` são públicos e não têm limite próprio.
- Um modelo pode errar mesmo com o contexto certo. Por isso cada resposta mostra sua origem.
- O limite de 10 ms de CPU do plano gratuito só pode ser confirmado em produção.
