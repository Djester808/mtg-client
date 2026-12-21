import type { Page } from '@playwright/test';
import {
  capture,
  expect,
  fonts,
  noCutText,
  noOverlappingText,
  openRoute,
  routeFixtures,
  sweep,
  test,
} from './support/kit';

// MtgEngine#696: on /community/commanders the rank ("#1") sat on the card image's top-left
// corner, which is where the card prints its name, so "Atraxa" read "…xa, Praetors' Voice",
// and at 200% text the badge covered the start of the name bar and its full height. The rank
// must never sit on the art, must stay on the card, and must lead the link's accessible name
// as it leads the drawn title, with the card's name read once, at every width and text size,
// in DejaVu Sans (CI's face) on both font tokens.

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
  // The longest costs a commander prints (MtgEngine#703): ten five-colour symbols, a generic
  // and all five colours, and {X}{X}.
  {
    name: 'Progenitus',
    frame: 2015,
    image: `${SCRYFALL}/e/7/e77fbc87-d78e-4602-baa0-da9b0d464dfb.jpg?1783909051`,
    manaCost: '{W}{W}{U}{U}{B}{B}{R}{R}{G}{G}',
    colorIdentity: ['W', 'U', 'B', 'R', 'G'],
  },
  {
    name: 'The Ur-Dragon',
    frame: 2015,
    image: `${SCRYFALL}/1/0/10d42b35-844f-4a64-9981-c6118d45e826.jpg?1783915607`,
    manaCost: '{4}{W}{U}{B}{R}{G}',
    colorIdentity: ['W', 'U', 'B', 'R', 'G'],
  },
  {
    name: 'It Came from Planet Glurg',
    frame: 2015,
    image: `${SCRYFALL}/c/9/c93330c2-b79b-4211-87ca-6ebc45b70dd9.jpg?1783920540`,
    manaCost: '{X}{X}{G}{U}',
    colorIdentity: ['G', 'U'],
  },
].map((c, i) => ({
  oracleId: `0000aaaa-0000-4000-8000-00000000069${i}`,
  name: c.name,
  imageUri: c.image,
  imageUriArtCrop: c.image.replace('/normal/', '/art_crop/'),
  colorIdentity: c.colorIdentity,
  manaCost: c.manaCost,
  // 0, 1, 12 and 1234 decks; ranks up to four digits, the widest a badge has to hold.
  deckCount: [12, 1, 1234, 0, 7, 1234, 999, 1][i],
  rank: [1, 2, 10, 999, 1234, 3, 4, 5][i],
}));

/**
 * The badge must stay off the whole card image, not only its printed name band.
 *
 * The issue's acceptance names the top 12 % of the image. The image box is 2:3 and the art
 * fills it with `object-fit: cover`; a Scryfall card is 488 x 680, wider than 2:3, so the
 * card's top edge is the box's top edge. Its name bar ends about 52 px down on the 1993 frame
 * (Nicol Bolas, LEG: 7.6 %) and 70 px on the modern frame (10.3 %), but about 80 px on a
 * showcase frame (Peregrin Took, LTR scroll; Mondrak, ONE: 11.8 %), so 12 % holds with almost
 * no margin, and some showcase frames print the name lower still. Every corner of every frame
 * holds card text, so the only safe place is off the art: the badge box must not meet the
 * image box at all, which covers the 12 % band and any frame.
 */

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

/**
 * Each card's link, image box, body, meta row, rank badge and mana symbols, as drawn, and the
 * lines its deck count is drawn on.
 */
