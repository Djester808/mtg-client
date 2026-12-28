import type { BrowserContext, Page } from '@playwright/test';
import {
  capture,
  expect,
  fonts,
  noClippedControls,
  noCutText,
  noHorizontalScroll,
  openScreen,
  resize,
  settle,
  sweep,
  test,
  textScale,
  WORST_CASE,
} from './support/kit';
import binder from './fixtures/collection-detail.json';

const GROUP = '.filter-tokens';
const TOKEN = GROUP + ' .filter-token';
const CLEAR = GROUP + ' .clear';

/** Chips the reader taps in the Filters panel: the first `n` of each facet. */
const CHIPS = [
  ['types', 2],
  ['colors', 2],
  ['rarities', 2],
] as const;

test.beforeEach(({}, info) => {
  test.skip(
    !['se-375', 'desktop-1280', 'forced-colors'].includes(info.project.name),
    'the sweep sets every size itself: se-375 and forced-colors are touch, desktop-1280 the mouse',
  );
  test.setTimeout(180_000);
});

/** The binder with a search and, when `facets`, a handful of chips tapped, so the group has several tokens. */
async function openWithTokens(
  page: Page,
  context: BrowserContext,
  query: string,
  facets: boolean,
): Promise<void> {
  await fonts(page, 'dejavu');
  await openScreen(page, context, 'binder');
  await page.route('**/api/collections/*/query', async (route) => {
    if (!route.request().postDataJSON()?.query) return route.fallback();
    await route.fulfill({
      json: { ...binder, cards: [], pageData: { ...binder.pageData, total: 0 } },
    });
  });
  await page.locator('app-binder-search .filter-input:visible').first().fill(query);
  if (facets) {
    await page.locator('app-collection-filters .filters-trigger').first().click();
    for (const [facet, count] of CHIPS)
      for (let i = 0; i < count; i++)
        await page.locator(`[data-chips="${facet}"] button`).nth(i).click();
    await page.getByRole('button', { name: 'Done' }).click();
  }
  await expect(page.locator(TOKEN).first()).toBeVisible();
  await textScale(page, 1);
  await settle(page.locator(GROUP));
}

// #716: Clear all follows the last chip, even when that means starting a new line.
const sizes = [
  { width: 320, height: 568 },
  { width: 375, height: 667 },
  { width: 667, height: 375 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
];

async function checkRow(page: Page, where: string) {
  const group = page.locator(GROUP);
  const row = (await group.boundingBox())!;
  const chips = await page
    .locator(TOKEN)
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()));
  expect(chips.length).toBeGreaterThan(0);
  const last = chips[chips.length - 1];
  const clear = (await page.locator(CLEAR).boundingBox())!;
  if (last.right + 8 + clear.width <= row.x + row.width) {
    expect.soft(clear.x - last.right, where).toBeCloseTo(8, 1);
    expect.soft(clear.y, where).toBeCloseTo(last.top, 1);
  } else {
    const bottom = Math.max(...chips.map((c) => c.bottom));
    expect.soft(clear.x, where).toBeCloseTo(row.x, 1);
    expect.soft(clear.y - bottom, where).toBeCloseTo(8, 1);
  }
  for (const chip of chips) {
    expect.soft(chip.left, where).toBeGreaterThanOrEqual(row.x);
    expect.soft(chip.right, where).toBeLessThanOrEqual(row.x + row.width);
  }
  expect.soft(await group.evaluate((el) => el.scrollWidth - el.clientWidth), where).toBe(0);
  await noClippedControls(page, GROUP, { where });
  await noCutText(page, GROUP, { where });
  await noHorizontalScroll(page, where);
}

test('Clear all sits beside a short search at phone, landscape, tablet and desktop widths', async ({
  page,
  context,
}) => {
  await openWithTokens(page, context, 'li', false);
  await sweep(page, {
    widths: sizes,
    scales: [1, 2],
    each: async ({ where, width, scale }) => {
      await checkRow(page, where);
      await capture(page, 'clear-search-' + width + '-' + scale);
    },
  });
});

test('Tab follows wrapped filters to Clear all and Shift+Tab returns to the last chip', async ({
  page,
  context,
}) => {
  await resize(page, { width: 320, height: 667 });
  await openWithTokens(page, context, 'li', true);
  const chips = page.locator(TOKEN);
  const count = await chips.count();
  expect(count).toBeGreaterThanOrEqual(5);
  const first = (await chips.first().boundingBox())!;
  expect((await chips.last().boundingBox())!.y).toBeGreaterThan(first.y);
  await chips.first().focus();
  for (let i = 0; i < count; i++) {
    await expect(chips.nth(i)).toBeFocused();
    // Focus scrolls on whole pixels, so a chip may sit a fraction of one past the edge.
    await expect(chips.nth(i)).toBeInViewport({ ratio: 0.98 });
    await page.keyboard.press('Tab');
  }
  await expect(page.locator(CLEAR)).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(chips.last()).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.locator(GROUP)).toHaveCount(0);
  await expect(page.locator('app-collection-filters .filters-trigger')).toBeFocused();
});

for (const query of WORST_CASE.searches) {
  test(
    'wrapped filters keep the whole search and Clear all reachable: ' + query.slice(0, 20),
    async ({ page, context }) => {
      await openWithTokens(page, context, query, true);
      await expect(page.locator(TOKEN).first().locator('span')).toHaveText('Search: ' + query);
      expect(await page.locator(TOKEN).count()).toBeGreaterThanOrEqual(5);
      await sweep(page, {
        widths: sizes,
        scales: [1, 2],
        each: ({ where }) => checkRow(page, where),
      });
    },
  );
}
