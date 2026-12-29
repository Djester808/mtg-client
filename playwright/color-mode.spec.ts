import type { Locator, Page } from '@playwright/test';
import deck from './fixtures/deck-detail.json';
import {
  capture,
  ctlHeight,
  expect,
  noCutText,
  noHorizontalScroll,
  openRoute,
  resize,
  settle,
  routeFixtures,
  test,
  textScale,
} from './support/kit';
import { DECK_READY } from './support/deck-page';
import binder from './fixtures/collection-detail.json';

for (const width of [375, 320, 1280]) {
  test('Green finds The Chief Warg at ' + width + 'px (#749)', async ({ page, context }, info) => {
    await resize(page, { width, height: width === 1280 ? 800 : 667 });
    await routeFixtures(page);
    const row = binder.cards[0];
    const warg = {
      ...row,
      quantity: 5,
      quantityFoil: 0,
      quantityEtched: 0,
      cardDetails: {
        ...row.cardDetails,
        name: 'The Chief Warg',
        manaCost: '{2}{B}{G}',
        colorIdentity: ['B', 'G'],
      },
    };
    await page.route('**/api/collections/*/query', async (route) => {
      const { colors, colorMode } = route.request().postDataJSON();
      const cards =
        !colors?.length || (colorMode === 'includes' && !colors.includes('R')) ? [warg] : [];
      await route.fulfill({
        json: {
          ...binder,
          cards,
          pageData: {
            ...binder.pageData,
            total: cards.length,
            totalRows: 1,
            // Simulate a cached page without a matching count until the first filter.
            matchingCopies: colors?.length ? (cards.length ? 5 : 0) : undefined,
            valuation: { ...binder.pageData.valuation, copies: 5 },
          },
        },
      });
    });
    await openRoute(page, context, {
      id: 'collection-detail',
      path: '/collection/' + binder.id,
      ready: '.card-wrap',
      signedIn: true,
    });
    if (width === 320) await textScale(page, 2);
    await expect(page.locator('.tools-meta .meta-part').first()).toHaveText('5 cards');
    await page.locator('.filters-trigger').click();
    const panel = page.getByRole('dialog', { name: 'Filters' });
    // The panel has a second status while its choices load: the card count is the one named.
    const count = panel.getByRole('status').filter({ hasText: /\bcards?\b/ });
    await expect(count).toHaveText('5 cards');
    const green = panel.getByRole('button', { name: 'Green', exact: true });
    const request = page.waitForRequest(
      (r) => r.url().endsWith('/query') && r.postDataJSON().colors?.includes('G'),
    );
    await green.click();
    expect((await request).postDataJSON()).toMatchObject({ colors: ['G'], colorMode: 'includes' });
    await expect(page.locator('.card-wrap')).toHaveCount(1);
    await expect(count).toHaveText('5 of 5 cards');
    const red = panel.getByRole('button', { name: 'Red', exact: true });
    await green.click();
    await expect(count).toHaveText('5 cards');
    await red.click();
    await expect(count).toHaveText('0 of 5 cards');
    await red.click();
    await expect(count).toHaveText('5 cards');
    await green.click();
    await expect(count).toHaveText('5 of 5 cards');
    await expect(panel.locator('app-color-mode small')).toHaveCSS('text-align', /start|left/);
    const group = panel.getByRole('radiogroup', { name: 'Color matching' });
    const includes = group.getByRole('radio', { name: 'Includes' });
    await expect(includes).toBeChecked();
    await includes.focus();
    await capture(page, 'green-' + width);
    await noHorizontalScroll(page, String(width));
    await noCutText(page, '.binder-panel [aria-label="Color matching"]', { where: String(width) });
    for (const radio of await group.getByRole('radio').all()) {
      expect((await radio.boundingBox())!.height).toBeGreaterThanOrEqual(
        ctlHeight(!!info.project.use.hasTouch, width),
      );
    }
    await includes.press('ArrowRight');
    const only = group.getByRole('radio', { name: 'Only' });
    await expect(only).toBeFocused();
    await expect(only).toBeChecked();
    await expect(count).toHaveText('0 of 5 cards');
    await only.press('ArrowDown');
    await expect(group.getByRole('radio', { name: 'Exactly' })).toBeChecked();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Remove Exactly green' })).toBeVisible();
    await page.getByRole('button', { name: 'Show cards that include green' }).click();
    await expect(page.getByRole('button', { name: 'Remove Includes green' })).toBeVisible();
    await expect(page.locator('.card-wrap')).toHaveCount(1);
    await page.getByRole('button', { name: /^View:/ }).click();
    await page.getByRole('dialog', { name: 'View' }).getByRole('button', { name: 'Build' }).click();
    await expect(page.locator('.side-list-count')).toHaveText('5 cards');
  });
}

