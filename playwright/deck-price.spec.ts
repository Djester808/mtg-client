import { type BrowserContext, type Page } from '@playwright/test';
import {
  test,
  expect,
  openRoute,
  routeFixtures,
  settleLayout,
  sweep,
  capture,
  fonts,
  noCutText,
  noOverlappingText,
} from './support/kit';
import { openInsights, DECK_READY } from './support/deck-page';
import fixture from './fixtures/deck-detail.json';

const panel = 'app-deck-insights';
const card = panel + ' [data-section="priceByGroup"]';
const tiles = card + ' .layout:not([inert]) .set-tile';

type Row = [name: string, manaValue: number, type: string, usd: number | null, subtype?: string];

const mock: Row[] = [
  ['Rhystic Study', 3, 'Enchantment', 38.5],
  ['Smothering Tithe', 4, 'Enchantment', 24.2],
  ['Mana Crypt', 0, 'Artifact', 12.4],
  ['Counterspell', 2, 'Instant', 9.1],
  ['Damnation', 5, 'Sorcery', 7.3],
  ['Island', 0, 'Land', 4.2],
  ['Brainstorm', 1, 'Instant', 1.4],
  ['Ancient Tomb', 7, 'Creature', 0.6],
  ['Lost Picture', 6, 'Creature', null],
];

/** One very dear card and thirty more, each with its own subtype. */
const many: Row[] = Array.from({ length: 31 }, (_, i) => [
  'Card ' + i,
  i % 8,
  'Creature',
  i ? 1 : 900,
  i === 1 ? 'Hippogriff' : 'Subtype number ' + i,
]);

function cards(rows: Row[]) {
  return (deck: typeof fixture) => {
    const [first] = deck.cards;
    deck.cards = rows.map(([name, manaValue, type, usd, subtype], i) => {
      const id = 'cd000000-0000-4000-8000-' + String(i).padStart(12, '0');
      const entry = structuredClone(first);
      Object.assign(entry, { id, oracleId: id, quantity: 1 });
      Object.assign(entry.cardDetails, {
        cardId: id,
        oracleId: id,
        name,
        manaValue,
        cardTypes: [type],
        subtypes: subtype ? [subtype] : [],
        prices: usd === null ? {} : { usd },
      });
      return entry;
    });
  };
}

async function start(page: Page, context: BrowserContext, prepare = cards(mock), group?: string) {
  await page.addInitScript(() => localStorage.setItem('deck-show-prices', 'true'));
  await routeFixtures(page);
  if (group)
    await page.route('**/api/preferences', (r) => r.fulfill({ json: { deckGroup: group } }));
  const deck = structuredClone(fixture);
  prepare(deck);
  await page.route('**/api/decks/' + deck.id, (r) => r.fulfill({ json: deck }));
  await openRoute(page, context, {
    id: 'deck-detail',
    path: '/deck/' + deck.id,
    ready: DECK_READY,
    signedIn: true,
  });
  await openInsights(page);
  await page.locator(card).evaluate((e) => e.scrollIntoView({ block: 'start' }));
  await settleLayout(page);
}

async function choose(page: Page, view: string) {
  await page.locator(card + ' app-view-menu button').click();
  await page.getByRole('menuitemradio', { name: new RegExp('^' + view) }).click();
  await page.mouse.move(0, 0);
  await settleLayout(page);
}

/** Every tile either shows its words whole or shows none, and says them to a screen reader. */
async function wholeWords(page: Page, where: string) {
  const bad = await page.locator(tiles).evaluateAll((all) =>
    all.flatMap((tile) => {
      const caption = tile.querySelector<HTMLElement>('.caption')!;
      if (!tile.getAttribute('aria-label')?.includes('$')) return ['no name: ' + tile.textContent];
      const box = caption.getBoundingClientRect();
      return Array.from(caption.querySelectorAll('strong, small'))
        .filter((e) => getComputedStyle(e).visibility === 'visible')
        .map((e) => e.getBoundingClientRect())
        .filter((r) => r.right > box.right + 0.5 || r.bottom > box.bottom + 0.5)
        .map(() => 'cut: ' + tile.getAttribute('aria-label'));
    }),
  );
  expect(bad, where).toEqual([]);
}

