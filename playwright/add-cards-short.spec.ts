import { type Locator, type Page } from '@playwright/test';
import {
  capture,
  expect,
  fonts,
  openRoute,
  resize,
  routeFixtures,
  settleLayout,
  test,
  textScale,
} from './support/kit';
import { BINDER, OLD_FRAME, signetCard } from './support/arcane-signet';
import deck from './fixtures/deck-detail.json';

// #778: measure before Playwright can scroll a click target into view for us.
// Layout lands on fractions of a pixel, so "whole" allows the last one to be cut.
const WHOLE = 0.99;

async function measure(panel: Locator) {
  return panel.evaluate((pane) => {
    const box = (selector: string) => pane.querySelector(selector)!.getBoundingClientRect();
    const art = box('.result-art');
    const hit = document.elementFromPoint(art.x + art.width / 2, art.y + art.height / 2);
    return {
      filtersEnd: box('.panel-filters').bottom,
      firstTop: box('.result-row').top,
      searchBottom: box('.search-input').bottom,
      clickable: pane.querySelector('.result-art')!.contains(hit),
    };
  });
}

async function tabToPreview(page: Page, panel: Locator, wholeRow: boolean) {
  await panel.locator('.search-input').focus();
  let filters = false;
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('Tab');
    const area = await panel.evaluate((el) =>
      el.querySelector('.panel-filters :focus')
        ? 'filters'
        : el.querySelector('.result-row :focus')
          ? 'rows'
          : '',
    );
    if (area === 'filters') filters = true;
    if (area === 'rows') break;
  }
  expect(filters, 'Tab passed through the filters').toBe(true);
  const first = panel.locator('.result-row').first();
  await expect(first.getByRole('button', { name: 'Arcane Signet', exact: true })).toBeFocused();
  if (wholeRow) await expect(first).toBeInViewport({ ratio: WHOLE });
  const focused = await measure(panel);
  // The browser scrolls by whole pixels and the search bar ends on a fraction of one.
  expect(focused.firstTop).toBeGreaterThan(focused.searchBottom - 1);
  expect(focused.clickable).toBe(true);
  await page.keyboard.press('Enter');
}

for (const host of ['binder', 'deck']) {
  for (const scale of [1, 2] as const) {
    test(`${host} Add Cards opens the first result in a short drawer at ${scale * 100}%`, async ({
      page,
      context,
    }, info) => {
      test.skip(!['desktop-1280', 'se-375', 'forced-colors'].includes(info.project.name));
      const touch = info.project.use.hasTouch;
      const binder = host === 'binder';
      await fonts(page, 'dejavu');
      await routeFixtures(page);
      const cards = [
        signetCard(),
        ...Array.from({ length: 11 }, (_, i) => ({
          ...signetCard(),
          oracleId: 'signet-' + i,
          name: 'Signet ' + (i + 2),
        })),
      ];
      await page.route('**/api/cards/search*', (r) => {
        const query = new URL(r.request().url()).searchParams.get('q');
        return r.fulfill({ json: query?.includes('Arcane') ? cards.slice(0, 1) : cards });
      });
      await page.route('**/api/cards/*/printings', (r) => r.fulfill({ json: [OLD_FRAME] }));
      // Add Cards sits in the commander validation bar.
      await page.route('**/api/decks/' + deck.id, (r) =>
        r.fulfill({
          json: { ...deck, format: 'commander', commanderOracleId: deck.cards[0].oracleId },
        }),
      );
      const trigger = binder ? '.header-actions .add-btn' : '.vbar-add-btn';
      await openRoute(page, context, {
        id: host,
        path: binder ? '/collection/' + BINDER : '/deck/' + deck.id,
        ready: trigger,
        signedIn: true,
      });
      await page.locator(trigger).click();
      const panel = page.locator('app-card-search-panel.is-open:not(.is-board)');
      await textScale(page, scale);
      const input = panel.locator('.search-input');
      const rows = panel.locator('.result-row');
      const preview = page.getByRole('dialog', { name: /Arcane Signet/ });
      async function search(single: boolean) {
        await input.fill(single ? 'Arcane Signet' : 'Signet');
        await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);
        await expect(rows).toHaveCount(single ? 1 : cards.length);
        await expect(rows.first().locator('.set-static')).toBeVisible();
        await expect(rows.first().locator('app-owned-card-badge')).toContainText(
          'Owned across collections',
        );
        await settleLayout(page);
        await panel.evaluate((el) => (el.scrollTop = 0));
      }
      await search(true);
      await capture(page, `${host}-${scale}-tall`);
      const sizes = touch
        ? [
            [667, 375],
            [844, 390],
          ]
        : [
            [1000, 560],
            [1280, 600],
          ];
      for (const [width, height] of sizes) {
        await resize(page, { width, height });
        await settleLayout(page);
        const name = `${host}-${scale}-${width}x${height}`;
        // Here the deck page's own header leaves the drawer less than one row at double text,
        // so only the row's top (art and name) has to be in reach.
        const wholeRow = !(host === 'deck' && scale === 2 && width === 1000);
        if ((await rows.count()) !== 1) await search(true);
        await capture(page, name + '-start');
        const start = await measure(panel);
        await rows.first().evaluate((row) => row.scrollIntoView({ block: 'start' }));
        const end = await measure(panel);
        await info.attach(name, {
          body: JSON.stringify({ start, end }),
          contentType: 'application/json',
        });
        await capture(page, name + '-rows');
        await expect(input).toBeInViewport({ ratio: WHOLE });
        if (wholeRow) await expect(rows.first()).toBeInViewport({ ratio: WHOLE });
        expect(end.firstTop).toBeGreaterThanOrEqual(end.searchBottom);
        expect(end.clickable).toBe(true);
        const art = rows.first().locator('.result-art');
        if (touch) await art.tap();
        else await art.click();
        await expect(preview).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(preview).toBeHidden();
        await search(false);
        await rows.first().evaluate((row) => row.scrollIntoView({ block: 'start' }));
        if (wholeRow) {
          // Both rows at once where two fit; otherwise each can be brought whole into view.
          await expect(rows.first()).toBeInViewport({ ratio: WHOLE });
          await rows.nth(1).evaluate((row) => row.scrollIntoView({ block: 'nearest' }));
          await expect(rows.nth(1)).toBeInViewport({ ratio: WHOLE });
        }
        await expect(input).toBeInViewport({ ratio: WHOLE });
        await capture(page, name + '-many');
        await panel.evaluate((el) => (el.scrollTop = 0));
        await tabToPreview(page, panel, wholeRow);
        await expect(preview).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(preview).toBeHidden();
      }
    });
  }
}
