import type { BrowserContext, Page } from '@playwright/test';
import { deck100 } from './support/deck-100';
import { DECK_READY, openInsights } from './support/deck-page';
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

// Only the mana curve offers columns now. Types use icons and subtypes use bars.

/** Real cards the 100-card deck lacks, so every Card Types bar draws, and two long creature types. */
const EXTRA = [
  { name: 'Karn, Scion of Urza', cardTypes: ['Planeswalker'], subtypes: ['Karn'] },
  { name: 'Invasion of Zendikar', cardTypes: ['Battle'], subtypes: ['Siege'] },
  { name: 'Assembly-Worker', cardTypes: ['Artifact', 'Creature'], subtypes: ['Assembly-Worker'] },
  { name: 'Mirror Entity', cardTypes: ['Creature'], subtypes: ['Shapeshifter'] },
];

const CARD_TYPES_CHART = 'app-deck-insights [data-section=types] app-stats-chart';
const CREATURE_TYPES_CHART =
  'app-deck-insights [data-section=subtypes] app-stats-chart:first-of-type';
const MANA_CURVE = 'app-deck-insights [data-section=manaCurve] app-stats-chart';
async function openStats(page: Page, context: BrowserContext) {
  await routeFixtures(page);
  const deck = deck100();
  const [first] = deck.cards;
  deck.cards.push(
    ...EXTRA.map((card, i) => ({
      ...structuredClone(first),
      id: `f0000000-0000-4000-8000-000000686${i}00`,
      oracleId: `0000cccc-0000-4000-8000-000000686${i}00`,
      cardDetails: {
        ...first.cardDetails,
        oracleId: `0000cccc-0000-4000-8000-000000686${i}00`,
        name: card.name,
        manaCost: '{3}',
        supertypes: [],
        cardTypes: card.cardTypes,
        subtypes: card.subtypes,
      },
    })),
  );
  await page.route(`**/api/decks/${deck.id}`, (r) => r.fulfill({ json: deck }));
  await page.route('**/api/collections/owned-oracle-ids', (r) => r.fulfill({ json: [] }));
  // CI draws both font tokens in DejaVu Sans, about 18% wider than Segoe UI.
  await fonts(page, 'dejavu');
  await openRoute(page, context, {
    id: 'deck-detail',
    path: '/deck/' + deck.id,
    ready: DECK_READY,
    signedIn: true,
  });
  await openInsights(page);
  await expect(page.locator(`${CARD_TYPES_CHART} .type-tile`)).toHaveCount(8);
  await expect(page.locator(`${CREATURE_TYPES_CHART} .sc-bar-row`)).toHaveCount(5);
}

test('deck stats: every vertical-bar label is read whole at 320, 375, 667 x 375 and 1280, text 100% and 200%', async ({
  page,
  context,
}) => {
  test.setTimeout(180_000);
  await openStats(page, context);
  await sweep(page, {
    widths: [320, 375, { width: 667, height: 375 }, 1280],
    scales: [1, 2],
    each: async ({ width, scale, where }) => {
      await capture(page, `686-card-types-${width}-${scale}`, page.locator(CARD_TYPES_CHART));
      await capture(
        page,
        `686-creature-types-${width}-${scale}`,
        page.locator(CREATURE_TYPES_CHART),
      );
      if (process.env['CAPTURE_DIR']) {
        await page.locator(CARD_TYPES_CHART).scrollIntoViewIfNeeded();
        await capture(page, `686-screen-${width}-${scale}`);
      }
      await capture(page, `731-mana-curve-${width}-${scale}`, page.locator(MANA_CURVE));
      // No opt-in: a label marked or titled is still cut when its box is narrower than its text.
      for (const chart of [CARD_TYPES_CHART, CREATURE_TYPES_CHART, MANA_CURVE]) {
        await noCutText(page, chart, { where: `${where} ${chart}` });
        await noOverlappingText(page, chart, { where: `${where} ${chart}` });
      }
      await expect(page.locator(CARD_TYPES_CHART + ' .type-tile')).toHaveCount(8);
      await expect(page.locator(CREATURE_TYPES_CHART + ' .sc-bar-row')).toHaveCount(5);
      await expect(
        page.locator(MANA_CURVE + ' .sc-vbar-label, ' + MANA_CURVE + ' .sc-label'),
      ).toHaveCount(8);
      await noHorizontalScroll(page, where);
    },
  });
});

test('deck stats: the vertical bars of one chart share one baseline and every label starts under its bar', async ({
  page,
  context,
}) => {
  await openStats(page, context);
  await sweep(page, {
    widths: [375, 1280],
    scales: [1, 2],
    each: async ({ where }) => {
      const charts = [MANA_CURVE];
      for (const chart of charts) {
        const cols = await page.locator(`${chart} .sc-vbar-col`).evaluateAll((els) =>
          els.map((col) => {
            const track = col.querySelector('.sc-vbar-track')!.getBoundingClientRect();
            const label = col.querySelector('.sc-vbar-label')!.getBoundingClientRect();
            return {
              base: Math.round(track.bottom),
              track: track.height,
              count: Number(col.querySelector('.sc-vbar-val')!.textContent),
              gap: Math.round(label.top - track.bottom),
              inside: label.left >= track.left - 0.5 && label.right <= track.right + 0.5,
              centred: Math.abs(label.left + label.right - track.left - track.right) <= 1,
            };
          }),
        );
        expect(new Set(cols.map((c) => c.base)).size, `${where} ${chart} baselines`).toBe(1);
        // Shared columns size the track itself in proportion to the count, including zero.
        const tallest = Math.max(...cols.map((c) => c.track));
        const peak = Math.max(...cols.map((c) => c.count));
        expect(tallest).toBeGreaterThan(40);
        for (const c of cols) {
          expect(Math.abs(c.track - (tallest * c.count) / peak)).toBeLessThan(0.1);
          expect(c.gap, `${where} ${chart} label under its bar`).toBeGreaterThanOrEqual(0);
          expect(c.gap, `${where} ${chart} label under its bar`).toBeLessThanOrEqual(4);
          expect(c.inside, `${where} ${chart} label within its column`).toBe(true);
          expect(c.centred, `${where} ${chart} label centred under its bar`).toBe(true);
        }
      }
    },
  });
});