function cards(page: Page) {
  return page.locator('.commander-card').evaluateAll((links) =>
    links.map((link) => {
      const box = (e: Element) => {
        const r = e.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      };
      // A box inside its padding, where its contents have to stay.
      const content = (e: Element) => {
        const b = box(e);
        const s = getComputedStyle(e);
        return {
          ...b,
          left: b.left + parseFloat(s.paddingLeft),
          right: b.right - parseFloat(s.paddingRight),
        };
      };
      const rank = link.querySelector('.commander-rank');
      // The tops of the drawn lines of "12 decks": one top when the number and its word share
      // a line. Only its text is measured: the stack icon's glyph sits on its own box.
      const count = link.querySelector('.deck-count')!;
      const text = Array.from(count.childNodes).find(
        (n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim(),
      )!;
      const range = document.createRange();
      range.selectNodeContents(text);
      const countLines = new Set(
        Array.from(range.getClientRects())
          .filter((r) => r.width > 0.5)
          .map((r) => Math.round(r.top)),
      ).size;
      // WCAG contrast of the count's ink on what is behind it: the body's translucent fill and
      // every layer above it are composited over the page, then the (translucent) ink over that.
      const channels = (css: string) => {
        const [r, g, b, a = 1] = css.match(/[\d.]+/g)!.map(Number);
        return { c: [r, g, b], a };
      };
      let back = [255, 255, 255];
      const layers: Element[] = [];
      for (let e: Element | null = count; e; e = e.parentElement) layers.unshift(e);
      for (const e of layers) {
        const { c, a } = channels(getComputedStyle(e).backgroundColor);
        back = back.map((v, i) => c[i] * a + v * (1 - a));
      }
      const ink = channels(getComputedStyle(count).color);
      const drawn = ink.c.map((v, i) => v * ink.a + back[i] * (1 - ink.a));
      const lum = (rgb: number[]) => {
        const [r, g, b] = rgb.map((v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const [hi, lo] = [lum(drawn), lum(back)].sort((x, y) => y - x);
      return {
        name: link.querySelector('.commander-name')!.textContent!.trim(),
        card: box(link),
        image: box(link.querySelector('.commander-card-img-wrap')!),
        body: content(link.querySelector('.commander-card-body')!),
        meta: box(link.querySelector('.commander-meta')!),
        rank: rank ? box(rank) : null,
        pips: Array.from(link.querySelectorAll('.commander-mana .ms')).map(box),
        countLines,
        countContrast: (hi + 0.05) / (lo + 0.05),
      };
    }),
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

test('the rank badge stays off every card’s art and on its card, no text is cut, the mana cost wraps inside the card, the deck count stays whole, and each grid row’s meta lines up, 320 to 1280 px, 100% and 200% text', async ({
  page,
  context,
}, info) => {
  await open(page, context);
  await sweep(page, {
    // A phone at the narrowest width the app supports, the SE, a large phone, and the SE held
    // sideways; a desktop.
    widths: info.project.use.hasTouch ? [320, 375, 414, { width: 667, height: 375 }] : [1280],
    scales: [1, 2],
    height: info.project.use.viewport!.height,
    each: async ({ where }) => {
      const all = await cards(page);
      for (const c of all) {
        const at = `${c.name} at ${where}`;
        expect(c.rank, `${at}: a rank badge`).not.toBeNull();
        expect
          .soft(
            intersects(c.rank!, c.image),
            `${at}: badge ${JSON.stringify(c.rank)} on the art ${JSON.stringify(c.image)}`,
          )
          .toBe(false);
        expect.soft(inside(c.rank!, c.card), `${at}: badge on its own card`).toBe(true);
        // MtgEngine#703: the card's overflow cut a long cost to "2 U U B"; the symbols wrap
        // inside the card body instead, and the deck count never breaks from its word.
        const outside = c.pips.filter((p) => !inside(p, c.body));
        expect
          .soft(
            outside.length,
            `${at}: ${outside.length} of ${c.pips.length} mana symbols past the card body ${JSON.stringify(c.body)}: ${JSON.stringify(outside[0])}`,
          )
          .toBe(0);
        expect.soft(c.countLines, `${at}: the deck count on one line`).toBe(1);
        // MtgEngine#722: the count is 12 px text, which WCAG 2.2 AA reads at 4.5:1 or better.
        expect
          .soft(c.countContrast, `${at}: the deck count's contrast on its card body`)
          .toBeGreaterThanOrEqual(4.5);
      }
      // The cards of one grid row are as tall as its longest name, and each meta row keeps to
      // its card's foot, so a one-line name does not leave its deck count floating mid-card.
      const rows = new Map<number, number[]>();
      for (const c of all) {
        const row = Math.round(c.card.top);
        rows.set(row, [...(rows.get(row) ?? []), Math.round(c.meta.bottom)]);
      }
      for (const [top, feet] of rows)
        expect
          .soft(new Set(feet).size, `${where}: meta rows of the grid row at y ${top}: ${feet}`)
          .toBe(1);
      await noOverlappingText(page, '.commander-grid', { where });
      // Names wrap whole, a long one-word name breaking inside, and the meta row reflows.
      await noCutText(page, '.commander-grid', { where });
      // A modern-frame and an old-frame card, and the ten-symbol cost, each whole, for the
      // reader to look at.
      for (const i of [0, 1, 5])
        await capture(
          page,
          `commander-rank-${i}-${where.replace(/\W+/g, '-')}`,
          page.locator('.commander-card').nth(i),
        );
    },
  });
});

test('each card link is named as it is drawn: the rank, then the card’s name once, then its deck count', async ({
  page,
  context,
}) => {
  await open(page, context);
  for (const c of COMMANDERS) {
    const link = page.locator('.commander-card', { has: page.getByText(c.name, { exact: true }) });
    const name = c.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // The art's alt used to repeat the name ahead of the rank ("Atraxa… #1 Atraxa…"), and the
    // stack icon's glyph (U+F585) sat between the name and the deck count.
    await expect(link).toHaveAccessibleName(
      new RegExp(`^#${c.rank}\\s+${name}\\s+${c.deckCount} decks?\\b`),
    );
  }
});
