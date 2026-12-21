import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectAtLeastPx } from './support/min-size';
import { noUnansweredApi, openRoute } from './support/open-route';
import { settle as settleAnimations } from './support/settle';
import { resize } from './support/sweep';

// The collection tile's quick controls (MtgEngine#411, MtgEngine#413). With a mouse the
// strip (Flip, the printing, the normal and foil counts) rises on hover or focus; on touch a
// tap opens a sheet instead. The strip may cover the count pills, which it repeats. It may
// never cover the card's name line or a tile beside it, and a count in it is never cut off.
// Tiles under 112 px (50 % and 75 % zoom) cannot hold 36 px controls inside the art, so their
// strip runs down over the row below, within the tile's own width. Controls are 36 px with a
// mouse and 44 px on touch, with their centres hittable. Karma cannot see any of that: it is
// geometry in the real page, so it is measured here, with the most copies a card can hold.

const BINDER = 'c0000000-0000-4000-8000-000000000001';
const route = {
  id: 'collection-detail',
  path: `/collection/${BINDER}`,
  ready: '.card-wrap',
  signedIn: true,
};
const detail = readFileSync(join(__dirname, 'fixtures', 'collection-detail.json'), 'utf8');

/**
 * The printed title bar's share of the card height. Scryfall's 488 x 680 art puts the bar's
 * lower edge at 70 px, so a band of 10.3 % from the top of the art is the card's name line.
 */
const NAME_LINE = 70 / 680;
/** The printed name's capitals start 42 px down the 680 px art: the frame above them is free. */
const NAME_TEXT = 42 / 70;
/**
 * Whether the strip fits inside the art. Two counter rows (one finish and the add, or two
 * finishes) fit from 112 px (`$tile-strip-min`) with 36 px controls, and 16 px wider when the
 * two buttons of a row are 44 px. Three rows need 140 px (`$tile-strip-set`), 24 px wider at
 * 44 px (MtgEngine#637).
 */
const stripFits = (g: { tileWidth: number; cells: number }, min: number) =>
  g.cells > 2 ? g.tileWidth >= 140 + 3 * (min - 36) : g.tileWidth >= 112 + 2 * (min - 36);
/**
 * The most copies of one finish a card can hold (the API's `[Range(0, 9999)]`), in all three
 * finishes: one counter row each, and nothing left to add.
 */
const MOST = { quantity: 9999, quantityFoil: 9999, quantityEtched: 9999 };
/** The steppers of all three finishes, in registry order. */
const ALL_STEPS = ['regular', 'foil', 'etched'].flatMap((f) => [
  `Remove a${f === 'etched' ? 'n' : ''} ${f} copy of Acorn Stash`,
  `Add a${f === 'etched' ? 'n' : ''} ${f} copy of Acorn Stash`,
]);
const ZOOMS = [0.5, 0.75, 1, 1.5, 2];

test('quick controls never cover the name line or a tile beside them, and no count cuts off', async ({
  page,
  context,
}, info) => {
  const touch = !!info.project.use.hasTouch;
  test.skip(!touch && info.project.name !== 'desktop-1280', 'one pointer and one touch size');
  test.skip(touch && info.project.name !== 'se-375', 'one pointer and one touch size');
  // Five zooms, two text sizes and three states each.
  test.setTimeout(150_000);
  const api = await openTiles(page, context, MOST);
  const tile = flipTile(page);
  const min = touch ? 44 : 36;

  if (touch) {
    for (const width of [375, 320]) {
      // At 320 px and 200 % text the grid's sticky filter bar can be taller than the phone
      // and sits over every tile (MtgEngine#489). This test is about the tile's own
      // controls, so the bar scrolls away with the page here.
      await page.addStyleTag({ content: 'app-card-grid-filters { position: static !important; }' });
      await resize(page, { width, height: 667 });
      for (const scale of ['1', '2']) {
        await setTextScale(page, scale);
        const g = await geometry(tile);
        expect(g.controls.map((c) => c.name)).toEqual(['Flip card']);
        expectClear(g, min, `${width} px, text ${scale}`);
      }
    }
    // A tap on Flip flips the card; it does not also open the tile's quantity sheet.
    const flip = tile.getByTitle('Flip card');
    await flip.tap();
    await expect(flip).toHaveClass(/is-flipped/);
    await expect(page.locator('.qty-sheet-details')).toBeHidden();
    noUnansweredApi(api);
    return;
  }

  for (const scale of ['1', '2']) {
    await setTextScale(page, scale);
    for (const zoom of ZOOMS) {
      await setZoom(page, tile, zoom);
      const at = `zoom ${zoom}, text ${scale}`;
      // At rest: Flip alone, low on the art, where the strip fits; a thumbnail shows none.
      await expectAllStates(page, tile, min, at);
    }
  }
  noUnansweredApi(api);
});

