import type { Page } from '@playwright/test';
import {
  answer,
  ask,
  composer,
  expect,
  FAILED_REQUEST,
  isSettled,
  OPEN,
  status,
  test,
} from './support';

interface Voice {
  starts: number;
  captures: number;
  open: MediaStreamTrack[];
  spoken: string[];
  /** The answer is paused. */
  paused: boolean;
  /** The loudest sound the recogniser got during this time. */
  hears: (ms: number) => Promise<number>;
  /** Turns a sound in the microphone on or off. */
  sound: (on: boolean) => void;
  say: (text: string, final: boolean) => void;
  fail: (error: string) => void;
  endSpeech: () => void;
}
declare global {
  interface Window {
    voice: Voice;
  }
}

/** Recognition and synthesis under the control of the test. */
const stub = (page: Page) =>
  page.addInitScript(() => {
    let current: FakeRecognition | undefined;
    let track: MediaStreamTrack | undefined;
    let speaking: SpeechSynthesisUtterance[] = [];
    class FakeRecognition extends EventTarget {
      onresult?: (e: unknown) => void;
      onerror?: (e: unknown) => void;
      onend?: () => void;
      start(given?: MediaStreamTrack) {
        track = given;
        window.voice.starts += 1;
        // eslint-disable-next-line @typescript-eslint/no-this-alias
        current = this;
      }
      stop() {
        this.onend?.();
      }
      abort() {
        this.onend?.();
      }
    }
    window.voice = {
      starts: 0,
      captures: 0,
      open: [],
      spoken: [],
      paused: false,
      sound: () => undefined,
      async hears(ms) {
        if (!track) return 0;
        const context = new AudioContext();
        const analyser = context.createAnalyser();
        context.createMediaStreamSource(new MediaStream([track])).connect(analyser);
        const wave = new Float32Array(analyser.fftSize);
        let peak = 0;
        for (const end = performance.now() + ms; performance.now() < end;) {
          await new Promise((resolve) => setTimeout(resolve, 20));
          analyser.getFloatTimeDomainData(wave);
          peak = Math.max(peak, ...wave);
        }
        await context.close();
        return peak;
      },
      say(text, final) {
        const result = Object.assign([{ transcript: text }], { isFinal: final });
        current?.onresult?.({ resultIndex: 0, results: [result] });
        if (final) current?.onend?.();
      },
      fail(error) {
        current?.onerror?.({ error });
        current?.onend?.();
      },
      endSpeech() {
        const done = speaking;
        speaking = [];
        for (const u of done) u.onend?.(new Event('end') as SpeechSynthesisEvent);
      },
    };
    Object.assign(window, { SpeechRecognition: FakeRecognition });
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        getVoices: () => [],
        speak: (u: SpeechSynthesisUtterance) => {
          window.voice.spoken.push(u.text);
          speaking.push(u);
          u.onstart?.(new Event('start') as SpeechSynthesisEvent);
        },
        cancel: () => (speaking = []),
        pause: () => (window.voice.paused = true),
        resume: () => (window.voice.paused = false),
      },
    });
    navigator.mediaDevices.getUserMedia = async () => {
      window.voice.captures += 1;
      const context = new AudioContext();
      const output = context.createMediaStreamDestination();
      const { stream } = output;
      const tone = context.createOscillator();
      const volume = context.createGain();
      volume.gain.value = 0;
      tone.connect(volume).connect(output);
      tone.start();
      window.voice.sound = (on) => (volume.gain.value = on ? 0.2 : 0);
      window.voice.open.push(...stream.getTracks());
      return stream;
    };
  });

const voice = <T>(page: Page, read: (v: Voice) => T) =>
  page.evaluate(`(${read.toString()})(window.voice)`) as Promise<T>;
const openMicrophones = (page: Page) =>
  voice(page, (v) => v.open.filter((t) => t.readyState === 'live').length);
const notice = (page: Page) => page.getByRole('group', { name: 'Antes de usar o microfone' });
const allow = (page: Page) => page.getByRole('button', { name: 'Usar microfone' });

/** Without the voice of the server the browser reads aloud, which these tests control. */
const browserVoiceOnly = (page: Page) =>
  page.route('**/api/health', (route) =>
    route.fulfill({ json: { status: 'ok', limited: false, speech: false } }),
  );

test.use({ realSpeech: true });

