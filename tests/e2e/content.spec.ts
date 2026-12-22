import { expect, FAILED_REQUEST, heading, PAGES, composer, status, test } from './support';

test('the home page shows who he is and the assistant', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/Matheus Bassi/);
  await expect(heading(page)).toHaveText('Matheus Bassi');
  await expect(page.getByRole('main')).toContainText('AI Technical Lead');

  const assistant = page.getByRole('complementary', { name: 'Assistente do Matheus' });
  await expect(assistant).toContainText('Olá, sou o assistente pessoal do Matheus.');
  await expect(status(page)).toHaveText('Disponível');
  await expect(composer(page)).toBeEditable();
  await expect(
    assistant.getByRole('list', { name: 'Sugestões de perguntas' }).getByRole('button'),
  ).toHaveCount(5);
  await expect(page.locator('.anchor svg')).toBeVisible();
});

for (const path of PAGES) {
  test(`${path} opens directly with its own title`, async ({ page }) => {
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    expect(response?.headers()['content-security-policy']).toContain("default-src 'none'");
    await expect(heading(page)).toBeVisible();
    await expect(status(page)).toHaveText('Disponível');
    await page.waitForLoadState('networkidle');
  });
}

test.describe('unknown address', () => {
  test.use({ expectedErrors: [FAILED_REQUEST] });
  test('answers 404 with a way back', async ({ page }) => {
    const response = await page.goto('/projects/nao-existe');
    expect(response?.status()).toBe(404);
    await expect(heading(page)).toHaveText('Página não encontrada');
    await page.getByRole('link', { name: 'Voltar ao início' }).click();
    await expect(heading(page)).toHaveText('Matheus Bassi');
    await page.goto('/en/nowhere');
    await expect(heading(page)).toHaveText('Page not found');
  });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the prerendered pages carry the content', async ({ page }) => {
    const expected: [string, RegExp][] = [
      ['/', /AI Technical Lead/],
      ['/about', /Trajetória/],
      ['/experience', /NTT DATA/],
      ['/projects', /Mirrors Path/],
      ['/projects/ai-portfolio', /Este portfólio com assistente de IA/],
      ['/skills', /Playwright/],
      ['/contact', /LinkedIn/],
      ['/en/projects', /Projects/],
      ['/es/skills', /Competencias/],
    ];
    for (const [path, content] of expected) {
      await page.goto(path);
      await expect(page.getByRole('main')).toContainText(content);
    }
    await page.goto('/');
    await page
      .getByRole('navigation', { name: 'Navegação principal' })
      .getByRole('link', { name: 'Projetos' })
      .click();
    await page
      .getByRole('main')
      .getByRole('link', { name: /Mirrors Path/ })
      .click();
    await expect(heading(page)).toHaveText('Mirrors Path');
  });
});

test('every page has its own metadata and a true Person', async ({ request }) => {
  const seen = new Set<string>();
  for (const path of [...PAGES, '/en', '/es', '/en/projects/ai-portfolio']) {
    const html = await (await request.get(path)).text();
    const title = /<title>([^<]+)<\/title>/.exec(html)?.[1] ?? '';
    expect(title, path).toContain('Matheus Bassi');
    seen.add(`${path.slice(0, 3)} ${title}`);
    for (const tag of ['name="description"', 'property="og:title"', 'name="twitter:card"']) {
      expect(html, path).toContain(tag);
    }
    const data = JSON.parse(
      /<script type="application\/ld\+json">(.+?)<\/script>/s.exec(html)?.[1] ?? '{}',
    ) as Record<string, unknown>;
    expect(data).toMatchObject({ '@type': 'Person', name: 'Matheus Bassi' });
  }
  expect(seen.size).toBe(PAGES.length + 3);
  expect((await request.get('/robots.txt')).ok()).toBe(true);
  expect((await request.get('/favicon.svg')).ok()).toBe(true);
});
