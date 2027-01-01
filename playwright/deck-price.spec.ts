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
  textScale,
  wideFace,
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

async function choose(page: Page, view: string, orNot = false) {
  await page.locator(card + ' app-view-menu button').click();
  const item = page.getByRole('menuitemradio', { name: new RegExp('^' + view) });
  // Where no map can name every tile, Tiles is not offered.
  if (orNot && (await item.getAttribute('aria-disabled')) === 'true') {
    await page.keyboard.press('Escape');
    return false;
  }
  await item.click();
  await page.mouse.move(0, 0);
  await settleLayout(page);
  return true;
}

/** No map can name every tile: Bars is drawn, and the menu says why Tiles is not offered. */
async function barsInstead(page: Page, where: string) {
  const menu = page.locator(card + ' app-view-menu button');
  await expect(menu, where).toContainText('Bars');
  await menu.click();
  const item = page.getByRole('menuitemradio', { name: /^Tiles/ });
  await expect(item, where).toHaveAttribute('aria-disabled', 'true');
  await expect(item, where).toContainText('Too little room');
  await page.keyboard.press('Escape');
}

/** The words a person sees, without the ones kept only to be measured. */
const drawn = (names: Element[]) =>
  names
    .filter((n) => getComputedStyle(n).visibility === 'visible')
    .map((n) => n.textContent!.trim());