test.beforeEach(async ({ page }) => {
  await stub(page);
  await browserVoiceOnly(page);
});

test('explains first, listens after consent, shows the interim text and sends the final one', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Falar', exact: true }).click();
  await expect(notice(page)).toContainText(
    'Alguns navegadores enviam o áudio a um serviço próprio',
  );
  expect(await voice(page, (v) => v.starts + v.captures)).toBe(0);
  await page.getByRole('button', { name: 'Agora não' }).click();
  await expect(notice(page)).toBeHidden();
  expect(await voice(page, (v) => v.starts + v.captures)).toBe(0);

  await page.getByRole('button', { name: 'Falar', exact: true }).click();
  await allow(page).click();
  await expect(status(page)).toHaveText('Ouvindo');
  await expect.poll(() => openMicrophones(page)).toBe(1);
  await voice(page, (v) => v.say('Abra os', false));
  await expect(composer(page)).toHaveValue('Abra os');
  await voice(page, (v) => v.say('Abra os projetos', true));
  await expect(page).toHaveURL('/projects');
  await expect(page.getByRole('region', { name: 'Assistente do Matheus' })).toContainText(
    'Abra os projetos',
  );
  expect(await openMicrophones(page)).toBe(0);
  await expect.poll(() => voice(page, (v) => v.spoken.length)).toBe(1);
  await voice(page, (v) => v.endSpeech());
  await isSettled(page);

  // Asked once: the second time it listens right away.
  await page.getByRole('button', { name: 'Falar', exact: true }).click();
  await expect(status(page)).toHaveText('Ouvindo');
  await page.getByRole('button', { name: 'Parar de ouvir' }).click();
  await isSettled(page);
  await expect.poll(() => openMicrophones(page)).toBe(0);
});

for (const [error, message] of [
  ['not-allowed', 'O acesso ao microfone foi negado.'],
  ['audio-capture', 'Nenhum microfone encontrado.'],
  ['no-speech', 'Não ouvi nada.'],
] as const) {
  test(`recognition error ${error} is explained and typing still works`, async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Falar', exact: true }).click();
    await allow(page).click();
    await page.evaluate((e) => window.voice.fail(e), error);
    await expect(page.getByText(message)).toBeVisible();
    await isSettled(page);
    await expect.poll(() => openMicrophones(page)).toBe(0);
    await ask(page, 'Abra os projetos');
    await expect(page).toHaveURL('/projects');
  });
}

test('the continuous mode ignores its own voice and listens again after the answer', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Conversa contínua por voz' }).click();
  await allow(page).click();
  await expect(status(page)).toHaveText('Ouvindo');
  const end = page.getByRole('button', { name: 'Encerrar conversa por voz' });
  await expect(end).toBeFocused();
  await expect(composer(page)).toHaveCount(0);
  await expect(page.getByRole('list', { name: 'Sugestões de perguntas' })).toHaveCount(0);
  await voice(page, (v) => v.say('Quem é o Matheus?', true));

  await expect(answer(page).locator('[data-source]')).toBeVisible();
  await expect.poll(() => voice(page, (v) => v.spoken.length)).toBeGreaterThan(0);
  await expect(status(page)).toHaveText('Respondendo');
  // It keeps an ear open, but the echo of the answer does not count as the visitor.
  await expect.poll(() => voice(page, (v) => v.starts)).toBe(2);
  await voice(page, (v) => v.say(v.spoken[0]!, true));
  await expect.poll(() => voice(page, (v) => v.starts)).toBe(3);
  await expect(status(page)).toHaveText('Respondendo');

  // Long answers are spoken in blocks; its turn ends only after the last one.
  await expect
    .poll(async () => {
      await voice(page, (v) => v.endSpeech());
      return status(page).textContent();
    })
    .toBe('Ouvindo');

  await expect(composer(page)).toHaveCount(0);
  await end.click();
  await isSettled(page);
  await expect(composer(page)).toBeFocused();
  await expect(end).toHaveCount(0);
  await expect.poll(() => openMicrophones(page)).toBe(0);
});

test('saying "teste" gets a joke, read aloud', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Falar', exact: true }).click();
  await allow(page).click();
  await expect(status(page)).toHaveText('Ouvindo');
  await voice(page, (v) => v.say('Alô, som, teste, 1, 2, 3', true));
  await expect(answer(page)).toContainText('1 passou, 0 falharam');
  await expect.poll(() => voice(page, (v) => v.spoken.join(' '))).toContain('sem criatividade');
});

