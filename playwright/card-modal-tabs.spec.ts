import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator } from '@playwright/test';
import { expectAtLeastPx } from './support/min-size';
import { openRoute } from './support/open-route';

// A document overflow check misses a horizontally scrolled modal (#387).
async function expectInColumn(element: Locator, column: Locator) {
  const box = (await element.boundingBox())!;
  const bounds = (await column.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(bounds.x - 1);
  expect(box.x + box.width).toBeLessThanOrEqual(bounds.x + bounds.width + 1);
}

for (const host of ['collection', 'deck']) {
  for (const width of [320, 375, 1280]) {
    test(`${host} modal keeps its information panel in view at ${width}px`, async ({
      page,
      context,
    }, info) => {
      const phone = width < 600;
      test.skip(info.project.name !== (phone ? 'se-375' : 'desktop-1280'));
      await page.setViewportSize({ width, height: phone ? 667 : 800 });
      const detail = JSON.parse(
        readFileSync(join(__dirname, 'fixtures', host + '-detail.json'), 'utf8'),
      );
      const card = detail.cards[0];
      await page.route('**/api/cards/*/printings', (r) =>
        r.fulfill({ json: [{ ...card.cardDetails, scryfallId: card.scryfallId }] }),
      );
      await page.route('**/api/preferences', (r) => r.fulfill({ json: {} }));
      await page.route('**/api/cards/sets', (r) => r.fulfill({ json: [] }));
      await page.route('**/api/collections/*/rows', (r) => r.fulfill({ json: detail.cards }));
      await page.route('**/api/collections/*/cards/*/metadata*', (r) =>
        r.fulfill({ json: { tags: ['Binder'], language: 'en', condition: 'NM' } }),
      );
      await openRoute(page, context, {
        id: host + '-detail',
        path: '/' + host + '/' + detail.id,
        signedIn: true,
        ready: '.ct-art',
      });
      await page.locator('.ct-art .card-open').first().press('Enter');
      const body = page.locator('.modal-body');
      const row = body.locator('.modal-info-tabs');
      const buttons = row.getByRole('button');
      const last = buttons.last();
      const owned = host === 'collection';
      await expect(last).toHaveAccessibleName(owned ? /Owned details/i : /History/i);
      await page
        .locator('.card-modal')
        .evaluate((modal) =>
          Promise.all(modal.getAnimations().map((animation) => animation.finished)),
        );
      for (const scale of [1, 1.6]) {
        await page.evaluate(
          (s) => document.documentElement.style.setProperty('--text-scale', String(s)),
          scale,
        );
        if (phone) {
          await last.tap();
          await expect(last).toHaveClass(/is-active/);
          await expect(body).toHaveJSProperty('scrollLeft', 0);
        }
        await buttons.first().press('Enter');
        await expect(buttons.first()).toBeFocused();
        // Half a pixel hidden at the sheet edge clips the keyboard focus ring.
        await expect(buttons.first()).toBeInViewport({ ratio: 1 });
        for (let i = 1; i < (await buttons.count()); i++) await page.keyboard.press('Tab');
        await expect(last).toBeFocused();
        await expect(last).toBeInViewport({ ratio: 1 });
        await page.keyboard.press('Enter');
        await expect(last).toHaveClass(/is-active/);
        await expect(body).toHaveJSProperty('scrollLeft', 0);
        await expect(body.locator('.modal-info-col')).toHaveJSProperty('scrollLeft', 0);
        for (const button of await buttons.all()) {
          await expectInColumn(button, row);
          expectAtLeastPx((await button.boundingBox())!.height, phone ? 44 : 36);
        }
        if (owned) {
          const notes = body.locator('.modal-notes-input');
          const save = body.locator('.cm-save');
          await expect(save).toBeVisible();
          const panel = body.locator('.modal-info-tab-body');
          await expectInColumn(panel, body);
          await expectInColumn(notes, row);
          await expectInColumn(save, row);
          await save.scrollIntoViewIfNeeded();
          await expect(save).toBeInViewport();
          await expect(body).toHaveJSProperty('scrollLeft', 0);
          await expectInColumn(panel, body);
          await expectInColumn(save, row);
          if (phone) {
            expect((await save.boundingBox())!.x).toBeCloseTo(22, 0);
          }
        }
      }
    });
  }
}
