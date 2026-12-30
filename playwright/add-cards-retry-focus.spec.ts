import type { BrowserContext, Locator, Page } from '@playwright/test';
import { BINDER, serve, servePrintings, signetCard, type Server } from './support/arcane-signet';
import { expect, openRoute, routeFixtures, settle, test } from './support/kit';

// MtgEngine#1080: a result's "Printings didn't load" has a Try again. Pressed from the keyboard,
// the line goes when the list arrives, and focus must stay in that result: it went to the
// page's heading behind the panel.

const PRINTINGS = '**/api/cards/*/printings';

/** Add cards with one result whose printings fail once. */
async function findSignet(page: Page, context: BrowserContext, build: boolean): Promise<Locator> {
  await routeFixtures(page);
  const server: Server = { rows: [], writes: [] };
  await serve(page, server);
  await servePrintings(page);
  await page.route('**/api/cards/search*', (r) => r.fulfill({ json: [signetCard()] }));
  let asked = 0;
  await page.route(PRINTINGS, (r) =>
    asked++ === 0 ? r.fulfill({ status: 500, json: {} }) : r.fallback(),
  );
  await openRoute(page, context, {
    id: 'collection-detail',
    path: `/collection/${BINDER}`,
    ready: 'app-collection-detail',
    signedIn: true,
  });
  if (build) {
    await page.getByRole('button', { name: /^View:/ }).click();
    await page.getByRole('dialog', { name: 'View' }).getByRole('button', { name: 'Build' }).click();
  } else {
    await page.getByRole('button', { name: 'Add cards', exact: true }).first().click();
  }
  const pane = page.locator('app-card-search-panel.is-open');
  await pane.locator('.search-input').fill('Arcane Signet');
  // The search debounce runs on Date.now, which openRoute fixed: move the clock past it.
  const now = await page.evaluate(() => Date.now());
  await page.clock.setFixedTime(now + 5000);
  return pane;
}

async function retryByKeyboard(page: Page, within: Locator) {
  const again = within.getByRole('button', { name: 'Try again' });
  await again.focus();
  await expect(again).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(within.locator('app-load-error')).toHaveCount(0);
  await settle(page);
}

/** What has focus, and whether it is inside `row`. */
const focusIn = (row: Locator) =>
  row.evaluate((el) => {
    const active = document.activeElement!;
    return el.contains(active) ? 'inside' : `${active.tagName} ${active.className}`;
  });

test('after Try again in a result row, focus stays in that row', async ({
  page,
  context,
}, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'one phone and one desktop');
  const pane = await findSignet(page, context, false);
  const row = pane.locator('.result-row');
  await retryByKeyboard(page, row);
  await expect.poll(() => focusIn(row)).toBe('inside');
});

test('after Try again on a result tile, focus stays on that tile', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'tiles from 900 px');
  const pane = await findSignet(page, context, true);
  const tile = pane.locator('.result-tile');
  await retryByKeyboard(page, tile);
  await expect.poll(() => focusIn(tile)).toBe('inside');
});

test.describe('on a wide touch screen', () => {
  test.use({ hasTouch: true, isMobile: true });

  test('after Try again in a tile’s sheet, focus stays in the sheet', async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'tiles from 900 px');
    const pane = await findSignet(page, context, true);
    await pane.locator('.result-tile .tile-art').tap({ position: { x: 20, y: 80 } });
    const sheet = page.locator('.result-sheet-controls');
    await retryByKeyboard(page, sheet);
    await expect.poll(() => focusIn(sheet)).toBe('inside');
  });
});