test('talking over the answer stops it and answers the new request', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Conversa contínua por voz' }).click();
  await allow(page).click();
  await voice(page, (v) => v.say('Quem é o Matheus?', true));
  await expect(status(page)).toHaveText('Respondendo');
  await expect.poll(() => voice(page, (v) => v.starts)).toBe(2);

  await voice(page, (v) => v.say('Agora quero abrir outra', false));
  await expect(status(page)).toHaveText('Ouvindo');
  const before = await voice(page, (v) => v.spoken.length);
  await voice(page, (v) => v.endSpeech());
  expect(await voice(page, (v) => v.spoken.length)).toBe(before);
  // The pause between two sentences does not cut the request in half.
  await voice(page, (v) => v.say('Agora abra', true));
  await expect.poll(() => voice(page, (v) => v.starts)).toBe(3);
  await voice(page, (v) => v.say('os projetos', true));
  await expect(page).toHaveURL('/projects');
  await expect(status(page)).toHaveText('Respondendo');

  // A command alone only silences it.
  await expect(page.locator('.transcript')).toContainText('Agora abra os projetos');
  await expect.poll(() => voice(page, (v) => v.starts)).toBe(5);
  const questions = page.locator('.transcript li:not(:has(.answer))');
  const asked = await questions.count();
  await voice(page, (v) => v.say('Espera', true));
  await expect(status(page)).toHaveText('Ouvindo');
  expect(await questions.count()).toBe(asked);

  await page.getByRole('button', { name: 'Encerrar conversa por voz' }).click();
  await isSettled(page);
  await expect.poll(() => openMicrophones(page)).toBe(0);
});

test('a voice silences the answer before there are words, and a noise does not end it', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Conversa contínua por voz' }).click();
  await allow(page).click();
  await voice(page, (v) => v.say('Quem é o Matheus?', true));
  await expect(status(page)).toHaveText('Respondendo');
  await expect.poll(() => voice(page, (v) => v.starts)).toBe(2);

  // The first second only measures how much of the answer the microphone picks up.
  await page.waitForTimeout(1500);
  expect(await voice(page, (v) => v.hears(300))).toBeLessThan(0.01);
  await voice(page, (v) => v.sound(true));
  await expect.poll(() => voice(page, (v) => v.paused)).toBe(true);
  await expect(status(page)).toHaveText('Ouvindo');
  await voice(page, (v) => v.sound(false));
  await expect(status(page)).toHaveText('Respondendo');
  expect(await voice(page, (v) => v.paused)).toBe(false);

  await voice(page, (v) => v.sound(true));
  await expect(status(page)).toHaveText('Ouvindo');
  expect(await voice(page, (v) => v.hears(300))).toBeGreaterThan(0.1);
  await voice(page, (v) => v.say('Contato', true));
  await expect(page).toHaveURL('/contact');
  expect(await voice(page, (v) => v.paused)).toBe(false);
});

test('leaving the call discards a half-spoken question', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Conversa contínua por voz' }).click();
  await allow(page).click();
  await voice(page, (v) => v.say('Abra os', false));
  await page.keyboard.press('Escape');
  await expect(composer(page)).toBeFocused();
  await expect(composer(page)).toHaveValue('');
  await isSettled(page);
  await expect(answer(page)).toHaveCount(0);
  await expect.poll(() => openMicrophones(page)).toBe(0);
});

