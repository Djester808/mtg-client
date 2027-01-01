import type { Page, BrowserContext } from '@playwright/test';
import {
  test,
  expect,
  fonts,
  textScale,
  sweep,
  ctlHeight,
  capture,
  noClippedControls,
  noOverlappingText,
  noCutText,
  openRoute,
  openScreen,
  openDialog,
  routeFixtures,
  settleLayout,
  resize,
} from './support/kit';
import { servePrintings, signetCard, ORACLE, OLD_FRAME } from './support/arcane-signet';
import { DECK_READY, openAddCards, openCommander, openDeckDrawer } from './support/deck-page';
import { openDeckView } from './support/deck-view';
import deck from './fixtures/deck-detail.json';
import { ROUTES } from './routes';

const widths = [320, 375, 900, 1280, 1920];
const scales = [1, 1.6, 2] as const;
const setName = 'Adventures in the Forgotten Realms Promos';
const panel = 'app-card-search-panel.is-open';
test.beforeEach(async ({ page }, info) => {
  test.skip(!['desktop-1280', 'se-375'].includes(info.project.name));

  await routeFixtures(page);
  await page.route('**/api/cards/search*', (r) => r.fulfill({ json: [signetCard()] }));
  await page.route('**/api/cards/sets', (r) =>
    r.fulfill({ json: [{ code: 'PAFR', name: setName, cardCount: 1, releasedAt: '2021-07-23' }] }),
  );
  await servePrintings(page);
});
async function openDeck(page: Page, context: BrowserContext, commander = false, inDeck = true) {
  const [first, land] = deck.cards;
  const card = signetCard();
  const row = { ...first, cardDetails: card, oracleId: ORACLE, scryfallId: OLD_FRAME.scryfallId };
  await page.route('**/api/decks/' + deck.id, (r) =>
    r.fulfill({
      json: {
        ...deck,
        format: 'commander',
        commanderOracleId: commander ? null : first.oracleId,
        cards: inDeck ? [first, land, row] : [first, land],
      },
    }),
  );
  await openRoute(page, context, {
    id: 'control-sizes',
    path: '/deck/' + deck.id,
    ready: DECK_READY,
    signedIn: true,
  });
}
async function advance(page: Page) {
  await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);
}
function target(width: number) {
  return ctlHeight(test.info().project.use.hasTouch, width);
}
async function shot(page: Page, name: string, selector: string) {
  await capture(page, test.info().project.name + '-' + name, page.locator(selector).first());
}