// Chart labels and counts were 9 to 11 px and the section titles 10 px (MtgEngine#731): every line
// of text the drawer's charts draw is now at least the 12 px type floor on the reader's text size.
test('deck stats: every chart title, label and count is at least 12 px times the text size', async ({
  page,
  context,
}) => {
  await openStats(page, context);
  await sweep(page, {
    widths: [375, 1280],
    scales: [1, 2],
    each: async ({ scale = 1, where }) => {
      await noCutText(page, CARD_TYPES_CHART, { where });
      const small = await page
        .locator(`app-deck-insights h3, app-deck-insights app-stats-chart, ${MANA_CURVE}`)
        .evaluateAll((roots, floor) => {
          const under: string[] = [];
          for (const root of roots)
            for (const el of [root, ...Array.from(root.querySelectorAll('*'))]) {
              const own = Array.from(el.childNodes).some(
                (n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim(),
              );
              const size = parseFloat(getComputedStyle(el).fontSize);
              if (own && size < floor - 0.01)
                under.push(`"${el.textContent!.trim().slice(0, 20)}" ${size}px`);
            }
          return under;
        }, 12 * scale);
      expect(small, `${where}: text under ${12 * scale}px`).toEqual([]);
    },
  });
});

// The Mana Curve was hand-built in deck-detail and its bars were a background fill, which
// forced colours replace with Canvas: the curve read as bare counts (MtgEngine#730).
test('deck stats: in forced colours every Mana Curve bar with a count is drawn in a colour other than Canvas', async ({
  page,
  context,
}) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await openStats(page, context);
  const bars = await page
    .locator(`${MANA_CURVE} :is(.curve-bar.has-count, .sc-vbar-fill)`)
    .evaluateAll((els) => {
      // [r, g, b, alpha] of a computed colour.
      const rgba = (c: string) => {
        const [r, g, b, a = 1] = c.match(/[\d.]+/g)!.map(Number);
        return [r, g, b, a];
      };
      const probe = document.body.appendChild(document.createElement('span'));
      probe.style.cssText = 'background-color: Canvas';
      const canvas = rgba(getComputedStyle(probe).backgroundColor);
      probe.remove();
      return els.map((el) => {
        const fill = getComputedStyle(el).backgroundColor;
        const [r, g, b, a] = rgba(fill);
        // A transparent fill, or Canvas at any opacity, draws nothing on the Canvas page.
        const drawn = a > 0 && [r, g, b].some((v, i) => v !== canvas[i]);
        return drawn ? 'drawn' : `${el.className}: ${fill}`;
      });
    });
  // One bar per mana value the deck has cards at; on master each was transparent.
  const counts = await page.locator(`${MANA_CURVE} .sc-vbar-val`).allTextContents();
  const counted = counts.filter((count) => count !== '0');
  expect(counted.length, `counts ${counts}`).toBeGreaterThan(0);
  expect(bars).toEqual(counted.map(() => 'drawn'));
});

test('deck stats: in forced colours every bar is drawn in the text colour and its count stays legible', async ({
  page,
  context,
}) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await openStats(page, context);
  await page.getByRole('button', { name: 'Types view, Icons' }).click();
  await page.getByRole('menuitemradio', { name: 'Bars' }).click();
  await expect(page.locator(CARD_TYPES_CHART + ' .sc-fill')).toHaveCount(8);
  const drawn = await page
    .locator(`${CARD_TYPES_CHART} .sc-bar-row, ${CREATURE_TYPES_CHART} .sc-bar-row`)
    .evaluateAll((els) => {
      // The system colours as this page resolves them.
      const probe = document.body.appendChild(document.createElement('span'));
      probe.style.cssText = 'color: CanvasText; background-color: Canvas';
      const { color: text, backgroundColor: canvas } = getComputedStyle(probe);
      probe.remove();
      return els.map((el) => {
        const fill = getComputedStyle(el.querySelector('.sc-fill, .sc-vbar-fill')!);
        const count = el.querySelector('.sc-val')!;
        const bar = el.querySelector('.sc-fill')!.getBoundingClientRect();
        return {
          fill: fill.backgroundColor === text && text !== canvas,
          count:
            getComputedStyle(count).color === text &&
            count.getBoundingClientRect().left >= bar.right,
        };
      });
    });
  expect(drawn).toHaveLength(8 + 5);
  expect(drawn.filter((d) => !d.fill || !d.count)).toEqual([]);
});
