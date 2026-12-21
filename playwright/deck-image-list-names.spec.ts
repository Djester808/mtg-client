import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserContext, Page } from '@playwright/test';
import {
  capture,
  expect,
  fonts,
  noCutText,
  noHorizontalScroll,
  noOverlappingText,
  openRoute,
  routeFixtures,
  sweep,
  test,
} from './support/kit';

// The deck's image list (list view, not the text style) shows every card name whole
// (MtgEngine#664). The name and type line were cut with an ellipsis and no tooltip: at 320 px with
// 200% text and zoom 2 the info column was about 106 px wide, so "Progenitus" read "Prog…". A name
// now wraps between words before anything is cut, and the - / + control moves under the name when
// the row has no room for both side by side.

interface DeckCard {
  id: string;
  oracleId: string;
  scryfallId: string;
  quantity: number;
  board: string;
  cardDetails: Record<string, unknown>;
}
const deck = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'deck-detail.json'), 'utf8')) as {
  id: string;
  cards: DeckCard[];
};

const art = (id: string, stamp: number) =>
  `https://cards.scryfall.io/small/front/${id[0]}/${id[1]}/${id}.jpg?${stamp}`;

// Real cards with Scryfall's own images: the longest cost, the longest one-word name, and a long
// name of many words with a long type line.
const CARDS = [
  {
    id: 'e77fbc87-d78e-4602-baa0-da9b0d464dfb',
    stamp: 1783909051,
    name: 'Progenitus',
    manaCost: '{W}{W}{U}{U}{B}{B}{R}{R}{G}{G}',
    supertypes: ['Legendary'],
    cardTypes: ['Creature'],
    subtypes: ['Hydra', 'Avatar'],
  },
  {
    id: 'd99a9a7d-d9ca-4c11-80ab-e39d5943a315',
    stamp: 1783926821,
    name: 'Asmoranomardicadaistinaculdacar',
    manaCost: '',
    supertypes: ['Legendary'],
    cardTypes: ['Creature'],
    subtypes: ['Human', 'Wizard'],
  },
  {
    id: '02d6d693-f1f3-4317-bcc0-c21fa8490d38',
    stamp: 1783938353,
    name: 'Jace, Vryn’s Prodigy // Jace, Telepath Unbound',
    manaCost: '{1}{U}',
    supertypes: ['Legendary'],
    cardTypes: ['Creature'],
    subtypes: ['Human', 'Wizard'],
  },
];

const ROW = '.card-list .card-row.list-drag-row';

/** The view's zoom slider, set on the page component. */
const setZoom = (page: Page, zoom: number) =>
  page.evaluate((z) => {
    const host = document.querySelector('app-deck-detail')!;
    const ng = (window as unknown as { ng: Record<string, (el: Element) => unknown> }).ng;
    (ng['getComponent'](host) as { zoomLevel: number }).zoomLevel = z;
    ng['applyChanges'](host);
  }, zoom);

async function openImageList(page: Page, context: BrowserContext) {
  await routeFixtures(page);
  const cards = CARDS.map((c, i) => {
    const base = structuredClone(deck.cards[0]);
    base.id = `f0000000-0000-4000-8000-0000000066${i}0`;
    base.oracleId = `0000bbbb-0000-4000-8000-0000000066${i}0`;
    base.scryfallId = c.id;
    base.board = 'main';
    base.quantity = 1;
    base.cardDetails = {
      ...base.cardDetails,
      cardId: c.id,
      oracleId: base.oracleId,
      name: c.name,
      manaCost: c.manaCost,
      supertypes: c.supertypes,
      cardTypes: c.cardTypes,
      subtypes: c.subtypes,
      imageUriSmall: art(c.id, c.stamp),
      imageUriNormal: art(c.id, c.stamp).replace('/small/', '/normal/'),
    };
    return base;
  });
  await page.route(`**/api/decks/${deck.id}`, (r) => r.fulfill({ json: { ...deck, cards } }));
  await page.route('**/api/collections/owned-oracle-ids', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/preferences', (r) =>
    r.fulfill({ contentType: 'application/json', body: '{"deckLayout":"list"}' }),
  );
  // A capture shows the real art; a check on CI draws the suite's placeholder instead.
  if (process.env['CAPTURE_DIR'])
    await page.route('https://cards.scryfall.io/**', (r) => r.continue());
  // CI draws both font tokens in DejaVu Sans, about 18% wider than Segoe UI.
  await fonts(page, 'dejavu');
  await openRoute(page, context, {
    id: 'deck-detail',
    path: '/deck/' + deck.id,
    ready: ROW,
    signedIn: true,
  });
  await expect(page.locator(ROW)).toHaveCount(CARDS.length);
}

/** Lines the first row's name is drawn on, from its text's client rects. */
const nameLines = (page: Page, name: string) =>
  page
    .locator(ROW, { hasText: name })
    .locator('.card-name span')
    .evaluate((span) => {
      const range = document.createRange();
      range.selectNodeContents(span);
      return new Set(Array.from(range.getClientRects()).map((r) => Math.round(r.top))).size;
    });

test('deck image list: every card name and type line is whole, nothing overlaps or pans, at 320, 375 and 1280 px, text 100% and 200%, zoom 1 and 2', async ({
  page,
  context,
}, info) => {
  // Touch (44 px controls) and mouse (36 px) each sweep every width themselves.
  test.skip(
    !['se-375', 'desktop-1280'].includes(info.project.name),
    'one touch and one mouse project sweep the sizes',
  );
  test.setTimeout(180_000);
  await openImageList(page, context);
  let wrapped = false;
  for (const zoom of [1, 2]) {
    await setZoom(page, zoom);
    await sweep(page, {
      widths: [320, 375, 1280],
      scales: [1, 2],
      each: async ({ where, width, scale }) => {
        const at = `${where}, zoom ${zoom}`;
        for (const [i, row] of (await page.locator(ROW).all()).entries())
          await capture(page, `deckimage-${width}-t${scale}-z${zoom}-row${i + 1}`, row);
        // The list itself: the capture scrolls it into view, under the page's sticky bars.
        await noCutText(page, '.card-list', { where: at });
        await noOverlappingText(page, '.card-list', { where: at });
        await noHorizontalScroll(page, at);
        wrapped ||= (await nameLines(page, CARDS[2].name)) > 1;
      },
    });
  }
  expect(wrapped, 'a long name wraps somewhere in the sweep, so the wrap was measured').toBe(true);
});

// With the 44 px tap target (MtgEngine#682) a 320 px phone has no room for the name beside the
// control at 100% text either, so the name takes the row's width above it there too.
test('deck image list: the - / + control stays beside the name at 1280 px and moves under it at 320 px', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375', 'one project sweeps the sizes');
  await openImageList(page, context);
  /** Whether the row's - / + control starts below the name's last line rather than beside it. */
  const under = () =>
    page.locator(ROW, { hasText: 'Progenitus' }).evaluate((row) => {
      const name = row.querySelector('.card-name')!.getBoundingClientRect();
      const qty = row.querySelector('.qty-ctrl')!.getBoundingClientRect();
      return qty.top >= name.bottom - 0.5 && qty.left < name.right;
    });
  const seen: Record<string, boolean> = {};
  await sweep(page, {
    widths: [320, 1280],
    scales: [1, 2],
    each: async ({ width, scale }) => {
      seen[`${width}@${scale}`] = await under();
    },
  });
  expect(seen).toEqual({ '320@1': true, '1280@1': false, '320@2': true, '1280@2': false });
});
