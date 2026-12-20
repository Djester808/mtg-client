import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { expectAtLeastPx } from './support/min-size';
import { openRoute } from './support/open-route';

// A document overflow check misses a horizontally scrolled modal (#387).
async function expectInColumn(element: Locator, column: Locator) {
  const box = (await element.boundingBox())!;
  const bounds = (await column.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(bounds.x - 1);
  expect(box.x + box.width).toBeLessThanOrEqual(bounds.x + bounds.width + 1);
}

/** Opens the first card of the host's fixture page in the card modal; one printing. */
async function openFirstCard(page: Page, context: BrowserContext, host: string) {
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
  await page
    .locator('.card-modal')
    .evaluate((modal) => Promise.all(modal.getAnimations().map((animation) => animation.finished)));
}

// MtgEngine#417: on a phone the printings scroll with the panel instead of holding a fixed
// block under it, so the tab the user opens gets the sheet's height.
for (const [width, height] of [
  [320, 568],
  [375, 667],
]) {
  test(`collection modal gives the opened tab the sheet at ${width}x${height}`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'se-375');
    await page.setViewportSize({ width, height });
    await openFirstCard(page, context, 'collection');
    const body = page.locator('.modal-body');
    for (const scale of [1, 1.6]) {
      await page.evaluate(
        (s) => document.documentElement.style.setProperty('--text-scale', String(s)),
        scale,
      );
      await page.getByRole('tab', { name: 'Owned details' }).tap();
      await expect(body.locator('.modal-printings-section')).toHaveCount(1);
      // A lone printing pages nowhere: no arrows rather than two disabled ones.
      await expect(page.locator('.carousel-btn')).toHaveCount(0);
      await page.locator('.modal-info-tabs').evaluate((e) => e.scrollIntoView({ block: 'start' }));
      const notes = body.locator('.modal-notes-input');
      const [n, b] = [(await notes.boundingBox())!, (await body.boundingBox())!];
      expect(n.y, 'first field below the top of the sheet scroll').toBeGreaterThanOrEqual(b.y);
      expect(n.y + n.height, 'first field fully in view').toBeLessThanOrEqual(b.y + b.height);
      // Read down from the panel's top: the panel has the sheet's scroll to itself.
      const share = await page.locator('.modal-info-panel').evaluate((panel) => {
        panel.scrollIntoView({ block: 'start' });
        const p = panel.getBoundingClientRect();
        const s = document.querySelector('.modal-body')!.getBoundingClientRect();
        return (
          (Math.min(p.bottom, s.bottom) - Math.max(p.top, s.top)) /
          document.querySelector('.card-modal')!.getBoundingClientRect().height
        );
      });
      expect(share, 'panel share of the sheet').toBeGreaterThanOrEqual(0.6);
      await expect(body).toHaveJSProperty('scrollLeft', 0);
    }
  });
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
      await openFirstCard(page, context, host);
      const body = page.locator('.modal-body');
      const row = body.getByRole('tablist', { name: 'Card information' });
      const buttons = row.getByRole('tab');
      const last = buttons.last();
      const owned = host === 'collection';
      await expect(last).toHaveAccessibleName(owned ? /Owned details/i : /History/i);
      for (const scale of [1, 1.6]) {
        await page.evaluate(
          (s) => document.documentElement.style.setProperty('--text-scale', String(s)),
          scale,
        );
        if (phone) {
          await last.tap();
          await expect(last).toHaveAttribute('aria-selected', 'true');
          await expect(body).toHaveJSProperty('scrollLeft', 0);
        }
        await buttons.first().click();
        await expect(buttons.first()).toHaveAttribute('aria-selected', 'true');
        await buttons.first().press('Home');
        await expect(buttons.first()).toBeFocused();
        // Half a pixel hidden at the sheet edge clips the keyboard focus ring.
        await expect(buttons.first()).toBeInViewport({ ratio: 1 });
        // The ring itself (MtgEngine#415): 2 px with a 2 px offset, not the browser default.
        expect(
          await buttons
            .first()
            .evaluate((t) => [getComputedStyle(t).outlineWidth, getComputedStyle(t).outlineOffset]),
        ).toEqual(['2px', '2px']);
        // Roving tabindex: the arrows walk the strip, each tab selected as it is reached.
        await page.keyboard.press('End');
        await expect(last).toBeFocused();
        await expect(last).toBeInViewport({ ratio: 1 });
        await expect(last).toHaveAttribute('aria-selected', 'true');
        await expect(buttons.first()).toHaveAttribute('aria-selected', 'false');
        await expect(page.getByRole('tabpanel')).toHaveAttribute(
          'aria-labelledby',
          (await last.getAttribute('id'))!,
        );
        await expect(body).toHaveJSProperty('scrollLeft', 0);
        await expect(body.locator('.modal-info-col')).toHaveJSProperty('scrollLeft', 0);
        for (const button of await buttons.all()) {
          await expectInColumn(button, row);
          const box = (await button.boundingBox())!;
          expectAtLeastPx(box.height, phone ? 44 : 36);
          // A tab alone on a row keeps its own width (MtgEngine#415): no row-wide stretch.
          const own = await button.evaluate((t) => {
            const range = document.createRange();
            range.selectNodeContents(t);
            const style = getComputedStyle(t);
            return (
              range.getBoundingClientRect().width +
              parseFloat(style.paddingLeft) +
              parseFloat(style.paddingRight)
            );
          });
          expect(box.width).toBeLessThanOrEqual(own + 1);
          const type = await button.evaluate((t) => {
            const style = getComputedStyle(t);
            return [parseFloat(style.fontSize), style.textTransform];
          });
          expect(type[0]).toBeGreaterThanOrEqual(12 * scale);
          expect(type[1]).toBe('none');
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
