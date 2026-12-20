import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { expectAtLeastPx } from './support/min-size';
import { noUnansweredApi, openRoute } from './support/open-route';
import { resize } from './support/sweep';

// MtgEngine#384. A third finish can push both Etched buttons over the adjacent form.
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
  const card = binder.cards[0];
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
  const actions = page.locator('.modal-btn-pair .modal-action-btn');
  await expect(actions).toHaveCount(6);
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
      await actions.evaluateAll(async (buttons) => {
        const transitions = buttons.flatMap((button) => button.getAnimations());
        await Promise.allSettled(transitions.map((transition) => transition.finished));
      });
      const edges = await actions.evaluateAll((buttons) =>
        buttons.map((button) => {
          const row = button.parentElement!.getBoundingClientRect();
          const rect = button.getBoundingClientRect();
          return {
            spill: Math.max(rect.right - row.right, row.left - rect.left),
            height: rect.height,
          };
        }),
      );
      for (const { spill, height } of edges) {
        expect.soft(spill, `width ${width} scale ${scale}`).toBeLessThanOrEqual(0.5);
        expectAtLeastPx(height, 44, undefined, true);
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