// The deck page's filters are the collection's panel: 'binder' covers it.
for (const host of ['home', 'binder', 'add']) {
  test(host + ' keeps symbols inside separate chips', async ({ page, context }) => {
    if (host === 'home') await openRoute(page, context, ROUTES.find((r) => r.id === 'home')!);
    else await openScreen(page, context, 'binder');
    await fonts(page, 'dejavu');
    if (host === 'binder') await openDialog(page, 'Filters');
    if (host === 'add') await page.locator('.header-actions .add-btn').click();
    const scope =
      host === 'home' ? 'app-home' : host === 'binder' ? 'app-collection-filters' : panel;
    const chips = page.locator(scope + ' .color-chip');
    async function reveal() {
      if (!(await chips.first().isVisible())) {
        const toggle = page.locator(scope + ' .fx-toggle[aria-expanded=false]');
        if (await toggle.isVisible()) await toggle.click();
        await settleLayout(page);
      }
      await expect(chips.first()).toBeVisible();
    }
    const ratios = new Map<number, number>();
    await reveal();
    if (host === 'add') {
      await advance(page);
      if (test.info().project.name === 'desktop-1280') {
        await settleLayout(page);
        const filters = page.locator(panel + ' app-filter-facets');
        await capture(page, 'drawer-branch', filters);
        expect(
          await filters.locator('.fx-cmc, .set-trigger').evaluateAll((es) =>
            es.map((e) => {
              const { x, y, width, height } = e.getBoundingClientRect();
              return [x, y, width, height];
            }),
          ),
        ).toEqual([
          // The drawer lies over the board and starts below the toolbar, 74 px lower than
          // when it stood beside a narrowed one (MtgEngine#1158).
          [883.34375, 601.984375, 263.96875, 24],
          [1182.34375, 601.984375, 81.359375, 24],
        ]);
      }
      await page.locator(panel + ' .set-trigger').click();
      await page
        .locator(panel + ' .set-option')
        .first()
        .click();
      await expect(page.locator(panel + ' .set-trigger-name')).toHaveText(setName);
    }
    await sweep(page, {
      widths,
      scales: [...scales],
      each: async ({ width, scale, where }) => {
        await reveal();
        if (width === test.info().project.use.viewport!.width && scale === 2) {
          await chips.first().click();
          await expect(chips.first()).toHaveAttribute('aria-pressed', 'true');
          await shot(page, host + '-pips', scope + ' .chip-row:has(.color-chip)');
          await chips.first().click();
          if (host === 'add') {
            await expect(page.locator(panel + ' .set-trigger-code')).toHaveText('PAFR');
            await shot(page, 'set', panel + ' .set-trigger');
          }
        }
        if (host === 'add' && width < 640)
          expect
            .soft(
              await page
                .locator(panel + ' .set-trigger-name')
                .evaluate((e) => getComputedStyle(e).textAlign),
              where,
            )
            .toBe('left');
        const boxes = await chips.evaluateAll((els) =>
          els.map((e) => {
            const b = e.getBoundingClientRect(),
              i = e.querySelector('.ms')!.getBoundingClientRect();
            return {
              font: parseFloat(getComputedStyle(e.querySelector('.ms')!).fontSize),
              ratio: i.width / b.width,
              x: b.x,
              y: b.y,
              w: b.width,
              h: b.height,
              inside:
                i.left >= b.left && i.top >= b.top && i.bottom <= b.bottom && i.right <= b.right,
            };
          }),
        );
        // The desktop deck menu only lists colours present in this deck.
        expect(boxes.length).toBe(host === 'deck' && width >= 640 ? 2 : 7);
        if (host !== 'binder') {
          if (scale === 1) {
            ratios.set(width, boxes[0].ratio);
            if (width < 640) expect.soft(boxes[0].font, where).toBe(17);
          }
          if (scale === 2 && width >= 640)
            expect.soft(boxes[0].ratio, where).toBeCloseTo(ratios.get(width)!, 2);
        }
        if (host === 'add' && width >= 640)
          await noCutText(page, panel + ' .set-trigger', { where });
        expect
          .soft(
            boxes.every(
              (b, n) =>
                b.inside &&
                boxes
                  .slice(n + 1)
                  .every((c) => Math.abs(c.x - b.x) >= b.w || Math.abs(c.y - b.y) >= b.h),
            ),
            where + JSON.stringify(boxes),
          )
          .toBe(true);
        if (width === 375 && scale === 2)
          expect(new Set(boxes.map((b) => b.y)).size, where).toBe(1);
        if (scale === 1)
          expect
            .soft([...new Set(boxes.flatMap((b) => [b.w, b.h]))], where)
            .toEqual([host === 'binder' ? target(width) : width < 640 ? 24 : 23]);
        await noOverlappingText(page, scope + ' .chip-row:has(.color-chip)', { where });
      },
    });
  });
}

