import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { expectAtLeastPx } from './support/min-size';
import { noUnansweredApi, openRoute } from './support/open-route';
import { settle } from './support/settle';
import { resize } from './support/sweep';

// MtgEngine#384. A third finish could push the finish controls over the adjacent form. Since
// MtgEngine#636 those controls are the finish counter: three full rows here.
test('finish actions stay in the art column and leave Save reachable at large text', async ({
  page,
  context,
}, info) => {
  const desktop = info.project.name === 'desktop-1280';
  test.skip(!desktop && info.project.name !== 'se-375', 'One phone drives both narrow widths');
  const binder = JSON.parse(
    readFileSync(join(__dirname, 'fixtures', 'collection-detail.json'), 'utf8'),
  );
  await page.route('**/api/preferences', (r) => r.fulfill({ json: {} }));
  await page.route('**/api/cards/sets', (r) => r.fulfill({ json: [] }));
  // A populated carousel leaves less height for art and wrapped actions.
  const card = (binder.cards[0] = {
    ...binder.cards[0],
    quantity: 2,
    quantityFoil: 1,
    quantityEtched: 1,
  });
  const printing = { ...card.cardDetails, scryfallId: card.scryfallId };
  await page.route('**/api/cards/*/printings', (r) => r.fulfill({ json: [printing] }));
  await page.route('**/api/cards/*/rulings', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/collections/owned', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/explore/cards/*', (r) => r.fulfill({ status: 404, json: {} }));
  await page.route('**/api/collections/*/rows', (r) => r.fulfill({ json: binder.cards }));
  await page.route('**/api/collections/*/cards/*/metadata*', (r) =>
    r.fulfill({ json: { language: 'en', tags: ['Trade'], condition: 'NM', currency: 'USD' } }),
  );
  const api = await openRoute(page, context, {
    id: 'collection-detail',
    path: '/collection/' + binder.id,
    ready: '.card-wrap',
    signedIn: true,
  });
  await page.locator('app-card-tile .ct-art > button').first().press('Enter');
  await page.getByRole('tab', { name: 'Owned details' }).click();
  const save = page.locator('app-collection-metadata button[type=submit]');
  await expect(save).toBeAttached();
  const actions = page.locator('app-card-modal app-finish-counter .fc-btn');
  await expect(actions).toHaveCount(6);
  const column = page.locator('app-card-modal .modal-counter');
  await expect(page.locator('.modal-printings-count')).toBeVisible();
  for (const width of desktop ? [1280] : [375, 320]) {
    await resize(page, { width, height: desktop ? 800 : 667 });
    for (const scale of ['1', '1.6']) {
      await page.evaluate(
        (s) => document.documentElement.style.setProperty('--text-scale', s),
        scale,
      );
      await page.evaluate(() => document.fonts.ready);
      // The shared buttons transition their font size when text scale changes.
      await settle(page.locator('app-card-modal'));
      const box = (await column.boundingBox())!;
      const edges = await actions.evaluateAll(
        (buttons, col) =>
          buttons.map((button) => {
            const row = { left: col.x, right: col.x + col.width };
            const rect = button.getBoundingClientRect();
            return {
              spill: Math.max(rect.right - row.right, row.left - rect.left),
              height: rect.height,
            };
          }),
        box,
      );
      for (const { spill, height } of edges) {
        expect.soft(spill, `width ${width} scale ${scale}`).toBeLessThanOrEqual(0.5);
        // The control height: 44 px on a touch screen, 36 px with a mouse (--ctl-h).
        expectAtLeastPx(height, desktop ? 36 : 44, undefined, true);
      }
      if (desktop) {
        const art = page.locator('.modal-art');
        expect.soft(await art.evaluate((el) => el.clientHeight)).toBeGreaterThanOrEqual(150);
        await actions.nth(3).click({ trial: true, timeout: 5000 });
        await actions.first().click({ trial: true, timeout: 5000 });
      }
      await save.click({ trial: true, position: { x: 6, y: 12 }, timeout: 5000 });
    }
  }
  noUnansweredApi(api);
});