test('a mouse at phone width gets 44 px controls and a strip shape that holds them', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'pointer controls');
  // 320 px leaves a 123 px tile, which holds the 36 px strip but not the 44 px one. The page
  // header takes most of a 568 px screen (all of it at 200 % text), and the grid's sticky
  // filter bar would sit over the tile, so the window is taller to show the strip whole.
  await resize(page, { width: 320, height: 1600 });
  const api = await openTiles(page, context, MOST);
  const tile = flipTile(page);
  for (const scale of ['1', '2']) {
    await setTextScale(page, scale);
    await expectAllStates(page, tile, 44, `320 px with a mouse, text ${scale}`);
  }
  noUnansweredApi(api);
});

/** At rest, hovered and keyboard-focused, the tile's controls keep every rule. */
async function expectAllStates(page: Page, tile: Locator, min: number, at: string) {
  // At rest: Flip alone, low on the art, where the strip fits; a thumbnail shows none.
  const rest = await geometry(tile);
  expectClear(rest, min, `${at}, at rest`);
  expect(rest.controls.length, `${at}, at rest: Flip`).toBe(stripFits(rest, min) ? 1 : 0);

  // Hovered and keyboard-focused: Flip, the printing (where the strip fits) and every count.
  for (const state of ['hovered', 'focused'] as const) {
    if (state === 'hovered') {
      const box = (await tile.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height - 2);
    } else {
      await page.mouse.move(0, 0);
      await tile.locator('.card-open').focus();
    }
    await settle(page);
    const g = await geometry(tile);
    expectClear(g, min, `${at}, ${state}`);
    expect(g.controls.map((c) => c.name)).toEqual(['Flip card', ...ALL_STEPS]);
    expect(g.counts, `${at}, ${state}: the strip shows every count`).toEqual([
      '9999',
      '9999',
      '9999',
    ]);
    expect(!!g.printing, `${at}, ${state}: the printing row`).toBe(stripFits(g, min));
    if (g.printing) expect(inside(g.printing, g.strip!), `${at}: printing in the strip`).toBe(true);
  }
  await tile.locator('.card-open').blur();
}

