import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserContext, Page, Route } from '@playwright/test';
import {
  capture,
  expect,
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

/** The API for one binder. `writes` records what the page sent. */
async function server(page: Page, context: BrowserContext, writes: Writes[]) {
  if (process.env['CAPTURE_DIR'])
    await context.route(/^https:\/\/cards\.scryfall\.io\//, (r) => r.continue());
  let rows = startRows();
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
  await page.route('**/api/collections/*/query', (r) => {
    const request = r.request().postDataJSON() as { groupSameCard?: boolean; finish?: string };
    const shown = request.finish === 'etched' ? rows.filter((x) => x.quantityEtched > 0) : rows;
    const total = request.groupSameCard ? new Set(shown.map((x) => x.oracleId)).size : shown.length;
    return r.fulfill({
      json: {
        ...binder,
        cards: shown,
        pageData: { ...binder.pageData, total, totalRows: rows.length },
      },
    });
  });
  await page.route('**/api/collections/*/cards/bulk', (r) => {
    const body = r.request().postDataJSON() as {
      cardIds: string[];
      action: string;
      tag: string | null;
      seen?: Row[];
    };
    writes.push({ path: 'bulk', body });
    if (refused(body)) return conflict(r);
    before = structuredClone(rows);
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
    rows = before;
    return r.fulfill({ status: 204, headers: cors });
  });
}

/** Opens the binder, merges printings and selects the merged tile. */
async function selectMergedTile(page: Page, context: BrowserContext, scale: 1 | 2 = 1) {
  const writes: Writes[] = [];
  await openScreen(page, context, 'binder');
  await server(page, context, writes);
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

const ids = () => startRows().map((r) => r.id);
/** The two printings' own counts, as the page showed them: never the tile's total. */
const SEEN = [
  { board: 'main', quantity: 1, quantityFoil: 0, quantityEtched: 0 },
  { board: 'main', quantity: 1, quantityFoil: 0, quantityEtched: 1 },
];

test.beforeEach(({}, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'one phone and one desktop');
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

test('a filter leaves the hidden printing alone, and the windows say so', async ({
  page,
  context,
}) => {
  const writes = await selectMergedTile(page, context);
  await page.locator('.filters-trigger').click();
  await page
    .locator('.binder-panel [data-chips=finish]')
    .getByRole('button', { name: 'Etched' })
    .click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.card-wrap')).toHaveCount(1);
  await page.locator('.select-edit-btn').press('Enter');
  await shot(page, 'filtered-edit');
  await page.locator('.bulk-remove').click();
  await shot(page, 'filtered-remove-confirm');
  await expect.soft(page.locator('.confirm-modal h2')).toHaveText('Remove 2 copies of 1 card?');
  await expect.soft(page.locator('.confirm-modal')).toContainText('Copies hidden by filters stay.');
  await page.locator('.confirm-ok').click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].body['cardIds']).toEqual([ids()[1]]);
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
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.locator('.select-move-btn').press('Enter');
  await noHorizontalScroll(page, 'move at 200%');
  await shot(page, 'x2-move');
});
