import type { Page } from '@playwright/test';
import { answer, ask, expect, heading, isSettled, OPEN, test } from './support';

/** Always there, faded out while the live orb is drawing. */
const staticOrb = (page: Page) => page.locator('.anchor > *');

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  const webgl = await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'));
  test.skip(!webgl, 'this machine has no WebGL2');
});

test('the live orb replaces the static one and logs nothing through a conversation', async ({
  page,
}) => {
  const canvas = page.locator('.orb-layer canvas');
  await expect(canvas).toBeVisible();
  await expect(staticOrb(page)).toHaveCSS('opacity', '0');
  // It is decoration: hidden from screen readers and never in the way of a click.
  await expect(page.locator('.orb-layer')).toHaveAttribute('aria-hidden', 'true');
  await ask(page, OPEN);
  await expect(answer(page).locator('[data-source="mock"]')).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Navegação principal' })
    .getByRole('link', { name: 'Contato' })
    .click();
  await expect(heading(page)).toHaveText('Vamos conversar');
  await isSettled(page);
  await expect(canvas).toHaveCount(1);
});

test('the orb laughs at the "teste" joke and then calms down', async ({ page }) => {
  const orb = page.locator('.orb-layer');
  await expect(staticOrb(page)).toHaveCSS('opacity', '0');
  await ask(page, 'teste');
  await expect(orb).toHaveAttribute('data-state', 'joking');
  await expect(orb).toHaveAttribute('data-state', 'idle', { timeout: 10_000 });
  // A new question ends the laughter at once.
  await ask(page, 'teste');
  await expect(orb).toHaveAttribute('data-state', 'joking');
  await ask(page, 'Quem é o Matheus?');
  await expect(orb).not.toHaveAttribute('data-state', 'joking');
});

test('a lost graphics context brings the static orb back', async ({ page }) => {
  const canvas = page.locator('.orb-layer canvas');
  await expect(staticOrb(page)).toHaveCSS('opacity', '0');
  // Set by three.js: before it, the context would be lost while the renderer is being built.
  await expect(canvas).toHaveAttribute('data-engine', /three/);
  await canvas.evaluate((el: HTMLCanvasElement) =>
    el.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext(),
  );
  await expect(staticOrb(page)).toHaveCSS('opacity', '1', { timeout: 10_000 });
  await expect(canvas).toHaveCount(0);
});
