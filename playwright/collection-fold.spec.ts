import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { capture, expect, openRoute, settle, test } from './support/kit';

test('a fold keeps one tile and its focus without reloading, and Undo restores both', async ({
  page,
  context,
}, info) => {
  const touch = info.project.use.hasTouch;
  const binder = JSON.parse(
    readFileSync(join(__dirname, 'fixtures', 'collection-detail.json'), 'utf8'),
  );
  const [old, other] = binder.cards;
  const target = {
    ...old,
    id: other.id,
    scryfallId: other.scryfallId,
    cardDetails: { ...old.cardDetails, setCode: 'neo', prices: { usd: 1.25 } },
  };
  binder.cards = [old, target];
  const insightsFor = (copies: number, value: number) => [
    {
      title: 'Most valuable',
      money: true,
      points: [{ label: old.cardDetails.name, copies, value }],
    },
  ];
  binder.pageData.insights = insightsFor(1, 1.25);
  binder.pageData.valuation = { value: 1.25, priced: 1, copies: 2 };
  const card = { ...target, quantity: 3 };
  let queries = 0;
  let folded = false;
  await page.route('**/api/collections/*/value-history*', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/preferences', (r) => r.fulfill({ json: {} }));
  await page.route('**/api/collections/*/filter-choices', (r) =>
    r.fulfill({ json: { types: ['Other'], tags: [] } }),
  );
  await page.route('**/api/cards/*/printings', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/collections/owned', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/collections/*/query', (r) => {
    queries++;
    return r.fulfill({
      json: folded
        ? {
            ...binder,
            cards: [card],
            pageData: {
              ...binder.pageData,
              total: 1,
              totalRows: 1,
              insights: insightsFor(3, 3.75),
              valuation: { copies: 3, priced: 3, value: 3.75 },
            },
          }
        : binder,
    });
  });
  await page.route('**/api/collections/*/cards/' + old.id, (r) => {
    folded = true;
    return r.fulfill({
      json: { ...card, removedIds: [old.id] },
      headers: {
        'X-Compleat-Undo': 'fold',
        'X-Compleat-Undo-Expires': '2099-01-01T00:00:00Z',
        'X-Compleat-Undo-Collections': binder.id,
      },
    });
  });
  await page.route('**/api/collections/undo/fold', (r) => {
    folded = false;
    return r.fulfill({ status: 204 });
  });
  await openRoute(page, context, {
    id: 'collection-detail',
    path: '/collection/' + binder.id,
    ready: '.card-wrap',
    signedIn: true,
  });
  const tiles = page.locator('.card-wrap');
  await expect(tiles).toHaveCount(2);
  const before = queries;
  // Exercise the shared PUT response through a real finish edit.
  if (touch) {
    await tiles.first().locator('.ct-art').tap();
    await page.locator('.qty-sheet .fc-inc').first().click();
  } else {
    await tiles.first().locator('.card-open').focus();
    const add = tiles.first().locator('.fc-inc');
    if (await add.isVisible()) await add.press('Enter');
    else {
      await tiles.first().locator('.fc-pick').press('Enter');
      await page.getByRole('menuitem', { name: /^Add a regular copy/ }).press('Enter');
    }
  }
  const undo = page.locator('.collection-undo-banner').getByRole('button', { name: 'Undo' });
  await expect(undo).toBeAttached();
  await settle(page);
  expect(queries - before).toBe(0);
  await expect(tiles).toHaveCount(1);
  await expect(tiles).toHaveAttribute('data-card-id', target.id);
  await expect(tiles.locator('app-count-tab')).toHaveAttribute('aria-label', '3 regular');
  await expect(page.locator('.tools-meta')).toContainText('3 cards');
  await expect(page.locator('.tools-meta strong')).toHaveText('$3.75');
  if (touch) {
    await expect(page.locator('.qty-sheet .fc-num')).toHaveText('3');
    await page.locator('.qty-sheet-close').click();
  }
  await expect(tiles.locator('.card-open')).toBeFocused();
  await capture(page, 'collection-after-fold');
  const insights = page.getByRole('button', { name: 'Insights', exact: true });
  await insights.click();
  const price = page.locator('app-collection-insights app-top-cards .price');
  await expect(price).toBeVisible();
  await expect(price).toHaveText('$3.75 · 3 copies');
  await price.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await expect(price).toBeInViewport();
  expect(queries - before).toBe(1);
  await capture(page, 'collection-fold-insights');
  await insights.click();
  await undo.click();
  await expect(tiles).toHaveCount(2);
  await expect(tiles.locator('.count-tab-total')).toHaveText(['1', '1']);
  await expect(page.locator('.tools-meta strong')).toHaveText('$1.25');
});