for (const host of ['fit', 'rows', 'tile', 'modal', 'commander', 'mana', 'suggestions']) {
  test(host + ' uses control height and shows whole printing', async ({ page, context }, info) => {
    // Deck Build draws its own result tiles (MtgEngine#853). The printing picker is checked on rows.
    const build = host === 'tile';
    if (build) await resize(page, { width: 1280, height: 800 });
    const suggestion = {
      name: 'Arcane Signet',
      card: signetCard(),
      score: 82,
      reason: 'Ramp',
      scryfallId: OLD_FRAME.scryfallId,
    };
    await page.route('**/api/decks/mana-tune', (r) =>
      r.fulfill({
        json: {
          advice: [],
          landSuggestions: [
            {
              name: 'Island',
              card: deck.cards[1].cardDetails,
              reason: 'Blue',
              scryfallId: deck.cards[1].scryfallId,
            },
          ],
        },
      }),
    );
    await page.route('**/api/decks/suggestions/stream', (r) =>
      r.fulfill({
        contentType: 'text/event-stream',
        body:
          'event: final\ndata: ' +
          JSON.stringify({ latestSet: [suggestion], topSynergy: [], gameChangers: [] }) +
          '\n\n',
      }),
    );
    if (host === 'commander') await page.route('**/api/collections/owned', (r) => r.abort());
    const rows = host === 'rows' || host === 'fit';
    if (rows)
      await page.route('**/api/collections/owned', (r) =>
        r.fulfill({ json: [{ oracleId: ORACLE, quantity: 2, quantityFoil: 0 }] }),
      );
    await openDeck(page, context, host === 'commander' || host === 'rows');
    await fonts(page, 'dejavu');
    let scope = build ? 'app-deck-build-row.tile' : '.result-row';
    let button = build ? '.steps button' : '.add-result-btn';
    if (host === 'mana' || host === 'suggestions') {
      const mana = host === 'mana';
      await openDeckDrawer(page, mana ? 'mana' : 'suggest');
      await advance(page);
      if (!mana) await page.locator('.sugg-generate-btn').click();
      button = mana ? '.mana-land-add' : '.sugg-add-btn';
      scope = mana ? 'app-mana-suggest-panel' : 'app-deck-suggestions-panel';
    } else {
      if (build) await (await openDeckView(page)).getByRole('button', { name: 'Build' }).click();
      if (host === 'commander') {
        await page.route('**/api/cards/search*', (r) =>
          r.fulfill({
            json: [
              {
                ...signetCard(),
                name: 'Shorikai, Genesis Engine',
                cardId: ORACLE,
                supertypes: ['Legendary'],
                subtypes: ['Vehicle'],
                commanderFormats: ['commander'],
              },
            ],
          }),
        );
        scope = '.commander-result';
        await openCommander(page);
        await page.locator('.cp-portrait.no-art').first().click();
      } else if (!(await page.locator(panel).isVisible())) await openAddCards(page);
      // Build has its own search field; the panel's is hidden there (MtgEngine#853).
      const field =
        build || host === 'commander' ? panel + ' .tools input' : panel + ' .search-input';
      await page.locator(field).fill(host === 'commander' ? 'Shorikai' : 'Arcane Signet');
      await advance(page);
      await expect(page.locator(scope).first()).toBeVisible();
      if (host === 'modal') {
        await page.locator('.result-art').first().click();
        scope = 'app-card-modal';
        button = '.fc-add';
      }
      if (host === 'commander') button += '.is-labeled';
    }
    const selector = scope + ' ' + button;
    await expect(page.locator(selector).first()).toBeVisible();
    await textScale(page, 1);
    await settleLayout(page);
    await sweep(page, {
      widths: build
        ? [1280, 900, 1920]
        : [...new Set([info.project.use.viewport!.width, ...widths])],
      scales: [...scales],
      each: async ({ width, scale, where }) => {
        if (host === 'tile') {
          const tile = page.locator(scope).first();
          await tile.scrollIntoViewIfNeeded();
          await settleLayout(page);
          // The whole printing: the picture keeps a card's shape, so nothing is cropped.
          const art = tile.locator('.details img');
          if (await art.isVisible()) {
            const box = (await art.boundingBox())!;
            expect.soft(box.width / box.height, where + ' picture').toBeCloseTo(5 / 7, 1);
          }
          await noOverlappingText(page, scope, { where });
          await noCutText(page, scope, { where });
        }

        if (width === info.project.use.viewport!.width && scale === 1)
          await shot(
            page,
            host,
            build || host === 'rows' || host === 'commander' ? scope : selector,
          );
        if (
          host === 'rows' &&
          width === 375 &&
          width === info.project.use.viewport!.width &&
          scale === 2
        )
          await shot(page, 'picker', scope);
        if (rows || ['commander', 'mana', 'suggestions'].includes(host)) {
          const whole =
            host === 'mana'
              ? '.mana-land-suggestion'
              : host === 'suggestions'
                ? '.sugg-card:has(.sugg-add-btn)'
                : scope;
          await expect(page.locator(whole).first()).toBeVisible();
          const options = {
            where,
            skip: ['.result-name', '.mana-land-suggestion-name', '.sugg-card-name'],
          };
          await noOverlappingText(page, whole, options);
          await noCutText(page, whole, options);
        }
        if (rows) {
          const row = page.locator(scope).first();
          if (host === 'fit') {
            const fit = row.locator('.fit-btn');
            await expect(fit).toContainText('Fit?');
            await expect(row.locator('app-count-tab')).toBeVisible();
            expect
              .soft((await fit.boundingBox())!.height, where)
              .toBeGreaterThanOrEqual(target(width));
            expect
              .soft(
                await fit.evaluate(
                  (e) =>
                    e.getBoundingClientRect().width -
                    e.parentElement!.getBoundingClientRect().width,
                ),
                where,
              )
              .toBeLessThanOrEqual(0);
          }
          const badge = row.locator('app-owned-card-badge');
          await expect(badge).toContainText('Owned across collections');
          const add = (await row.locator(button).boundingBox())!;
          expect
            .soft((await badge.boundingBox())!.y, where + ' badge')
            .toBeGreaterThanOrEqual(add.y + add.height);
          // Wide too, the name, the button and the printing share one centre line.
          if (width >= 1280 && scale === 1) {
            const name = (await row.locator('.result-info').boundingBox())!;
            const pick = (await row.locator('.asm-btn').boundingBox())!;
            const centre = add.y + add.height / 2;
            expect.soft(name.y + name.height / 2, where + ' name centre').toBeCloseTo(centre, 0);
            expect.soft(pick.y + pick.height / 2, where + ' pick centre').toBeCloseTo(centre, 0);
          }
          if (width === 375 && scale === 1) {
            if (host === 'rows') await expect(row.locator('.result-fit')).toHaveCount(0);
            else {
              const fit = (await row.locator('.fit-btn').boundingBox())!;
              const owned = (await badge.boundingBox())!;
              expect.soft(fit.y + fit.height / 2, where).toBeCloseTo(owned.y + owned.height / 2, 0);
            }
            expect
              .soft((await row.locator('.result-info').boundingBox())!.y, where)
              .toBeLessThan(add.y + add.height);
            expect
              .soft((await row.locator('.remove-deck-btn').boundingBox())!.y, where)
              .toBeCloseTo(add.y, 0);
            const pick = (await row.locator('.asm-btn').boundingBox())!;
            expect
              .soft(add.y + add.height / 2, where + ' centre')
              .toBeCloseTo(pick.y + pick.height / 2, 0);
          }
        }
        if (host === 'commander') {
          const empty = page.locator(scope + ' app-owned-card-badge').first();
          await expect(empty).toBeEmpty();
          expect
            .soft(await empty.evaluate((e) => getComputedStyle(e).display), where + ' empty badge')
            .toBe('none');
        }
        const actions = page.locator(
          selector +
            (['fit', 'rows', 'tile'].includes(host) ? ', ' + scope + ' .remove-deck-btn' : ''),
        );
        const sizes = await actions.evaluateAll((els) =>
          els.map((e) => {
            const b = e.getBoundingClientRect();
            return [b.width, b.height];
          }),
        );
        expect(sizes.length).toBeGreaterThanOrEqual(['fit', 'rows', 'tile'].includes(host) ? 2 : 1);
        const h = target(width);
        for (const [w, height] of sizes) {
          expect.soft(height, where).toBe(h);
          if (!['modal', 'commander'].includes(host)) expect.soft(w, where).toBe(h);
        }
        if (['fit', 'rows'].includes(host)) {
          const picker = scope + ' .result-set-menu';

          const label = page.locator(picker + ' .asm-label').first();
          await expect(label).toHaveText('SLD #589');
          if (
            host === 'rows' &&
            info.project.name === 'desktop-1280' &&
            width >= 640 &&
            scale === 1
          ) {
            const lines = await label.evaluate((e) => {
              const range = document.createRange();
              range.selectNodeContents(e);
              return new Set(Array.from(range.getClientRects(), (rect) => rect.top)).size;
            });
            expect.soft(lines, where + ' SLD #589 lines').toBe(1);
          }
          expect
            .soft(
              await label.evaluate((e) => e.scrollWidth - e.clientWidth),
              where + ' SLD #589 overflow',
            )
            .toBeLessThanOrEqual(0);
          await noClippedControls(page, picker, { where });
          await noCutText(page, picker, { where });
          const min = await page
            .locator(picker + ' .asm-btn')
            .first()
            .evaluate((e) => e.getBoundingClientRect().height);
          expect.soft(min, where).toBeGreaterThanOrEqual(target(width));
        }
      },
    });
  });
}