test('real clicks write the count they were clicked for at every zoom, and select mode puts the strip away', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'pointer controls');
  const counts = { quantity: 2, quantityFoil: 1, quantityEtched: 0 };
  const api = await openTiles(page, context, counts);
  const writes: { id: string; body: Record<string, unknown> }[] = [];
  // A write refreshes the owned-copies index the card search reads.
  await page.route('**/api/collections/owned', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/collections/*/cards/*', (r) => {
    const body = JSON.parse(r.request().postData() ?? '{}');
    const id = r.request().url().split('/').pop()!;
    writes.push({ id, body });
    // Like the API, answer with the row and the collection's totals. Without totals the page
    // re-reads its rows after a write, and a click that lands before that read does is
    // computed from the written count, not the re-read one (MtgEngine#498).
    const { cards, pageData } = tileData(counts);
    const { totalRows, valuation, insights } = pageData;
    return r.fulfill({
      json: {
        ...cards[0],
        id,
        ...body,
        summary: { totalRows, valuation, insights, setOptions: [] },
      },
    });
  });

  for (const [i, zoom] of ZOOMS.entries()) {
    // A fresh tile per zoom, so each starts at 2 regular and 1 foil.
    const tile = nthTile(page, i);
    await setZoom(page, tile, zoom);
    const id = (await tile.evaluate((el) =>
      el.closest('.card-wrap')!.getAttribute('data-card-id'),
    ))!;
    const box = (await tile.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height - 2);
    await settle(page);
    await click(page, tile.getByRole('button', { name: /^Add a regular copy/ }));
    await expect.poll(() => writes.length, `zoom ${zoom}: Add regular`).toBe(2 * i + 1);
    expect(writes[2 * i]).toEqual({
      id,
      body: expect.objectContaining({ quantity: 3, quantityFoil: 1 }),
    });
    // The answer to the first write holds 3 regular, and the page keeps it.
    await click(page, tile.getByRole('button', { name: /^Remove a foil copy/ }));
    await expect.poll(() => writes.length, `zoom ${zoom}: Remove foil`).toBe(2 * i + 2);
    expect(writes[2 * i + 1]).toEqual({
      id,
      body: expect.objectContaining({ quantity: 3, quantityFoil: 0 }),
    });
    await page.mouse.move(0, 0);
  }

  // A real pointer on the visible centre of Flip flips the card and opens nothing.
  const tile = flipTile(page);
  await setZoom(page, tile, 1);
  const flip = tile.getByTitle('Flip card');
  const box = (await tile.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height - 2);
  await settle(page);
  await click(page, flip);
  await expect(flip).toHaveClass(/is-flipped/);
  await expect(page.locator('app-card-modal')).toHaveCount(0);

  await page.locator('.collection-select').click();
  await expect(flip).toBeHidden();
  await expect(tile.locator('.card-bottom')).toBeHidden();
  noUnansweredApi(api);
});

test('the count tab and strip labels read at 12 px or more', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'type is the same at every size');
  const api = await openTiles(page, context, { quantity: 2, quantityFoil: 1, quantityEtched: 0 });
  const tile = flipTile(page);
  await tile.locator('.card-open').focus();
  await settle(page);
  const type = await tile.evaluate((el) =>
    Array.from(
      el
        .closest('.card-wrap')!
        .querySelectorAll<HTMLElement>(
          'app-count-tab, .fc-name, .fc-num, .set-single-label, .ct-flip',
        ),
    ).map(
      (e) =>
        `${e.tagName.toLowerCase()}.${e.className.split(' ')[0]} ${getComputedStyle(e).fontSize}`,
    ),
  );
  expect(type.length).toBeGreaterThanOrEqual(5);
  expect(type[0]).toMatch(/^app-count-tab/);
  for (const row of type) expect(parseFloat(row.split(' ')[1]), row).toBeGreaterThanOrEqual(12);
  noUnansweredApi(api);
});

interface Box {
  name: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
  hit: boolean;
}

interface Geometry {
  tileWidth: number;
  /** The strip's counter rows (`--strip-cells`). */
  cells: number;
  tile: Box;
  neighbours: Box[];
  nameLine: Box;
  /** The count tab (one per tile), named by its accessible name. */
  pills: Box[];
  /** The tile's grid cell, which holds the tab where it hangs off the card. */
  cell: Box;
  controls: Box[];
  strip: Box | null;
  printing: Box | null;
  counts: string[];
  clipped: string[];
}

