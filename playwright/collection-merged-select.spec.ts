import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserContext, Locator, Page, Route } from '@playwright/test';
import {
  capture,
  expect,
  fonts,
  noHorizontalScroll,
  openScreen,
  settle,
  test,
  textScale,
} from './support/kit';

// MtgEngine#1033: with Merge printings on, a tile stands for several rows of one card. Selecting
// it takes every one of them, the windows count what will change, and Undo brings all back. The
// mock answers the way the API does: whole rows are changed by id, `seen` is checked row by row,
// and Undo restores the rows as they were.
const binder = JSON.parse(
  readFileSync(join(__dirname, 'fixtures', 'collection-detail.json'), 'utf8'),
);

interface Row {
  id: string;
  oracleId: string;
  board: string;
  quantity: number;
  quantityFoil: number;
  quantityEtched: number;
  tags: string[];
}

/** Two printings of one card, 1 regular and 1 regular + 1 etched, beside one other card. */
function startRows(): Row[] {
  const [card, other] = binder.cards;
  const printing = {
    ...card,
    id: '10330000-0000-4000-8000-000000000001',
    scryfallId: '10330000-0000-4000-8000-0000000000aa',
    quantityEtched: 1,
  };
  return structuredClone([card, printing, other]);
}

interface Writes {
  path: string;
  body: Record<string, unknown>;
}

