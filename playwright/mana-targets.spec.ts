import {
  test,
  expect,
  fonts,
  openScreen,
  openRoute,
  resize,
  settle,
  routeFixtures,
  textScale,
  capture,
  noHorizontalScroll,
} from './support/kit';
import { forumPost, FORUM_POST } from './support/forum-post';
import deck from './fixtures/deck-detail.json';

for (const host of ['home', 'add', 'deck', 'forum']) {
  test(host + ' mana targets', async ({ page, context }, info) => {
    await resize(page, { width: 375, height: 667 });
    await routeFixtures(page);
    const card = deck.cards[0];
    const cards = Array.from({ length: 8 }, (_, manaValue) => ({
      ...card,
      id: card.id.slice(0, -1) + manaValue,
      quantity: 1,
      cardDetails: { ...card.cardDetails, manaValue },
    }));
    await page.route('**/api/decks/' + deck.id, (r) => r.fulfill({ json: { ...deck, cards } }));
    await page.route('**/api/forum/' + FORUM_POST + '*', (r) =>
      r.fulfill({ json: { ...JSON.parse(forumPost()), cards } }),
    );
    await page.route('**/api/cards/search*', (r) => r.fulfill({ json: [] }));
    if (host === 'add') await openScreen(page, context, 'binder');
    else
      await openRoute(
        page,
        context,
        host === 'home'
          ? { id: 'home', path: '/', ready: '.search-shell', signedIn: true }
          : host === 'forum'
            ? {
                id: 'forum-post',
                path: '/forum/' + FORUM_POST,
                ready: 'app-card-grid-filters',
                signedIn: true,
              }
            : { id: 'deck', path: '/deck/' + deck.id, ready: '.tool-btn', signedIn: true },
      );
    await fonts(page, 'dejavu');
    if (host === 'deck' || host === 'forum')
      await page.getByTitle('Grid controls and filters').click();
    if (host === 'add') await page.locator('.header-actions .add-btn').click();
    const scope = page.locator(
      host === 'add'
        ? 'app-card-search-panel.is-open'
        : host === 'home'
          ? '.search-shell'
          : 'app-card-grid-filters',
    );
    const toggle = scope.locator('.fx-toggle');
    const row = scope.locator('.fx-cmc');
    await expect(row.locator('button')).toHaveText(['0', '1', '2', '3', '4', '5', '6', '7+']);
    for (const width of [375, 744, 1024, 1280, 320]) {
      await resize(page, { width, height: width === 375 ? 667 : 800 });
      for (const scale of [1, 2] as const) {
        await textScale(page, scale);
        await settle(page);
        const menu = scope.locator('.cgf-menu-btn[aria-expanded="false"]');
        if (await menu.isVisible()) await menu.click();
        if ((await toggle.isVisible()) && !(await row.isVisible())) await toggle.click();
        await expect(row).toBeVisible({ timeout: 3000 });
        const m = await row.evaluate((el) => {
          const buttons = Array.from(el.querySelectorAll('button'));
          const boxes = buttons.map((b) => b.getBoundingClientRect());
          const range = document.createRange();
          range.selectNodeContents(buttons[7]);
          const inset = parseFloat(getComputedStyle(buttons[7], '::after').left) || 0;
          return {
            w: el.clientWidth,
            rows: Array.from(
              new Set(boxes.map((b) => b.top)),
              (top) => boxes.filter((b) => b.top === top).length,
            ),
            target: Math.min(...boxes.flatMap((b) => [b.width, b.height])),
            gap:
              Math.min(
                ...boxes
                  .slice(1)
                  .map((box, i) =>
                    box.top === boxes[i].top
                      ? box.left - boxes[i].right
                      : box.top - boxes[i].bottom,
                  ),
              ) +
              2 * inset,
            pad: (boxes[7].width - range.getBoundingClientRect().width) / 2 - inset,
            overflow: el.scrollWidth - el.clientWidth,
          };
        });
        await capture(page, host + '-mana-' + width + '-' + scale, row);
        if (info.project.use.hasTouch) {
          expect.soft(m.rows).toEqual(m.w >= 352 ? [8] : [4, 4]);
          if (width === 744 && scale === 1) expect(m.w).toBeGreaterThanOrEqual(352);
          if (width === 320) await noHorizontalScroll(page, host + ' ' + scale);
          expect.soft(m.target).toBeGreaterThanOrEqual(44);
          expect.soft(m.gap).toBeGreaterThanOrEqual(2);
          expect.soft(m.pad).toBeGreaterThanOrEqual(3);
          expect.soft(m.overflow).toBe(0);
        }
      }
    }
  });
}
