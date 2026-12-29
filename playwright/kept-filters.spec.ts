import type { Page, Request } from '@playwright/test';
import { capture, expect, openScreen, settleLayout, test } from './support/kit';

// The chosen filters, the search and the sort survive a reload, as a phone does by itself
// when it drops a tab in the background (MtgEngine#1081).

const choices = {
  types: ['Creature', 'Instant', 'Land'],
  tags: [],
  colors: ['G', 'W'],
  cmc: ['1', '3'],
  rarities: ['common', 'rare'],
  finish: ['nonfoil', 'foil'],
  condition: ['NM', 'LP'],
  language: ['en', 'ja'],
  set: [{ code: 'm11', name: 'Magic 2011' }],
  location: [],
  hasNoLocation: true,
  duplicatesOnly: true,
  uniform: [],
};

test.beforeEach(({}, info) =>
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'a phone and a desktop'),
);

const panel = (page: Page) => page.locator('.binder-panel');
const trigger = (page: Page) => page.locator('.filters-trigger:visible').first();
const search = (page: Page) => page.locator('app-binder-search input:visible').first();
const tokens = (page: Page) => page.locator('.filter-token');
const green = (page: Page) => panel(page).locator('[data-chips="colors"] button[title="Green"]');

const isQuery = (r: Request) => r.method() === 'POST' && /\/query$/.test(new URL(r.url()).pathname);

/** The body of every page request from here on. */
function queries(page: Page): Record<string, unknown>[] {
  const sent: Record<string, unknown>[] = [];
  page.on('request', (r) => {
    if (isQuery(r)) sent.push(r.postDataJSON() as Record<string, unknown>);
  });
  return sent;
}

/** A real reload, then past the intro to the page again. */
async function reload(page: Page, ready: string): Promise<void> {
  await page.reload();
  await page.locator('.intro-skip').press('Enter');
  await expect(page.locator('.brand-intro')).toHaveCount(0);
  await expect(page.locator(ready).first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  await settleLayout(page);
}

async function openBinder(page: Page): Promise<void> {
  await openScreen(page, page.context(), 'binders');
  await page.route('**/api/collections/*/filter-choices', (r) => r.fulfill({ json: choices }));
  await page.locator('.collection-card').first().click();
  await expect(page.locator('.card-wrap').first()).toBeVisible();
}

/** Green, a search and the sort by mana value, highest first. */
async function choose(page: Page): Promise<void> {
  await trigger(page).click();
  await green(page).click();
  await panel(page).getByRole('button', { name: 'Done' }).click();
  await search(page).fill('an');
  await page.locator('app-collection-view .view-trigger:visible').click();
  const view = page.getByRole('dialog', { name: 'View', exact: true });
  await view.locator('.sort-line button').first().click();
  await page.getByRole('option', { name: 'CMC', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(view).toBeHidden();
  await expect(tokens(page)).toHaveCount(2);
}

const kept = { colors: ['G'], query: 'an', sort: 'cmc' };

test('a reload keeps the filters, the search and the sort', async ({ page }) => {
  await openBinder(page);
  await choose(page);
  await page.waitForLoadState('networkidle');

  const sent = queries(page);
  await reload(page, '.card-wrap');

  expect(sent, 'one page request, already filtered').toHaveLength(1);
  expect(sent[0]).toMatchObject(kept);
  await expect(search(page)).toHaveValue('an');
  await expect(tokens(page)).toHaveCount(2);
  await expect(trigger(page).locator('.badge-count')).toHaveText('2');
  await expect(panel(page), 'a closed panel stays closed').toBeHidden();
  await capture(page, 'kept-after-reload');
});

test('a panel left open opens again with the choices', async ({ page }, info) => {
  test.skip(!info.project.use.hasTouch, 'only a touch screen gives the panel a history entry');
  await openBinder(page);
  await trigger(page).click();
  await green(page).click();
  await page.waitForLoadState('networkidle');

  await reload(page, '.card-wrap');

  await expect(panel(page)).toBeVisible();
  await expect(green(page)).toHaveAttribute('aria-pressed', 'true');
  await capture(page, 'kept-panel-after-reload');
});

test('kept for that binder until Clear all', async ({ page }) => {
  await openBinder(page);
  await choose(page);

  const sent = queries(page);
  await page.goBack();
  await page.locator('.collection-card').nth(1).click();
  await expect(page.locator('.card-wrap').first()).toBeVisible();
  await expect(tokens(page), 'another binder starts without them').toHaveCount(0);
  expect(sent[0]['colors'] ?? []).toEqual([]);

  await page.goBack();
  await page.locator('.collection-card').first().click();
  await expect(tokens(page)).toHaveCount(2);
  await expect(search(page)).toHaveValue('an');

  await page.locator('.filter-tokens .clear').click();
  await expect(tokens(page)).toHaveCount(0);
  await reload(page, '.card-wrap');
  await expect(tokens(page), 'cleared for good').toHaveCount(0);
  await expect(search(page)).toHaveValue('');
});

test('a deck keeps its filters and search over a reload', async ({ page }) => {
  await openScreen(page, page.context(), 'decks');
  await page.locator('a[href^="/deck/"]:not([href="/deck/build"])').first().click();
  await expect(page.locator('.filters-trigger:visible').first()).toBeVisible();
  await search(page).fill('a');
  await expect(tokens(page)).toHaveCount(1);

  await reload(page, '.filters-trigger:visible');

  await expect(search(page)).toHaveValue('a');
  await expect(tokens(page)).toHaveCount(1);
  await capture(page, 'kept-deck-after-reload');
});
