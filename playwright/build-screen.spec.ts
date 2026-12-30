import {
  capture,
  expect,
  settleLayout,
  fonts,
  noHorizontalScroll,
  openRoute,
  resize,
  routeFixtures,
  settle,
  test,
  textScale,
  ctlHeight,
} from './support/kit';
import { BrowserContext, Page } from '@playwright/test';
import { ruleDeck } from './support/rule-deck';
import { deck100 } from './support/deck-100';
import { DECK } from './support/deck-layout-dialogs';
import { DECK_READY } from './support/deck-page';
import { openDeckView } from './support/deck-view';

/** The 100-card commander deck, 95 not owned, with Build's requests answered. */
async function buildDeck(page: Page) {
  await routeFixtures(page);
  const deck = deck100();
  const commander = deck.cards[99];
  Object.assign(commander.cardDetails, {
    name: 'Kenrith, the Returned King',
    colorIdentity: ['W', 'U', 'B', 'R', 'G'],
    cardTypes: ['Creature'],
    supertypes: ['Legendary'],
    manaCost: '{4}{W}',
  });
  deck.cards.forEach(({ cardDetails, oracleId }, i) =>
    Object.assign(cardDetails, {
      cardId: oracleId,
      prices: i >= 95 ? null : { usd: i === 94 ? 8.59 : 4.8 },
      // As the API does: a card has a status for each format, and a gap reads as not legal.
      legalities: { commander: 'legal' },
    }),
  );
  const data = {
    ...deck,
    name: 'Five colors',
    commanderOracleId: commander.oracleId,
    format: 'commander',
    legality: { isLegal: true, cardCount: 100, issues: [], cards: [] },
  };
  await page.route('**/api/decks/' + deck.id, (r) => r.fulfill({ json: data }));
  await page.route('**/api/decks/*/legality', (r) => r.fulfill({ json: data.legality }));
  await page.route('**/api/collections/owned-oracle-ids', (r) =>
    r.fulfill({ json: deck.cards.slice(0, 5).map((c) => c.oracleId) }),
  );
  await page.route('**/api/cards/sets*', (r) =>
    r.fulfill({ json: [{ code: 'M21', name: 'Core Set 2021', cardCount: 25 }] }),
  );
  const popular = [0, 64, 1, 65, 66, 3, 4, 67, 7, 68, 69, 8, 10, 9, 11, 12].map(
    (i) => deck.cards[i],
  );
  const queries: string[][] = [];
  await page.route('**/api/cards/search*', (r) => {
    const p = new URL(r.request().url()).searchParams;
    const q = p.get('q') ?? '';
    const sort = p.get('sortBy') ?? 'name';
    if (!['popular', 'name', 'cmc'].includes(sort)) return r.fulfill({ status: 400 });
    queries.push([q, sort, p.get('sortDir') ?? 'asc']);
    const rows =
      q === 'c:wubrgc f:commander'
        ? popular
        : q === '(name:"Sol Ring" or o:"Sol Ring")'
          ? [popular[0]]
          : [];
    return r.fulfill({ json: rows.map((c) => c.cardDetails) });
  });
  return { popular, queries };
}

async function openBuild(page: Page, context: BrowserContext) {
  await openRoute(page, context, {
    id: 'deck-detail',
    path: DECK,
    ready: DECK_READY,
    signedIn: true,
  });
  await openDeckView(page);
  await page.locator('app-collection-view app-build-toggle button').click();
}