/** Every visible control of the tile, the strip, its neighbours, its name line and its pills. */
async function geometry(tile: Locator): Promise<Geometry> {
  // A hit test only answers inside the viewport, and large text pushes the grid down.
  await tile.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  return tile.evaluate((el, nameLine) => {
    const box = (e: Element, name = '') => {
      const r = e.getBoundingClientRect();
      const hit = e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      return { name, left: r.left, top: r.top, right: r.right, bottom: r.bottom, hit };
    };
    const shown = (e: Element) => {
      const s = getComputedStyle(e);
      const r = e.getBoundingClientRect();
      const strip = e.closest('.card-bottom');
      return (
        s.display !== 'none' &&
        s.visibility !== 'hidden' &&
        s.opacity !== '0' &&
        r.width > 0 &&
        (!strip || getComputedStyle(strip).opacity === '1')
      );
    };
    const art = el.querySelector('.ct-art')!.getBoundingClientRect();
    const strip = el.querySelector('.card-bottom');
    const printing = el.querySelector('.card-bottom > :is(.set-single-label, .set-select-menu)');
    const labels = Array.from(
      el.querySelectorAll<HTMLElement>('.card-bottom :is(.fc-name, .fc-num)'),
    ).filter(shown);
    return {
      tileWidth: el.getBoundingClientRect().width,
      cells: Number((el as HTMLElement).style.getPropertyValue('--strip-cells') || 1),
      tile: box(el, 'tile'),
      neighbours: Array.from(document.querySelectorAll('.card-tile'))
        .filter((n) => n !== el)
        .map((n) => box(n, 'neighbour')),
      nameLine: {
        name: 'name line',
        left: art.left,
        right: art.right,
        top: art.top,
        bottom: art.top + art.height * nameLine,
        hit: true,
      },
      pills: Array.from(el.closest('.card-wrap')!.querySelectorAll('app-count-tab')).map((p) =>
        box(p, p.getAttribute('aria-label')!),
      ),
      cell: box(el.closest('.card-wrap')!, 'cell'),
      controls: Array.from(el.querySelectorAll('.ct-flip, .card-bottom button'))
        .filter(shown)
        .map((c) => box(c, c.getAttribute('aria-label') ?? c.getAttribute('title') ?? '')),
      strip: strip && shown(strip) ? box(strip, 'strip') : null,
      printing: printing && shown(printing) ? box(printing, 'printing') : null,
      counts: labels.filter((l) => l.matches('.fc-num')).map((l) => l.textContent!.trim()),
      clipped: [
        ...labels
          .filter((l) => l.scrollWidth > l.clientWidth)
          .map((l) => `${l.textContent!.trim()} ${l.scrollWidth}/${l.clientWidth}px`),
        // The tab's face (its tip hangs below it on purpose) stays inside the tab.
        ...Array.from(el.closest('.card-wrap')!.querySelectorAll('app-count-tab'))
          .filter((t) => {
            const face = t.querySelector('.count-tab-face')!.getBoundingClientRect();
            const tab = t.getBoundingClientRect();
            return face.left < tab.left - 0.5 || face.right > tab.right + 0.5;
          })
          .map((t) => `tab ${t.getAttribute('aria-label')}`),
      ],
    };
  }, NAME_LINE);
}

const overlap = (a: Box, b: Box) =>
  Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
  Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;

const inside = (a: Box, b: Box) =>
  a.left >= b.left - 0.5 &&
  a.right <= b.right + 0.5 &&
  a.top >= b.top - 0.5 &&
  a.bottom <= b.bottom + 0.5;

