import type { BrowserContext, Page } from '@playwright/test';
import { DECK } from './support/deck-layout-dialogs';
import { deckViolations } from './support/deck-violations';
import {
  capture,
  expect,
  fonts,
  openRoute,
  resize,
  routeFixtures,
  settle,
  test,
  textScale,
} from './support/kit';

// The deck's pinned rows once covered every card on a short screen with large text, and the
// bar's buttons could not be reached (MtgEngine#846). Only a wheel over the board proves it:
// a locator click scrolls by means a reader does not have.
async function openDeck(page: Page, context: BrowserContext, width: number, height: number) {
  await resize(page, { width, height });
  await routeFixtures(page);
  await deckViolations(page);
  await openRoute(page, context, {
    id: 'deck',
    path: DECK,
    ready: '.view-trigger',
    signedIn: true,
  });
}

/**
 * Turns the wheel over the board until the pointer would land on the target: all of a
 * control, or at least 24px of a card, which may be taller than a short screen.
 */
async function wheelTo(page: Page, selector: string, whole = true) {
  const target = page.locator(selector).first();
  for (const direction of [1, -1]) {
    for (let turn = 0; turn < 60; turn++) {
      const hit = await target.evaluate((el, all) => {
        const r = el.getBoundingClientRect();
        const top = Math.max(r.top, 0);
        const bottom = Math.min(r.bottom, innerHeight);
        const at = document.elementFromPoint(r.x + r.width / 2, (top + bottom) / 2);
        const shown = bottom - top >= (all ? r.height - 1 : 24);
        return shown && !!at && el.contains(at);
      }, whole);
      if (hit) return target;
      const point = await page.locator('.groups-area').evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { x: r.x + 8, y: (Math.max(r.top, 0) + Math.min(r.bottom, innerHeight)) / 2 };
      });
      await page.mouse.move(point.x, point.y);
      await page.mouse.wheel(0, 24 * direction);
      await settle(page);
    }
  }
  throw new Error('the wheel never brought ' + selector + ' under the pointer');
}

for (const font of ['system', 'dejavu'] as const)
  for (const [width, height] of [
    [1024, 550],
    [932, 430],
    [667, 375],
    [1280, 600],
  ] as const)
    for (const scale of [1, 2] as const)
      test(`the wheel reaches the bar and the cards at ${width}x${height}, ${scale * 100}%, ${font}`, async ({
        page,
        context,
      }, info) => {
        test.skip(info.project.name !== 'desktop-1280');
        if (font === 'dejavu') await fonts(page, 'dejavu');
        await openDeck(page, context, width, height);
        await textScale(page, scale);
        await settle(page);
        const filters = (await page.locator('.filters-trigger').count())
          ? ['.filters-trigger']
          : [];
        for (const selector of ['.view-trigger', ...filters]) {
          await expect(await wheelTo(page, selector)).toBeInViewport({ ratio: 0.99 });
        }
        await capture(page, `pin-room-${width}x${height}-${scale}-${font}`);
        // The last of a stack: the next card lies over the centre of each one before it.
        await wheelTo(page, '.visual-stack .visual-card:last-child', false);
      });

test('a screen with room keeps the board switch and the bar pinned', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await openDeck(page, context, 1280, 800);
  const area = page.locator('.groups-area');
  await area.hover();
  await page.mouse.wheel(0, 600);
  await settle(page);
  await expect(page.getByRole('radiogroup', { name: 'Board' })).toBeInViewport({ ratio: 1 });
  await expect(page.locator('.view-trigger')).toBeInViewport({ ratio: 1 });
});