test('a phone row keeps one height while its picture loads, fails and comes back', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375');
  await fonts(page, 'dejavu');
  const { popular } = await buildDeck(page);
  // Results that are not in the deck, with addresses of their own: the deck page has already
  // loaded the deck's pictures, and a row of a deck card draws the deck's printing.
  const results = JSON.stringify(
    popular.map(({ cardDetails: c }) => ({ ...c, oracleId: 'new-' + c['oracleId'] })),
  ).replace(/\.jpg/g, '.jpg?found=1&');
  await page.route('**/api/cards/search*', (r) =>
    r.fulfill({ contentType: 'application/json', body: results }),
  );
  // Held until the loading height is read, then refused once, then served.
  let release!: () => void;
  const held = new Promise<void>((done) => (release = done));
  let refused = true;
  await page.route('https://cards.scryfall.io/**', async (r) => {
    if (!r.request().url().includes('found=1')) return r.fallback();
    await held;
    return refused ? r.abort('failed') : r.fallback();
  });
  await openBuild(page, context);
  const rows = page.locator('#build-results app-deck-build-row');
  await expect
    .poll(async () => {
      page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);
      return rows.count();
    })
    .toBe(16);
  // At 100% a third line still fits beside the picture; at 200% it makes the row taller.
  await textScale(page, 2);
  const art = rows.first().locator('app-tile-art');
  // Every row: one with mana symbols has less room to spare than one without.
  const height = () =>
    rows.evaluateAll((all) => all.map((row) => row.getBoundingClientRect().height));
  await expect(art).toHaveClass(/no-cover/);
  const loading = await height();
  release();
  await expect(rows.first().locator('.details')).toHaveAccessibleDescription(/Picture didn't load/);
  const failed = await height();
  refused = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(art).not.toHaveClass(/no-cover/);
  expect([failed, await height()]).toEqual([loading, loading]);
});

