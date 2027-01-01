import type { Page } from '@playwright/test';
import {
  capture,
  openRoute,
  settle,
  expect,
  fonts,
  noCutText,
  noHorizontalScroll,
  resize,
  routeFixtures,
  settleLayout,
  test,
  textScale,
} from './support/kit';
import { DECK_READY, openAddCards, openDeckDrawer } from './support/deck-page';
import { openSerraAngel } from './support/serra-angel';
import { openFirstCard } from './support/open-card-modal';
import {
  ORACLE,
  signetCard,
  BINDER,
  ROW,
  NONE,
  serve,
  signetRow,
  OLD_FRAME,
  FOIL_ONLY,
  STANDARD,
  REGULAR_ONLY,
  PRINTINGS,
  servePrintings,
  type Server,
} from './support/arcane-signet';

import deck from './fixtures/deck-detail.json';

// MtgEngine#939. A narrow mouse window still uses the desktop geometry tests.
const sizes = [
  { width: 667, height: 375 },
  { width: 740, height: 360 },
  { width: 844, height: 390 },
  { width: 932, height: 430 },
];
const portrait = { width: 375, height: 667 };

test.beforeEach(async ({ page, hasTouch }, info) => {
  // Each test supplies its own viewports. Repeat the touch sweep with forced colours.
  test.skip(!hasTouch || !['phone-landscape', 'forced-colors'].includes(info.project.name));
  await fonts(page, 'dejavu');
  await routeFixtures(page);
});

