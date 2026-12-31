import { expect, test } from '@playwright/test';
import { deck100 } from './support/deck-100';
import { DECK } from './support/deck-layout-dialogs';
import { openScreen } from './support/dialogs';
import { openRoute, routeFixtures, settleLayout, sweepFixtures } from './support/kit';

// Playwright hides scrollbars, so only here can the board's room for a drawer show one.
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

// The sideways room behind a drawer brought a 15 px scrollbar along the foot of the board
// (MtgEngine#1158).
test('the room behind a drawer takes no height from the board', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await openScreen(page, context, 'binder');
  const board = page.locator('.grid-area');
  const read = () =>
    board.evaluate((el: HTMLElement) => ({
      height: el.clientHeight,
      room: el.scrollWidth > el.clientWidth,
    }));
  const before = await read();
  expect(before.room).toBe(false);
  await page.locator('.header-actions .add-btn').click();
  await expect(page.locator('app-card-search-panel.is-open')).toBeVisible();
  await expect.poll(async () => (await read()).room).toBe(true);
  expect((await read()).height).toBe(before.height);
});

// Free arrange has a 6 px bar of its own, the mouse's way to wide saved columns. A drawer must
// neither take it away nor bring one to a list that had none, or the cards move.
for (const columns of [6, 3])
  test(`Free arrange with ${columns} columns keeps its height behind a drawer`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'desktop-1280');
    const deck = deck100();
    const saved = Array.from({ length: columns }, (_, i) => ({
      id: 'col-' + i,
      label: 'Column ' + i,
      width: 300,
      cardIds: i ? [deck.cards[i].id] : deck.cards.slice(columns).map((card) => card.id),
    }));
    await routeFixtures(page);
    await sweepFixtures(page, 'deck-detail');
    await page.route('**/api/preferences', (r) => r.fulfill({ json: {} }));
    await page.route('**/api/decks/' + deck.id, (r) => r.fulfill({ json: deck }));
    await page.addInitScript(
      ([id, value]) => {
        localStorage.setItem('deck-layout-free-' + id, '1');
        localStorage.setItem('deck-free-' + id, value);
      },
      [deck.id, JSON.stringify(saved)],
    );
    await openRoute(page, context, { id: 'deck', path: DECK, ready: '.free-card', signedIn: true });
    const list = page.locator('.groups-list.is-free');
    await settleLayout(page);
    await list.evaluate((el) => (el.scrollTop = el.scrollHeight));
    const read = () =>
      list.evaluate((el: HTMLElement) => ({
        height: el.clientHeight,
        bar: el.offsetHeight - el.clientHeight,
        top: el.scrollTop,
        cards: Array.from(el.querySelectorAll('.free-card'), (card) => {
          const { x, y } = card.getBoundingClientRect();
          return [x, y];
        }),
      }));
    const before = await read();
    expect(before.bar).toBe(columns > 3 ? 6 : 0);
    expect(before.top).toBeGreaterThan(0);
    await page.locator('.deck-insights-btn').click();
    await expect(page.locator('.side-panel')).toBeVisible();
    await expect
      .poll(() => list.evaluate((el) => el.scrollWidth - el.clientWidth))
      .toBeGreaterThan(0);
    await settleLayout(page);
    expect(await read()).toEqual(before);
  });
