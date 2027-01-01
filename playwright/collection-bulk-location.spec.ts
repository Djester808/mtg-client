import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { textScale } from './support/kit';
import { expectAtLeastPx } from './support/min-size';
import { settle } from './support/settle';
import { noUnansweredApi, openRoute } from './support/open-route';
import { resize } from './support/sweep';

// MtgEngine#439: the selection's Edit… dialog files every selected card in one location, from
// the page's one location picker, and the page's undo banner puts the old locations back.
const binder = JSON.parse(
  readFileSync(join(__dirname, 'fixtures', 'collection-detail.json'), 'utf8'),
);
const route = {
  id: 'collection-detail',
  path: '/collection/' + binder.id,
  ready: '.card-wrap',
  signedIn: true,
};
// The worst case the issue names: the 200-location cap, the last one a 64-character name.
const LONG = 'Long box under the desk, second shelf, binder of trade stock R'.padEnd(64, 'x');
const locations = Array.from({ length: 200 }, (_, i) => ({
  id: 'loc-' + i,
  name: i === 199 ? LONG : 'Box ' + String(i).padStart(3, '0'),
}));

const SIZES = [
  { width: 320, height: 568 },
  { width: 375, height: 667 },
  { width: 414, height: 896 },
  { width: 1280, height: 800 },
];

// Both tiles must have their checkboxes before the loop, and both must be selected before
// Edit…: with none, Edit… is disabled and Enter falls through to Select, which turns
// selection off again (MtgEngine#535).
async function selectBoth(page: Page) {
  await page.locator('.collection-select').press('Enter');
  const checks = page.locator('.tile-select');
  await expect(checks).toHaveCount(binder.cards.length);
  for (const tile of await checks.all()) await tile.press('Space');
  await expect(page.locator('.select-count')).toHaveText(`${binder.cards.length} selected`);
}

