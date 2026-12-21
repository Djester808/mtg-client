import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import {
  capture,
  expect,
  fonts,
  noClippedControls,
  noCutText,
  noOverlappingText,
  openRoute,
  resize,
  routeFixtures,
  settle,
  sweep,
  test,
} from './support/kit';

// The owned-count tab (MtgEngine#635): one tab on each collection tile's top-left corner, half
// off the card, in place of the old count pills. It shows the total and a glyph per owned
// foil or etched finish; its accessible name is the exact split. It must sit on the card's
// corner, stay in the tile's own cell, and never cover the printed name, the mana cost, the
// select checkbox or another tile, at every width and text size, in DejaVu (CI's face).

const BINDER = 'c0000000-0000-4000-8000-000000000001';
const route = {
  id: 'collection-detail',
  path: `/collection/${BINDER}`,
  ready: '.card-wrap',
  signedIn: true,
};
const detail = JSON.parse(
  readFileSync(join(__dirname, 'fixtures', 'collection-detail.json'), 'utf8'),
);

/** The row the issue names: 2 regular, 1 foil and 2 etched copies. */
const SPLIT = { quantity: 2, quantityFoil: 1, quantityEtched: 2 };
const SPLIT_NAME = '2 regular · 1 foil · 2 etched';
/** Regular only, a count past 999, and the most a row can hold in every finish. */
const OTHERS = [
  { quantity: 1, quantityFoil: 0, quantityEtched: 0 },
  { quantity: 1234, quantityFoil: 0, quantityEtched: 0 },
  { quantity: 9999, quantityFoil: 9999, quantityEtched: 12 },
];
const WIDTHS = [320, 375, { width: 667, height: 375 }, 1280, 1920];
const SCALES = [1, 1.6, 2] as const;
/**
 * The printed name's capitals start 3.4 % of the card's width down on the old frame (Scryfall's
 * Llanowar Elves, LEA, measured), the highest of any frame; the modern frame's start at 8.6 %.
 */
const NAME_TEXT = 0.034;
/** The tab's ring (--count-tab-ring-w), drawn around its box. */
const RING = 2;
/**
 * Not drawn at rest: the tile's finish bar is transparent until hover or focus, and under a
 * 148 px tile it runs past the tile's right side by design (the hovered cell is raised above its
 * neighbours, and the bar is moved back onto the screen as it rises). tile-bar.spec.ts measures
 * it raised.
 */
const AT_REST = ['.card-bottom'];

/** Twelve rows of the fixture's first card, the first holding the split, then the others. */
function rows() {
  const data = structuredClone(detail);
  const counts = [SPLIT, ...OTHERS];
  data.cards = Array.from({ length: 12 }, (_, i) => ({
    ...data.cards[0],
    id: '63500000-0000-4000-8000-' + String(i).padStart(12, '0'),
    ...counts[i % counts.length],
  }));
  data.pageData.totalRows = data.pageData.total = data.cards.length;
  return data;
}