/** Every tile either shows its words whole or shows none, and says them to a screen reader. */
async function wholeWords(page: Page, where: string) {
  const bad = await page.locator(tiles).evaluateAll((all) =>
    all.flatMap((tile) => {
      const caption = tile.querySelector<HTMLElement>('.caption')!;
      if (!tile.getAttribute('aria-label')?.includes('$')) return ['no name: ' + tile.textContent];
      const box = caption.getBoundingClientRect();
      const named = Array.from(caption.querySelectorAll('strong')).some(
        (name) => getComputedStyle(name).visibility === 'visible',
      );
      if (!named) return ['nameless: ' + tile.getAttribute('aria-label')];
      // No name takes a second line: a hyphen or a space would otherwise break it.
      for (const name of Array.from(caption.querySelectorAll('strong'))) {
        if (getComputedStyle(name).visibility !== 'visible') continue;
        const range = document.createRange();
        range.selectNodeContents(name);
        if (range.getClientRects().length > 1)
          return ['wrapped: ' + tile.getAttribute('aria-label')];
      }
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
            const at = where + ' ' + view;
            // In a wide face a long subtype name, such as "Subtype number 10", is wider than the
            // whole card at 320px and 667x375 at 200% text: no map may leave its group out.
            const narrow = view === 'Tiles' && name === 'many' && /^(320|667) .* 200%/.test(where);
            if (narrow && (await wideFace(page))) {
              await barsInstead(page, at);
              await capture(page, `price-${name}-${face}-narrow-${where.replace(/\W+/g, '-')}`);
              continue;
            }
            await choose(page, view);
            if (view === 'Tiles') await wholeWords(page, at);
            else await noCutText(page, card, { where: at });
            await noOverlappingText(page, card, { where: at });
            expect(
              await page.locator('.insights-body').evaluate((e) => e.scrollWidth - e.clientWidth),
              at,
            ).toBe(0);
            await capture(page, `price-${name}-${face}-${view}-${where.replace(/\W+/g, '-')}`);
          }
          // Left chosen, so that a size with no room for a map shows what stands in for it.
          await choose(page, 'Tiles', true);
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

type Entry = {
  name: string;
  types: string[];
  manaValue: number;
  cost: string;
  identity: string[];
  rarity: string;
  usd: number | null;
  quantity: number;
};

const entry = (
  name: string,
  types: string,
  manaValue: number,
  cost: string,
  identity: string,
  rarity: string,
  usd: number | null,
  quantity = 1,
): Entry => ({
  name,
  types: types.split(' '),
  manaValue,
  cost,
  identity: identity.split(''),
  rarity,
  usd,
  quantity,
});

/** A land, a mythic, cards without a price, a two-type card and an amount over $1,000. */
const mixed: Entry[] = [
  entry('Forest', 'Land', 0, '', 'G', 'common', 0.1, 3),
  entry('Mountain', 'Land', 0, '', 'R', 'common', null),
  entry('Llanowar Elves', 'Creature', 1, '{G}', 'G', 'common', 0.5, 2),
  entry('Sheoldred', 'Creature', 4, '{2}{B}{B}', 'B', 'mythic', 80),
  entry('Lost Picture', 'Creature', 4, '{3}{B}', 'B', 'common', null),
  entry('Walking Ballista', 'Artifact Creature', 0, '{X}{X}', '', 'rare', 1200),
  entry('Counterspell', 'Instant', 2, '{U}{U}', 'U', 'uncommon', 9, 2),
];

function entries(rows: Entry[]) {
  return (deck: typeof fixture) => {
    const [first] = deck.cards;
    deck.cards = rows.map((row, i) => {
      const id = 'ef000000-0000-4000-8000-' + String(i).padStart(12, '0');
      const card = structuredClone(first);
      Object.assign(card, { id, oracleId: id, quantity: row.quantity });
      Object.assign(card.cardDetails, {
        cardId: id,
        oracleId: id,
        name: row.name,
        manaValue: row.manaValue,
        manaCost: row.cost,
        colorIdentity: row.identity,
        rarity: row.rarity,
        cardTypes: row.types,
        subtypes: [],
        prices: row.usd === null ? {} : { usd: row.usd },
      });
      return card;
    });
  };
}

/** How many copies the board shows: a card with two types stands under both headings. */
async function onBoard(page: Page) {
  const shown = await page
    .locator('.visual-card button.card-open')
    .evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')!));
  return [...new Set(shown)].reduce(
    (sum, name) => sum + mixed.find((row) => row.name === name)!.quantity,
    0,
  );
}

/** Which marks each grouping lets a person press. */
for (const [group, buttons] of [
  ['cmc', 5],
  ['type', 4],
  ['color-identity', 4],
  ['rarity', 4],
  ['creature-split', 1],
  ['color', 0],
] as const) {
  const title = 'every mark of the ' + group + ' grouping shows the cards it counted';
  test(title, async ({ page, context }) => {
    await start(page, context, entries(mixed), group);
    const all = await onBoard(page);
    // Every copy of every card: an empty board would agree with nothing.
    expect(all).toBe(mixed.reduce((sum, row) => sum + row.quantity, 0));
    for (const [view, selector] of [
      ['Tiles', tiles + '[role=button]'],
      ['Table', card + ' tbody [role=button]'],
    ] as const) {
      // Where no map can name every tile the card shows Bars, and the marks are there.
      const chosen = await choose(page, view, view === 'Tiles');
      const marks = page.locator(chosen ? selector : card + ' app-stats-chart [role=button]');
      if (view === 'Table') await expect(marks).toHaveCount(buttons);
      else expect((await marks.count()) > 0, view).toBe(buttons > 0);
      for (const mark of await marks.all()) {
        const name = (await mark.getAttribute('aria-label'))!;
        const copies = Number(/, (\d+) cop/.exec(name)![1]);
        await mark.focus();
        await page.keyboard.press('Enter');
        await expect(mark, name).toHaveAttribute('aria-pressed', 'true');
        await expect.poll(() => onBoard(page), name).toBe(copies);
        await page.keyboard.press('Enter');
        await expect.poll(() => onBoard(page), name).toBe(all);
      }
    }
  });
}

for (const face of ['system', 'dejavu'] as const)
  test('a small lands share can still be pressed in ' + face, async ({ page, context }, info) => {
    test.skip(info.project.name !== 'se-375');
    await fonts(page, face);
    const split: Row[] = [
      ['Card 0', 3, 'Creature', 40],
      ['Card 1', 2, 'Instant', 54],
      ['Land card', 0, 'Land', 6],
    ];
    await start(page, context, cards(split), 'creature-split');
    await capture(page, 'price-lands-' + face);
    const marks = page.locator(tiles + '[role=button], ' + card + ' app-stats-chart [role=button]');
    await expect(marks).toHaveCount(1);
    await expect(marks).toHaveAccessibleName(/^Lands, \$6\.00/);
    await marks.click();
    await expect(marks).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.filter-token')).toHaveCount(1);
  });

/** The shape of a real Commander deck: one type holds most of the money. */
const shaped: Row[] = [
  ['Creature', 3, 'Creature', 76.8],
  ['Enchantment', 3, 'Enchantment', 10.6],
  ['Artifact', 2, 'Artifact', 7.2],
  ['Land', 0, 'Land', 6.7],
  ['Sorcery', 4, 'Sorcery', 5.9],
  ['Instant', 2, 'Instant', 3.4],
  ['Planeswalker', 5, 'Planeswalker', 0.4],
];

for (const face of ['system', 'dejavu'] as const)
  test('price by type names at least four tiles in ' + face, async ({ page, context }) => {
    await fonts(page, face);
    await start(page, context, cards(shaped), 'type');
    await expect.poll(() => page.locator(tiles).count()).toBeGreaterThanOrEqual(4);
    await wholeWords(page, face);
    const unnamed = await page
      .locator(tiles + ' .caption')
      .evaluateAll((all) => all.filter((c) => !/full|label|short/.test(c.dataset['fit']!)).length);
    expect(unnamed).toBe(0);
  });

/** Seven types with the same money: the stacked rows are as low as they get. */
const even: Row[] = shaped.map(([name, mv, type]) => [name, mv, type, 10]);

for (const face of ['system', 'dejavu'] as const)
  for (const [deck, rows] of [
    ['one leader', shaped],
    ['even groups', even],
  ] as const) {
    const title = `every stacked row says its amount, or Bars shows: ${deck}, ${face}`;
    test(title, async ({ page, context }) => {
      test.setTimeout(120000);
      await fonts(page, face);
      await start(page, context, cards(rows), 'type');
      for (const scale of [1, 1.25, 1.5, 2] as const) {
        await textScale(page, scale);
        await openInsights(page);
        await page.locator(card).evaluate((e) => e.scrollIntoView({ block: 'start' }));
        await settleLayout(page);
        const where = `${face} ${scale * 100}%`;
        await capture(page, `price-rows-${deck.replace(' ', '-')}-${face}-${scale}`);
        if (!(await page.locator(tiles).count())) {
          await barsInstead(page, where);
          continue;
        }
        await wholeWords(page, where);
        // The last drawing is the stacked one: its heights are set, so only the words give money.
        const silent = await page
          .locator(card + ' .layout:last-child:not([inert]) .set-tile')
          .evaluateAll((all) =>
            all
              .filter((tile) => {
                const amount = tile.querySelector('small')!;
                return (
                  getComputedStyle(amount).visibility !== 'visible' ||
                  !amount.textContent!.includes('$')
                );
              })
              .map((tile) => tile.getAttribute('aria-label')),
          );
        expect(silent, where).toEqual([]);
      }
    });
  }

for (const face of ['system', 'dejavu'] as const)
  test('amounts of a thousand stay in the card in ' + face, async ({ page, context }, info) => {
    test.skip(info.project.name !== 'se-375');
    test.setTimeout(120000);
    await fonts(page, face);
    await start(
      page,
      context,
      cards(mock.map(([name, mv, type, usd]) => [name, mv, type, usd && usd * 100])),
    );
    await sweep(page, {
      widths: [320, 375],
      scales: [1.6, 2],
      each: async ({ where }) => {
        await openInsights(page);
        await page.locator(card).evaluate((e) => e.scrollIntoView({ block: 'start' }));
        await choose(page, 'Table');
        await noCutText(page, card, { where });
        await noOverlappingText(page, card, { where });
        await capture(page, 'price-dear-' + face + '-' + where.replace(/\W+/g, '-'));
      },
    });
  });

/** Twelve long creature types, the first of them the dearest. */
const dozen: Row[] = [
  'Assembly-Worker',
  'Shapeshifter',
  'Contraption',
  'Hippogriff',
  'Planeswalker',
  'Skyclave',
  'Thalakos',
  'Brainiac',
  'Processor',
  'Noggle',
  'Homunculus',
  'Salamander',
].map((subtype, i) => ['Card ' + i, 2, 'Creature', i ? 14 - i : 40, subtype]);

for (const face of ['system', 'dejavu'] as const)
  test('the largest of twelve tiles says its name in ' + face, async ({ page, context }, info) => {
    test.skip(!['desktop-1280', 'se-375'].includes(info.project.name));
    await fonts(page, face);
    await start(page, context, cards(dozen), 'subtype');
    for (const scale of [1, 2] as const) {
      await textScale(page, scale);
      await openInsights(page);
      await page.locator(card).evaluate((e) => e.scrollIntoView({ block: 'start' }));
      await capture(page, `price-dozen-${face}-${scale}`);
      await expect(
        page.locator(tiles).first().locator('.caption'),
        `${scale * 100}% text`,
      ).toHaveAttribute('data-fit', /full|label|short/);
    }
  });

test('one short mana value name makes all of them short', async ({ page, context }) => {
  const spread = [27.38, 27.19, 24.67, 10.71, 8.9, 4.5, 0.88];
  const values = [7, 3, 1, 4, 2, 5, 6];
  const rows: Row[] = values.map((mv, i) => ['Card ' + i, mv, 'Creature', spread[i]]);
  await start(page, context, cards([...rows, ['Land card', 0, 'Land', 6.7]]));
  await openInsights(page);
  await expect(page.locator(tiles + '[aria-label^="Mana value 4,"] .caption')).toHaveAttribute(
    'data-fit',
    'short',
  );
  // Only the names a person sees: each tile also holds the one it measured and did not draw.
  await expect
    .poll(() => page.locator(tiles + ' strong').evaluateAll(drawn))
    .toEqual(['MV 7+', 'MV 3', 'MV 1', 'MV 4', 'MV 2', 'Lands', 'MV 5', 'MV 6']);
  await expect(page.locator(tiles).first()).toHaveAttribute(
    'aria-label',
    'Mana value 7+, $27.38, 1 copy',
  );
});

test('no name in a narrow price card takes a second line', async ({ page, context }, info) => {
  test.skip(!['desktop-1280', 'se-375'].includes(info.project.name));
  const names = ['Assembly-Worker', 'Shapeshifter', 'Hippogriff', 'Contraption', 'Skyclave'];
  await start(
    page,
    context,
    cards(names.map((subtype, i) => ['Card ' + i, 2, 'Creature', 30 - i, subtype])),
    'subtype',
  );
  await openInsights(page);
  // The width of the card in the deck's Wide column.
  await page.addStyleTag({ content: card + ' { width: 280px !important; }' });
  for (const face of ['system', 'dejavu'] as const) {
    await fonts(page, face);
    await wholeWords(page, face);
  }
});

/** Decks where one group holds almost all the money. */
const lopsided = {
  'two groups': [
    ['Card 0', 3, 'Creature', 95],
    ['Land card', 0, 'Land', 5],
  ],
  'three groups': [
    ['Card 0', 3, 'Creature', 970],
    ['Land card', 0, 'Land', 20],
    ['Card 2', 2, 'Artifact', 10],
  ],
} satisfies Record<string, Row[]>;

for (const [deck, rows] of Object.entries(lopsided))
  for (const face of ['system', 'dejavu'] as const)
    test(`every tile says a name: ${deck}, ${face}`, async ({ page, context }, info) => {
      test.skip(!['desktop-1280', 'se-375'].includes(info.project.name));
      await fonts(page, face);
      await start(page, context, cards(rows), 'type');
      for (const scale of [1, 2] as const) {
        await textScale(page, scale);
        await openInsights(page);
        await page.locator(card).evaluate((e) => e.scrollIntoView({ block: 'start' }));
        await capture(page, `price-lopsided-${deck.replace(' ', '-')}-${face}-${scale}`);
        const where = `${face} ${scale * 100}%`;
        // Neither deck folds, and two groups are always tiles. Three at 200% may give way to Bars
        // where a map cannot name them all, which depends on the face and the width.
        await settleLayout(page);
        const bars = rows.length > 2 && scale === 2 && !(await page.locator(tiles).count());
        if (bars) await barsInstead(page, where);
        else {
          await expect(page.locator(tiles), where).toHaveCount(rows.length);
          await wholeWords(page, where);
        }
      }
    });
