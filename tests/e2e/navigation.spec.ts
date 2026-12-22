import { answer, ask, composer, expect, heading, status, test } from './support';

const NAV = 'Navegação principal';

test('the menu opens each section and moves focus to its title', async ({ page }) => {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: NAV });
  for (const [name, url, title] of [
    ['Sobre', '/about', 'Da qualidade à inteligência artificial'],
    ['Experiência', '/experience', 'Experiência'],
    ['Projetos', '/projects', 'Projetos'],
    ['Competências', '/skills', 'Competências'],
    ['Contato', '/contact', 'Vamos conversar'],
  ] as const) {
    await nav.getByRole('link', { name }).click();
    await expect(page).toHaveURL(url);
    await expect(heading(page)).toHaveText(title);
    await expect(heading(page)).toBeFocused();
    await expect(page).toHaveTitle(new RegExp(name));
    await expect(nav.getByRole('link', { name })).toHaveAttribute('aria-current', 'page');
  }
  await page.getByRole('main').getByRole('link', { name: 'Início' }).click();
  await expect(page).toHaveURL('/');
});

test('back and forward restore filters, projects and the conversation', async ({ page }) => {
  await page.goto('/');
  await ask(page, 'Mostre os projetos de jogos.');
  await expect(page).toHaveURL('/projects?category=games');
  await page
    .getByRole('main')
    .getByRole('link', { name: /Mirrors Path/ })
    .click();
  await expect(heading(page)).toHaveText('Mirrors Path');

  await page.goBack();
  await expect(page).toHaveURL('/projects?category=games');
  await expect(page.getByRole('button', { name: 'Jogos', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.goBack();
  await expect(heading(page)).toHaveText('Matheus Bassi');
  await page.goForward();
  await page.goForward();
  await expect(heading(page)).toHaveText('Mirrors Path');
  await expect(answer(page)).toContainText('Mirrors Path');
});

test('a link with a category opens filtered and can be widened', async ({ page }) => {
  await page.goto('/projects?category=games');
  const rows = page.getByRole('main').getByRole('listitem');
  await expect(rows).toHaveCount(1);
  await expect(page.getByRole('main').getByRole('status')).toHaveText('1 resultado');
  await page.getByRole('button', { name: 'Todos' }).click();
  await expect(rows).toHaveCount(9);
  await expect(page).toHaveURL('/projects');
});

test('a link with a skill opens filtered and can be cleared', async ({ page }) => {
  await page.goto('/projects?skill=typescript');
  await expect(page.getByText('Relacionados a')).toBeVisible();
  const rows = page.getByRole('main').getByRole('listitem');
  await expect(rows.filter({ hasText: 'Este portfólio' })).toBeVisible();
  await expect(rows).toHaveCount(1);
  await page.getByRole('button', { name: 'Limpar filtro' }).click();
  await expect(rows).toHaveCount(9);
});

test('unknown filters show everything instead of failing', async ({ page }) => {
  await page.goto('/projects?category=%3Cscript%3E&skill=nada');
  await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(9);
});

test('skills show their evidence, by click, by link and by question', async ({ page }) => {
  await page.goto('/skills?skill=mcp');
  const evidence = page.getByRole('list', { name: 'Aparece em' });
  await expect(evidence.getByRole('link', { name: 'NTT DATA' })).toBeVisible();

  const other = page.getByRole('button', { name: /^Playwright/ });
  await other.click();
  await expect(other).toHaveAttribute('aria-expanded', 'true');
  await expect(evidence).toHaveCount(1);
  await evidence.getByRole('link', { name: 'Este portfólio com assistente de IA' }).click();
  await expect(page).toHaveURL('/projects/ai-portfolio');

  await ask(page, 'Mostre suas competências.');
  await expect(page).toHaveURL('/skills');
  await expect(page.getByRole('main').getByRole('heading', { level: 2 }).first()).toBeVisible();
});

test('a project links to its skills, its related projects and the list', async ({ page }) => {
  await page.goto('/projects/ai-portfolio');
  await expect(page.getByRole('heading', { name: 'Como funciona' })).toBeVisible();
  await page.locator('#related').getByRole('link').first().click();
  await expect(heading(page)).not.toHaveText('Este portfólio com assistente de IA');
  await expect(heading(page)).toBeFocused();
  await page.getByRole('link', { name: 'Todos os projetos' }).click();
  await expect(page).toHaveURL('/projects');
});

test('external links are safe and only point to known profiles', async ({ page }) => {
  await page.goto('/contact');
  const link = page.getByRole('main').getByRole('link', { name: /LinkedIn/ });
  await expect(link).toHaveAttribute('href', /^https:\/\/www\.linkedin\.com\/in\//);
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
});

test('the keyboard is enough for the whole journey', async ({ page }) => {
  await page.goto('/');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Ir para o conteúdo' })).toBeFocused();
  await expect(page.getByRole('link', { name: 'Ir para o conteúdo' })).toBeInViewport();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(composer(page)).toBeFocused();

  await page.keyboard.type('Explique como o Matheus implementa agentes [[slow]]');
  await page.keyboard.press('Enter');
  await expect(status(page)).toHaveAttribute('data-phase', 'speaking', { timeout: 10_000 });
  await page.keyboard.press('Escape');
  await expect(answer(page)).toContainText('Resposta interrompida.');

  await page.keyboard.type('Abra os projetos');
  await page.keyboard.press('Enter');
  await expect(heading(page)).toHaveText('Projetos');
  await page.keyboard.press('Shift+Tab');
  const project = page.getByRole('main').getByRole('link', { name: /Mirrors Path/ });
  await project.focus();
  const outline = await project.evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(outline).toBe('solid');
  await page.keyboard.press('Enter');
  await expect(heading(page)).toHaveText('Mirrors Path');
  await expect(heading(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('main').getByRole('link', { name: 'Início' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/');
});

test.describe('language', () => {
  test('changes in place, is remembered and keeps the filter', async ({ page }) => {
    await page.goto('/projects?category=games');
    await page.getByRole('button', { name: 'English' }).click();
    await expect(page).toHaveURL('/en/projects?category=games');
    await expect(heading(page)).toHaveText('Projects');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en-US');
    await expect(page).toHaveTitle(/^Projects/);
    await expect(status(page)).toHaveText('Available');

    await page.goto('/skills');
    await expect(page).toHaveURL('/en/skills');
    await ask(page, 'Mude o idioma para espanhol');
    await expect(page).toHaveURL('/es/skills');
    await expect(answer(page)).toContainText('Listo, el sitio ahora está en español.');
  });

  test('a question is answered in its own language', async ({ page }) => {
    await page.goto('/');
    await expect(await ask(page, 'Who is Matheus and what does he do?')).toContainText(
      /\b(is|and|the)\b/,
    );
    await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR');
  });

  test.describe('first visit', () => {
    test.use({ locale: 'es-MX' });
    test('follows the browser', async ({ page }) => {
      await page.goto('/projects');
      await expect(page).toHaveURL('/es/projects');
      await expect(heading(page)).toHaveText('Proyectos');
      await page.getByRole('button', { name: 'Português' }).click();
      await page.reload();
      await expect(page).toHaveURL('/projects');
    });
  });
});

test.describe('small screen menu', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('traps focus, closes with Escape and after any choice', async ({ page }) => {
    await page.goto('/projects?category=games');
    const open = page.getByRole('button', { name: 'Abrir menu' });
    const menu = page.getByRole('dialog', { name: NAV });
    await open.click();
    await expect(menu).toBeVisible();
    expect(await menu.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(open).toBeFocused();

    // Same page, other filter: the menu must not stay over the content.
    await open.click();
    await menu.getByRole('link', { name: 'Projetos' }).click();
    await expect(menu).toBeHidden();
    await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(9);

    await open.click();
    await menu.getByRole('link', { name: 'Contato' }).click();
    await expect(menu).toBeHidden();
    await expect(heading(page)).toHaveText('Vamos conversar');
    await expect(heading(page)).toBeFocused();
  });

  test('the conversation opens as a sheet and can be hidden', async ({ page }) => {
    await page.goto('/about');
    await ask(page, 'Abra os projetos');
    await expect(answer(page)).toBeVisible();
    await page.getByRole('button', { name: 'Ocultar conversa' }).click();
    await expect(answer(page)).toBeHidden();
    await page.getByRole('button', { name: 'Mostrar conversa' }).click();
    await expect(answer(page)).toBeVisible();
  });
});

test('the menu stays on one line, clear of the language buttons, on a narrow desktop', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  for (const prefix of ['', '/en', '/es']) {
    await page.goto(`${prefix}/certifications`);
    const menu = (await page.locator('header nav').first().boundingBox())!;
    const languages = (await page.locator('header [role=group]').first().boundingBox())!;
    expect(menu.height, prefix).toBeLessThan(45);
    expect(menu.x + menu.width, prefix).toBeLessThan(languages.x);
  }
});