async function openBinder(page: Page, context: Parameters<typeof openRoute>[1]) {
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  await page.route(`**/api/collections/${BINDER}/query`, (r) => r.fulfill({ json: rows() }));
  // The card modal re-reads the card's rows: the same rows.
  await page.route(`**/api/collections/${BINDER}/rows*`, (r) => r.fulfill({ json: rows().cards }));
  // The tiles' real Scryfall art, so a capture shows the tab over a real card.
  if (process.env['CAPTURE_DIR'])
    await page.route('https://cards.scryfall.io/**', (r) => r.continue());
  await openRoute(page, context, route);
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Each rendered cell's tab, card, art, select box and every other tile. */
function cells(page: Page) {
  return page.locator('.card-wrap:has(.card-tile)').evaluateAll((wraps) => {
    const box = (e: Element | null) => {
      if (!e) return null;
      const r = e.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    };
    const tiles = wraps.map((w) => w.querySelector('.card-tile')!);
    return wraps.map((w, i) => ({
      cell: box(w)!,
      tab: box(w.querySelector('app-count-tab:not([hidden])')),
      card: box(tiles[i])!,
      art: box(tiles[i].querySelector('.ct-art')),
      select: box(w.querySelector('.tile-select')),
      others: tiles.filter((_, j) => j !== i).map((t) => box(t)!),
    }));
  });
}

const overlap = (a: Box, b: Box) =>
  Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
  Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;

const inside = (a: Box, b: Box) =>
  a.left >= b.left - 0.5 &&
  a.right <= b.right + 0.5 &&
  a.top >= b.top - 0.5 &&
  a.bottom <= b.bottom + 0.5;

/** Every tab hangs off its card's top-left corner, inside its cell, clear of all else. */
async function expectTabsPlaced(page: Page, where: string) {
  const all = await cells(page);
  expect(all.length, `${where}: tiles on screen`).toBeGreaterThan(0);
  for (const [i, c] of all.entries()) {
    const at = `${where}, tile ${i}`;
    expect(c.tab, `${at}: a tab`).not.toBeNull();
    const tab = c.tab!;
    // Off the card above and to the left, over its corner.
    expect(tab.left, `${at}: reaches left of the card`).toBeLessThan(c.card.left - 0.5);
    expect(tab.top, `${at}: rises above the card`).toBeLessThan(c.card.top - 0.5);
    expect(tab.right, `${at}: on the card`).toBeGreaterThan(c.card.left + 0.5);
    expect(tab.bottom, `${at}: on the card`).toBeGreaterThan(c.card.top + 0.5);
    expect(inside(tab, c.cell), `${at}: in its own cell`).toBe(true);
    for (const other of c.others) expect(overlap(tab, other), `${at}: off other tiles`).toBe(false);
    // The ring is drawn outside the box, so it counts: it must end above the old frame's name.
    if (c.art)
      expect(tab.bottom + RING - c.art.top, `${at}: above the printed name`).toBeLessThanOrEqual(
        // Under an 88 px card the fill keeps 1 px on it, the least that still reads as its corner.
        Math.max((c.art.right - c.art.left) * NAME_TEXT, 1 + RING) + 0.5,
      );
    if (c.select) expect(overlap(tab, c.select), `${at}: off the select box`).toBe(false);
  }
}

/** The tab of the tile in the first cell: the split row. */
const splitTab = (page: Page): Locator =>
  page.locator('.card-wrap').first().locator('app-count-tab');

test('the tab shows the total and finish glyphs, named by the exact split', async ({
  page,
  context,
}) => {
  await openBinder(page, context);
  const tab = splitTab(page);
  await expect(tab).toHaveAccessibleName(SPLIT_NAME);
  await expect(tab).toHaveRole('img');
  // The number and glyphs, as drawn (their gaps are layout, not characters).
  await expect(tab.locator('.count-tab-face')).toHaveText('5✦◆');
  // The tip is the split too, out of the accessibility tree: the name already says it.
  await expect(tab.locator('.count-tab-tip')).toHaveText(SPLIT_NAME);
  await expect(tab.locator('.count-tab-tip')).toBeHidden();
  // Regular only: just the number.
  await expect(page.locator('.card-wrap').nth(1).locator('.count-tab-face')).toHaveText('1');
  await capture(page, 'binder-grid');
  await capture(page, 'split-tab', page.locator('.card-wrap').first());
});

test('on every width and text size the tab sits on the corner and covers nothing', async ({
  page,
  context,
}) => {
  test.setTimeout(180_000);
  await openBinder(page, context);
  // At 320 px and 200 % text the sticky filter bar can be taller than the phone and sit over
  // every tile (MtgEngine#489); this measures the tiles, so the bar scrolls with the page.
  await page.addStyleTag({ content: 'app-card-grid-filters { position: static !important; }' });
  await sweep(page, {
    widths: WIDTHS,
    scales: [...SCALES],
    each: async ({ where, width, scale }) => {
      await page.locator('.card-wrap').first().scrollIntoViewIfNeeded();
      await expectTabsPlaced(page, where);
      await noOverlappingText(page, '.card-grid', { where, skip: AT_REST });
      await noCutText(page, '.card-grid', { where });
      await noClippedControls(page, '.card-grid', { where, skip: AT_REST });
      await capture(page, `grid-${width}-${(scale ?? 1) * 100}`);
    },
  });
});

test('the tab is 18 px high, and grows at half the pace of the grid zoom', async ({
  page,
  context,
}) => {
  await openBinder(page, context);
  const area = page.locator('.grid-area');
  const size = () =>
    splitTab(page).evaluate((el) => {
      const px = (e: Element, p: string) => parseFloat(getComputedStyle(e).getPropertyValue(p));
      const [total, glyph] = ['.count-tab-total', '.count-tab-glyph'].map(
        (s) => el.querySelector(s)!,
      );
      return {
        height: px(el, 'height'),
        pad: px(el, 'padding-left'),
        gap: px(el.querySelector('.count-tab-face')!, 'column-gap'),
        number: px(total, 'font-size'),
        glyph: px(glyph, 'font-size'),
      };
    });
  const at = async (zoom: number) => {
    await area.evaluate((el, z) => el.style.setProperty('--card-zoom', String(z)), zoom);
    await settle(page);
    await expectTabsPlaced(page, `zoom ${zoom}`);
    await capture(page, `zoom-${zoom * 100}`);
    return size();
  };
  const [full, small, large] = [await at(1), await at(0.5), await at(2)];
  expect.soft(full.height).toBeCloseTo(18, 1);
  expect.soft(full.pad).toBeLessThanOrEqual(6);
  expect.soft(full.gap).toBeLessThanOrEqual(3);
  expect.soft(full.number).toBeCloseTo(12, 1);
  expect.soft(full.glyph).toBeLessThan(full.number);
  // The number never goes under 12 px, and twice the card is one and a half times the tab.
  expect.soft(small.height).toBeCloseTo(18, 1);
  expect.soft(small.number).toBeCloseTo(12, 1);
  expect.soft(large.height).toBeCloseTo(27, 1);
  expect.soft(large.number).toBeCloseTo(18, 1);
});

test('select mode puts the checkbox clear of the tab', async ({ page, context }) => {
  await openBinder(page, context);
  await page.locator('.collection-select').click();
  await expect(page.locator('.tile-select').first()).toBeVisible();
  for (const width of [320, 1280]) {
    await resize(page, { width, height: 800 });
    await settle(page);
    await expectTabsPlaced(page, `select mode, ${width} px`);
    await noOverlappingText(page, '.card-grid', {
      where: `select mode, ${width} px`,
      skip: AT_REST,
    });
    await capture(page, `select-${width}`);
  }
});

test('the tab shows the split on its hover, and the raised strip takes its place', async ({
  page,
  context,
}, info) => {
  test.skip(!!info.project.use.hasTouch, 'hover and focus are pointer and keyboard states');
  await openBinder(page, context);
  const tab = splitTab(page);
  const tip = tab.locator('.count-tab-tip');
  const tile = page.locator('.card-wrap').first().locator('.card-tile');
  await tab.hover();
  await expect(tip).toBeVisible();
  await capture(page, 'tip-hover', page.locator('.card-wrap').first());
  // WCAG 1.4.13: Escape puts it away with the pointer still on the tab, until it comes back.
  await page.keyboard.press('Escape');
  await expect(tip).toBeHidden();
  await page.mouse.move(0, 0);
  await tab.hover();
  await expect(tip).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(tip).toBeHidden();
  // Hover or keyboard focus on the card raises its strip, a row per finish with its count:
  // the tip yields to it (MtgEngine#715). count-tab-strip.spec.ts measures the overlap.
  await tile.hover();
  await expect(tile.locator('.card-bottom')).toHaveCSS('opacity', '1');
  await expect(tip).toBeHidden();
  await page.mouse.move(0, 0);
  await tile.locator('.card-open').focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(tile.locator('.card-bottom')).toHaveCSS('opacity', '1');
  await expect(tip).toBeHidden();
});

test('a tap on the tab opens nothing', async ({ page, context }) => {
  await openBinder(page, context);
  const tab = splitTab(page);
  const box = (await tab.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.locator('app-card-modal')).toHaveCount(0);
});

test('name-only density keeps one readable tab per strip', async ({ page, context }) => {
  await openBinder(page, context);
  await page.getByRole('button', { name: /^View: / }).click();
  const view = page.getByRole('dialog', { name: 'View' });
  const name = view.getByRole('radio', { name: 'Name', exact: true });
  await name.click();
  await expect(name).toHaveAttribute('aria-checked', 'true');
  await view.getByRole('button', { name: 'Done' }).click();
  await expect(view).toBeHidden();
  await settle(page);
  const strips = await page.locator('.card-wrap:has(.card-tile)').count();
  expect(strips).toBeGreaterThan(1);
  await expect(page.locator('.card-wrap:has(.card-tile) app-count-tab:not([hidden])')).toHaveCount(
    strips,
  );
  await expectTabsPlaced(page, 'name density');
  await noOverlappingText(page, '.card-grid', { where: 'name density', skip: AT_REST });
  await noCutText(page, '.card-grid', { where: 'name density', skip: AT_REST });
  await capture(page, 'name-density');
});

test('forced colours keep the tab and its glyphs visible', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'forced-colors', 'the forced-colours project');
  await openBinder(page, context);
  const tab = splitTab(page);
  const look = await tab.evaluate((el) => {
    const s = getComputedStyle(el);
    const glyphs = Array.from(el.querySelectorAll('.count-tab-glyph')).map(
      (g) => getComputedStyle(g).color,
    );
    return { bg: s.backgroundColor, ink: s.color, outline: s.outlineStyle, glyphs };
  });
  expect(look.outline).toBe('solid');
  expect(look.bg).not.toBe(look.ink);
  expect(look.glyphs).toEqual([look.ink, look.ink]);
  await capture(page, 'forced-colors', page.locator('.card-wrap').first());
});

test('the card modal title carries the compact tab, inline after the name', async ({
  page,
  context,
}) => {
  await openBinder(page, context);
  await page.locator('.card-wrap').first().locator('.card-open').press('Enter');
  const row = page.locator('app-card-modal .modal-name-row');
  const tab = row.locator('app-count-tab.compact');
  await expect(tab).toHaveAccessibleName(SPLIT_NAME);
  await expect(tab.locator('.count-tab-face')).toHaveText('5✦◆');
  // Inline: inside the title row, not hanging off it.
  const [inRow, title] = await Promise.all([tab.boundingBox(), row.boundingBox()]);
  expect(inRow!.y).toBeGreaterThanOrEqual(title!.y - 0.5);
  expect(inRow!.y + inRow!.height).toBeLessThanOrEqual(title!.y + title!.height + 0.5);
  await noOverlappingText(page, 'app-card-modal .modal-name-row', { where: 'modal title' });
  await noCutText(page, 'app-card-modal .modal-name-row', { where: 'modal title' });
  await capture(page, 'modal-title');
});
