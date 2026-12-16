import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { noUnansweredApi, openRoute } from './support/open-route';

// The collection tile's quick controls (MtgEngine#411, MtgEngine#413). With a mouse the
// quantity strip rises over the art on hover or focus; on touch a tap opens a sheet instead.
// Either way the controls must stay on their own tile, leave the card's name line and its
// count pills in view, keep Flip off the name line, and stay 36 px with a mouse and 44 px on
// touch with their centres hittable. Karma cannot see any of that: it is geometry in the real
// page, so it is measured here.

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
 * lower edge at 70 px, so a band of 10.5 % from the top of the art is the card's name line.
 */
const NAME_LINE = 70 / 680;

test('quick controls stay on their own tile, clear of the name line and the counts', async ({
  page,
  context,
}, info) => {
  const touch = !!info.project.use.hasTouch;
  test.skip(!touch && info.project.name !== 'desktop-1280', 'one pointer and one touch size');
  test.skip(touch && info.project.name !== 'se-375', 'one pointer and one touch size');
  const api = await openTiles(page, context, { quantity: 12, quantityFoil: 3 });
  const tile = flipTile(page);
  const min = touch ? 44 : 36;

  if (touch) {
    for (const width of [375, 320]) {
      await page.setViewportSize({ width, height: 667 });
      for (const scale of ['1', '1.6']) {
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

  for (const scale of ['1', '1.6']) {
    await setTextScale(page, scale);
    for (const zoom of [0.5, 1, 2]) {
      await setZoom(page, tile, zoom);
      const at = `zoom ${zoom}, text ${scale}`;
      // At rest: Flip alone, and off the name line.
      expectClear(await geometry(tile), min, `${at}, at rest`);

      // Hovered: the strip, when the tile has room for one, and Flip beside it.
      const box = (await tile.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height - 2);
      await settle(page);
      const hovered = await geometry(tile);
      expectClear(hovered, min, `${at}, hovered`);
      if (hovered.tileWidth >= 108) {
        expect(hovered.controls.length, `${at}: the strip rises`).toBeGreaterThanOrEqual(5);
      }

      // Focused from the keyboard: the same controls, the same rules.
      await page.mouse.move(0, 0);
      await tile.locator('.card-open').focus();
      await settle(page);
      expectClear(await geometry(tile), min, `${at}, focused`);
      await tile.locator('.card-open').blur();
    }
  }
  noUnansweredApi(api);
});

test('a hovered strip writes the count it was clicked for, and select mode puts it away', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'pointer controls');
  const api = await openTiles(page, context, { quantity: 2, quantityFoil: 1 });
  const tile = flipTile(page);
  const flip = tile.getByTitle('Flip card');
  const box = (await tile.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height - 2);
  await settle(page);

  // A real pointer on the visible centre of Flip flips the card and nothing else.
  const f = (await flip.boundingBox())!;
  await page.mouse.click(f.x + f.width / 2, f.y + f.height / 2);
  await expect(flip).toHaveClass(/is-flipped/);
  await expect(page.locator('app-card-modal')).toHaveCount(0);

  const writes: string[] = [];
  // A write refreshes the owned-copies index the card search reads.
  await page.route('**/api/collections/owned', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/collections/*/cards/*', (r) => {
    writes.push(`${r.request().method()} ${r.request().postData()}`);
    return r.fulfill({ json: {} });
  });
  const add = tile.getByRole('button', { name: /^Add foil/ });
  const a = (await add.boundingBox())!;
  await page.mouse.click(a.x + a.width / 2, a.y + a.height / 2);
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toContain('"quantityFoil":2');

  await page.locator('.collection-select').click();
  await expect(flip).toBeHidden();
  await expect(tile.locator('.card-bottom')).toBeHidden();
  noUnansweredApi(api);
});

test('count pills and strip labels read at 12 px or more, the foil count at 4.5:1', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'type is the same at every size');
  const api = await openTiles(page, context, { quantity: 2, quantityFoil: 1 });
  const tile = flipTile(page);
  await tile.locator('.card-open').focus();
  await settle(page);
  const type = await tile.evaluate((el) =>
    Array.from(
      el.querySelectorAll<HTMLElement>('.qty-pill, .ctrl-label, .set-single-label, .ct-flip'),
    ).map((e) => `${e.className.split(' ')[0]} ${getComputedStyle(e).fontSize}`),
  );
  expect(type.length).toBeGreaterThanOrEqual(5);
  for (const row of type) expect(parseFloat(row.split(' ')[1]), row).toBeGreaterThanOrEqual(12);

  // The pill is translucent, so measure it over the lightest and the darkest art it can sit on.
  const ratios = await tile.locator('.qty-pill--foil').evaluate((el) => {
    const rgba = (s: string) => (s.match(/[\d.]+/g) ?? []).map(Number);
    const [r, g, b, a = 1] = rgba(getComputedStyle(el).backgroundColor);
    const ink = rgba(getComputedStyle(el).color);
    const lum = (c: number[]) => {
      const lin = c.map((v) =>
        v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4,
      );
      return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
    };
    return [0, 255].map((under) => {
      const bg = [r, g, b].map((v) => v * a + under * (1 - a));
      const [hi, lo] = [lum(ink), lum(bg)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    });
  });
  for (const ratio of ratios) expect(ratio).toBeGreaterThanOrEqual(4.5);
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
  tile: Box;
  neighbours: Box[];
  nameLine: Box;
  pills: Box[];
  controls: Box[];
  strip: Box | null;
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
        r.width > 0 &&
        (!strip || getComputedStyle(strip).opacity === '1')
      );
    };
    const art = el.querySelector('.ct-art')!.getBoundingClientRect();
    const strip = el.querySelector('.card-bottom');
    return {
      tileWidth: el.getBoundingClientRect().width,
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
      pills: Array.from(el.querySelectorAll('.qty-pill')).map((p) => box(p, p.textContent!)),
      controls: Array.from(el.querySelectorAll('.ct-flip, .card-bottom button'))
        .filter(shown)
        .map((c) => box(c, c.getAttribute('aria-label') ?? c.getAttribute('title') ?? '')),
      strip: strip && shown(strip) ? box(strip, 'strip') : null,
      clipped: Array.from(el.querySelectorAll<HTMLElement>('.card-bottom .ctrl-label'))
        .filter((l) => shown(l) && l.scrollWidth > l.clientWidth)
        .map((l) => `${l.textContent!.trim()} ${l.scrollWidth}/${l.clientWidth}px`),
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
  expect(g.clipped, `${at}: counts cut off in the strip`).toEqual([]);
  const covering = [...g.controls, ...(g.strip ? [g.strip] : [])];
  for (const c of covering) {
    expect(inside(c, g.tile), `${at}: ${c.name} stays on its tile`).toBe(true);
    expect(overlap(c, g.nameLine), `${at}: ${c.name} covers the name line`).toBe(false);
    for (const p of g.pills) expect(overlap(c, p), `${at}: ${c.name} covers ${p.name}`).toBe(false);
    for (const n of g.neighbours)
      expect(overlap(c, n), `${at}: ${c.name} covers a neighbour`).toBe(false);
  }
  for (const c of g.controls) {
    expect(
      Math.min(c.right - c.left, c.bottom - c.top),
      `${at}: ${c.name} size`,
    ).toBeGreaterThanOrEqual(min);
    expect(c.hit, `${at}: ${c.name} takes a click at its centre`).toBe(true);
  }
}

/** Twenty copies of a double-faced card, so the measured tile has neighbours on every side. */
async function openTiles(
  page: Page,
  context: Parameters<typeof openRoute>[1],
  counts: { quantity: number; quantityFoil: number },
) {
  const data = JSON.parse(detail);
  data.cards[0].cardDetails.imageUriNormalBack = data.cards[1].cardDetails.imageUriNormal;
  data.cards = Array.from({ length: 20 }, (_, i) => ({
    ...data.cards[0],
    id: '60000000-0000-4000-8000-' + String(i).padStart(12, '0'),
    ...counts,
  }));
  data.pageData.totalRows = data.pageData.total = data.cards.length;
  await page.route(`**/api/collections/${BINDER}/query`, (r) => r.fulfill({ json: data }));
  await page.route('**/api/preferences', (r) => r.fulfill({ json: {} }));
  await page.route('**/api/collections/*/filter-choices', (r) =>
    r.fulfill({ json: { types: ['Creature'], tags: [] } }),
  );
  await page.route('**/api/cards/*/printings', (r) => r.fulfill({ json: [] }));
  return openRoute(page, context, route);
}

/** The second tile of the first row: a neighbour on each side and one below. */
const flipTile = (page: Page) => page.locator('.card-tile').nth(1);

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
  await settle(page);
}

/** Waits out the strip's slide and Flip's ride, so boxes are measured where they come to rest. */
async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await new Promise(requestAnimationFrame);
    await Promise.all(document.getAnimations().map((a) => a.finished));
  });
}
