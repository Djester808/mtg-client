import {
  BINDER,
  NONE,
  ROW,
  serve,
  servePrintings,
  signetCard,
  signetRow,
} from './support/arcane-signet';
import deck from './fixtures/deck-detail.json';
import {
  test,
  expect,
  resize,
  openScreen,
  settleLayout,
  settle,
  openRoute,
  routeFixtures,
  textScale,
  noHorizontalScroll,
  capture,
  findContrast,
} from './support/kit';
import { DECK_READY, openRules } from './support/deck-page';
import type { Locator, BrowserContext, Page } from '@playwright/test';

test.beforeEach(async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await page.route('https://svgs.scryfall.io/**', (r) =>
    r.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><circle cx="5" cy="5" r="5"/></svg>',
    }),
  );
  await page.route('**/value-history*', (r) => r.fulfill({ json: [] }));
});

for (const host of ['binder', 'deck'] as const)
  test(host + ' chosen set fits on phones', async ({ page, context }) => {
    await page.route('**/api/cards/search*', (r) => r.fulfill({ json: [] }));
    const setName = 'Adventures in the Forgotten Realms Promos';
    await page.route('**/api/cards/sets', (r) =>
      r.fulfill({
        json: [{ code: 'PAFR', name: setName, cardCount: 1, releasedAt: '2021-07-23' }],
      }),
    );
    await resize(page, { width: 375, height: 667 });
    if (host === 'binder') await openScreen(page, context, host);
    else await openDeck(page, context);
    await page.locator(host === 'binder' ? '.header-actions .add-btn' : '.header-add-btn').click();
    const panel = page.locator('app-card-search-panel.is-open');
    await expect(panel).toBeVisible();
    const toggle = panel.locator('.fx-toggle');
    if (await toggle.isVisible()) await toggle.click();
    await settleLayout(page);
    await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);

    const set = panel.locator('app-set-picker .asm-btn');
    await set.click();
    await page.locator('.asm-menu [role=option]').nth(1).click();
    const name = set.locator('.asm-label');
    await expect(name).toHaveText(setName);
    for (const [width, scale] of [
      [375, 1],
      [640, 1],
      [375, 1.6],
      [320, 2],
    ] as const) {
      await resize(page, { width, height: 667 });
      await textScale(page, scale);
      await settleLayout(page);
      await set.scrollIntoViewIfNeeded();
      // Large text on a phone shows the code, on one line; the accessible name keeps both.
      await expect(name).toHaveText(scale > 1 ? 'PAFR' : setName);
      await expect(set).toHaveAccessibleName('Set: PAFR · ' + setName);
      await capture(page, host + '-chosen-' + width + (scale === 1.6 ? '-160' : ''));
      if (width === 375 && scale === 1) {
        const chips = panel.locator('.fx-cmc button');
        await expect(chips).toHaveCount(8);
        const tops = await chips.evaluateAll((buttons) =>
          buttons.map((button) => button.getBoundingClientRect().top),
        );
        expect(new Set(tops).size).toBe(1);
        const bottom = await chips
          .first()
          .evaluate((button) => button.getBoundingClientRect().bottom);
        expect(
          await name.evaluate((n) => n.closest('button')!.getBoundingClientRect().top),
        ).toBeGreaterThanOrEqual(bottom);
      }
      await expect(name).toHaveCSS('white-space', 'normal');
      expect(
        await name.evaluate((n) =>
          [n, n.parentElement!, n.closest('button')!]
            .filter(
              (e) =>
                e.clientWidth === 0 ||
                e.scrollWidth > e.clientWidth ||
                e.scrollHeight > e.clientHeight,
            )
            .map(
              (e) =>
                `${e.className}: ${e.scrollWidth}x${e.scrollHeight} in ${e.clientWidth}x${e.clientHeight}`,
            ),
        ),
        `${width} at ${scale}`,
      ).toEqual([]);
      await noHorizontalScroll(page, host);
    }
  });

