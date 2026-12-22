import {
  answerForTool,
  LIMITS,
  resolveIntent,
  type ChatEvent,
  type ErrorCode,
  type Localized,
  type ToolCall,
} from '@portfolio/shared';
import { PROMPT_VERSION } from '../prompts/system';
import { FallbackProvider } from '../providers/fallback';
import { ProviderError, type LLMRequest } from '../providers/types';
import { AnswerGuard, type BlockReason } from './answer-guard';
import { buildAssistantMessages, buildMessages, type ParsedChatRequest } from './context';
import { KeywordRetriever, type KnowledgeRetriever } from './knowledge';
import { addRun, callModel, newRun, type AgentDeps, type ModelRun } from './model-call';
import { ResponseValidator } from './response-validator';
import { modelTools, ToolTurn } from './tools';

/** Used when the model picked a tool that has no text of its own. */
const TOOL_ONLY: Localized = {
  'pt-BR': 'Acho que esta parte do portfólio responde melhor à sua pergunta.',
  'en-US': 'I think this part of the portfolio answers your question best.',
  'es-ES': 'Creo que esta parte del portafolio responde mejor a tu pregunta.',
};

/** "@cf/zai-org/glm-4.7-flash" is written as "glm-4.7-flash". */
const modelName = (id: string | null) => id?.split('/').at(-1) ?? 'unknown';

const toolEvent = (call: ToolCall): ChatEvent => ({
  type: 'tool_call',
  tool: call.tool,
  arguments: call.arguments,
});

/**
 * One visitor message, always with an answer. One model call, or two when the model
 * only picks a screen or everything it wrote was left out: the second has no tools, so it can only write.
 */
