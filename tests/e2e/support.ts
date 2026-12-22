import { expect, test as base, type Locator, type Page } from '@playwright/test';

export interface Options {
  /** Console errors a test provokes on purpose, such as an aborted request. */
  expectedErrors: RegExp[];
  /** The live orb costs a GPU context per page, so only the `orb` project turns it on. */
  liveOrb: boolean;
  /** Reading aloud starts on. Outside the voice tests it ends at once, so answers settle. */
  realSpeech: boolean;
}

/** Every test fails on an uncaught exception, a CSP violation or a console error. */
export const test = base.extend<Options & { cleanConsole: undefined }>({
  expectedErrors: [[], { option: true }],
  liveOrb: [false, { option: true }],
  realSpeech: [false, { option: true }],
  page: async ({ page, liveOrb, realSpeech }, use) => {
    if (!realSpeech) {
      await page.addInitScript(() => {
        Reflect.deleteProperty(window, 'AudioContext');
        Object.defineProperty(window, 'speechSynthesis', {
          value: {
            getVoices: () => [],
            cancel: () => {},
            speak: (u: SpeechSynthesisUtterance) =>
              setTimeout(() => u.onend?.(new Event('end') as SpeechSynthesisEvent)),
          },
        });
      });
    }
    if (!liveOrb) {
      await page.addInitScript(() => {
        const original = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string) {
          return type.startsWith('webgl') ? null : original.call(this, type as '2d');
        } as typeof original;
      });
    }
    await use(page);
  },
  cleanConsole: [
    async ({ page, expectedErrors }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(`exception: ${error.message}`));
      page.on('console', (message) => {
        if (message.type() === 'error' || /content security policy/i.test(message.text())) {
          errors.push(`${message.text()} (${message.location().url})`);
        }
      });
      await use(undefined);
      expect(errors.filter((e) => !expectedErrors.some((re) => re.test(e)))).toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

/** Not a curated question, so it reaches the provider. */
export const OPEN = 'Explique como o Matheus implementa agentes de IA para automação de testes';
export const FAILED_REQUEST = /Failed to load resource/;

/** Every page in Portuguese. The project stands for all of them: same template. */
export const PAGES = [
  '/',
  '/about',
  '/experience',
  '/projects',
  '/projects/ai-portfolio',
  '/skills',
  '/certifications',
  '/contact',
];

export const composer = (page: Page) => page.locator('#composer');
export const status = (page: Page) => page.locator('[data-phase]');
/** The whole list item of the latest answer: text, actions, notice and source. */
export const answer = (page: Page) => page.locator('li:has(> .answer)').last();
export const heading = (page: Page) => page.getByRole('main').getByRole('heading', { level: 1 });

export async function ask(page: Page, text: string): Promise<Locator> {
  await composer(page).fill(text);
  await composer(page).press('Enter');
  return answer(page);
}

export const isSettled = (page: Page, phase: 'idle' | 'offline' = 'idle') =>
  expect(status(page)).toHaveAttribute('data-phase', phase);

/** Answers POST /api/chat with these events instead of the server's. */
export async function serveChat(page: Page, events: object[]): Promise<void> {
  await page.route('**/api/chat', (route) =>
    route.fulfill({
      contentType: 'text/event-stream; charset=utf-8',
      body: events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''),
    }),
  );
}
export const text = (content: string) => ({ type: 'text_delta', content });
export const COMPLETE = { type: 'complete' };
export const FROM_AI = { type: 'source', value: 'ai' };

/** Entrance animations are over, so colours and positions are final. */
export const animationsDone = (page: Page) =>
  page.evaluate(async () => {
    const finite = document
      .getAnimations()
      .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity);
    await Promise.allSettled(finite.map((a) => a.finished));
  });
