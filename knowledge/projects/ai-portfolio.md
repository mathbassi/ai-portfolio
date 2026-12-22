---
id: ai-portfolio
order: 1
title: { pt-BR: "Este portfólio com assistente de IA", en-US: "This portfolio with an AI assistant", es-ES: "Este portafolio con asistente de IA" }
summary: { pt-BR: "O site que você está vendo: um assistente de IA que responde sobre o Matheus, abre as telas e conversa por voz.", en-US: "The site you are looking at: an AI assistant that answers questions about Matheus, opens the screens and talks by voice.", es-ES: "El sitio que estás viendo: un asistente de IA que responde sobre Matheus, abre las pantallas y conversa por voz." }
categories: [artificial-intelligence, ai-agents, personal]
kind: personal
tags: ["portfólio", "portfolio", "portafolio", "assistente", "assistant", "asistente", "site"]
skills: [ai-agents, rag, llm, generative-ai, prompt-engineering, test-automation]
technologies: [typescript, playwright]
related: [mirrors-path]
visibility: public
flow:
  - { pt-BR: "Pergunta", en-US: "Question", es-ES: "Pregunta" }
  - { pt-BR: "Resposta pronta ou modelo", en-US: "Ready answer or model", es-ES: "Respuesta preparada o modelo" }
  - { pt-BR: "Verificação", en-US: "Check", es-ES: "Verificación" }
  - { pt-BR: "Resposta e ação na tela", en-US: "Answer and screen action", es-ES: "Respuesta y acción en pantalla" }
---

# pt-BR

## problem

Um modelo de linguagem pode inventar fatos sobre uma pessoa. Em um portfólio, isso não pode acontecer.

## solution

O assistente parte de uma base de conhecimento revisada. Perguntas comuns recebem respostas prontas, e as demais usam RAG: uma busca seleciona os trechos da base ligados à pergunta e os entrega a um modelo de linguagem, com ferramentas limitadas às ações do site. Um filtro verifica cada frase antes de mostrá-la.

# en-US

## problem

A language model can make up facts about a person. In a portfolio, that must not happen.

## solution

The assistant starts from a reviewed knowledge base. Common questions get ready answers, and the others use RAG: a search selects the passages of the base related to the question and hands them to a language model, whose tools are limited to the actions of the site. A filter checks each sentence before showing it.

# es-ES

## problem

Un modelo de lenguaje puede inventar datos sobre una persona. En un portafolio, eso no puede ocurrir.

## solution

El asistente parte de una base de conocimiento revisada. Las preguntas comunes reciben respuestas preparadas y las demás usan RAG: una búsqueda selecciona los fragmentos de la base relacionados con la pregunta y los entrega a un modelo de lenguaje, con herramientas limitadas a las acciones del sitio. Un filtro verifica cada frase antes de mostrarla.