for (const face of ['system', 'dejavu'] as const)
  for (const [name, rows] of [
    ['mock', mock],
    ['many', many],
  ] as const) {
    const title = `the price card fits at every size and text size: ${name}, ${face}`;
    test(title, async ({ page, context }, info) => {
      test.skip(!['desktop-1280', 'se-375'].includes(info.project.name));
      test.setTimeout(240000);
      await fonts(page, face);
      await start(page, context, cards([...rows]), name === 'many' ? 'subtype' : undefined);
      await sweep(page, {
        widths:
          info.project.name === 'se-375'
            ? [320, 375, { width: 667, height: 375 }]
            : [768, { width: 1280, height: 800 }, 1920],
        scales: [1, 1.6, 2],
        each: async ({ where }) => {
          // A resize may have closed the drawer the panel was in.
          await openInsights(page);
          await page.locator(card).evaluate((e) => e.scrollIntoView({ block: 'start' }));
          for (const view of ['Tiles', 'Bars', 'Table']) {
            await choose(page, view);
            const at = where + ' ' + view;
            if (view === 'Tiles') await wholeWords(page, at);
            else await noCutText(page, card, { where: at });
            await noOverlappingText(page, card, { where: at });
            expect(
              await page.locator('.insights-body').evaluate((e) => e.scrollWidth - e.clientWidth),
              at,
            ).toBe(0);
            await capture(page, `price-${name}-${face}-${view}-${where.replace(/\W+/g, '-')}`);
          }
        },
      });
    });
  }

test('a tile filters the board, stays chosen and undoes on a second press', async ({
  page,
  context,
}) => {
  await start(page, context);
  const all = await page.locator('.visual-card').count();
  const tile = page.locator(tiles).first();
  await expect(tile).toHaveAccessibleName(/^Mana value 3, \$38\.50/);
  expect(await tile.evaluate((e) => getComputedStyle(e).cursor)).toBe('pointer');
  await tile.focus();
  await page.keyboard.press('Enter');
  await expect(tile).toHaveAttribute('aria-pressed', 'true');
  await expect(tile).toBeFocused();
  await expect(page.locator('.filter-token')).toHaveCount(1);
  expect(await page.locator('.visual-card').count()).toBeLessThan(all);
  await page.keyboard.press('Enter');
  await expect(tile).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.filter-token')).toHaveCount(0);
  await expect(tile).toBeFocused();
});

test('the keyboard goes from the view to the tiles, dearest first', async ({ page, context }) => {
  await start(page, context);
  await page.locator(card + ' app-view-menu button').focus();
  await page.keyboard.press('Tab');
  await expect(page.locator(tiles).first()).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator(tiles).nth(1)).toBeFocused();
});

test('thirty groups keep nine tiles at most, and the rest is not a button', async ({
  page,
  context,
}) => {
  await start(page, context, cards(many), 'subtype');
  expect(await page.locator(tiles).count()).toBeLessThanOrEqual(9);
  const rest = page.locator(tiles).filter({ hasText: 'Rest' });
  await expect(rest).toHaveCount(1);
  await expect(rest).toHaveAttribute('role', 'img');
  expect(await rest.evaluate((e) => getComputedStyle(e).cursor)).not.toBe('pointer');
});

test('the chosen view of the price card survives a reload', async ({ page, context }) => {
  await start(page, context);
  let views: Record<string, string> = {};
  await page.route('**/api/preferences', (r) => {
    if (r.request().method() === 'PUT') {
      views = { ...views, ...r.request().postDataJSON().insightViews };
    }
    return r.fulfill({ json: { insightViews: views } });
  });
  await choose(page, 'Table');
  await expect.poll(() => views).toEqual({ priceByGroup: 'table' });
  await page.reload();
  await expect(page.locator(DECK_READY)).toBeVisible();
  await settleLayout(page);
  // A narrow screen comes back with the drawer still open over its opening button.
  if (page.viewportSize()!.width >= 900) await openInsights(page);
  await expect(page.locator(card + ' app-view-menu button')).toContainText('Table');
  await expect(page.locator(card + ' table')).toBeVisible();
});