/** The two printings with 99 other cards between: unmerged, the second is past row 100. */
function spreadRows(): Row[] {
  const [first, second, other] = startRows();
  const id = (n: number) => `20330000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const fillers = Array.from({ length: 99 }, (_, i) => ({
    ...other,
    id: id(i),
    oracleId: id(i),
  }));
  return [first, ...fillers, second];
}

/** How the merged query answers: held back until `gate` settles, or refused. */
interface Control {
  gate?: Promise<void>;
  fail?: boolean;
  /** The list answers with no cards. */
  none?: boolean;
}

/** The API for one binder. `writes` records what the page sent. */
async function server(
  page: Page,
  context: BrowserContext,
  writes: Writes[],
  control: Control,
  start: Row[],
) {
  if (process.env['CAPTURE_DIR'])
    await context.route(/^https:\/\/cards\.scryfall\.io\//, (r) => r.continue());
  let rows = start;
  let before = rows;
  const expiry = '2099-01-01T00:00:00Z';
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-expose-headers':
      'X-Compleat-Undo, X-Compleat-Undo-Expires, X-Compleat-Undo-Collections, X-Compleat-Undo-Kind',
  };

  /** The API's check of what the reader saw: one snapshot per id, equal to the stored row. */
  const refused = (body: { cardIds: string[]; seen?: Row[] }) =>
    body.seen !== undefined &&
    (body.seen.length !== body.cardIds.length ||
      body.cardIds.some((id, i) => {
        const row = rows.find((r) => r.id === id);
        const saw = body.seen![i];
        return (
          !row ||
          saw.quantity !== row.quantity ||
          saw.quantityFoil !== row.quantityFoil ||
          saw.quantityEtched !== row.quantityEtched
        );
      }));
  const conflict = (route: Route) =>
    route.fulfill({
      status: 409,
      headers: cors,
      json: { detail: 'Some cards changed. Reload and try again.' },
    });

  await page.route('**/api/storage-locations', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/collections/*/query', async (r) => {
    const request = r.request().postDataJSON() as {
      groupSameCard?: boolean;
      finish?: string;
      page?: number;
    };
    if (request.groupSameCard) await control.gate;
    if ((request.groupSameCard || request.finish) && control.fail)
      return r.fulfill({ status: 500, json: {} });
    const shown = request.finish === 'etched' ? rows.filter((x) => x.quantityEtched > 0) : rows;
    // As the API pages: 100 to a page, counted in cards when printings are merged.
    const units = new Map<string, Row[]>();
    for (const row of shown) {
      const key = request.groupSameCard ? row.oracleId : row.id;
      units.set(key, [...(units.get(key) ?? []), row]);
    }
    const number = request.page ?? 1;
    const cards = control.none
      ? []
      : [...units.values()].slice((number - 1) * 100, number * 100).flat();
    return r.fulfill({
      json: {
        ...binder,
        cards,
        pageData: { ...binder.pageData, page: number, total: units.size, totalRows: rows.length },
      },
    });
  });
  await page.route('**/api/collections/*/cards/bulk', (r) => {
    const body = r.request().postDataJSON() as {
      cardIds: string[];
      action: string;
      tag: string | null;
      seen?: Row[];
      finish?: 'etched';
    };
    writes.push({ path: 'bulk', body });
    if (refused(body)) return conflict(r);
    before = structuredClone(rows);
    // One finish (#1077): its copies leave, and a row with others stays. Only Etched is used here.
    if (body.finish === 'etched') {
      const hit = rows.filter((x) => body.cardIds.includes(x.id));
      if (hit.some((x) => !x.quantityEtched))
        return r.fulfill({ status: 409, headers: cors, json: { detail: 'No copy.' } });
      const copiesRemoved = hit.reduce((n, x) => n + x.quantityEtched, 0);
      for (const row of hit) row.quantityEtched = 0;
      const { valuation, insights, setOptions } = binder.pageData;
      return r.fulfill({
        headers: cors,
        json: {
          undoToken: 'undo-1033',
          expiresAt: expiry,
          affected: hit.length,
          copiesRemoved,
          changes: {
            rows: hit,
            removedIds: [],
            summary: { totalRows: rows.length, valuation, insights, setOptions },
          },
        },
      });
    }
    if (body.action === 'remove') rows = rows.filter((x) => !body.cardIds.includes(x.id));
    else
      for (const row of rows)
        if (body.cardIds.includes(row.id)) row.tags = [...row.tags, body.tag!];
    return r.fulfill({
      headers: cors,
      json: { undoToken: 'undo-1033', expiresAt: expiry, affected: body.cardIds.length },
    });
  });
  await page.route('**/api/collections/*/cards/move', (r) => {
    const body = r.request().postDataJSON() as { cardIds: string[]; seen?: Row[] };
    writes.push({ path: 'move', body });
    if (refused(body)) return conflict(r);
    before = structuredClone(rows);
    rows = rows.filter((x) => !body.cardIds.includes(x.id));
    return r.fulfill({
      headers: {
        ...cors,
        'X-Compleat-Undo': 'undo-1033',
        'X-Compleat-Undo-Expires': expiry,
        'X-Compleat-Undo-Collections': binder.id,
        'X-Compleat-Undo-Kind': 'move',
      },
      json: {
        cardsMoved: body.cardIds.length,
        cardsFolded: 0,
        copiesTransferred: 0,
        removedCardIds: body.cardIds,
      },
    });
  });
  await page.route('**/api/collections/undo/*', (r) => {
    if (!new URL(r.request().url()).pathname.endsWith('/undo-1033'))
      return r.fulfill({ status: 404, headers: cors });
    rows = before;
    return r.fulfill({ status: 204, headers: cors });
  });
}

/** Opens the binder, merges printings and selects the merged tile. */
async function selectMergedTile(
  page: Page,
  context: BrowserContext,
  scale: 1 | 2 = 1,
  start = startRows(),
  beforeLoad?: (page: Page) => Promise<unknown>,
) {
  const writes: Writes[] = [];
  await openScreen(page, context, 'binder');
  await server(page, context, writes, {}, start);
  // After openScreen, whose fixed clock would replace a timer patched before it.
  await beforeLoad?.(page);
  await page.reload();
  await page.locator('.intro-skip').press('Enter');
  await expect(page.locator('.card-wrap')).toHaveCount(3);
  await page.locator('.view-trigger').click();
  await page.getByRole('switch', { name: 'Merge printings' }).click();
  await page.locator('.view-panel').getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('.card-wrap')).toHaveCount(2);
  await textScale(page, scale);
  await page.locator('.collection-select').press('Enter');
  await page.locator('.tile-select').first().press('Space');
  return writes;
}

/** A capture run only: the picture once the windows have stopped moving. */
async function shot(page: Page, name: string) {
  await settle(page);
  await capture(page, name);
}

/** Opens the spread binder unmerged, in select mode, with the first printing selected. */
async function openSpread(page: Page, context: BrowserContext, control: Control) {
  const writes: Writes[] = [];
  await openScreen(page, context, 'binder');
  await server(page, context, writes, control, spreadRows());
  await page.reload();
  await page.locator('.intro-skip').press('Enter');
  await expect(page.locator('.card-wrap')).toHaveCount(100);
  await page.locator('.collection-select').press('Enter');
  await page.locator('.tile-select').first().press('Space');
  return writes;
}

async function mergeOn(page: Page) {
  await page.locator('.view-trigger').click();
  await page.getByRole('switch', { name: 'Merge printings' }).click();
  await page.locator('.view-panel').getByRole('button', { name: 'Done' }).click();
}

async function expectOff(page: Page, reason: string) {
  await expect.soft(page.locator('.select-hold [role="status"]')).toHaveText(reason);
  await expect.soft(page.locator('.select-move-btn')).toBeDisabled();
  await expect.soft(page.locator('.select-edit-btn')).toBeDisabled();
}

/** The dock at 100% and 200% text, with nothing pushed sideways. */
async function dockShots(page: Page, name: string) {
  for (const scale of [1, 2] as const) {
    await textScale(page, scale);
    await noHorizontalScroll(page, `${name} at ${scale}00%`);
    const { width, height } = page.viewportSize()!;
    await shot(page, `${name}-x${scale}`);
    if (width > height && height < 500) {
      // Sideways the dock keeps under half the screen, cards above it, and scrolls to Done.
      const dock = (await page.locator('.select-bar').boundingBox())!;
      expect.soft(dock.height).toBeLessThan(height / 2);
      const card = page.locator('.card-wrap').first();
      await card.evaluate((element) => element.scrollIntoView({ block: 'start' }));
      expect.soft((await card.boundingBox())!.y).toBeLessThan(dock.y - 40);
      await shot(page, `${name}-x${scale}-cards`);
      await page.locator('.select-done').scrollIntoViewIfNeeded();
    }
    // Scrolled into view, it can stand a fraction of a pixel past the edge.
    await expect.soft(page.locator('.select-done')).toBeInViewport({ ratio: 0.99 });
  }
  await textScale(page, 1);
}

/** Both printings are removed once the list has been read, the second from past row 100. */
async function removesBoth(page: Page, writes: Writes[]) {
  await expect(page.locator('.select-edit-btn')).toBeEnabled();
  await expect(page.locator('.select-hold [role="status"]')).toHaveText('');
  await page.locator('.select-edit-btn').press('Enter');
  await expect.soft(page.locator('.bulk-remove')).toHaveText('Remove 3 copies');
  await page.locator('.bulk-remove').click();
  await page.locator('.confirm-ok').click();
  await expect.poll(() => writes.length).toBe(1);
  // In the order selected, which the filter changes; the mock checks `seen` against each id.
  expect([...(writes[0].body['cardIds'] as string[])].sort()).toEqual(ids().slice(0, 2).sort());
  // The 99 other cards are all that is left.
  await expect(page.locator('.card-wrap')).toHaveCount(99);
}

test('Move and Edit stay off while the merged page is on its way', async ({ page, context }) => {
  const control: Control = {};
  const writes = await openSpread(page, context, control);
  let answer!: () => void;
  control.gate = new Promise((done) => (answer = done));
  await mergeOn(page);
  await expectOff(page, 'Move and Edit are off while the list loads.');
  await dockShots(page, 'loading');
  answer();
  await removesBoth(page, writes);
});

test('a merged page that fails keeps them off and offers Try again', async ({ page, context }) => {
  const control: Control = { fail: true };
  const writes = await openSpread(page, context, control);
  await mergeOn(page);
  await expectOff(
    page,
    'Move and Edit are off. The list did not load. The server had a fault. Try again in a moment.',
  );
  // The bar says it: a toast would say it again, over the search field (MtgEngine#1046).
  await expect.soft(page.locator('.toast')).toHaveCount(0);
  await dockShots(page, 'failed');
  if (page.viewportSize()!.height > page.viewportSize()!.width) {
    // At 200% text a card is still in view above the bar.
    await textScale(page, 2);
    const dock = (await page.locator('.select-bar').boundingBox())!;
    const card = page.locator('.card-wrap').first();
    // Scrolls to where most of the card shows: rows of the screen where the card itself is
    // on top, not the header or the bar.
    const seen = await card.evaluate((element) => {
      let scroller = element.parentElement!;
      while (
        scroller !== document.body &&
        !(
          scroller.scrollHeight > scroller.clientHeight &&
          /auto|scroll/.test(getComputedStyle(scroller).overflowY)
        )
      )
        scroller = scroller.parentElement!;
      if (scroller === document.body) scroller = document.documentElement;
      const x = element.getBoundingClientRect().x + 20;
      let [best, at] = [0, 0];
      for (let top = 0; top <= scroller.scrollHeight; top += 20) {
        scroller.scrollTop = top;
        let rows = 0;
        for (let y = 0; y < innerHeight; y++)
          if (element.contains(document.elementFromPoint(x, y))) rows++;
        if (rows > best) [best, at] = [rows, top];
      }
      scroller.scrollTop = at;
      return best;
    });
    expect.soft(seen, `card rows in view above a bar at ${dock.y}`).toBeGreaterThan(60);
    await shot(page, 'failed-x2-card');
    // "N selected" shares Done's row, so the bar is a row shorter. No height in px: how many
    // lines a label takes depends on the font.
    if (page.viewportSize()!.width === 375) {
      const count = (await page.locator('.select-count').boundingBox())!;
      const done = (await page.locator('.select-done').boundingBox())!;
      expect.soft(count.x + count.width, 'the count is left of Done').toBeLessThanOrEqual(done.x);
      expect
        .soft(Math.abs(count.y + count.height / 2 - (done.y + done.height / 2)), 'on its row')
        .toBeLessThan(2);
    }
    const full = page.viewportSize()!;
    if (full.width === 375) await page.setViewportSize({ width: 320, height: 568 });
    // At the top of the cards, Done brings the line into view: its heading is on top.
    await page.locator('.grid-area').evaluate((node) => (node.scrollTop = 0));
    await page.locator('.select-done').click();
    await expect.poll(() => onTop(page.locator('.stale-rows .empty-title'))).toBe(true);
    await expect.soft(page.locator('.toast')).toHaveCount(0);
    await noHorizontalScroll(page, 'failed list after Done at 200%');
    await shot(page, 'failed-x2-done');
    await page.locator('.collection-select').press('Enter');
    await page.locator('.tile-select').first().press('Space');
    await textScale(page, 1);
  }
  control.fail = false;
  await page.locator('.select-retry').press('Enter');
  await expect(page.locator('.select-done')).toBeFocused();
  await removesBoth(page, writes);
});

/** Whether the middle of the element is the topmost thing there. */
const onTop = (element: Locator) =>
  element.evaluate((node) => {
    const box = node.getBoundingClientRect();
    return node.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
  });

test('Done far down a failed list keeps the reader’s place and says so once', async ({
  page,
  context,
}) => {
  const control: Control = { fail: true };
  await openSpread(page, context, control);
  await mergeOn(page);
  await expect(page.locator('.select-retry')).toBeVisible();
  const area = page.locator('.grid-area');
  // Chrome's scroll anchoring would keep the place by itself; other browsers have none.
  await page.addStyleTag({ content: '.grid-area { overflow-anchor: none; }' });
  await area.evaluate((node) => {
    node.closest('.detail-shell')!.scrollTop = 1e6;
    node.scrollTop = node.scrollHeight / 2;
  });
  // The first card in view, and where it stands.
  const [index, before] = await area.evaluate((node) => {
    const top = node.getBoundingClientRect().top;
    const cards = Array.from(node.querySelectorAll('.card-wrap'));
    const at = cards.findIndex((card) => card.getBoundingClientRect().bottom > top);
    return [at, cards[at].getBoundingClientRect().y];
  });
  expect(index).toBeGreaterThan(0);
  await page.locator('.select-done').click();
  await expect(page.locator('.stale-rows')).toHaveCount(1);
  await expect.soft(page.locator('.toast')).toContainText("This collection couldn't refresh.");
  await expect.soft(page.locator('.toast')).toContainText('Try again at the top of the list.');
  await settle(page);
  const after = (await page.locator('.card-wrap').nth(index).boundingBox())!.y;
  expect(Math.abs(after - before), `card moved from ${before} to ${after}`).toBeLessThan(1);
  await shot(page, 'failed-far-done');
  // Try again is at the head of the list: scrolling up reaches it.
  await area.evaluate((node) => (node.scrollTop = 0));
  const retry = page.locator('.stale-rows .le-action');
  await retry.scrollIntoViewIfNeeded();
  control.fail = false;
  await retry.click();
  await expect(page.locator('.stale-rows')).toHaveCount(0);
});

test('Done on a failed list with no cards shows the line', async ({ page, context }) => {
  const control: Control = { fail: true, none: true };
  await openScreen(page, context, 'binder');
  await server(page, context, [], control, spreadRows());
  await page.reload();
  await page.locator('.intro-skip').press('Enter');
  await expect(page.locator('app-card-grid-filters')).toBeVisible();
  await page.locator('.collection-select').click();
  await expect(page.locator('.select-done')).toBeVisible();
  await mergeOn(page);
  await expect(page.locator('.select-retry')).toBeVisible();
  await expect(page.locator('.card-wrap')).toHaveCount(0);
  await textScale(page, 2);
  await page.locator('.select-done').click();
  await expect.poll(() => onTop(page.locator('.stale-rows .empty-title'))).toBe(true);
  await expect(page.locator('.toast')).toHaveCount(0);
});

test('a filter switched off keeps them off until the hidden printing is read', async ({
  page,
  context,
}) => {
  const control: Control = {};
  const writes = await openSpread(page, context, control);
  await mergeOn(page);
  await expect(page.locator('.select-edit-btn')).toBeEnabled();
  const etched = page
    .locator('.binder-panel [data-chips=finish]')
    .getByRole('button', { name: 'Etched' });
  await page.locator('.filters-trigger').click();
  await etched.click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.card-wrap')).toHaveCount(1);
  await page.locator('.select-clear').click();
  await page.locator('.tile-select').first().press('Space');
  let answer!: () => void;
  control.gate = new Promise((done) => (answer = done));
  await page.locator('.filters-trigger').click();
  await etched.click();
  await page.keyboard.press('Escape');
  await expectOff(page, 'Move and Edit are off while the list loads.');
  answer();
  await removesBoth(page, writes);
});

/** How many words the last line of a label holds: one alone reads as a mistake. */
const lastLineWords = (label: Locator) =>
  label.evaluate((element) => {
    const tops: number[] = [];
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode())
      for (const word of Array.from(node.textContent!.matchAll(/\S+/g))) {
        const range = document.createRange();
        range.setStart(node, word.index!);
        range.setEnd(node, word.index! + word[0].length);
        tops.push(range.getBoundingClientRect().top);
      }
    const last = Math.max(...tops);
    return tops.filter((top) => last - top < 4).length;
  });

const ids = () => startRows().map((r) => r.id);
/** The two printings' own counts, as the page showed them: never the tile's total. */
const SEEN = [
  { board: 'main', quantity: 1, quantityFoil: 0, quantityEtched: 0 },
  { board: 'main', quantity: 1, quantityFoil: 0, quantityEtched: 1 },
];

test.beforeEach(({}, info) => {
  // The dock's height matters most on a short sideways phone, so its two tests run there too.
  const dock = /stay off|fails keeps/.test(info.title);
  const projects = ['se-375', 'desktop-1280', ...(dock ? ['phone-landscape'] : [])];
  test.skip(!projects.includes(info.project.name), 'one phone and one desktop');
});

test('a merged tile is removed whole, and Undo brings every printing back', async ({
  page,
  context,
}) => {
  const writes = await selectMergedTile(page, context);
  await expect.soft(page.locator('.select-count')).toHaveText('1 selected');
  await shot(page, 'selected');
  await page.locator('.select-edit-btn').press('Enter');
  await shot(page, 'edit');
  await expect.soft(page.locator('.bulk-remove')).toHaveText('Remove 3 copies');
  await page.locator('.bulk-remove').click();
  await shot(page, 'remove-confirm');
  await expect.soft(page.locator('.confirm-modal h2')).toHaveText('Remove 3 copies of 1 card?');
  await page.locator('.confirm-ok').click();
  const banner = page.locator('.collection-undo-banner');
  await expect.soft(banner).toContainText('Removed 3 copies of 1 card');
  await shot(page, 'removed');
  await expect.soft(page.locator('.card-wrap')).toHaveCount(1);
  expect(writes[0].body['cardIds']).toEqual(ids().slice(0, 2));
  expect(writes[0].body['seen']).toEqual(SEEN);

  await banner.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.card-wrap')).toHaveCount(2);
  await expect(page.locator('app-count-tab').first()).toContainText('3');
});

test('a merged tile is moved whole, and Undo brings every printing back', async ({
  page,
  context,
}) => {
  const writes = await selectMergedTile(page, context);
  await page.locator('.select-move-btn').press('Enter');
  const picker = page.locator('.picker-modal');
  await shot(page, 'move');
  await expect.soft(picker.locator('h2')).toHaveText('Move 3 copies of 1 card');
  await picker.locator('.picker-target').first().click();
  await picker.locator('.picker-confirm').click();
  const banner = page.locator('.collection-undo-banner');
  await expect.soft(banner).toContainText('Moved 3 copies of 1 card to Bulk');
  await shot(page, 'moved');
  expect(writes[0].body['cardIds']).toEqual(ids().slice(0, 2));
  expect(writes[0].body['seen']).toEqual(SEEN);

  await banner.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.card-wrap')).toHaveCount(2);
  await expect(page.locator('app-count-tab').first()).toContainText('3');
});

test('a tag is added to every printing of a merged tile', async ({ page, context }) => {
  const writes = await selectMergedTile(page, context);
  await page.locator('.select-edit-btn').press('Enter');
  await page.locator('input[name="tag"]').fill('Trade');
  await page.locator('.bulk-apply').click();
  await expect
    .soft(page.locator('.collection-undo-banner'))
    .toContainText('Added tag “Trade” to 3 copies of 1 card');
  expect(writes[0].body['cardIds']).toEqual(ids().slice(0, 2));
});

/** Narrows the binder to its Etched copies: one tile is left. */
async function etchedOnly(page: Page) {
  await page.locator('.filters-trigger').click();
  await page
    .locator('.binder-panel [data-chips=finish]')
    .getByRole('button', { name: 'Etched' })
    .click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.card-wrap')).toHaveCount(1);
}

test('with printings not merged, a Finish filter limits Remove to that finish too', async ({
  page,
  context,
}) => {
  const writes: Writes[] = [];
  await openScreen(page, context, 'binder');
  await server(page, context, writes, {}, startRows());
  await page.reload();
  await page.locator('.intro-skip').press('Enter');
  await expect(page.locator('.card-wrap')).toHaveCount(3);
  await etchedOnly(page);
  await page.locator('.collection-select').press('Enter');
  await page.locator('.tile-select').first().press('Space');
  await page.locator('.select-edit-btn').press('Enter');
  await expect.soft(page.locator('.bulk-remove')).toHaveText('Remove 1 etched copy');
  await page.locator('.bulk-remove').click();
  await expect.soft(page.locator('.confirm-modal h2')).toHaveText('Remove 1 etched copy?');
  await expect
    .soft(page.locator('.confirm-modal'))
    .toContainText('Only Etched copies are removed. Other finishes of these cards stay.');
  await shot(page, 'unmerged-remove-confirm');
  await page.locator('.confirm-ok').click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].body).toMatchObject({ action: 'remove', finish: 'etched', seen: [SEEN[1]] });
  const banner = page.locator('.collection-undo-banner');
  await expect.soft(banner).toContainText('Removed 1 etched copy');
  await banner.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.card-wrap')).toHaveCount(1);
});

test('a Finish filter that fails to read holds Edit with printings not merged', async ({
  page,
  context,
}) => {
  await openScreen(page, context, 'binder');
  await server(page, context, [], { fail: true }, startRows());
  await page.reload();
  await page.locator('.intro-skip').press('Enter');
  await expect(page.locator('.card-wrap')).toHaveCount(3);
  await page.locator('.filters-trigger').click();
  await page
    .locator('.binder-panel [data-chips=finish]')
    .getByRole('button', { name: 'Etched' })
    .click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.stale-rows')).toBeVisible();
  await page.locator('.collection-select').press('Enter');
  await page.locator('.tile-select').first().press('Space');
  // The old list is still up: Remove would take these rows whole under the Etched chip.
  await expectOff(
    page,
    'Move and Edit are off. The list did not load. The server had a fault. Try again in a moment.',
  );
  await expect(page.locator('.stale-rows')).toHaveCount(0);
  await shot(page, 'held-unmerged');
});

test('an empty filter result on a phone scrolls no further than the Undo line needs', async ({
  page,
  context,
}) => {
  await openScreen(page, context, 'binder');
  await server(page, context, [], { none: true }, startRows());
  await page.setViewportSize({ width: 375, height: 667 });
  await page.reload();
  await page.locator('.intro-skip').press('Enter');
  await page.locator('.filters-trigger').click();
  await page
    .locator('.binder-panel [data-chips=finish]')
    .getByRole('button', { name: 'Etched' })
    .click();
  await page.keyboard.press('Escape');
  const clear = page.locator('.no-results button').last();
  await expect(clear).toBeVisible();
  const area = page.locator('.grid-area');
  for (const face of ['system', 'dejavu'] as const) {
    await fonts(page, face);
    await area.evaluate((node) => (node.scrollTop = 0));
    await settle(page);
    // On screen as the page opens: no extra space above the words has pushed the button off.
    const at = (await clear.boundingBox())!;
    expect(at.y + at.height, `${face}: button on screen unscrolled`).toBeLessThanOrEqual(667);
    // Scrolled to the end, the button stands above the line (16px, its 70px and a gap) and no
    // higher. The scroll length itself follows the font: a wider one wraps the heading.
    await area.evaluate((node) => (node.scrollTop = node.scrollHeight));
    const box = (await clear.boundingBox())!;
    const room = 667 - (box.y + box.height);
    expect(room, face).toBeGreaterThan(86);
    expect(room, face).toBeLessThan(110);
  }
});

/** The Undo line stays for 5 s: held, so it is still up at every size a test looks at. */
const holdUndo = (page: Page) =>
  page.addInitScript(() => {
    const real = window.setTimeout.bind(window);
    window.setTimeout = ((run: TimerHandler, ms?: number, ...args: unknown[]) =>
      real(run, ms === 5000 ? 600_000 : ms, ...args)) as typeof window.setTimeout;
  });

/**
 * The empty list's words and button that the Undo line or the dock cover, with each scrolled to
 * the middle first when `scroll` is set.
 */
const hidden = (page: Page, scroll: boolean) =>
  page.locator('.empty-state').evaluate((empty, scrolled) => {
    const line = document.querySelector('.collection-undo-banner');
    if (!line) return ['the Undo line is gone'];
    return Array.from(empty.querySelectorAll('.empty-title, .empty-sub, button'))
      .filter((part) => part.checkVisibility())
      .filter((part) => {
        const covered = () => {
          const box = part.getBoundingClientRect();
          const banner = line.getBoundingClientRect();
          const under =
            box.bottom > banner.top &&
            box.top < banner.bottom &&
            box.right > banner.left &&
            box.left < banner.right;
          const seen = part.contains(
            document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2),
          );
          return under || !seen;
        };
        if (!scrolled) return covered();
        // Clear at some place a reader can scroll it to.
        return (['center', 'start', 'end'] as const).every((block) => {
          part.scrollIntoView({ block });
          return covered();
        });
      })
      .map((part) => part.textContent!.trim());
  }, scroll);

/**
 * The empty list with the Undo line up, at each size: the line stands at the bottom, above the
 * dock, and the words are clear of both (MtgEngine#1087).
 */
async function emptyUnderLine(page: Page, name: string) {
  const sizes = test.info().project.use.hasTouch
    ? [
        [320, 568],
        [375, 667],
        [667, 375],
      ]
    : [[1280, 800]];
  // CI's Linux font is DejaVu, about 18% wider: the line and the words wrap to more rows in it.
  for (const face of ['system', 'dejavu'] as const) {
    await fonts(page, face);
    for (const [width, height] of sizes)
      for (const scale of [1, 2] as const) {
        await page.setViewportSize({ width, height });
        await textScale(page, scale);
        // Where the reader is while selecting: the header parked above the cards.
        await page.locator('.detail-shell').evaluate((shell) => (shell.scrollTop = 1e6));
        const picture = `${name}-${face}-${width}-x${scale}`;
        await shot(page, picture);
        const at = `${face} ${width} at ${scale}00%`;
        const line = (await page.locator('.collection-undo-banner').boundingBox())!;
        const dock = page.locator('.select-bar');
        const docked = (await dock.count()) ? (await dock.boundingBox())!.height : 0;
        expect.soft(Math.abs(height - line.y - line.height - 16 - docked), at).toBeLessThan(2);
        // Upright at 375 and on a desktop it stands clear; elsewhere a scroll may be needed.
        const scroll = scale === 2 || (width !== 375 && width !== 1280);
        expect.soft(await hidden(page, scroll), at).toEqual([]);
        // Scrolled to the end, the room under the words holds the whole line: the button, last
        // of them, stands above it.
        await page.locator('.grid-area').evaluate((area) => (area.scrollTop = area.scrollHeight));
        if (scroll) await shot(page, `${picture}-scrolled`);
        const last = (await page.locator('.empty-state button').last().boundingBox())!;
        expect.soft(last.y + last.height, `${at}: button at the end`).toBeLessThanOrEqual(line.y);
        // And no more room than that: more would take the button off the top of the list.
        const list = (await page.locator('.grid-area').boundingBox())!;
        expect.soft(last.y, `${at}: button still in the list`).toBeGreaterThanOrEqual(list.y);
        await page.locator('.grid-area').evaluate((area) => (area.scrollTop = 0));
      }
  }
  await fonts(page, 'system');
  await textScale(page, 1);
}

test('under a Finish filter Remove takes only that finish, and Undo brings it back', async ({
  page,
  context,
}) => {
  const writes = await selectMergedTile(page, context, 1, startRows(), holdUndo);
  await etchedOnly(page);
  await page.locator('.select-edit-btn').press('Enter');
  await shot(page, 'filtered-edit');
  await expect.soft(page.locator('.bulk-remove')).toHaveText('Remove 1 etched copy');
  await expect
    .soft(page.locator('.bulk-body > p').first())
    .toContainText(
      'Tags, condition and location change on every copy, including the Regular copies your filters leave out.',
    );
  if (test.info().project.use.hasTouch) {
    for (const [width, height] of [
      [320, 568],
      [375, 667],
    ]) {
      await page.setViewportSize({ width, height });
      for (const scale of [1, 2] as const) {
        await textScale(page, scale);
        await noHorizontalScroll(page, `edit ${width} at ${scale}00%`);
        await shot(page, `edit-${width}-x${scale}`);
      }
    }
    await textScale(page, 1);
    await page.setViewportSize({ width: 320, height: 568 });
  }
  await page.locator('.bulk-remove').click();
  await shot(page, 'filtered-remove-confirm');
  await expect.soft(page.locator('.confirm-modal h2')).toHaveText('Remove 1 etched copy?');
  await expect
    .soft(page.locator('.confirm-modal'))
    .toContainText('Only Etched copies are removed. Other finishes of these cards stay.');
  await expect.soft(page.locator('.confirm-ok')).toHaveText('Remove 1 copy');
  await textScale(page, 2);
  await noHorizontalScroll(page, 'filtered confirm at 200%');
  await shot(page, 'filtered-remove-confirm-x2');
  await textScale(page, 1);
  await page.locator('.confirm-ok').click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].body).toMatchObject({
    action: 'remove',
    finish: 'etched',
    cardIds: [ids()[1]],
    seen: [SEEN[1]],
  });
  // The row keeps its regular copy, so it stays in the binder and leaves the Etched list.
  const banner = page.locator('.collection-undo-banner');
  await expect.soft(banner).toContainText('Removed 1 etched copy');
  await expect(page.locator('.card-wrap')).toHaveCount(0);
  await shot(page, 'filtered-removed');
  const all = page.locator('.select-all');
  await expect.soft(all).toHaveText('Select all');
  await expect.soft(all).toBeDisabled();
  await emptyUnderLine(page, 'filtered');

  await banner.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.card-wrap')).toHaveCount(1);
  await expect(page.locator('app-count-tab').first()).toContainText('2');
});

test('an emptied binder keeps its words clear of the Undo line', async ({ page, context }) => {
  const writes = await selectMergedTile(page, context, 1, startRows(), holdUndo);
  await page.locator('.select-all').click();
  await page.locator('.select-edit-btn').press('Enter');
  await page.locator('.bulk-remove').click();
  await page.locator('.confirm-ok').click();
  await expect.poll(() => writes.length).toBe(1);
  await expect(page.locator('.empty-state .empty-title')).toHaveText('No cards yet');
  await emptyUnderLine(page, 'binder');
});

/** How an Undo box lays out: its height, and whether its button stands beside the sentence. */
const lineLayout = (box: Locator, message?: string) =>
  box.evaluate((node, text) => {
    const sentence = node.querySelector('span') ?? node.firstChild!;
    if (text) sentence.textContent = text;
    const drawn = document.createRange();
    drawn.selectNodeContents(sentence);
    const words = drawn.getBoundingClientRect();
    const button = node.querySelector('button')!.getBoundingClientRect();
    const middle = button.top + button.height / 2;
    return {
      beside: button.left >= words.right && middle > words.top && middle < words.bottom,
      height: node.getBoundingClientRect().height,
    };
  }, message);

test('at 100% text the Undo and Close buttons stay on their sentence’s row', async ({
  page,
  context,
}) => {
  await selectMergedTile(page, context, 1, startRows(), holdUndo);
  const detail = 'These cards changed after the edit, so it cannot be undone. Reload to see them.';
  await page.route('**/api/collections/undo/*', (r) =>
    r.fulfill({
      status: 409,
      headers: { 'Access-Control-Allow-Origin': '*' },
      contentType: 'application/problem+json',
      body: JSON.stringify({ status: 409, detail }),
    }),
  );
  await page.locator('.select-edit-btn').press('Enter');
  await page.locator('.bulk-remove').click();
  await page.locator('.confirm-ok').click();
  const banner = page.locator('.collection-undo-banner');
  await expect(banner).toBeVisible();
  const sizes = [
    [1280, 800],
    [375, 667],
  ];
  for (const face of ['system', 'dejavu'] as const) {
    await fonts(page, face);
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      for (const message of ['Card moved', 'Removed 1 copy']) {
        const at = `${face} ${width} ${message}`;
        const line = await lineLayout(banner, message);
        expect.soft(line.beside, at).toBe(true);
        expect.soft(line.height, at).toBeLessThan(76);
        await shot(page, `short-${face}-${width}-${message.replace(/ /g, '-')}`);
      }
    }
  }
  await banner.getByRole('button', { name: 'Undo' }).click();
  const error = page.locator('.collection-undo-error');
  await expect(error).toContainText(detail);
  for (const face of ['system', 'dejavu'] as const) {
    await fonts(page, face);
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      expect.soft((await lineLayout(error)).beside, `${face} ${width} error`).toBe(true);
      await shot(page, `error-${face}-${width}`);
    }
  }
});

/** A binder name with spaces at 200 characters, and one unbroken word of 114. */
const LONG_MESSAGES = [
  'Moved 1 card to ' + 'Commander staples and spares '.repeat(7).slice(0, 200),
  'Moved 1 card to ' + 'Supercalifragilistic'.repeat(6).slice(0, 114),
];

/**
 * A long sentence in an Undo box at 320 x 568, 200% text: the box stays on the screen, its button
 * stays inside it, and the keyboard scrolls the sentence to its end.
 */
async function longTextFits(page: Page, box: Locator, name: string) {
  await page.setViewportSize({ width: 320, height: 568 });
  for (const face of ['system', 'dejavu'] as const) {
    await fonts(page, face);
    await textScale(page, 2);
    for (const [index, message] of LONG_MESSAGES.entries()) {
      const at = `${name} ${face} text ${index}`;
      const sentence = box.locator('span');
      await sentence.evaluate((node, text) => {
        node.textContent = text;
        node.scrollTop = 0;
      }, message);
      await shot(page, `long-${name}-${face}-${index}`);
      const outer = (await box.boundingBox())!;
      const inner = (await box.locator('button').boundingBox())!;
      expect.soft(outer.y, `${at}: box top`).toBeGreaterThanOrEqual(0);
      expect.soft(outer.y + outer.height, `${at}: box bottom`).toBeLessThanOrEqual(568);
      expect.soft(inner.y, `${at}: button top`).toBeGreaterThanOrEqual(outer.y);
      expect
        .soft(inner.y + inner.height, `${at}: button bottom`)
        .toBeLessThanOrEqual(Math.min(568, outer.y + outer.height));
      // A sentence that fits needs no scrolling; the 200-character one never fits above the dock.
      const unread = () =>
        sentence.evaluate((n) => n.scrollHeight - n.clientHeight - Math.ceil(n.scrollTop));
      if ((await unread()) <= 1) continue;
      await box.locator('button').focus();
      await page.keyboard.press('Shift+Tab');
      await expect.soft(sentence, `${at}: the sentence takes focus`).toBeFocused();
      await page.keyboard.press('End');
      await expect
        .poll(unread, { message: `${at}: scrolled to its end`, timeout: 3000 })
        .toBeLessThanOrEqual(1);
    }
  }
  await fonts(page, 'system');
  await textScale(page, 1);
}

test('a very long Undo message scrolls inside its box, with the button in view', async ({
  page,
  context,
}) => {
  test.slow();
  await selectMergedTile(page, context, 1, startRows(), holdUndo);
  await page.route('**/api/collections/undo/*', (r) =>
    r.fulfill({
      status: 409,
      headers: { 'Access-Control-Allow-Origin': '*' },
      contentType: 'application/problem+json',
      body: JSON.stringify({ status: 409, detail: 'These cards changed after the edit.' }),
    }),
  );
  await page.locator('.select-edit-btn').press('Enter');
  await page.locator('.bulk-remove').click();
  await page.locator('.confirm-ok').click();
  const banner = page.locator('.collection-undo-banner');
  await expect(banner).toBeVisible();
  await longTextFits(page, banner, 'docked');
  await page.locator('.select-done').click();
  await expect(page.locator('.select-bar')).toHaveCount(0);
  await longTextFits(page, banner, 'undocked');
  await banner.getByRole('button', { name: 'Undo' }).click();
  const error = page.locator('.collection-undo-error');
  await expect(error).toBeVisible();
  await longTextFits(page, error, 'error');
  await page.locator('.collection-select').press('Enter');
  await longTextFits(page, error, 'error-docked');
});

test('a Condition filter names the finish it leaves out', async ({ page, context }) => {
  const rows = startRows().map((row) => ({ ...row, condition: 'NM' }));
  const graded = (condition: string) => ({ condition, tags: [], addedAt: null, priceAtAdd: null });
  Object.assign(rows[0], { finishData: { nonfoil: graded('NM') } });
  Object.assign(rows[1], { finishData: { nonfoil: graded('NM'), etched: graded('LP') } });
  await selectMergedTile(page, context, 1, rows);
  await page.locator('.filters-trigger').click();
  await page
    .locator('.binder-panel [data-chips=condition]')
    .getByRole('button', { name: /NM|Near/ })
    .click();
  await page.keyboard.press('Escape');
  // Off until the filtered list arrives: a click waits for it, a key press would not.
  await page.locator('.select-edit-btn').click();
  await page.locator('.bulk-remove').click();
  await expect(page.locator('.confirm-modal')).toContainText(
    'Every copy is removed, including Etched copies your filters leave out.',
  );
  await shot(page, 'condition-remove-confirm');
  await textScale(page, 2);
  await noHorizontalScroll(page, 'condition confirm at 200%');
  await shot(page, 'condition-remove-confirm-x2');
});

test('the finish tooltip stays clear of the check mark', async ({ page, context }) => {
  await selectMergedTile(page, context);
  const tile = page.locator('.card-wrap').first();
  const tip = tile.locator('.count-tab-tip');
  const check = tile.locator('.tile-select i');
  // By touch a held finger raises it, with a mouse the pointer over the tab.
  const tab = tile.locator('app-count-tab');
  if (test.info().project.use.hasTouch)
    await tab.dispatchEvent('pointerdown', { pointerType: 'touch' });
  else await tab.hover();
  await expect(tip).toBeVisible();
  await shot(page, 'tooltip');
  const [t, c] = [(await tip.boundingBox())!, (await check.boundingBox())!];
  const apart =
    t.x >= c.x + c.width || c.x >= t.x + t.width || t.y >= c.y + c.height || c.y >= t.y + t.height;
  expect(apart, `tip ${JSON.stringify(t)} over check ${JSON.stringify(c)}`).toBe(true);
});

test('the windows fit at 200% text', async ({ page, context }) => {
  await selectMergedTile(page, context, 2);
  await shot(page, 'x2-selected');
  await page.locator('.select-edit-btn').press('Enter');
  await noHorizontalScroll(page, 'edit at 200%');
  await shot(page, 'x2-edit');
  await page.locator('.bulk-remove').click();
  await noHorizontalScroll(page, 'confirm at 200%');
  await shot(page, 'x2-remove-confirm');
  expect.soft(await lastLineWords(page.locator('.confirm-modal h2'))).toBeGreaterThan(1);
  expect.soft(await lastLineWords(page.locator('.confirm-ok'))).toBeGreaterThan(1);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.locator('.select-move-btn').press('Enter');
  await noHorizontalScroll(page, 'move at 200%');
  await shot(page, 'x2-move');
  expect.soft(await lastLineWords(page.locator('.picker-modal h2'))).toBeGreaterThan(1);
});
