import type { Page } from '@playwright/test';
import {
  animationsDone,
  answer,
  ask,
  composer,
  expect,
  heading,
  isSettled,
  OPEN,
  PAGES,
  test,
} from './support';

/**
 * Elements cut by the sides of the screen. Comparing scrollWidth is not enough,
 * because the page clips horizontal overflow.
 */
const cutElements = (page: Page) =>
  page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const scrolls = (el: Element | null): boolean =>
      !!el &&
      el !== document.body &&
      (getComputedStyle(el).overflowX !== 'visible' || scrolls(el.parentElement));
    const cut = [...document.querySelectorAll('header *, main *, .assistant *')].filter((el) => {
      const box = el.getBoundingClientRect();
      return (
        box.width > 1 &&
        box.height > 1 &&
        (box.right > width + 1 || box.left < -1) &&
        !el.closest('.anchor, .orb-layer, svg, .sr-only') &&
        !scrolls(el.parentElement)
      );
    });
    const page = document.documentElement.scrollWidth > width ? ['page scrolls'] : [];
    return [...page, ...cut.map((el) => el.outerHTML.slice(0, 120))];
  });

for (const [width, height] of [
  [1920, 1080],
  [1440, 900],
  [1366, 768],
  [768, 1024],
  [390, 844],
  [360, 800],
  [720, 450], // 1440x900 at 200% zoom
] as const) {
  test.describe(`${width}x${height}`, () => {
    test.use({ viewport: { width, height }, contextOptions: { reducedMotion: 'reduce' } });

    test('nothing is cut and the composer is reachable', async ({ page }) => {
      for (const path of PAGES) {
        await page.goto(path);
        await expect(heading(page)).toBeVisible();
        await animationsDone(page);
        expect(await cutElements(page), path).toEqual([]);
        // Zoomed in it may need a scroll, which the click does. Otherwise it is just there.
        if (height > 450) await expect(composer(page), path).toBeInViewport({ ratio: 0.9 });
        await composer(page).click();
        await expect(composer(page), path).toBeInViewport({ ratio: 0.9 });
      }
    });

    test('a conversation keeps the answer and the composer on screen', async ({ page }) => {
      for (const path of ['/', '/projects']) {
        await page.goto(path);
        await ask(page, 'O que é PMO e como ele trabalha hoje no cotidiano?');
        await expect(answer(page).locator('[data-source]')).toBeVisible();
        await isSettled(page);
        await animationsDone(page);
        expect(await cutElements(page), path).toEqual([]);
        // Zoomed in it may need a scroll, which the click does. Otherwise it is just there.
        if (height > 450) await expect(composer(page), path).toBeInViewport({ ratio: 0.9 });
        await composer(page).click();
        await expect(composer(page), path).toBeInViewport({ ratio: 0.9 });
        await expect(answer(page).locator('[data-source]'), path).toBeInViewport();
      }
    });
  });
}

test.describe('reduced motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  test('nothing slides or loops, and everything still works', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle'); // the animation code loads on demand
    await page.evaluate(() => {
      const moved = new Set<string>();
      Object.assign(window, { moved });
      const watch = () => {
        for (const el of document.querySelectorAll('.assistant li, .assistant > div')) {
          const { transform } = getComputedStyle(el);
          if (transform !== 'none') moved.add(`${el.tagName} ${transform}`);
        }
        requestAnimationFrame(watch);
      };
      watch();
    });
    await ask(page, 'Abra os projetos');
    await expect(heading(page)).toHaveText('Projetos');
    await isSettled(page);
    const moved = await page.evaluate(() => [
      ...(window as unknown as { moved: Set<string> }).moved,
    ]);
    // Jumping to the final place takes one frame; a slide shows many positions.
    expect(moved.length).toBeLessThan(2);
    const running = await page.evaluate(() =>
      document
        .getAnimations()
        .filter((a) => a.playState === 'running')
        .map((a) => a.effect?.getComputedTiming().endTime)
        .filter((end) => Number(end) > 50),
    );
    expect(running).toEqual([]);
  });
});

test('without WebGL the static orb and the whole site work', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.anchor svg')).toBeVisible();
  await expect((await ask(page, OPEN)).locator('[data-source="mock"]')).toBeVisible();
  await expect(page.locator('.anchor > *')).toHaveCSS('opacity', '1');
  await expect(page.locator('canvas')).toHaveCount(0);
});
