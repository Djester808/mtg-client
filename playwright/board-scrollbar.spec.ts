import { expect, test } from '@playwright/test';
import { openScreen } from './support/dialogs';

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