for (const size of SIZES) {
  for (const scale of [1, 2] as const) {
    test(`files ${size.width} px${scale > 1 ? ' at 200% text' : ''}: two cards in one location, then Undo`, async ({
      page,
      context,
    }, info) => {
      const desktop = size.width >= 1280;
      test.skip(
        info.project.name !== (desktop ? 'desktop-1280' : 'se-375'),
        'one phone project drives the narrow widths',
      );
      await resize(page, size);
      const writes: Record<string, unknown>[] = [];
      const undone: string[] = [];
      for (const [url, json] of [
        ['**/api/preferences', {}],
        ['**/api/collections/owned', []],
        ['**/api/collections/*/filter-choices', { types: [], tags: [] }],
        ['**/api/storage-locations', locations],
        // The tap on Undo can land the pointer on a tile, which prefetches its printings.
        ['**/api/cards/*/printings', []],
      ] as const)
        await page.route(url, (r) => r.fulfill({ json }));
      await page.route('**/api/collections/*/cards/bulk', (r) => {
        const body = r.request().postDataJSON();
        writes.push(body);
        const rows = binder.cards.map((c: object) => ({
          ...c,
          storageLocationId: body.locationId,
        }));
        return r.fulfill({
          json: {
            undoToken: 'undo-439',
            expiresAt: '2099-01-01T00:00:00Z',
            affected: rows.length,
            changes: { rows, removedIds: [] },
          },
        });
      });
      await page.route('**/api/collections/undo/*', (r) => {
        undone.push(new URL(r.request().url()).pathname);
        return r.fulfill({ status: 204 });
      });
      const api = await openRoute(page, context, route);
      if (scale > 1) await textScale(page, scale);
      await selectBoth(page);
      await page.locator('.select-edit-btn').press('Enter');
      const dialog = page.getByRole('dialog', { name: 'Edit 2 cards' });
      // Where the tabs would need more than two rows they are one dropdown (MtgEngine#1207).
      const act = dialog.getByRole('combobox', { name: /^Edit action/ });
      if (await act.isVisible()) {
        await act.click();
        await page.getByRole('option', { name: 'Set location' }).click();
        await expect(act).toHaveAccessibleName('Edit action: Set location');
      } else {
        const tab = dialog.getByRole('tab', { name: 'Set location' });
        await tab.click();
        await expect(tab).toHaveAttribute('aria-selected', 'true');
      }
      const apply = dialog.locator('button[type=submit]');
      // No location chosen yet: the action waits for one, so nothing is cleared by surprise.
      await expect(apply).toHaveText('Set location for 2 cards');
      await expect(apply).toBeDisabled();
      await settle(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(size.width);
      await expectTabRows(page);
      // Each step is kept in test-results for the review captures the issue asks for.
      const shot = (step: string) =>
        page.screenshot({ path: info.outputPath(`${size.width}-x${scale}-${step}.png`) });
      await shot('1-tab');

      const trigger = dialog.getByRole('button', { name: 'Location: Choose one' });
      expectAtLeastPx((await trigger.boundingBox())!.height, desktop ? 36 : 44);
      await trigger.press('Enter');
      const search = page.getByRole('combobox', { name: 'Find or create a location' });
      const initial =
        size.width < 640 ? page.getByRole('button', { name: 'Close locations' }) : search;
      await expect(initial).toBeFocused();
      // ArrowUp does nothing until the locations (200 and No location) have loaded: wait for them, or a slow
      // runner presses it on an empty list and the last option never scrolls into view.
      await expect(page.getByRole('status').filter({ hasText: '201 choices' })).toBeAttached();
      await search.press('ArrowUp');
      const last = page.getByRole('option', { name: LONG });
      await expect(last).toBeInViewport({ ratio: 0.99 });
      await shot('2-picker');
      await search.press('Enter');
      // The picker hands focus back to its trigger, now naming the choice, inside Edit….
      await expect(dialog.getByRole('button', { name: 'Location: ' + LONG })).toBeFocused();
      await expect(apply).toHaveText('Set location for 2 cards');
      const box = (await dialog.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(size.width);
      await expect(apply).toBeInViewport({ ratio: 1 });
      await shot('3-chosen');

      await apply.press('Enter');
      await expect(dialog).toHaveCount(0);
      expect(writes).toEqual([
        {
          cardIds: binder.cards.map((c: { id: string }) => c.id),
          action: 'location',
          tag: null,
          condition: null,
          locationId: 'loc-199',
        },
      ]);
      const banner = page.locator('.collection-undo-banner');
      await expect(banner).toContainText(`Filed 2 cards in “${LONG}”`);
      const undo = banner.getByRole('button', { name: 'Undo' });
      await expect(undo).toBeInViewport({ ratio: 1 });
      await shot('4-undo');
      await undo.click();
      await expect.poll(() => undone).toEqual(['/api/collections/undo/undo-439']);
      await expect(banner).toContainText('Bulk edit undone.');
      noUnansweredApi(api);
    });
  }
}

// CI draws the system font as DejaVu Sans, about 18% wider than Segoe UI: the tab rows must
// hold in that face too, at every width and text size the flow above covers.
test('the four Edit tabs keep their rows and one-line labels in DejaVu Sans', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'one project walks every width');
  for (const [url, json] of [
    ['**/api/preferences', {}],
    ['**/api/collections/*/filter-choices', { types: [], tags: [] }],
  ] as const)
    await page.route(url, (r) => r.fulfill({ json }));
  const api = await openRoute(page, context, route);
  await page.evaluate(async () => {
    // Both tokens: CI draws the body and the display face in DejaVu.
    document.documentElement.style.setProperty('--font-body', "'DejaVu Sans'");
    document.documentElement.style.setProperty('--font-display', "'DejaVu Sans'");
    await document.fonts.ready;
  });
  await selectBoth(page);
  await page.locator('.select-edit-btn').press('Enter');
  for (const size of SIZES)
    for (const scale of [1, 2] as const) {
      await resize(page, size);
      await textScale(page, scale);
      await expectTabRows(page);
    }
  noUnansweredApi(api);
});

/** The four edit tabs (Remove is a button, MtgEngine#593) keep whole rows and one-line labels. */
async function expectTabRows(page: Page) {
  const tabs = page.getByRole('tablist', { name: 'Edit action' }).getByRole('tab');
  // Where they would need more than two rows they are one dropdown (MtgEngine#1207).
  const act = page.getByRole('combobox', { name: /^Edit action/ });
  if (await act.isVisible()) {
    await expect(tabs).toHaveCount(0);
    return;
  }
  await expect(tabs).toHaveCount(4);
  const boxes = await tabs.evaluateAll((all) =>
    all.map((n) => {
      const r = n.getBoundingClientRect();
      return { top: Math.round(r.top), width: r.width, lines: lineCount(n) };
      function lineCount(el: Element) {
        const range = document.createRange();
        range.selectNodeContents(el);
        return new Set(Array.from(range.getClientRects(), (q) => Math.round(q.top))).size;
      }
    }),
  );
  const rows = [...new Set(boxes.map((b) => b.top))].map(
    (top) => boxes.filter((b) => b.top === top).length,
  );
  // Four in a row or two by two: never 3 + 1, and never more than two rows.
  expect([[4], [2, 2]], `tab rows ${rows.join('+')}`).toContainEqual(rows);
  for (const b of boxes) expect(b.lines, 'a tab label stays on one line').toBe(1);
}
