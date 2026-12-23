import { ROUTES } from './routes';
import {
  capture,
  expect,
  fonts,
  openRoute,
  readInk,
  resize,
  routeFixtures,
  test,
  textScale,
} from './support/kit';

test('deck counts stay on one line with space before the format', async ({ page, context }) => {
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  await openRoute(page, context, ROUTES.find((r) => r.id === 'deck')!);
  const tile = page
    .locator('.deck-card')
    .filter({ has: page.locator('.format-badge') })
    .first();
  for (const width of [1280, 200, 320]) {
    if (width === 1280) await resize(page, { width, height: 800 });
    if (width === 200)
      await tile.evaluate((el) => {
        el.style.width = '200px';
        el.querySelector('.card-count')!.textContent = '100 cards';
        el.querySelector('.format-badge')!.textContent = 'standard';
      });
    if (width === 320) {
      await resize(page, { width, height: 667 });
      await textScale(page, 2);
    }
    await expect(tile.locator('.card-count')).toHaveText('100 cards');
    if (width !== 1280) {
      await expect(tile.locator('.format-badge')).toHaveText('standard');
      await expect(tile).toHaveCSS('width', '200px');
    }
    await capture(page, 'count-' + width, tile.locator('.deck-meta'));
    const tiles = width === 1280 ? await page.locator('.deck-card').all() : [tile];
    if (width === 1280) expect(tiles).toHaveLength(2);
    for (const card of tiles) {
      const result = await card.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el.querySelector('.card-count')!);
        const a = range.getBoundingClientRect();
        const b = el.querySelector('.format-badge')!.getBoundingClientRect();
        return {
          lines: range.getClientRects().length,
          gap: b.top >= a.bottom ? b.top - a.bottom : b.left - a.right,
          overflow: el.scrollWidth - el.clientWidth,
          menuDrop:
            el.querySelector('.menu-btn')!.getBoundingClientRect().top -
            el.querySelector('.card-count')!.getBoundingClientRect().bottom,
        };
      });
      // At 200% the badge alone is wider than the room beside the menu.
      if (width !== 320) expect.soft(result.menuDrop).toBeLessThan(0);
      expect.soft(result.lines).toBe(1);
      expect.soft(result.gap).toBeGreaterThanOrEqual(8);
      expect.soft(result.overflow).toBe(0);
    }
  }
});

test('active and hovered community tabs have at least the resting contrast', async ({
  page,
  context,
}) => {
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  await openRoute(page, context, ROUTES.find((r) => r.id === 'forum')!);
  const inactive = '.community-tab:not(.active)';
  const contrast = async (selector: string) => {
    const { inks, unread } = await readInk(page, selector);
    expect(unread).toEqual([]);
    const text = inks.filter((i) => i.what.startsWith('text'));
    expect(text.length).toBeGreaterThan(0);
    return Math.min(...text.map((i) => i.ratio));
  };
  await capture(page, 'community-tabs', page.locator('.community-tabs'));
  const rest = await contrast(inactive);
  expect.soft(rest).toBeGreaterThanOrEqual(4.5);
  expect.soft(await contrast('.community-tab.active')).toBeGreaterThanOrEqual(rest);
  await page.locator(inactive).first().hover();
  await page
    .locator(inactive)
    .first()
    .evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  expect(await contrast(inactive + ':hover')).toBeGreaterThanOrEqual(rest);
});