function expectClear(g: Geometry, min: number, at: string): void {
  expect(g.clipped, `${at}: counts cut off`).toEqual([]);
  // A tile too narrow for the strip may have it run down over the row below; never sideways.
  const fits = stripFits(g, min);
  const beside = (n: Box) => n.top < g.tile.bottom - 0.5 && n.bottom > g.tile.top + 0.5;
  // The count tab hangs off the card's top-left corner into its cell's own margin: it stays in
  // that cell, off every other tile, and over the frame above the printed name (MtgEngine#635).
  expect(g.pills.length, `${at}: one count tab`).toBe(1);
  for (const p of g.pills) {
    expect(inside(p, g.cell), `${at}: tab ${p.name} stays in its cell`).toBe(true);
    expect(p.left < g.tile.left && p.top < g.tile.top, `${at}: tab on the corner`).toBe(true);
    expect(p.bottom - g.nameLine.top, `${at}: tab ${p.name} above the name`).toBeLessThanOrEqual(
      (g.nameLine.bottom - g.nameLine.top) * NAME_TEXT + 0.5,
    );
    for (const n of g.neighbours)
      expect(overlap(p, n), `${at}: tab ${p.name} covers a neighbour`).toBe(false);
  }
  const covering = [...g.controls, ...(g.strip ? [g.strip] : [])];
  for (const c of covering) {
    const column = { ...g.tile, top: c.top, bottom: c.bottom };
    expect(inside(c, fits ? g.tile : column), `${at}: ${c.name} stays on its tile`).toBe(true);
    expect(overlap(c, g.nameLine), `${at}: ${c.name} covers the name line`).toBe(false);
    for (const n of g.neighbours.filter((n) => fits || beside(n)))
      expect(overlap(c, n), `${at}: ${c.name} covers a neighbour`).toBe(false);
  }
  for (const [i, c] of g.controls.entries()) {
    expectAtLeastPx(Math.min(c.right - c.left, c.bottom - c.top), min, `${at}: ${c.name} size`);
    expect(c.hit, `${at}: ${c.name} takes a click at its centre`).toBe(true);
    for (const d of g.controls.slice(i + 1))
      expect(overlap(c, d), `${at}: ${c.name} covers ${d.name}`).toBe(false);
    if (g.printing)
      expect(overlap(c, g.printing), `${at}: ${c.name} covers the printing`).toBe(false);
  }
}

type TileCounts = { quantity: number; quantityFoil: number; quantityEtched: number };

/** Twenty copies of a double-faced card, so the measured tile has neighbours on every side. */
function tileData(counts: TileCounts) {
  const data = JSON.parse(detail);
  data.cards[0].cardDetails.imageUriNormalBack = data.cards[1].cardDetails.imageUriNormal;
  data.cards = Array.from({ length: 20 }, (_, i) => ({
    ...data.cards[0],
    id: '60000000-0000-4000-8000-' + String(i).padStart(12, '0'),
    ...counts,
  }));
  data.pageData.totalRows = data.pageData.total = data.cards.length;
  return data;
}

async function openTiles(page: Page, context: Parameters<typeof openRoute>[1], counts: TileCounts) {
  const data = tileData(counts);
  await page.route(`**/api/collections/${BINDER}/query`, (r) => r.fulfill({ json: data }));
  await page.route('**/api/preferences', (r) => r.fulfill({ json: {} }));
  await page.route('**/api/collections/*/filter-choices', (r) =>
    r.fulfill({ json: { types: ['Creature'], tags: [] } }),
  );
  await page.route('**/api/cards/*/printings', (r) => r.fulfill({ json: [] }));
  return openRoute(page, context, route);
}

/**
 * The tile in the grid's nth cell. A cell renders its tile only while it is near the viewport,
 * so the cell, which is always there, is what finds it.
 */
const nthTile = (page: Page, n: number) => page.locator('.card-wrap').nth(n).locator('.card-tile');

/** The second tile of the first row: a neighbour on each side and one below. */
const flipTile = (page: Page) => nthTile(page, 1);

/** Scrolls the measured tile's cell to the middle of the viewport, so the tile renders. */
async function revealFlipTile(page: Page): Promise<void> {
  await page
    .locator('.card-wrap')
    .nth(1)
    .evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await settle(page);
}

/** A real pointer press on the visible centre of a control. */
async function click(page: Page, control: Locator): Promise<void> {
  const b = (await control.boundingBox())!;
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
}

async function setZoom(page: Page, tile: Locator, zoom: number): Promise<void> {
  await page.mouse.move(0, 0);
  await tile.evaluate(
    (el, z) => el.closest<HTMLElement>('.card-grid')!.style.setProperty('--card-zoom', String(z)),
    zoom,
  );
  await tile.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await settle(page);
}

async function setTextScale(page: Page, scale: string): Promise<void> {
  await page.evaluate((s) => document.documentElement.style.setProperty('--text-scale', s), scale);
  // Larger text pushes the grid down, and a cell off screen drops its tile.
  await revealFlipTile(page);
}

/** Waits out the strip's slide and Flip's ride, so boxes are measured where they come to rest. */
async function settle(page: Page): Promise<void> {
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await settleAnimations(page);
}