test('reading aloud is on at every visit, skips Markdown and stops on request', async ({
  page,
}) => {
  const on = page.getByRole('button', { name: 'Ativar leitura em voz alta' });
  const off = page.getByRole('button', { name: 'Desativar leitura em voz alta' });
  await page.goto('/');
  await ask(page, OPEN);
  await expect.poll(() => voice(page, (v) => v.spoken.length)).toBeGreaterThan(0);
  expect(await voice(page, (v) => v.spoken.join(' '))).not.toMatch(/\*\*|`|\]\(/);
  await expect(status(page)).toHaveText('Respondendo');
  await off.click();
  await isSettled(page);

  const before = await voice(page, (v) => v.spoken.length);
  await ask(page, 'Quem é o Matheus?');
  await expect(answer(page).locator('[data-source]')).toBeVisible();
  await isSettled(page);
  expect(await voice(page, (v) => v.spoken.length)).toBe(before);

  await expect(on).toBeVisible();
  await page.reload();
  await expect(off).toHaveAttribute('aria-pressed', 'true');
});

test('without speech APIs the text path is complete and says so', async ({ page }) => {
  await page.addInitScript(() => {
    for (const name of ['SpeechRecognition', 'webkitSpeechRecognition']) {
      Object.defineProperty(window, name, { value: undefined });
    }
  });
  await page.goto('/');
  await expect(page.getByText('Este navegador não oferece reconhecimento de fala.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Falar', exact: true })).toHaveCount(0);
  await ask(page, 'Abra os projetos');
  await expect(page).toHaveURL('/projects');
});

test.describe('voice of the server', () => {
  interface Block {
    text: string;
    locale: string;
    reusable: boolean;
  }
  const collect = (page: Page) => {
    const blocks: Block[] = [];
    page.on('request', (request) => {
      if (request.url().endsWith('/api/speech')) blocks.push(request.postDataJSON() as Block);
    });
    return blocks;
  };

  test.beforeEach(({ page }) => page.unroute('**/api/health'));

  for (const [path, off, question, locale] of [
    ['/', 'Desativar leitura em voz alta', 'Quem é o Matheus?', 'pt-BR'],
    ['/en', 'Turn off reading aloud', 'Who is Matheus?', 'en-US'],
    ['/es', 'Desactivar lectura en voz alta', '¿Quién es Matheus?', 'es-ES'],
  ] as const) {
    test(`speaks ${locale} and stops on request`, async ({ page }) => {
      const blocks = collect(page);
      const healthy = page.waitForResponse('**/api/health');
      await page.goto(path);
      await healthy;
      const audio = page.waitForResponse('**/api/speech');
      await ask(page, question);
      expect((await audio).headers()['content-type']).toBe('audio/wav');
      await expect(status(page)).toHaveAttribute('data-phase', 'speaking');
      expect(blocks[0]).toMatchObject({ locale, reusable: true });
      expect(blocks[0]!.text).not.toMatch(/\*\*|`|\]\(/);
      expect(await voice(page, (v) => v.spoken.length)).toBe(0);
      await page.getByRole('button', { name: off }).click();
      await isSettled(page);
    });
  }

  test('listens again after the last block', async ({ page }) => {
    const healthy = page.waitForResponse('**/api/health');
    await page.goto('/');
    await healthy;
    await page.getByRole('button', { name: 'Conversa contínua por voz' }).click();
    await allow(page).click();
    await voice(page, (v) => v.say('Abra os projetos', true));
    await expect(status(page)).toHaveAttribute('data-phase', 'speaking');
    await expect(status(page)).toHaveText('Ouvindo', { timeout: 15_000 });
    expect(await voice(page, (v) => v.spoken.length)).toBe(0);
  });

  test('shows that it is preparing the voice until the sound starts', async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/api/speech', async (route) => {
      await held;
      await route.continue();
    });
    const healthy = page.waitForResponse('**/api/health');
    await page.goto('/');
    await healthy;
    await ask(page, 'Quem é o Matheus?');
    await expect(status(page)).toHaveText('Preparando a voz');
    await expect(page.getByRole('button', { name: 'Interromper resposta' })).toBeVisible();
    release();
    await expect(status(page)).toHaveText('Respondendo');
    await page.getByRole('button', { name: 'Interromper resposta' }).click();
    await isSettled(page);
  });

  test.describe('failing', () => {
    test.use({ expectedErrors: [FAILED_REQUEST] });
    test('leaves the answer to the voice of the browser', async ({ page }) => {
      let requests = 0;
      await page.route('**/api/speech', (route) => {
        requests += 1;
        return route.fulfill({ status: 503, json: { error: { code: 'provider_unavailable' } } });
      });
      const healthy = page.waitForResponse('**/api/health');
      await page.goto('/');
      await healthy;
      await ask(page, 'Quem é o Matheus?');
      await expect.poll(() => voice(page, (v) => v.spoken.length)).toBeGreaterThan(0);
      await ask(page, 'Abra os projetos');
      await expect.poll(() => voice(page, (v) => v.spoken.length)).toBeGreaterThan(1);
      expect(requests).toBe(1);
    });
  });
});