for (const [width, height, scale] of [
  [375, 667, 1],
  [744, 900, 1],
  [1280, 800, 1],
  [1960, 900, 1],
  [375, 667, 2],
  [1280, 800, 2],
  [320, 667, 2],
  [744, 900, 2],
  [1960, 900, 2],
] as const) {
  test(
    'Build tool row, results and recovering scans ' + width + ' at ' + scale,
    async ({ page, context }, info) => {
      // The forced-colors project runs the 375 floor.
      const project = width < 900 ? 'se-375' : width === 1280 ? 'desktop-1280' : 'desktop-1920';
      test.skip(
        info.project.name !== project &&
          !(info.project.name === 'forced-colors' && width === 375 && scale === 1),
      );
      test.setTimeout(90000);
      await fonts(page, 'dejavu');
      if (page.viewportSize()?.width !== width || page.viewportSize()?.height !== height)
        await resize(page, { width, height });
      const { popular, queries } = await buildDeck(page);
      let refused = true;
      const retries = new Set<string>();
      await page.route('https://cards.scryfall.io/**', (r) => {
        const url = r.request().url();
        const index = popular.findIndex((c) => url.includes(c.scryfallId));
        if (index < 0) return r.fallback();
        if (index % 2) {
          if (refused) return r.abort('failed');
          retries.add(url);
        }
        return r.fallback();
      });
      await openBuild(page, context);
      const advance = async () =>
        page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);
      await expect(page.locator('app-deck-build')).toBeVisible();
      await advance();
      await textScale(page, scale);
      const tools = page.locator('.workspace .tools');
      const results = page.locator('#build-results');
      const rows = results.locator('app-deck-build-row');
      await expect
        .poll(async () => {
          await advance();
          return rows.count();
        })
        .toBe(16);
      expect(queries[0]).toEqual(['c:wubrgc f:commander', 'popular', 'asc']);
      const tag = width + '-' + scale;
      const shot = async (state: string) => {
        await settle(page);
        await capture(page, tag + '-' + state);
        await noHorizontalScroll(page, tag + state, true);
      };
      const desktop = width >= 900;
      const field = tools.locator('app-search-input');
      const sort = tools.getByRole('combobox', { name: /Sort/ });
      const filters = tools.locator('.filters');
      const box = (await field.boundingBox())!;
      if (scale === 1)
        expect
          .soft((await tools.boundingBox())!.height)
          .toBe(ctlHeight(!!info.project.use.hasTouch, width));
      if (desktop && scale === 2) {
        // What is typed stops before the first match switch: the signs are never printed on it.
        const room = await field.locator('input').evaluate((input) => {
          const box = input.getBoundingClientRect();
          return box.right - parseFloat(getComputedStyle(input).paddingRight);
        });
        const first = (await field.locator('app-search-toggles button').first().boundingBox())!;
        expect(room).toBeLessThanOrEqual(first.x);
      }
      if (desktop) {
        expect(await filters.evaluate((button) => button.scrollWidth - button.clientWidth)).toBe(0);
        expect.soft(box.width).toBeLessThanOrEqual(480);
        await expect.soft(sort).toHaveCount(1, { timeout: 500 });
        if (await sort.count()) {
          expect((await sort.boundingBox())!.x).toBeGreaterThan((await filters.boundingBox())!.x);
          expect((await sort.boundingBox())!.y).toBe(box.y);
        }
        await expect
          .soft(page.locator('app-board-switch + .context'))
          .toHaveText('95 cards not owned $435.79 to buy, 5 without a price', { timeout: 800 });
      } else await expect(tools.getByRole('combobox', { name: /Board/ })).toBeVisible();
      await expect
        .soft(results.getByRole('heading'))
        .toHaveText('Popular in your colors', { timeout: 500 });
      await expect
        .soft(rows.first().locator('.steps button').last())
        .toHaveAccessibleName('Add one Sol Ring to Main', { timeout: 500 });
      const failed = rows.nth(1).locator('app-tile-art');
      // A list row says it to screen readers only; a tile has the room to write it.
      const lost = rows.nth(1);
      if (desktop) await expect.soft(lost).toContainText("Picture didn't load", { timeout: 1000 });
      else {
        await expect(lost.locator('.details')).toHaveAccessibleDescription(/Picture didn't load/);
        await expect(lost).not.toContainText("Picture didn't load");
      }
      if (width === 744 && scale === 1) {
        // A tablet upright: two rows of cards side by side, not one stretched.
        const [left, right] = await Promise.all(
          [0, 1].map(async (i) => (await rows.nth(i).boundingBox())!),
        );
        expect(right.y).toBe(left.y);
        expect(right.x).toBeGreaterThanOrEqual(left.x + left.width);
      }
      await shot('half');
      await failed.scrollIntoViewIfNeeded();
      // The retry queue sends only for a picture its observer has reported on screen. An observer
      // made after the queue's is told after it, so this waits for that report.
      await failed.evaluate(
        (art) =>
          new Promise<void>((done) => {
            const seen = new IntersectionObserver((entries) => {
              if (!entries.some((entry) => entry.isIntersecting)) return;
              seen.disconnect();
              done();
            });
            seen.observe(art);
          }),
      );
      refused = false;
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await expect.poll(() => retries.size, { timeout: 3500 }).toBeGreaterThan(0);
      await expect
        .poll(() =>
          failed
            .locator('img')
            .evaluateAll((imgs) => imgs.some((i) => (i as HTMLImageElement).naturalWidth > 0)),
        )
        .toBe(true);
      await expect(rows.nth(1)).not.toContainText("Picture didn't load");
      await expect(rows.nth(1).locator('.details')).not.toHaveAccessibleDescription(
        /Picture didn't load/,
      );
      await results.evaluate((el) => (el.scrollTop = 0));
      await shot('all');
      if (desktop) {
        const face = rows.first().locator('app-tile-art');
        const bounds = (await face.boundingBox())!;
        expect((await face.locator('img').boundingBox())!.width / bounds.width).toBeCloseTo(
          1.08,
          2,
        );
        await expect(results).toHaveCSS('row-gap', '20px');
        const joined = rows.first().locator('.steps .quantity');
        await expect(joined.locator('button')).toHaveCount(2);
        await expect(joined).toHaveCSS('column-gap', '0px');
      }
      await filters.click();
      const sheet = page.locator('.workspace .sheet');
      if (desktop && scale === 1) {
        // The binder's panel: under its button, the cards still lit. It grows while it opens.
        await settle(page);
        const panel = (await sheet.boundingBox())!;
        const button = (await filters.boundingBox())!;
        expect(panel.y).toBeGreaterThanOrEqual(button.y + button.height);
        expect(Math.abs(panel.x - button.x)).toBeLessThan(1);
        await expect(page.locator('.workspace .shade')).toHaveCSS(
          'background-color',
          'rgba(0, 0, 0, 0)',
        );
      }
      await expect(sheet.locator('[data-chips=sort]')).toHaveCount(desktop ? 0 : 1);
      await expect(sheet.getByText('Mana value', { exact: true }).first()).toBeVisible();
      await expect(sheet.locator('[data-chips=types] button').first()).toHaveCSS(
        'text-transform',
        'none',
      );
      // The set picker is a choice like the others: not dimmed.
      const ink = (selector: string) =>
        sheet
          .locator(selector)
          .first()
          .evaluate((el) => getComputedStyle(el).color);
      expect(await ink('.set-choice .asm-label')).toBe(await ink('[data-chips=types] button'));
      // And in the chips' letter size.
      const size = (selector: string) =>
        sheet
          .locator(selector)
          .first()
          .evaluate((el) => getComputedStyle(el).fontSize);
      expect(await size('.set-choice .asm-label')).toBe(await size('[data-chips=types] button'));
      // The head is the binder panel's: Clear all once something is chosen, then Done.
      const head = sheet.locator('header button');
      await expect(head).toHaveText(['Done']);
      await sheet.locator('[data-chips=types] button').first().click();
      await expect(head).toHaveText(['Clear all', 'Done']);
      await shot('filters-chosen');
      // The title stays one word on one line; the buttons beside it wrap instead.
      expect(
        await sheet.locator('header b').evaluate((el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return range.getClientRects().length;
        }),
      ).toBe(1);
      await head.first().click();
      await expect(head).toHaveText(['Done']);
      await expect(head).toBeFocused();
      if (width < 640)
        await expect(sheet.getByRole('group', { name: 'Search' }).locator('> span')).toHaveText(
          'Search',
        );
      await shot('filters');
      await page.keyboard.press('Escape');
      await expect(filters).toBeFocused();
      await field.locator('input').fill('Sol Ring');
      await advance();
      await expect
        .poll(async () => {
          await advance();
          return rows.count();
        })
        .toBe(1);
      expect(queries.at(-1)).toEqual(['(name:"Sol Ring" or o:"Sol Ring")', 'name', 'asc']);
      await expect(results.getByRole('heading')).toHaveText('Results');
      await shot('typed');
    },
  );
}