async function beside(page: Page) {
  const art = (await page.locator('.modal-card-img').boundingBox())!;
  const header = (await page.locator('.modal-drag').boundingBox())!;
  const name = (await page.locator('.modal-card-name').boundingBox())!;
  expect(art.width).toBeGreaterThan(100);
  expect(art.height).toBeCloseTo((art.width * 680) / 488, 1);
  expect(art.y).toBeGreaterThanOrEqual(header.y + header.height);
  expect(art.y + art.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  expect(art.x + art.width).toBeLessThanOrEqual(name.x);
  await expect(page.locator('.modal-card-img')).toBeInViewport({ ratio: 1 });
  return art;
}

for (const scale of [1, 1.25, 2] as const) {
  test(
    'the scan fits and copy controls are reachable at ' + scale * 100 + '% text',
    async ({ page, context }) => {
      await resize(page, sizes[0]);
      await openSerraAngel(page, context);
      await textScale(page, scale);
      const modal = page.locator('.card-modal');
      for (const size of sizes) {
        await resize(page, size);
        await settleLayout(page);
        await modal.evaluate((m) => {
          m.scrollTop = 0;
          m.querySelectorAll('.modal-info-col,.modal-body').forEach((el) => (el.scrollTop = 0));
        });
        const where = size.width + 'x' + size.height + '-' + scale * 100;
        await settleLayout(page);
        await capture(page, 'card-landscape-' + where);
        await noHorizontalScroll(page, where);
        await noCutText(page, '.card-modal', { where });
        expect(
          await modal.evaluate((m) =>
            [m, ...Array.from(m.querySelectorAll('.modal-body,.modal-info-col'))]
              .filter((el) => el.scrollWidth > el.clientWidth)
              .map((el) => el.className),
          ),
        ).toEqual([]);
        const img = modal.locator('.modal-card-img');
        if (scale === 1) {
          const art = await beside(page);
          await img.tap();
          await expect(page.locator('.img-magnifier-lens')).toHaveCount(0);
          for (const selector of [
            '.modal-price',
            '.modal-drag-name',
            '.modal-card-name',
            '.fc-num',
            '.modal-title-btn',
            '.modal-close-btn',
            '.fc-inc',
            '.fc-dec',
            '.fc-add',
          ]) {
            await expect(modal.locator(selector)).toBeInViewport({ ratio: 1 });
          }
          await modal.locator('.chip-select').last().scrollIntoViewIfNeeded();
          await expect(modal.locator('.chip-select').last()).toBeInViewport({ ratio: 1 });
          expect(await img.boundingBox()).toEqual(art);
          expect((await modal.locator('.modal-info-tabs').boundingBox())!.y).toBeLessThan(0);
        } else {
          const art = (await img.boundingBox())!;
          const name = (await modal.locator('.modal-card-name').boundingBox())!;
          const first = modal.locator('.fc-inc');
          // Same column as at 100%, less the divider and the two 8px scan margins.
          const column = Math.min(size.width * 0.34, size.height * 0.66);
          expect.soft(art.width, where).toBeCloseTo(column - 17, 1);
          expect.soft(art.x + art.width, where).toBeLessThanOrEqual(name.x);
          expect.soft((await first.boundingBox())!.y, where).toBeLessThan(art.y + art.height);
          if (scale === 1.25) await expect.soft(first).toBeInViewport({ ratio: 1, timeout: 500 });
        }
        await expect(modal.locator('.modal-price')).toHaveText('$0.22');
        const controls = modal.locator('button:visible, input:visible, a[href]:visible');
        expect(await controls.count()).toBeGreaterThan(10);
        for (const control of await controls.all()) {
          await control.evaluate((el) => el.scrollIntoView({ block: 'center' }));
          await expect(control).toBeInViewport({ ratio: 1, timeout: 1500 });
        }
        const targets = modal.locator(
          '.modal-title-btn,.modal-close-btn,.fc-btn,.fc-add,.modal-info-tab',
        );
        expect(await targets.count()).toBe(10);
        expect(
          await targets.evaluateAll((els) =>
            els
              .filter((el) => {
                const b = el.getBoundingClientRect();
                return b.width < 44 || b.height < 44;
              })
              .map((el) => el.className),
          ),
        ).toEqual([]);
      }
    },
  );
}

test('rotation keeps the selected tab, printing and pending count', async ({ page, context }) => {
  await resize(page, portrait);
  const counts = { ...NONE, quantity: 1 };
  const server: Server = { rows: [signetRow(counts)], writes: [] };
  await openFirstCard(
    page,
    context,
    'collection',
    () => [OLD_FRAME],
    (row) => ({ ...row, ...signetRow(counts) }),
  );
  // Replace the opener's static rows before editing so a refetch sees the saved count.
  await serve(page, server);
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  const url = '**/api/collections/' + BINDER + '/cards/' + ROW;
  await page.route(url, async (route) => {
    await held;
    await route.fallback();
  });
  const request = page.waitForRequest(url);
  const modal = page.locator('.card-modal');
  await modal.locator('.fc-inc').tap();
  const put = await request;
  expect(put.method()).toBe('PUT');
  expect(put.postDataJSON()).toEqual({
    quantity: 2,
    quantityFoil: 0,
    seen: { board: 'main', quantity: 1, quantityFoil: 0, quantityEtched: 0 },
  });
  const tab = modal.getByRole('tab', { name: 'Rulings' });
  await tab.tap();
  try {
    for (const size of [sizes[0], sizes[3], portrait]) {
      await resize(page, size);
      await settleLayout(page);
      await expect(tab).toHaveAttribute('aria-selected', 'true');
      await expect(modal.locator('.modal-rulings-empty')).toHaveText('No rulings for this card.');
      await expect(modal.locator('.modal-card-img')).toHaveAttribute(
        'src',
        OLD_FRAME.imageUriLarge,
      );
      await expect(modal.locator('.fc-num')).toHaveText('2');
      if (size !== portrait) await beside(page);
    }
  } finally {
    release();
  }
  await expect.poll(() => server.writes.length).toBe(1);
  await expect(modal.locator('.fc-num')).toHaveText('2');
});

for (const [front, back] of [
  ['Who // What // When // Where // Why', ''],
  ['Asmoranomardicadaistinaculdacar', ''],
  ['Kuja, Genome Sorcerer', 'Trance Kuja, Fate Defied'],
]) {
  test(front + ' fits between safe edges', async ({ page, context }) => {
    await resize(page, sizes[0]);
    const name = back ? front + ' // ' + back : front;
    await openFirstCard(
      page,
      context,
      'collection',
      (own) => [own],
      (row) => ({
        ...row,
        cardDetails: {
          ...row.cardDetails,
          name,
          imageUriNormalBack: back
            ? String(row.cardDetails['imageUriNormal']).replace('/front/', '/back/')
            : null,
        },
      }),
    );
    await page.evaluate(() => {
      const s = document.documentElement.style;
      s.setProperty('--safe-left', '44px');
      s.setProperty('--safe-right', '44px');
    });
    await settleLayout(page);
    await beside(page);
    await expect(page.locator('.modal-drag-name')).toHaveText(front);
    const flip = page.locator('.modal-flip-btn');
    await expect(flip).toHaveCount(back ? 1 : 0);
    if (back) {
      await flip.tap();
      await expect(page.locator('.modal-drag-name')).toHaveText(back);
      await expect(page.locator('.modal-card-img')).toHaveAttribute('src', /\/back\//);
    }
    for (const size of [sizes[0], sizes[3]]) {
      await resize(page, size);
      await settleLayout(page);
      await noCutText(page, '.modal-drag');
      const art = await beside(page);
      expect(art.x).toBeGreaterThanOrEqual(44);
      const close = (await page.locator('.modal-close-btn').boundingBox())!;
      expect(close.x + close.width).toBeLessThanOrEqual(size.width - 44);
      await textScale(page, 2);
      await noCutText(page, '.card-modal');
      await noHorizontalScroll(page, front);
      await textScale(page, 1);
    }
  });
}

test('the deck puts both copy actions beside the scan', async ({ page, context }) => {
  await resize(page, sizes[0]);
  await openFirstCard(page, context, 'deck');
  await beside(page);
  const buttons = page.locator('.card-modal .fc-stepper button');
  await expect(buttons).toHaveCount(2);
  for (const button of await buttons.all()) {
    await expect(button).toBeInViewport({ ratio: 1 });
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  const [add, remove] = await buttons.evaluateAll((els) =>
    els.map((e) => e.getBoundingClientRect().top),
  );
  expect.soft(remove).toEqual(add);
  for (const scale of [1, 2] as const) {
    await textScale(page, scale);
    await noCutText(page, '.card-modal');
    await expect(buttons.first()).toHaveAccessibleName('Remove a regular copy');
    await expect(buttons.last()).toHaveAccessibleName('Add a regular copy');
    for (const label of await page.locator('.card-modal .fc-add span').all()) {
      await expect(label).toHaveCSS('opacity', '1');
      expect(await label.evaluate((el) => el.clientWidth >= el.scrollWidth)).toBe(true);
    }
  }
  // 640 x 360, the common Android size sideways, still has room for one row at 200%.
  await resize(page, { width: 640, height: 360 });
  await settleLayout(page);
  await noCutText(page, '.card-modal');
  const tops = await buttons.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top));
  expect.soft(tops[1], 'one row at 640').toEqual(tops[0]);
  await resize(page, sizes[0]);
  // Safe edges narrow the column but the stepper still stays together.
  await page.evaluate(() => {
    for (const edge of ['left', 'right'])
      document.documentElement.style.setProperty('--safe-' + edge, '44px');
  });
  await settleLayout(page);
  await noCutText(page, '.card-modal');
  expect((await buttons.last().boundingBox())!.y).toBe((await buttons.first().boundingBox())!.y);
});

test('the binder lines up Language and fits all five tabs with a ruling count', async ({
  page,
  context,
}) => {
  await resize(page, sizes[0]);
  await page.route('**/api/cards/*/rulings', (route) =>
    route.fulfill({
      json: Array.from({ length: 12 }, (_, i) => ({
        source: 'wotc',
        publishedAt: '2025-12-01',
        comment: 'Ruling ' + i,
      })),
    }),
  );
  await openSerraAngel(page, context);
  const tabs = page.locator('.modal-info-tab');
  await expect(tabs).toHaveText(['Details', 'Rulings (12)', 'Prices', 'History', 'Owned details']);
  const language = page.getByText('Language', { exact: true }).last();
  expect
    .soft((await language.boundingBox())!.x)
    .toBeCloseTo((await page.locator('.modal-card-name').boundingBox())!.x, 0);
  expect.soft((await tabs.last().boundingBox())!.y).toEqual((await tabs.first().boundingBox())!.y);
  await expect(tabs.last()).toBeInViewport({ ratio: 1, timeout: 1000 });
});

test('price follows the actual title text inside both safe edges', async ({ page, context }) => {
  await resize(page, sizes[3]);
  await openSerraAngel(page, context);
  for (const inset of [0, 44]) {
    const distances = await page.locator('.modal-drag').evaluate((bar, px) => {
      for (const side of ['left', 'right'])
        document.documentElement.style.setProperty('--safe-' + side, px + 'px');
      const range = document.createRange();
      range.selectNodeContents(bar.querySelector('.modal-drag-name')!);
      const chip = bar.querySelector('.modal-added-chip')!.getBoundingClientRect();
      return [
        bar.querySelector('.modal-price')!.getBoundingClientRect().left -
          range.getBoundingClientRect().right,
        bar.querySelector('.modal-title-actions')!.getBoundingClientRect().left - chip.right,
      ];
    }, inset);
    for (const gap of distances) {
      expect.soft(gap).toBeGreaterThanOrEqual(6);
      expect.soft(gap).toBeLessThanOrEqual(20);
    }
    await noCutText(page, '.modal-drag');
  }
});

test('rotation keeps the focused copy control and the selected reading tab in view', async ({
  page,
  context,
}) => {
  await resize(page, portrait);
  await openSerraAngel(page, context);
  const inc = page.locator('.card-modal .fc-inc');
  await inc.focus();
  for (const size of [sizes[0], portrait]) {
    await resize(page, size);
    await settleLayout(page);
    await expect.soft(inc).toBeFocused({ timeout: 600 });
    await expect.soft(inc).toBeInViewport({ ratio: 1, timeout: 600 });
  }
  const tab = page.getByRole('tab', { name: 'Rulings' });
  await tab.tap();
  for (const size of [sizes[0], portrait]) {
    await resize(page, size);
    await settleLayout(page);
    await expect.soft(tab).toBeInViewport({ ratio: 1, timeout: 600 });
    await expect
      .soft(page.locator('.modal-rulings-empty'))
      .toBeInViewport({ ratio: 1, timeout: 600 });
  }
});

for (const host of ['suggestions', 'add']) {
  test(
    host + ' preview keeps a full-size touch action from portrait to landscape',
    async ({ page, context }) => {
      await resize(page, portrait);

      const card = { ...signetCard(), cardId: ORACLE };
      const commanderOracleId = deck.cards[0].oracleId;
      await page.route('**/api/decks/' + deck.id, (r) =>
        r.fulfill({ json: { ...deck, format: 'commander', commanderOracleId } }),
      );
      const search = '(name:"Arcane Signet" or o:"Arcane Signet")';
      await page.route('**/api/cards/search*', (r) =>
        r.fulfill({
          json: new URL(r.request().url()).searchParams.get('q') === search ? [card] : [],
        }),
      );
      await page.route('**/api/cards/sets', (r) => r.fulfill({ json: [] }));
      await page.route('**/api/cards/' + ORACLE + '/printings', (r) =>
        r.fulfill({ json: [OLD_FRAME] }),
      );
      await page.route('**/api/decks/suggestions/stream', (r) =>
        r.request().postDataJSON().commanderOracleId === commanderOracleId
          ? r.fulfill({
              contentType: 'text/event-stream',
              body:
                'event: final\ndata: ' +
                JSON.stringify({
                  latestSet: [
                    {
                      card,
                      name: 'Arcane Signet',
                      score: 82,
                      reason: 'Ramp',
                      scryfallId: OLD_FRAME.scryfallId,
                    },
                  ],
                  topSynergy: [],
                  gameChangers: [],
                }) +
                '\n\n',
            })
          : r.fulfill({ status: 400 }),
      );
      await openRoute(page, context, {
        id: 'deck-detail',
        path: '/deck/' + deck.id,
        ready: DECK_READY,
        signedIn: true,
      });
      if (host === 'add') {
        if (!(await page.locator('app-card-search-panel.is-open').isVisible()))
          await openAddCards(page);
        const query = page.waitForRequest(
          (req) =>
            req.url().includes('/api/cards/search') &&
            new URL(req.url()).searchParams.get('q') === search,
        );
        await page.locator('app-card-search-panel.is-open .search-input').fill('Arcane Signet');
        await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);
        await page.locator('.result-art').first().click({ timeout: 10000 });
        expect((await query).method()).toBe('GET');
      } else {
        const stream = page.waitForRequest('**/api/decks/suggestions/stream');
        await openDeckDrawer(page, 'suggest');
        await page.locator('.sugg-generate-btn').click();
        const request = await stream;
        expect(request.method()).toBe('POST');
        expect(request.postDataJSON().commanderOracleId).toBe(commanderOracleId);
        await page.locator('.sugg-card').first().click({ timeout: 10000 });
      }
      await page.locator('.card-modal').waitFor();
      await settle(page);
      const btn = page.locator('.card-modal .fc-add');
      // In the app's face, not the system's (MtgEngine#1012).
      const face = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
      expect.soft(await btn.evaluate((el) => getComputedStyle(el).fontFamily)).toBe(face);
      expect.soft((await btn.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await resize(page, sizes[0]);
      await settleLayout(page);
      await beside(page);
      await expect(btn).toBeInViewport({ ratio: 1 });
      const row = (await page.locator('.modal-name-row').boundingBox())!;
      expect.soft((await btn.boundingBox())!.width).toBeCloseTo(row.width, 0);
      for (const scale of [1, 2] as const) {
        await textScale(page, scale);
        await noHorizontalScroll(page, host);
        await noCutText(page, '.card-modal');
        await btn.scrollIntoViewIfNeeded();
        await expect(btn).toBeInViewport({ ratio: 1 });
        expect((await btn.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
    },
  );
}

const priced = [
  { ...OLD_FRAME, prices: { usd: 2, usdFoil: 5 } },
  { ...STANDARD, prices: { usd: 3, usdFoil: 6 } },
  { ...FOIL_ONLY, prices: { usd: null, usdFoil: 7 } },
];

test('the deck quotes a foil-only printing without comparing it to the regular copy', async ({
  page,
  context,
}) => {
  await resize(page, sizes[0]);
  const first = {
    ...deck.cards[0],
    oracleId: ORACLE,
    scryfallId: OLD_FRAME.scryfallId,
    quantity: 1,
    priceUsdAtAdd: 1,
    cardDetails: { ...signetCard(), cardId: ORACLE, prices: priced[0].prices },
  };
  const path = '**/api/decks/' + deck.id;
  await page.route(path, (r) =>
    r.request().method() === 'GET'
      ? r.fulfill({ json: { ...deck, cards: [first] } })
      : r.fallback(),
  );
  const request = page.waitForRequest(path);
  const prints = page.waitForRequest('**/api/cards/' + ORACLE + '/printings');
  await openFirstCard(page, context, 'deck', () => priced);
  expect((await request).method()).toBe('GET');
  expect((await prints).method()).toBe('GET');
  const modal = page.locator('.card-modal');
  await modal.getByRole('tab', { name: 'Prices' }).tap();
  await expect(modal.locator('.owned-now')).toContainText('$2.00');
  const history = page.waitForRequest(
    '**/api/cards/printings/' + FOIL_ONLY.scryfallId + '/price-history?days=90',
  );
  await modal.locator('.price-row[title="Foundations Commander #1"]').tap();
  expect((await history).method()).toBe('GET');
  await expect(modal.locator('.price-row.is-viewed .price-row-foil')).toContainText('$7.00');
  await expect.soft(modal.locator('.modal-price')).toHaveText('Foil $7.00', { timeout: 1000 });
  await expect(modal.locator('.modal-owned-box')).toHaveCount(0, { timeout: 1000 });
});

test('foil rows stay inside the Prices scroller through both turns', async ({ page, context }) => {
  await resize(page, portrait);
  await openFirstCard(
    page,
    context,
    'collection',
    () => priced,
    (row) => ({
      ...row,
      ...signetRow({ ...NONE, quantityFoil: 1 }),
      cardDetails: { ...signetCard(), cardId: ORACLE, prices: priced[0].prices },
      priceUsdFoilAtAdd: 3,
    }),
  );
  const tab = page.getByRole('tab', { name: 'Prices' });
  await tab.tap();
  await expect(page.locator('.price-row-foil .sr-only')).toHaveText(['Foil', 'Foil', 'Foil']);
  for (const size of [sizes[0], portrait]) {
    await resize(page, size);
    await settleLayout(page);
    await expect(tab).toBeInViewport({ ratio: 1 });
    const modal = page.locator('.card-modal');
    expect
      .soft(
        await modal.evaluate((m) => ({
          title: m.querySelector('.modal-drag')!.getBoundingClientRect().top,
          scroll: m.scrollTop,
          extra: m.scrollHeight - m.clientHeight,
        })),
        String(size.width),
      )
      .toEqual({ title: 0, scroll: 0, extra: 0 });
    await expect
      .soft(modal.getByRole('combobox', { name: 'Price finish: Foil' }))
      .toBeVisible({ timeout: 500 });
    await capture(page, 'prices-rotated-' + size.width);
  }
});

test('missing art stays in its column and leaves Add to Main uncovered', async ({
  page,
  context,
}) => {
  await resize(page, sizes[3]);
  await page.route('https://cards.scryfall.io/**', (r) => r.abort());
  await openFirstCard(page, context, 'deck');
  const placeholder = page.locator('.modal-scan.no-cover');
  await expect(placeholder).toBeVisible();
  const add = page.getByRole('button', { name: 'Add to Main' });
  await expect(add).toBeInViewport({ ratio: 1 });
  await capture(page, 'deck-missing-932');
  const art = (await placeholder.boundingBox())!;
  const action = (await add.boundingBox())!;
  expect.soft(art.x + art.width).toBeLessThanOrEqual(action.x);
  expect.soft(art.y + art.height).toBeLessThanOrEqual(sizes[3].height);
  expect(
    await add.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      return [1, rect.width / 2, rect.width - 1].every((dx) =>
        el.contains(document.elementFromPoint(rect.x + dx, rect.y + rect.height / 2)),
      );
    }),
  ).toBe(true);
});

test('a missing price in the Prices tab never scrolls the window itself', async ({
  page,
  context,
}) => {
  const set = PRINTINGS.map((p, i) => ({ ...p, prices: i ? { usd: 1 } : null }));
  await servePrintings(page, set);
  await resize(page, sizes[0]);
  await openFirstCard(
    page,
    context,
    'collection',
    () => set,
    (row) => ({ ...row, scryfallId: set[0].scryfallId }),
  );
  await page.getByRole('tab', { name: 'Prices' }).click();
  await page.locator('.prices-missing').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await settleLayout(page);

  expect((await page.locator('.modal-drag').boundingBox())!.y).toBe(0);
});

const usd = (regular: number | null, foil: number | null) => ({ usd: regular, usdFoil: foil });

test('the finish menu offers only what a regular-only printing comes in', async ({
  page,
  context,
}) => {
  await resize(page, sizes[0]);
  const set = [{ ...REGULAR_ONLY, prices: usd(1.5, null) }, priced[1]];
  await openFirstCard(
    page,
    context,
    'collection',
    () => set,
    (row) => ({ ...row, ...signetRow({ ...NONE, quantity: 1 }, REGULAR_ONLY) }),
  );
  await page.getByRole('tab', { name: 'Prices' }).tap();
  const box = page.locator('.modal-owned-box');
  // One finish is not a choice: plain text, no dropdown (MtgEngine#1012).
  await expect(box.locator('.owned-row').first()).toHaveText(/^Finish\s*Regular$/);
  await expect(box.getByRole('combobox')).toHaveCount(0);
  await capture(page, 'finish-menu-667');
});

test('an unpinned deck row is compared on the default printing only', async ({ page, context }) => {
  await resize(page, sizes[0]);
  const set = [priced[0], priced[1]];
  const first = {
    ...deck.cards[0],
    oracleId: ORACLE,
    scryfallId: null,
    quantity: 1,
    priceUsdAtAdd: 1,
    cardDetails: {
      ...signetCard(),
      cardId: ORACLE,
      // The API names the shown printing by ID, set and number together (MtgEngine#1180).
      scryfallId: STANDARD.scryfallId,
      setCode: STANDARD.setCode,
      collectorNumber: STANDARD.collectorNumber,
      prices: priced[1].prices,
    },
  };
  await page.route('**/api/decks/' + deck.id, (r) =>
    r.request().method() === 'GET'
      ? r.fulfill({ json: { ...deck, cards: [first] } })
      : r.fallback(),
  );
  await openFirstCard(page, context, 'deck', () => set);
  const modal = page.locator('.card-modal');
  await modal.getByRole('tab', { name: 'Prices' }).tap();
  // The window opens on the row's default printing, though the list begins with a newer one.
  await expect(modal.locator('.price-row.is-viewed')).toHaveAttribute('title', /#283/);
  await expect(modal.locator('.owned-now')).toContainText('$3.00');
  await capture(page, 'unpinned-default-667');
  await modal.locator('.price-row[title*="#589"]').tap();
  await capture(page, 'unpinned-other-667');
  await expect(modal.locator('.modal-owned-box')).toHaveCount(0);
});

test('a turn keeps the row being read, and the turn back returns to it', async ({
  page,
  context,
}) => {
  const many = Array.from({ length: 18 }, (_, i) => ({
    ...STANDARD,
    scryfallId: STANDARD.scryfallId.slice(0, -2) + (10 + i),
    collectorNumber: String(300 + i),
    prices: usd(2 + i, 4),
  }));
  await resize(page, sizes[0]);
  await openFirstCard(
    page,
    context,
    'collection',
    () => many,
    (row) => ({ ...row, ...signetRow({ ...NONE, quantity: 1 }), scryfallId: many[0].scryfallId }),
  );
  const tab = page.getByRole('tab', { name: 'Prices' });
  await tab.tap();
  await page
    .locator('.price-row')
    .nth(12)
    .evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await settleLayout(page);
  await expect(tab).not.toBeInViewport();
  const first = () =>
    page.evaluate(() => {
      const column = document.querySelector('.modal-info-col')!.getBoundingClientRect();
      const row = Array.from(document.querySelectorAll('.price-row')).find(
        (r) => r.getBoundingClientRect().top >= column.top - 1,
      )!;
      return { title: row.getAttribute('title')!, y: row.getBoundingClientRect().top };
    });
  const before = await first();
  await capture(page, 'turn-before-667');
  await resize(page, portrait);
  await settleLayout(page);
  const row = page.locator(`.price-row[title="${before.title}"]`);
  await expect.soft(row).toBeInViewport({ ratio: 1, timeout: 1000 });
  await capture(page, 'turn-portrait-375');
  await resize(page, sizes[0]);
  await settleLayout(page);
  await expect.soft.poll(async () => (await first()).title, { timeout: 1000 }).toBe(before.title);
  expect(Math.abs((await first()).y - before.y)).toBeLessThanOrEqual(2);
  await capture(page, 'turn-back-667');
});