export async function* runChat(
  request: ParsedChatRequest,
  deps: AgentDeps,
  signal: AbortSignal,
  retriever: KnowledgeRetriever = new KeywordRetriever(),
): AsyncGenerator<ChatEvent> {
  const started = Date.now();
  const { config, provider, telemetry } = deps;
  const { section, projectId } = request.context ?? {};
  const intent = resolveIntent(request.message, request.locale, {
    ...(section ? { section } : {}),
    ...(projectId ? { projectId } : {}),
  });
  const run = newRun();
  const tools = new ToolTurn();
  let source: 'curated' | 'ai' | 'mock' | 'fallback' = 'curated';
  let reason: ErrorCode | undefined;
  let finished = false;
  let signature: string | undefined;
  let blocked: BlockReason | undefined;
  let dropped = 0;

  try {
    yield { type: 'state', value: 'thinking' };
    if (intent.direct) yield { type: 'source', value: 'curated' };
    if (intent.tool) {
      const call = tools.accept(intent.tool.tool, intent.tool.arguments);
      if (call) {
        yield { type: 'state', value: 'executing_tool' };
        yield toolEvent(call);
      }
    }

    if (intent.direct) {
      yield { type: 'state', value: 'speaking' };
      yield { type: 'text_delta', content: intent.answer };
    } else {
      if (intent.tool) yield { type: 'state', value: 'thinking' };
      const aboutAssistant = intent.intent === 'assistant';
      // Every tool shows something about Matheus, so none fits a question about the
      // assistant or about another person.
      const noTools = Boolean(intent.tool) || aboutAssistant || intent.intent === 'person';
      const llmRequest: LLMRequest = {
        messages: aboutAssistant
          ? await buildAssistantMessages(
              request,
              intent.locale,
              modelName(provider.model),
              deps.signer,
            )
          : await buildMessages(request, intent.locale, retriever, deps.signer),
        // With a deterministic action already chosen, the model only writes the text.
        ...(noTools ? {} : { tools: modelTools() }),
        maxTokens: LIMITS.answerTokens,
        temperature: config.temperature,
        question: request.message,
        curated: intent.answer,
      };
      let sent = '';
      let complete = false;
      try {
        const written = [
          request.message,
          ...request.history.filter((m) => m.role === 'user').map((m) => m.content),
        ];
        let validator = new ResponseValidator(intent.locale);
        let guard = new AnswerGuard(written, intent.locale);
        let writing = false;
        const emit = function* (
          output: ReturnType<ResponseValidator['push']>,
          last = false,
        ): Generator<ChatEvent> {
          if (output.leaked) throw new ProviderError('internal', 'prompt_leak');
          const before = guard.dropped;
          const safe = guard.push(output.text) + (last ? guard.end() : '');
          dropped += guard.dropped - before;
          const text = sent ? safe : safe.trimStart();
          if (text) {
            if (!sent) {
              source = provider.source;
              yield { type: 'source', value: source };
              yield { type: 'state', value: 'speaking' };
            }
            sent += text;
            yield { type: 'text_delta', content: text };
          }
          if (guard.blocked) {
            blocked = guard.blocked;
            throw new ProviderError('internal', 'blocked_answer');
          }
          for (const call of output.calls) yield* choose(call.name, call.arguments);
        };
        const choose = function* (name: unknown, args: unknown): Generator<ChatEvent> {
          const call = noTools || writing ? undefined : tools.accept(name, args);
          if (!call) return;
          yield { type: 'state', value: 'executing_tool' };
          yield toolEvent(call);
          if (sent) yield { type: 'state', value: 'speaking' };
        };

        const answerWith = async function* (
          call: LLMRequest,
          callRun: ModelRun,
        ): AsyncGenerator<ChatEvent> {
          for await (const event of callModel(deps, call, callRun, signal)) {
            if (event.type === 'text') yield* emit(validator.push(event.text));
            else if (event.type === 'tool_call') {
              yield* emit(validator.end(), true);
              yield* choose(event.name, event.arguments);
            } else if (event.type === 'reset') {
              validator = new ResponseValidator(intent.locale);
              guard = new AnswerGuard(written, intent.locale);
              if (sent) yield { type: 'text_reset' };
              sent = '';
            }
          }
          if (!signal.aborted) yield* emit(validator.end(), true);
        };

        yield* answerWith(llmRequest, run);
        const onlyTool = !noTools && tools.accepted.length > 0;
        if (!signal.aborted && !sent.trim() && (onlyTool || dropped)) {
          writing = true;
          const { tools: _, ...textOnly } = llmRequest;
          const second = newRun();
          yield { type: 'state', value: 'thinking' };
          try {
            yield* answerWith(textOnly, second);
          } finally {
            addRun(run, second);
          }
        }
        if (!signal.aborted) {
          complete = sent.trim().length > 0;
          // A lone tool call is a valid choice; an empty answer is not.
          if (!complete && !dropped && (intent.tool || !tools.accepted.length)) {
            reason = 'internal';
          }
        }
      } catch (error) {
        // Nothing is broken when an answer is refused, so the visitor sees no error notice.
        if (!blocked) reason = error instanceof ProviderError ? error.code : 'internal';
      }

      if (signal.aborted) {
        yield { type: 'cancelled' };
        return;
      }
      let answer = sent;
      if (!complete) {
        if (sent) yield { type: 'text_reset' };
        source = 'fallback';
        yield { type: 'source', value: 'fallback', ...(reason ? { reason } : {}) };
        yield { type: 'state', value: 'speaking' };
        const curated =
          intent.intent === 'unknown' && tools.accepted.length
            ? (answerForTool(tools.accepted[0]!, intent.locale) ?? TOOL_ONLY[intent.locale])
            : intent.answer;
        answer = curated;
        for await (const event of new FallbackProvider().stream({ ...llmRequest, curated })) {
          if (event.type === 'text') yield { type: 'text_delta', content: event.text };
        }
      }
      signature = await deps.signer.sign(request.message, answer);
    }

    if (config.diagnostics) {
      yield {
        type: 'metrics',
        value: {
          model: run.called ? provider.model : null,
          timeToFirstTokenMs: run.firstTokenMs,
          totalMs: Date.now() - started,
          toolCalls: tools.accepted.length,
          fallback: source === 'fallback',
          promptTokens: run.usage?.promptTokens ?? null,
          completionTokens: run.usage?.completionTokens ?? null,
          neurons: run.neurons,
          // Refers to the tokens. Neurons are always our own estimate from them.
          estimated: run.called && !run.usageReported,
        },
      };
    }
    finished = true;
    yield { type: 'complete', ...(signature ? { signature } : {}) };
  } finally {
    telemetry.record('chat', {
      'gen_ai.operation.name': 'chat',
      'gen_ai.request.model': run.called ? (provider.model ?? undefined) : undefined,
      'gen_ai.usage.input_tokens': run.usage?.promptTokens,
      'gen_ai.usage.output_tokens': run.usage?.completionTokens,
      'gen_ai.response.time_to_first_chunk':
        run.firstTokenMs === null ? undefined : run.firstTokenMs / 1000,
      'error.type': reason,
      'app.duration_ms': Date.now() - started,
      'app.prompt.version': PROMPT_VERSION,
      'app.intent': intent.intent,
      'app.locale': intent.locale,
      'app.source': source,
      'app.answer.blocked': blocked,
      'app.answer.dropped_sentences': dropped,
      'app.neurons.estimated': run.neurons,
      'app.tool_calls.accepted': tools.accepted.length,
      'app.tool_calls.rejected': tools.rejected,
      'app.cancelled': !finished,
    });
  }
}
