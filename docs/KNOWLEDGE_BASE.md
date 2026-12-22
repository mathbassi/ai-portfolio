# Base de conhecimento

A pasta `knowledge/` é a única fonte de conteúdo. As páginas, as respostas do assistente, as ferramentas e os metadados de SEO leem dela.

Depois de editar:

```powershell
npm run knowledge
```

O comando valida tudo e aponta arquivo e campo com erro: formato inválido, id repetido, referência a projeto ou competência que não existe, seção faltando em algum idioma. Ele também roda antes de `dev`, `build` e `test`.

## Regras gerais

- Todo texto visível existe em `pt-BR`, `en-US` e `es-ES`, com os mesmos fatos.
- Ids usam minúsculas e hífens (`mcp-integration`). Eles viram parte da URL.
- Datas usam `AAAA-MM` ou `AAAA`.
- Links precisam começar com `https://`.

## Arquivos

| Arquivo | Conteúdo |
|---|---|
| `profile.json` | Nome, posicionamento, resumo, especialidades |
| `about.md` | Texto da página Sobre e etapas da trajetória (`stages`) |
| `experience/*.md` | Uma experiência por arquivo |
| `projects/*.md` | Um projeto por arquivo |
| `skills.json` | Competências por domínio, com sinônimos |
| `certifications.json`, `education.json`, `languages.json` | Listas; vazia oculta a seção |
| `contact.json` | Canais públicos; `null` oculta o canal |
| `faq.json` | Respostas prontas e palavras-chave |

## Cadastrar um projeto

Crie `knowledge/projects/meu-projeto.md`:

```markdown
---
id: meu-projeto
order: 11
title: { pt-BR: "Meu projeto", en-US: "My project", es-ES: "Mi proyecto" }
summary: { pt-BR: "…", en-US: "…", es-ES: "…" }
categories: [automation, developer-tools]
kind: professional
tags: ["palavra", "keyword"]
skills: [test-automation]
technologies: [python, playwright]
related: [mcp-integration]
repository: https://github.com/…
visibility: public
flow:
  - { pt-BR: "Entrada", en-US: "Input", es-ES: "Entrada" }
  - { pt-BR: "Saída", en-US: "Output", es-ES: "Salida" }
---

# pt-BR

## problem

Texto.

## solution

Texto.

# en-US
…
# es-ES
…
```

- `skills`: competências que o projeto demonstra. `technologies`: ferramentas realmente usadas nele. As duas contam como evidência da competência.
- Seções aceitas: `problem`, `solution`, `role`, `challenges`, `results`. Use as mesmas nos três idiomas.
- Categorias: `artificial-intelligence`, `ai-agents`, `automation`, `cloud`, `developer-tools`, `personal`, `games`.
- `kind`: `personal` para projeto pessoal, `area` para área de experiência descrita de forma geral. `professional` só com `visibility: private`: trabalho de empresa não é publicado.
- `status`, `repository`, `demo`, `flow` e as seções são opcionais.

## Cadastrar uma experiência

Copie `knowledge/experience/ntt-data.md`, troque o `id` e ajuste. `start`, `end` e `results` são opcionais. Use `current: true` só na atual.

## Cadastrar uma certificação

```json
[
  {
    "id": "nome-da-certificacao",
    "name": "Nome oficial",
    "issuer": "Instituição",
    "date": "2025-03",
    "credentialId": "ABC-123",
    "url": "https://…",
    "visibility": "public"
  }
]
```

A seção, o item de menu e a ferramenta do assistente aparecem sozinhos no próximo build.

## Adicionar uma tecnologia

Em `skills.json`, dentro do domínio:

```json
{
  "id": "kubernetes",
  "name": { "pt-BR": "Kubernetes", "en-US": "Kubernetes", "es-ES": "Kubernetes" },
  "aliases": ["k8s"],
  "kind": "technology"
}
```

`aliases` são os termos que a busca reconhece.

## Currículo

Coloque o PDF em `apps/web/public/` e aponte em `contact.json`: `"resume": "/matheus-bassi.pdf"`. Remova antes telefone, endereço e documentos.

## Visibilidade

`visibility: private` tira o documento do site, da API e do contexto da IA. O arquivo continua no repositório: se o repositório for público, não guarde nele nada confidencial. A pasta `private/` está no `.gitignore`.
