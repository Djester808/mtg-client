import type { Page } from '@playwright/test';
import {
  capture,
  expect,
  fonts,
  noOverlappingText,
  openRoute,
  routeFixtures,
  sweep,
  test,
} from './support/kit';

// MtgEngine#696: on /community/commanders the rank ("#1") sat on the card image's top-left
// corner, which is where the card prints its name, so "Atraxa" read "…xa, Praetors' Voice",
// and at 200% text the badge covered the start of the name bar and its full height. The rank
// must never sit on the printed name, must stay on the card, and must keep its place in the
// link's accessible name (right after the card's name), at every width and text size, in
// DejaVu Sans (CI's face) on both font tokens.

const route = {
  id: 'commanders',
  path: '/community/commanders',
  ready: '.commander-card',
};

const SCRYFALL = 'https://cards.scryfall.io/normal/front';
/**
 * Real commanders with Scryfall's own image URLs, on every frame a commander is printed in:
 * the modern frame (2015), the 2003 frame, and the old frame (1993), plus the longest
 * unbroken name in the game. A capture run lets cards.scryfall.io through for the real art;
 * otherwise the kit draws its placeholder, and the image box is the same size either way
 * (object-fit: cover).
 */
const COMMANDERS = [
  {
    name: "Atraxa, Praetors' Voice",
    frame: 2015,
    image: `${SCRYFALL}/d/0/d0d33d52-3d28-4635-b985-51e126289259.jpg?1783930136`,
    manaCost: '{G}{W}{U}{B}',
    colorIdentity: ['W', 'U', 'B', 'G'],
  },
  {
    name: 'Nicol Bolas',
    frame: 1993,
    image: `${SCRYFALL}/7/2/729feb73-4581-4f9d-ba47-bece72481b86.jpg?1783948035`,
    manaCost: '{2}{U}{U}{B}{B}{R}{R}',
    colorIdentity: ['U', 'B', 'R'],
  },
  {
    name: 'Krenko, Mob Boss',
    frame: 2003,
    image: `${SCRYFALL}/a/a/aa078518-0ce2-4c6f-9061-aa7e22ed7493.jpg?1783940482`,
    manaCost: '{2}{R}{R}',
    colorIdentity: ['R'],
  },
  {
    name: 'Rasputin Dreamweaver',
    frame: 1993,
    image: `${SCRYFALL}/5/0/503256f8-3aab-49d0-b78b-6502aa29ce52.jpg?1783948034`,
    manaCost: '{4}{W}{U}',
    colorIdentity: ['W', 'U'],
  },
  {
    name: 'Asmoranomardicadaistinaculdacar',
    frame: 2015,
    image: `${SCRYFALL}/d/9/d99a9a7d-d9ca-4c11-80ab-e39d5943a315.jpg?1783926821`,
    manaCost: '',
    colorIdentity: ['B', 'R'],
  },
].map((c, i) => ({
  oracleId: `0000aaaa-0000-4000-8000-00000000069${i}`,
  name: c.name,
  imageUri: c.image,
  imageUriArtCrop: c.image.replace('/normal/', '/art_crop/'),
  colorIdentity: c.colorIdentity,
  manaCost: c.manaCost,
  // 1, 12 and 1234 decks; ranks up to four digits, the widest a badge has to hold.
  deckCount: [12, 1, 1234, 0, 7][i],
  rank: [1, 2, 10, 999, 1234][i],
}));

/**
 * The printed name band: the top 12 % of the card image, across its whole width.
 *
 * The image box is 2:3 and the art fills it with `object-fit: cover`. A Scryfall card is
 * 488 x 680 (0.718), wider than 2:3 (0.667), so the art is scaled to the box's full height and
 * trimmed at the sides: the card's top edge is the box's top edge and its height is the box's
 * height. On the modern frame the name bar ends 70 px down the 680 px card (10.3 %,
 * collection-tile.spec.ts); on the 1993 frame (Nicol Bolas, Rasputin Dreamweaver, LEG) the
 * name sits in the black border above the art box, which starts about 11 % down. 12 % holds
 * both with a margin and is the band the issue's acceptance names. The mana cost shares that
 * band, top right, so the whole width is covered.
 */
const NAME_BAND = 0.12;

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const intersects = (a: Box, b: Box) =>
  Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
  Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;

const inside = (a: Box, b: Box) =>
  a.left >= b.left - 0.5 &&
  a.right <= b.right + 0.5 &&
  a.top >= b.top - 0.5 &&
  a.bottom <= b.bottom + 0.5;

/** Each card's link, image box, name band and rank badge, as drawn. */
function cards(page: Page) {
  return page.locator('.commander-card').evaluateAll(
    (links, band) =>
      links.map((link) => {
        const box = (e: Element) => {
          const r = e.getBoundingClientRect();
          return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
        };
        const image = box(link.querySelector('.commander-card-img-wrap')!);
        const rank = link.querySelector('.commander-rank');
        return {
          name: link.querySelector('.commander-name')!.textContent!.trim(),
          card: box(link),
          nameBand: { ...image, bottom: image.top + (image.bottom - image.top) * band },
          rank: rank ? box(rank) : null,
          rankText: rank?.textContent?.trim() ?? '',
        };
      }),
    NAME_BAND,
  );
}

async function open(page: Page, context: Parameters<typeof openRoute>[1]) {
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  await page.route(/\/api\/commanders(\?.*)?$/, (r) => r.fulfill({ json: COMMANDERS }));
  // The real art, so a capture shows the badge against real card frames.
  if (process.env['CAPTURE_DIR'])
    await page.route('https://cards.scryfall.io/**', (r) => r.continue());
  await openRoute(page, context, route);
  await expect(page.locator('.commander-card')).toHaveCount(COMMANDERS.length);
}

test('the rank badge stays off every card’s printed name band and on its card, 320 to 1280 px, 100% and 200% text', async ({
  page,
  context,
}, info) => {
  await open(page, context);
  await sweep(page, {
    // A phone at the narrowest width the app supports, the SE, and held sideways; a desktop.
    widths: info.project.use.hasTouch ? [320, 375, { width: 667, height: 375 }] : [1280],
    scales: [1, 2],
    height: info.project.use.viewport!.height,
    each: async ({ where }) => {
      const all = await cards(page);
      for (const c of all) {
        const at = `${c.name} at ${where}`;
        expect(c.rank, `${at}: a rank badge`).not.toBeNull();
        expect
          .soft(
            intersects(c.rank!, c.nameBand),
            `${at}: badge ${JSON.stringify(c.rank)} on the name band ${JSON.stringify(c.nameBand)}`,
          )
          .toBe(false);
        expect.soft(inside(c.rank!, c.card), `${at}: badge on its own card`).toBe(true);
      }
      await noOverlappingText(page, '.commander-grid', { where });
      // A modern-frame and an old-frame card, each whole, for the reader to look at.
      for (const i of [0, 1])
        await capture(
          page,
          `commander-rank-${i}-${where.replace(/\W+/g, '-')}`,
          page.locator('.commander-card').nth(i),
        );
    },
  });
});

test('each card link is still named with its rank right after the card’s name', async ({
  page,
  context,
}) => {
  await open(page, context);
  for (const c of COMMANDERS) {
    const link = page.locator('.commander-card', { has: page.getByText(c.name, { exact: true }) });
    await expect(link).toHaveAccessibleName(
      new RegExp(`^${c.name.replace(/[.*+?^${}()|[\]\\']/g, '\\$&')} #${c.rank} `),
    );
  }
});