for (const inDeck of [false, true]) {
  test(
    'commander row aligns actions ' + (inDeck ? 'in deck' : 'outside deck'),
    async ({ page, context }, info) => {
      const width = info.project.use.viewport!.width;
      let expected: number[] | undefined;
      for (const state of ['unowned', 'owned', 'zero']) {
        await page.route('**/api/collections/owned', (r) =>
          state === 'unowned'
            ? r.abort()
            : r.fulfill({
                json: state === 'zero' ? [] : [{ oracleId: ORACLE, quantity: 2, quantityFoil: 0 }],
              }),
        );
        await openDeck(page, context, false, inDeck);
        await fonts(page, 'dejavu');
        if (!(await page.locator(panel).isVisible())) await openAddCards(page);
        await page.locator(panel + ' .search-input').fill('Arcane Signet');
        await advance(page);
        const row = page.locator('.result-row').first();
        await expect(row.locator('.fit-btn')).toBeVisible();
        const badge = row.locator('app-owned-card-badge');
        if (state === 'unowned') await expect(badge).toBeEmpty();
        else
          await expect(badge).toContainText(
            state === 'owned' ? 'Owned across collections: 2' : 'Not in your collections',
          );
        await expect(row.locator('.remove-deck-btn')).toHaveCount(inDeck ? 1 : 0);
        await expect(row.locator('.add-result-btn')).toBeVisible();
        await settleLayout(page);
        const positions = await row
          .locator('.add-result-btn, .remove-deck-btn')
          .evaluateAll((es) => es.map((e) => e.getBoundingClientRect().x));
        if (state === 'unowned')
          expect
            .soft(await row.locator('.result-fit').evaluate((e) => getComputedStyle(e).order))
            .toBe('0');
        expected ??= positions;
        expect.soft(positions, state).toEqual(expected);
        await capture(page, 'row-' + width + '-' + state + '-' + (inDeck ? 'in' : 'out'), row);
      }
    },
  );
}