async function pickBlue(page: Page, scope: string, width: number) {
  const facets = page.locator(scope + ' app-filter-facets');
  const toggle = facets.locator('.fx-toggle');
  if (await toggle.isVisible()) await toggle.click();
  const mode = facets.locator('app-color-mode');
  await expect(mode).toBeVisible();
  await settle(page);
  const pip = facets.getByRole('button', { name: 'Blue', exact: true });
  const group = mode.getByRole('radiogroup');
  const note = mode.locator('small');
  await expect(note).toHaveCSS('text-align', 'center');
  const p = (await pip.boundingBox())!;
  const g = (await group.boundingBox())!;
  if (width >= 1280) {
    const tops = await group
      .getByRole('radio')
      .evaluateAll((buttons) => buttons.map((b) => b.getBoundingClientRect().top));
    expect(new Set(tops).size).toBe(1);
    expect(
      await note.evaluate((n) => n.clientHeight / parseFloat(getComputedStyle(n).lineHeight)),
    ).toBeLessThan(1.1);
  }
  const pips = (await facets.locator('.fx-colors').boundingBox())!;
  const available = (await facets.boundingBox())!.width;
  const rarity = await facets.locator('.fx-rarities button').first().boundingBox();
  const offCentre = (box: { y: number; height: number }) =>
    Math.abs(box.y + box.height / 2 - g.y - g.height / 2);
  if (pips.width + g.width + 6 <= available) {
    expect(pips.x + pips.width).toBeLessThanOrEqual(g.x);
    expect(offCentre(p)).toBeLessThanOrEqual(1);
    if (rarity && rarity.y < g.y + g.height) expect(offCentre(rarity)).toBeLessThanOrEqual(1);
  } else {
    expect(g.y).toBeGreaterThanOrEqual(p.y + p.height);
    if (rarity) expect(rarity.y).toBeGreaterThanOrEqual(g.y + g.height);
  }
  await expect(pip).toHaveAttribute('aria-pressed', 'false');
  const opacity = await pip.evaluate((el) => getComputedStyle(el).opacity);
  await pip.click();
  await expect(pip).toHaveAttribute('aria-pressed', 'true');
  await expect(pip).toHaveCSS('opacity', '1');
  expect(opacity).not.toBe('1');
  await noCutText(page, scope + ' app-color-mode', { where: String(width) });
  await noHorizontalScroll(page, String(width));
}

async function openTile(page: Page, tile: Locator, touch: boolean) {
  const art = tile.locator('.ct-art, .tile-art');
  if (touch) {
    await art.tap();
    await expect(page.getByRole('dialog', { name: 'Spellstutter Sprite' })).toBeVisible();
  } else {
    await art.click();
    await expect(tile.locator('.card-info-panel')).toBeVisible();
  }
}

for (const scale of [1, 2] as const) {
  test('deck filters by a colour at 1280px, scale ' + scale, async ({ page, context }, info) => {
    await resize(page, { width: 1280, height: 800 });
    await routeFixtures(page);
    await openRoute(page, context, {
      id: 'deck',
      path: '/deck/' + deck.id,
      ready: DECK_READY,
      signedIn: true,
    });
    await textScale(page, scale);
    const trigger = page.locator('.filters-trigger');
    await trigger.click();
    const panel = page.getByRole('dialog', { name: 'Filters' });
    const blue = panel.locator('[data-chips="colors"]').getByRole('button', { name: 'Blue' });
    await blue.click();
    await expect(blue).toHaveAttribute('aria-pressed', 'true');
    await capture(page, 'deck-colors-' + scale);
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(trigger).toBeFocused();
    // One tile per copy: the four blue Sprites stay, the twelve colorless Islands go.
    const tiles = page.locator('app-card-tile');
    await expect(tiles).toHaveCount(4);
    await openTile(page, tiles.last(), !!info.project.use.hasTouch);
  });
}

for (const [width, scale] of [
  [1280, 1],
  [1280, 2],
  [320, 2],
] as const) {
  test(
    'Add Cards keeps a whole result reachable at ' + width + 'px, scale ' + scale,
    async ({ page, context }, info) => {
      await resize(page, { width, height: width === 320 ? 568 : 800 });
      await routeFixtures(page);
      await page.route('**/api/cards/search*', (r) =>
        r.fulfill({ json: [deck.cards[0].cardDetails] }),
      );
      await openRoute(page, context, {
        id: 'collection-detail',
        path: '/collection/' + binder.id,
        ready: '.card-wrap',
        signedIn: true,
      });
      await textScale(page, scale);
      await page.getByRole('button', { name: /^View:/ }).click();
      await page
        .getByRole('dialog', { name: 'View' })
        .getByRole('button', { name: 'Build' })
        .click();
      const scope = 'app-card-search-panel.is-open';
      const panel = page.locator(scope);
      await expect(panel).toBeVisible();
      await settle(page);
      await pickBlue(page, scope, width);
      await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);
      const result = panel.locator('.result-tile, .result-row').first();
      await expect(result).toBeVisible();
      await settle(page);
      await capture(page, 'add-colors-' + width + '-' + scale);
      const scroll = await panel.evaluate((el) => {
        el.scrollTop = el.scrollHeight;
        return { top: el.scrollTop, overflow: el.scrollWidth - el.clientWidth };
      });
      expect(scroll.overflow).toBe(0);
      if (scale === 1) expect(scroll.top).toBe(0);
      await result.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await capture(page, 'add-end-' + width + '-' + scale);
      // At 100% the list scrolls by itself and is a little shorter than a tile.
      if (width === 1280 && scale === 2) await expect(result).toBeInViewport({ ratio: 1 });
      if (width === 320) {
        // The Build pane is shorter than a row here, so each end is scrolled to in turn.
        for (const part of [result.getByRole('button').last(), result.locator('.result-name')]) {
          await part.evaluate((el) => el.scrollIntoView({ block: 'center' }));
          await expect(part).toBeInViewport({ ratio: 1 });
        }
        await noCutText(page, scope + ' .result-name', { where: 'phone result' });
        await result.locator('.result-art').click();
        await expect(page.getByRole('dialog', { name: /Spellstutter Sprite/ })).toBeVisible();
      } else {
        await openTile(page, result, !!info.project.use.hasTouch);
      }
    },
  );
}
