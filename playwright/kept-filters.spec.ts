import type { Page, Request, Route } from '@playwright/test';
import {
  capture,
  expect,
  noHorizontalScroll,
  openScreen,
  settleLayout,
  test,
  textScale,
} from './support/kit';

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
  // Escape, not Done: a dropped connection closes the panel by itself.
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
  await search(page).fill('an');
  await page.locator('app-collection-view .view-trigger:visible').click();
  const view = page.getByRole('dialog', { name: 'View', exact: true });
  await view.locator('.sort-line button').first().click();
  // The page asks after a short wait: a test that counts later requests must not see this one.
  const sorted = page.waitForRequest(
    (r) => isQuery(r) && (r.postDataJSON() as { sort?: string }).sort === 'cmc',
  );
  await page.getByRole('option', { name: 'CMC', exact: true }).click();
  await sorted;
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

// ── A first read with kept filters that fails ────────────────────────────────

const failures = {
  offline: (r: Route) => r.abort('internetdisconnected'),
  '429': (r: Route) =>
    r.fulfill({
      status: 429,
      contentType: 'application/problem+json',
      body: JSON.stringify({ detail: 'Too many requests. Try again in 37 seconds.' }),
    }),
  '500': (r: Route) => r.fulfill({ status: 500, contentType: 'application/problem+json' }),
};

/** From here on a page request that carries the choices fails, so no copy of it is saved. */
async function failFiltered(page: Page, fail: (r: Route) => Promise<void>): Promise<void> {
  await page.route('**/api/collections/*/query', (r) => {
    const body = r.request().postDataJSON() as { colors?: string[]; query?: string };
    return body.colors?.length || body.query ? fail(r) : r.fallback();
  });
}

/** The panel as it is, at 100% and at 200% text, and nothing sideways. */
async function captureFailure(page: Page, name: string): Promise<void> {
  await settleLayout(page);
  await capture(page, name);
  await noHorizontalScroll(page, name);
  await textScale(page, 2);
  const clear = page.locator('app-load-error .le-second');
  await clear.scrollIntoViewIfNeeded();
  await expect(clear, 'Clear filters can be reached at 200% text').toBeInViewport({ ratio: 0.9 });
  await capture(page, `${name}-200`);
  await noHorizontalScroll(page, `${name} at 200%`);
  await textScale(page, 1);
}

for (const [name, fail] of Object.entries(failures)) {
  test(`a failed filtered read shows the saved copy, said to be unfiltered: ${name}`, async ({
    page,
  }) => {
    await openBinder(page);
    const all = await page.locator('.card-wrap').count();
    await failFiltered(page, fail);
    await choose(page);

    await reload(page, '.card-wrap');

    const line = page.locator('app-load-error.stale-rows');
    await expect(line).toContainText('Showing your saved copy, without your filters, search');
    await expect(page.locator('.card-wrap')).toHaveCount(all);
    await expect(tokens(page), 'the choices are kept').toHaveCount(2);
    await expect(line.getByRole('button', { name: 'Try again' })).toBeVisible();
    await captureFailure(page, `saved-copy-${name}`);

    await line.getByRole('button', { name: 'Clear filters' }).click();
    await expect(tokens(page)).toHaveCount(0);
  });
}

test('with nothing saved, the error offers Clear filters, which reads the binder', async ({
  page,
}) => {
  await openBinder(page);
  await failFiltered(page, failures['500']);
  await choose(page);
  await page.evaluate(
    () =>
      new Promise<void>((done, failed) => {
        const open = indexedDB.open('mtg-offline-reads');
        open.onsuccess = () => {
          const tx = open.result.transaction('reads', 'readwrite');
          tx.objectStore('reads').clear();
          tx.oncomplete = () => done();
          tx.onerror = () => failed(tx.error);
        };
      }),
  );

  await reload(page, 'app-load-error');

  const panel = page.locator('app-load-error');
  await expect(panel).toContainText("This collection didn't load");
  await expect(panel.getByRole('button', { name: 'Try again' })).toBeVisible();
  await captureFailure(page, 'nothing-saved');

  await panel.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.locator('.card-wrap').first()).toBeVisible();
  await expect(tokens(page)).toHaveCount(0);
});

test('Build turned on elsewhere, answered late, does not leave its list narrowed', async ({
  page,
}) => {
  await openBinder(page);
  await choose(page);
  await page.waitForLoadState('networkidle');
  await page.route('**/api/preferences', async (r) => {
    if (r.request().method() !== 'GET') return r.fulfill({ json: {} });
    await new Promise((done) => setTimeout(done, 1500));
    return r.fulfill({ json: { collectionSwapMode: true } });
  });

  const sent = queries(page);
  await reload(page, 'app-card-side-list');
  await page.waitForTimeout(500);

  expect(sent.at(-1)!['query'] ?? '', 'the last read asks for the whole binder').toBe('');
  expect(sent.at(-1)!['colors'] ?? []).toEqual([]);
  await capture(page, 'build-late-answer');
});