for (const scheme of ['light', 'dark'] as const)
  test('forced ' + scheme + ' set symbols have their own canvas', async ({ page, context }) => {
    await openScreen(page, context, 'binder');
    await page.locator('.header-actions .add-btn').click();
    const panel = page.locator('app-card-search-panel.is-open');
    await expect(panel).toBeVisible();
    await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);
    await panel.locator('app-set-picker .asm-btn').click();
    await page.locator('.asm-menu [role=option]').nth(1).click();
    await panel.locator('app-set-picker .asm-btn').click();
    const icon = page.locator('.asm-menu [role=option].is-active app-set-icon img');
    await expect(icon).toHaveCSS('filter', 'invert(0.88)');
    await page.emulateMedia({ forcedColors: 'active', colorScheme: scheme });
    await expect(icon).toHaveCSS('filter', scheme === 'light' ? 'none' : 'invert(1)');
    await expect(icon).toHaveCSS('opacity', '1');
    await expect(icon.locator('..')).toHaveCSS(
      'background-color',
      scheme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(0, 0, 0)',
    );
  });

async function hover(button: Locator) {
  await button.scrollIntoViewIfNeeded();
  await settle(button.page());
  const before = await button.boundingBox();
  await button.hover();
  await settle(button.page());
  expect(await button.boundingBox()).toEqual(before);
  await expect(button).toHaveCSS('background-color', 'rgb(50, 50, 58)');
  await expect(button).toHaveCSS('box-shadow', 'rgb(196, 184, 168) 0px 0px 0px 1px inset');
}
test('finish hover outlines the count', async ({ page, context }) => {
  await page.route('**/api/preferences', (r) => r.fulfill({ json: {} }));
  const width = 240;
  await serve(page, { rows: [signetRow({ ...NONE, quantityFoil: 2 })], writes: [] });
  await servePrintings(page);
  await page.route('**/api/cards/search*', (r) => r.fulfill({ json: [signetCard()] }));
  await openRoute(page, context, {
    id: 'collection-detail',
    path: '/collection/' + BINDER,
    ready: '.card-wrap',
    signedIn: true,
  });
  const tile = page.locator(`.card-wrap[data-card-id="${ROW}"] .card-tile`);
  await expect(tile).toBeVisible();
  await tile.evaluate((el, w) => {
    el.closest<HTMLElement>('.card-grid')!.style.gridTemplateColumns = '1fr';
    (el as HTMLElement).style.width = w + 'px';
    el.scrollIntoView({ block: 'end' });
  }, width);
  // Keep the strip raised even when check moves the mouse away.
  await tile.locator('.card-open').focus();
  // Focus on the card alone no longer lifts its tile (MtgEngine#1158), so the pointer goes to the
  // card first: the tile lifts, and the button is then measured against its own hover.
  await tile.hover({ position: { x: 12, y: 60 } });
  await hover(tile.locator('.fc-pick'));
});
async function openDeck(page: Page, context: BrowserContext) {
  await routeFixtures(page);
  const [sprite, land] = deck.cards;
  const legality = {
    isLegal: false,
    issues: [],
    cards: [
      {
        oracleId: sprite.oracleId,
        name: sprite.cardDetails.name,
        copies: 2,
        issues: ['TooManyCopies', 'Banned', 'ColorIdentity'],
        outsideColors: ['U'],
      },
    ],
  };
  const commander = {
    ...land,
    quantity: 1,
    cardDetails: {
      ...land.cardDetails,
      name: 'Tymna the Weaver',
      cardTypes: ['Creature'],
      supertypes: ['Legendary'],
    },
  };
  await page.route('**/api/decks/' + deck.id, (r) =>
    r.fulfill({
      json: {
        ...deck,
        format: 'commander',
        commanderOracleId: commander.oracleId,
        cards: [commander, sprite],
        legality,
      },
    }),
  );
  await page.route('**/api/decks/mana-tune', (r) =>
    r.fulfill({ json: { advice: [], landSuggestions: [] } }),
  );
  await openRoute(page, context, {
    id: 'commander-deck',
    path: '/deck/' + deck.id,
    ready: DECK_READY,
    signedIn: true,
  });
}
test('hovered rule problems keep readable text in high contrast', async ({ page, context }) => {
  await openDeck(page, context);
  await page.evaluate(() => document.documentElement.classList.add('high-contrast'));
  const panel = await openRules(page);
  const controls = panel.locator('button.status-name, button.status-fix:not(.is-icon)');
  await expect(controls.first()).toBeVisible();
  for (const control of await controls.all()) {
    await control.hover();
    await settle(page);
    expect
      .soft(await findContrast(page, '.side-panel.is-open .status-problems', { minText: 1 }))
      .toEqual([]);
  }
});
