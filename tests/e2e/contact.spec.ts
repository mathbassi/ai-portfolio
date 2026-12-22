import type { Page } from '@playwright/test';
import { answer, ask, expect, FAILED_REQUEST, isSettled, test } from './support';

const say = async (page: Page, text: string, reply: RegExp) => {
  await ask(page, text);
  await expect(answer(page)).toContainText(reply);
  await isSettled(page);
};
const compose = async (page: Page) => {
  await say(page, 'Quero enviar uma mensagem.', /O que você quer dizer/);
  await say(page, 'Abra os projetos comigo?', /Qual é o seu nome/);
  await say(page, 'Ana', /seu e-mail/);
  await say(page, 'ana', /parece incompleto/);
  await say(page, 'ana@example.com', /Posso enviar/);
};

test('the assistant delivers a message only after the visitor confirms', async ({ page }) => {
  const sent: unknown[] = [];
  const chats: string[] = [];
  page.on('request', (r) => {
    if (r.url().endsWith('/api/contact')) sent.push(r.postDataJSON());
    if (r.url().endsWith('/api/chat')) chats.push(r.postData() ?? '');
  });
  await page.goto('/');
  await compose(page);
  await expect(page).toHaveURL('/contact');
  // The screen follows the conversation.
  await expect(page.getByLabel('Nome')).toHaveValue('Ana');
  await expect(page.locator('#contact-email')).toHaveValue('ana@example.com');
  await expect(answer(page).getByRole('definition')).toHaveText([
    'Ana',
    'ana@example.com',
    'Abra os projetos comigo?',
  ]);
  expect(sent).toHaveLength(0);

  await answer(page).getByRole('button', { name: 'Enviar' }).click();
  await expect(answer(page)).toContainText('foi enviada ao Matheus');
  expect(sent).toEqual([
    { name: 'Ana', email: 'ana@example.com', message: 'Abra os projetos comigo?' },
  ]);

  // Personal data stays out of what the model receives next.
  await isSettled(page);
  await ask(page, 'Conte uma curiosidade');
  await expect(answer(page).locator('[data-source="mock"]')).toBeVisible();
  expect(chats).toHaveLength(1);
  expect(chats[0]).not.toContain('ana@example.com');
});

test('cancelling sends nothing', async ({ page }) => {
  let requests = 0;
  page.on('request', (r) => (requests += Number(r.url().endsWith('/api/contact'))));
  await page.goto('/contact');
  await compose(page);
  await answer(page).getByRole('button', { name: 'Cancelar' }).click();
  await expect(answer(page)).toContainText('não enviei nada');
  expect(requests).toBe(0);
});

test.describe('when the delivery fails', () => {
  test.use({ expectedErrors: [FAILED_REQUEST] });
  test('it says so, offers the other channels and can try again', async ({ page }) => {
    await page.route('**/api/contact', (route) =>
      route.fulfill({ status: 503, json: { error: { code: 'provider_unavailable' } } }),
    );
    await page.goto('/contact');
    await compose(page);
    await answer(page).getByRole('button', { name: 'Enviar' }).click();
    await expect(answer(page)).toContainText('Não consegui confirmar o envio');
    await expect(answer(page).getByRole('link', { name: 'Escrever e-mail' })).toHaveAttribute(
      'href',
      /^mailto:math\.bassi@hotmail\.com\?/,
    );
    await expect(answer(page).getByRole('link', { name: 'Abrir LinkedIn' })).toBeVisible();
    await isSettled(page);
    await page.unroute('**/api/contact');
    await answer(page).getByRole('button', { name: 'Enviar' }).click();
    await expect(answer(page)).toContainText('foi enviada ao Matheus');
  });
});

test('the visitor can fill in the screen instead of answering the assistant', async ({ page }) => {
  await page.goto('/');
  await say(page, 'Quero enviar uma mensagem.', /preencha os campos na tela/);
  await expect(page).toHaveURL('/contact');
  const submit = page.getByRole('button', { name: 'Enviar mensagem' });
  await expect(page.locator('#contact-message')).toHaveCSS('resize', 'none');
  await page.locator('#contact-name').fill('Ana');
  await page.locator('#contact-email').fill('ana');
  await submit.click();
  await expect(page.locator('#contact-email')).toBeFocused();
  await expect(page.locator('#contact-email')).toHaveAccessibleDescription('Confira o e-mail.');
  await expect(page.locator('#contact-message')).toHaveAccessibleDescription(
    'Preencha este campo.',
  );
  await page.locator('#contact-email').fill('ana@example.com');
  await page.locator('#contact-message').fill('Olá');
  const request = page.waitForRequest('**/api/contact');
  await submit.click();
  expect((await request).postDataJSON()).toEqual({
    name: 'Ana',
    email: 'ana@example.com',
    message: 'Olá',
  });
  await expect(page.getByText('Mensagem enviada.')).toBeVisible();
  await expect(page.locator('#contact-message')).toHaveValue('');
  // The assistant no longer waits for the message.
  await say(page, 'Abra os projetos', /projetos do Matheus/);
  await expect(page).toHaveURL('/projects');
});

test.describe('small screen', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('asking for contact offers the fields, one tap away', async ({ page }) => {
    await page.goto('/');
    await say(page, 'Quero entrar em contato', /campos da tela/);
    await expect(page).toHaveURL('/contact');
    await answer(page).getByRole('button', { name: 'Preencher na tela' }).click();
    await expect(page.locator('#contact-name')).toBeFocused();
    await expect(page.locator('#contact-name')).toBeInViewport();
    await expect(answer(page)).toBeHidden();
  });
});

test('without a form configured, the direct channels are offered at once', async ({ page }) => {
  await page.route('**/api/health', (route) =>
    route.fulfill({ json: { limited: false, speech: false, contact: false } }),
  );
  const healthy = page.waitForResponse('**/api/health');
  await page.goto('/contact');
  await healthy;
  await ask(page, 'Quero enviar uma mensagem.');
  await expect(answer(page)).toContainText('Agora não consigo levar mensagens');
  await expect(page.locator('#contact-form')).toHaveCount(0);
  await expect(answer(page).getByRole('link', { name: 'Escrever e-mail' })).toBeVisible();
});

test('the contact page shows LinkedIn and the email', async ({ page }) => {
  await page.goto('/contact');
  const main = page.getByRole('main');
  await expect(main.getByRole('link', { name: /LinkedIn/ })).toBeVisible();
  await expect(main.getByRole('link', { name: /math\.bassi@hotmail\.com/ })).toHaveAttribute(
    'href',
    'mailto:math.bassi@hotmail.com',
  );
});
