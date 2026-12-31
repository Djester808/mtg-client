import type { Page } from '@playwright/test';
import { expect, openRoute, openScreen, routeFixtures, settle, test } from './support/kit';
import { DECK } from './support/deck-layout-dialogs';
import { DECK_READY } from './support/deck-page';
import { pickDeckLayout } from './support/deck-view';

// A laptop with a mouse and a touchscreen: it reports hover, and a coarse pointer besides.
// availablePointerTypes is a bit field: 2 coarse, 4 fine.
// Playwright's `hasTouch` would take hover away, so the finger is sent through DevTools.
test.use({
  launchOptions: {
    args: [
      '--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=6',
    ],
  },
});

async function finger(page: Page, x: number, y: number) {
  const session = await page.context().newCDPSession(page);
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await session.detach();
}

test.beforeEach(({}, info) => {
  test.skip(info.project.name !== 'desktop-1280');
});

test('a mouse on a touchscreen laptop keeps the mouse row, and a finger gets the sheet', async ({
  page,
  context,
}) => {
  await openScreen(page, context, 'binder');
  expect(
    await page.evaluate(() => [
      matchMedia('(hover: hover)').matches,
      matchMedia('(any-pointer: coarse)').matches,
    ]),
  ).toEqual([true, true]);
  const writes: string[] = [];
  page.on('request', (r) => {
    if (/\/cards\/[^/?]+/.test(r.url()) && ['PUT', 'DELETE'].includes(r.method()))
      writes.push(r.method());
  });
  await page.getByRole('button', { name: /^View:/ }).click();
  await page
    .getByRole('dialog', { name: 'View', exact: true })
    .getByRole('button', { name: 'Build', exact: true })
    .click();
  const row = page.locator('app-card-side-list .side-list-row').first();
  const plus = row.locator('.row-inc').first();
  await settle(page);
  await expect(row.locator('.row-thumb')).toBeHidden();
  await expect(plus).toHaveCSS('width', '20px');

  await page.route('**/api/collections/*/cards/*', (r) => r.fulfill({ status: 500, json: {} }));

  // A finger on the row, then on the place of the hidden plus: the sheet, and no write.
  const sheet = page.locator('.qty-sheet');
  for (const target of [row.locator('.row-name'), plus]) {
    const box = (await target.boundingBox())!;
    await finger(page, box.x + box.width / 2, box.y + box.height / 2);
    await expect(sheet).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await page.mouse.move(0, 0);
  }
  expect(writes).toEqual([]);

  await row.hover();
  await plus.click();
  await expect.poll(() => writes).toEqual(['PUT']);
});

test('a touchscreen laptop sees Free arrange options before a touch', async ({ page, context }) => {
  await routeFixtures(page);
  await openRoute(page, context, { id: 'deck', path: DECK, ready: DECK_READY, signedIn: true });
  await pickDeckLayout(page, 'Free arrange');
  await page.mouse.move(0, 0);
  const column = page.locator('.groups-list.is-free .free-col').first();
  const options = column.locator('.col-options');
  await expect(options).toHaveCSS('opacity', '1');
  await options.click();
  for (const name of ['Rename', 'Remove column'])
    await expect(page.getByRole('menuitem', { name })).toBeVisible();
});

test('a touchscreen laptop sees the deck text row buttons before a touch', async ({
  page,
  context,
}) => {
  await routeFixtures(page);
  await page.route('**/api/preferences', (r) => r.fulfill({ json: { deckLayout: 'list' } }));
  await openRoute(page, context, { id: 'deck', path: DECK, ready: DECK_READY, signedIn: true });
  await page.evaluate(() => {
    const host = document.querySelector('app-deck-detail')!;
    const ng = (window as unknown as { ng: Record<string, (el: Element) => unknown> }).ng;
    (ng['getComponent'](host) as { setTextStyle(on: boolean): void }).setTextStyle(true);
    ng['applyChanges'](host);
  });
  await page.mouse.move(0, 0);
  await expect(page.locator('.card-row.list-row .list-actions').first()).toHaveCSS('opacity', '1');
});
