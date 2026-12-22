import type { ChatEvent } from '@portfolio/shared';

/**
 * Pull based: the next event is only produced when the visitor can receive it.
 * `done` settles after the generator's cleanup, including after a disconnection.
 */
export function eventStream(events: AsyncGenerator<ChatEvent>, controller: AbortController) {
  const encoder = new TextEncoder();
  let finish: () => void;
  const done = new Promise<void>((resolve) => (finish = resolve));
  const body = new ReadableStream<Uint8Array>({
    async pull(stream) {
      try {
        const next = await events.next();
        if (!next.done) {
          stream.enqueue(encoder.encode(`data: ${JSON.stringify(next.value)}\n\n`));
          return;
        }
      } catch {
        const failure: ChatEvent[] = [{ type: 'error', code: 'internal' }, { type: 'complete' }];
        for (const event of failure)
          stream.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      }
      stream.close();
      finish();
    },
    async cancel() {
      controller.abort();
      await events.return(undefined).catch(() => undefined);
      finish();
    },
  });
  return { body, done };
}