test('857 Modern Build marks only the forty verdict rows', async ({ page, context }) => {
  const deck = await ruleDeck(page);
  await page.route('**/api/decks/' + deck.id, (r) => r.fulfill({ json: deck }));
  // The catalogue agrees with the verdict: a card of the first forty is not legal in Modern.
  const popular = [64, 65, 66, 67, 7, 68, 69, 8, 10, 9, 11, 12].map((i) => ({
    ...deck.cards[i].cardDetails,
    legalities: { modern: i < 40 ? 'not_legal' : 'legal' },
  }));
  const queries: string[] = [];
  await page.route('**/api/cards/search*', (r) => {
    const q = new URL(r.request().url()).searchParams.get('q') ?? '';
    queries.push(q);
    return r.fulfill({ json: q === 'cmc>=0 f:modern' ? popular : [] });
  });
  await openBuild(page, context);
  const rows = page.locator('#build-results app-deck-build-row');
  await expect
    .poll(async () => {
      await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);
      return rows.count();
    })
    .toBe(popular.length);
  expect(queries).toEqual(['cmc>=0 f:modern']);
  await expect(rows.locator('.warning[aria-label="Not legal"]')).toHaveCount(6);
  // In the DOM is not enough: a tile's art must not paint over its mark. Pixels, because the
  // picture takes no pointer events and a hit test passes through it. Lifting a mark that is
  // already on top changes nothing.
  const mark = rows.locator('.warning').first();
  await mark.scrollIntoViewIfNeeded();
  await settleLayout(page);
  const clip = (await mark.boundingBox())!;
  const shown = await page.screenshot({ clip });
  await mark.evaluate((element) =>
    Object.assign((element as HTMLElement).style, { position: 'relative', zIndex: '99' }),
  );
  const lifted = await page.screenshot({ clip });
  await mark.evaluate((element) => element.removeAttribute('style'));
  expect(shown.equals(lifted), 'the mark is painted over the card').toBe(true);
  await page.locator('#build-results').evaluate((list) => list.scrollTo(0, 0));
  await capture(page, 'modern-build-results');
  const tab = page.locator('[aria-controls="build-deck"]');
  if (await tab.isVisible()) await tab.click();
  const warnings = page.locator('.side-list-row .warning');
  await expect(page.locator('.side-list-row')).toHaveCount(102); // Two artifact creatures appear in both groups.
  await capture(page, 'modern-build');
  await expect(warnings).toHaveCount(42, { timeout: 1200 });
  await expect(page.locator('.side-list-row .warning[aria-label="Not legal"]')).toHaveCount(42);
  await noHorizontalScroll(page, 'Build');
});
