import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import {
  animationsDone,
  answer,
  ask,
  expect,
  FAILED_REQUEST,
  heading,
  isSettled,
  OPEN,
  PAGES,
  test,
} from './support';

test.use({ contextOptions: { reducedMotion: 'reduce' } });

async function expectAccessible(page: Page) {
  await animationsDone(page);
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const found = violations.map(
    (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
  );
  expect(found).toEqual([]);
}

for (const path of PAGES) {
  test(`${path} has no WCAG A or AA violations`, async ({ page }) => {
    await page.goto(path);
    await expect(heading(page)).toBeVisible();
    await expectAccessible(page);
  });
}

test('selected skill and filtered projects', async ({ page }) => {
  await page.goto('/skills?skill=mcp');
  await expect(page.getByRole('list', { name: 'Aparece em' })).toBeVisible();
  await expectAccessible(page);
  await page.goto('/projects?skill=mcp');
  await expect(page.getByRole('button', { name: 'Limpar filtro' })).toBeVisible();
  await expectAccessible(page);
});

test('answering, answered and limited conversations', async ({ page }) => {
  await page.goto('/');
  await ask(page, `${OPEN} [[slow]]`);
  await expect(answer(page).locator('.answer')).toContainText(/\w+ \w+/, { timeout: 10_000 });
  await expectAccessible(page);
  await ask(page, `${OPEN} [[quota]]`);
  await expect(answer(page).locator('[data-source="fallback"]')).toBeVisible();
  await isSettled(page, 'offline');
  await expectAccessible(page);
  await page.getByRole('main').getByRole('link', { name: 'Início' }).click();
  await expect(heading(page)).toHaveText('Matheus Bassi');
  await expectAccessible(page);
});

test('microphone notice', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Falar', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Antes de usar o microfone' })).toBeVisible();
  await expectAccessible(page);
});

test.describe('unknown address', () => {
  test.use({ expectedErrors: [FAILED_REQUEST] });
  test('has no violations', async ({ page }) => {
    await page.goto('/nao-existe');
    await expect(heading(page)).toBeVisible();
    await expectAccessible(page);
  });
});

test.describe('small screen', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('menu and conversation sheet', async ({ page }) => {
    await page.goto('/projects');
    await page.getByRole('button', { name: 'Abrir menu' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expectAccessible(page);
    await page.keyboard.press('Escape');
    await ask(page, 'Quem é o Matheus?');
    await expect(answer(page).locator('[data-source]')).toBeVisible();
    await isSettled(page);
    await expectAccessible(page);
  });
});
