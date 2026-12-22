import { collect, type LLMEvent, type LLMProvider, type LLMRequest } from './types';

/** Answers with the verified text of the knowledge base. Uses no model. */
export class FallbackProvider implements LLMProvider {
  readonly source = 'fallback';
  readonly model = null;

  generate(request: LLMRequest) {
    return collect(this.stream(request));
  }

  async *stream(request: LLMRequest): AsyncGenerator<LLMEvent> {
    yield { type: 'text', text: request.curated };
  }
}
