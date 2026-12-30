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

// The deck Stats drawer's vertical bars read every label whole (MtgEngine#686). `.sc-vbar-label`
// sat under a 28-33 px column and ended in an ellipsis, so at 100% text on desktop "Enchantments"
// drew as "E…" and the `title` tooltip, which a finger cannot open, was the only way to read it.
// A chart with word labels now draws them turned a quarter, reading up from under each bar.

/** Real cards the 100-card deck lacks, so every Card Types bar draws, and two long creature types. */
const EXTRA = [
  { name: 'Karn, Scion of Urza', cardTypes: ['Planeswalker'], subtypes: ['Karn'] },
  { name: 'Invasion of Zendikar', cardTypes: ['Battle'], subtypes: ['Siege'] },
  { name: 'Assembly-Worker', cardTypes: ['Artifact', 'Creature'], subtypes: ['Assembly-Worker'] },
  { name: 'Mirror Entity', cardTypes: ['Creature'], subtypes: ['Shapeshifter'] },
];

const CARD_TYPES = [
  'Creatures',
  'Lands',
  'Instants',
  'Sorceries',
  'Enchantments',
  'Artifacts',
  'Planeswalkers',
  'Other',
];

/** The chart drawn under a section's header, found by the header's chart-type switch. */
const CHART = (section: string) =>
  `.chart-section-header:has([aria-label="${section} chart type"]) + app-stats-chart`;
const CARD_TYPES_CHART = CHART('Card types');
const CREATURE_TYPES_CHART = CHART('Creature types');
/** The Mana Curve has no chart-type switch: the chart under the one section title without one. */
const MANA_CURVE = '.stats-section > .curve-header:not(.chart-section-header) + *';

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
  for (const section of ['Card Types', 'Creature Types'])
    await page
      .getByRole('radiogroup', { name: `${section} chart type` })
      .getByRole('radio', { name: 'Vertical bars' })
      .click();
  await expect(page.locator(`${CARD_TYPES_CHART} .sc-vbar-label`)).toHaveText(CARD_TYPES);
  await expect(page.locator(`${CREATURE_TYPES_CHART} .sc-vbar-label`)).toHaveCount(10);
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
      // Ten turned labels at 200% text are 316 px, wider than a 320 px phone's sheet (288 px):
      // there, and only there, they are drawn as horizontal bars (MtgEngine#731). The desktop
      // panel grows with the text (MtgEngine#1158), so at 1280 px they fit. Every other chart
      // keeps the vertical bars the reader chose.
      const rows = scale === 2 && width === 320;
      await expect(page.locator(`${CREATURE_TYPES_CHART} .sc-bar-row`)).toHaveCount(rows ? 10 : 0);
      await expect(page.locator(`${CREATURE_TYPES_CHART} .sc-vbar-col`)).toHaveCount(rows ? 0 : 10);
      await expect(page.locator(`${CARD_TYPES_CHART} .sc-vbar-label`)).toHaveText(CARD_TYPES);
      await expect(page.locator(`${MANA_CURVE} .sc-vbar-label`)).toHaveCount(8);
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
    // 375, not 320: at 200% text the ten creature types are horizontal bars there (above).
    widths: [375, 1280],
    scales: [1, 2],
    each: async ({ width, scale, where }) => {
      const charts = [CARD_TYPES_CHART, MANA_CURVE];
      if (width === 375 || scale === 1) charts.push(CREATURE_TYPES_CHART);
      for (const chart of charts) {
        const cols = await page.locator(`${chart} .sc-vbar-col`).evaluateAll((els) =>
          els.map((col) => {
            const track = col.querySelector('.sc-vbar-track')!.getBoundingClientRect();
            const label = col.querySelector('.sc-vbar-label')!.getBoundingClientRect();
            return {
              base: Math.round(track.bottom),
              track: Math.round(track.height),
              gap: Math.round(label.top - track.bottom),
              inside: label.left >= track.left - 0.5 && label.right <= track.right + 0.5,
              centred: Math.abs(label.left + label.right - track.left - track.right) <= 1,
            };
          }),
        );
        expect(new Set(cols.map((c) => c.base)).size, `${where} ${chart} baselines`).toBe(1);
        // A bar is never squeezed flat by its label: the track keeps the chart's height.
        expect(Math.min(...cols.map((c) => c.track)), `${where} ${chart} track`).toBeGreaterThan(
          40,
        );
        for (const c of cols) {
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
  // Card Types as a pie, so its legend is measured beside the two kinds of bar.
  await page
    .getByRole('radiogroup', { name: 'Card Types chart type' })
    .getByRole('radio', { name: 'Pie chart' })
    .click();
  await expect(page.locator(`${CARD_TYPES_CHART} .pc-label`)).toHaveText(CARD_TYPES);
  await sweep(page, {
    widths: [375, 1280],
    scales: [1, 2],
    each: async ({ scale = 1, where }) => {
      await noCutText(page, CARD_TYPES_CHART, { where });
      const small = await page
        .locator(`.stats-section .curve-header, .stats-section app-stats-chart, ${MANA_CURVE}`)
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

test('deck stats: in forced colours every bar is drawn in the text colour and every track has an edge', async ({
  page,
  context,
}) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await openStats(page, context);
  // Card Types back to horizontal bars, so both bar kinds are on screen.
  await page
    .getByRole('radiogroup', { name: 'Card Types chart type' })
    .getByRole('radio', { name: 'Horizontal bars' })
    .click();
  await expect(page.locator(`${CARD_TYPES_CHART} .sc-fill`)).toHaveCount(CARD_TYPES.length);
  const drawn = await page
    .locator(`${CARD_TYPES_CHART} .sc-bar-row, ${CREATURE_TYPES_CHART} .sc-vbar-col`)
    .evaluateAll((els) => {
      // The system colours as this page resolves them.
      const probe = document.body.appendChild(document.createElement('span'));
      probe.style.cssText = 'color: CanvasText; background-color: Canvas';
      const { color: text, backgroundColor: canvas } = getComputedStyle(probe);
      probe.remove();
      return els.map((el) => {
        const fill = getComputedStyle(el.querySelector('.sc-fill, .sc-vbar-fill')!);
        const track = getComputedStyle(el.querySelector('.sc-track, .sc-vbar-track')!);
        return {
          fill: fill.backgroundColor === text && text !== canvas,
          edge: track.outlineStyle === 'solid' && track.outlineWidth === '1px',
        };
      });
    });
  expect(drawn).toHaveLength(CARD_TYPES.length + 10);
  expect(drawn.filter((d) => !d.fill || !d.edge)).toEqual([]);
});
