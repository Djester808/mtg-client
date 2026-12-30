import { type Page } from '@playwright/test';
import {
  capture,
  tokenDump,
  routeFixtures,
  expect,
  fonts,
  openRoute,
  resize,
  settle,
  test,
  textScale,
} from './support/kit';
import { join } from 'node:path';
import { noUnansweredApi } from './support/open-route';
import fixture from './fixtures/collection-detail.json';

import collections from './fixtures/collections.json';
import deck from './fixtures/deck-detail.json';
import { DECK_READY, openRules } from './support/deck-page';

const detail = structuredClone(fixture);
const art = process.env['COUNT_ART_DIR'];
if (art) {
  for (const [index, name, id] of [
    [0, "Dragon's Rage Channeler", '4ced112a-e775-4f97-97b3-74877e9dce12'],
    [1, 'Ledger Shredder', '7ea4b5bc-18a4-45db-a56a-ab3f8bd2fb0d'],
  ] as const) {
    const item = detail.cards[index];
    item.scryfallId = id;
    Object.assign(item.cardDetails, {
      name,
      imageUriNormal: 'https://cards.scryfall.io/' + id + '.jpg',
      imageUriSmall: 'https://cards.scryfall.io/' + id + '.jpg',
      imageUriArtCrop: 'https://cards.scryfall.io/' + id + '.jpg',
    });
  }
}
const initial = detail.cards[0];
const path = '/api/collections/' + detail.id;
const card = path + '/cards/' + initial.id;
const snapshot = (quantity: number) => ({
  board: 'main',
  quantity,
  quantityFoil: 0,
  quantityEtched: 0,
});
const route = {
  id: 'collection-detail',
  path: '/collection/' + detail.id,
  ready: '.card-wrap',
  signedIn: true,
};

// Both pages use one server. Omitting seen still replaces the counts, just as on the API.
function binder(start: number, name = initial.cardDetails.name) {
  let count = start;
  const writes: unknown[] = [];
  let conflicts = 0;
  let queries = 0;
  let release: () => void;
  const delay = new Promise<void>((resolve) => (release = resolve));
  const card1 = { ...initial, cardDetails: { ...initial.cardDetails, name } };
  const row = () => ({ ...card1, ...snapshot(count) });
  const summary = () => ({
    ...detail.pageData,
    valuation: { ...detail.pageData.valuation, copies: count + 1 },
    setOptions: [],
  });
  async function open(page: Page, hold = false) {
    if (art)
      await page.route('https://cards.scryfall.io/*', (r) =>
        r.fulfill({ path: join(art, new URL(r.request().url()).pathname.slice(1)) }),
      );
    await page.route('**/api/preferences', (r) => r.fulfill({ json: {} }));
    await page.route('**/api/cards/sets', (r) => r.fulfill({ json: [] }));
    await page.route('**/api/cards/*/printings', (r) => r.fulfill({ json: [] }));
    await page.route('**/api/collections/owned', (r) => r.fulfill({ json: [] }));
    await page.route('**' + path + '/query', (r) => {
      queries++;
      return r.fulfill({
        json: { ...detail, cards: [row(), detail.cards[1]], pageData: summary() },
      });
    });
    await page.route('**' + path + '/rows', (r) => {
      expect(r.request().method()).toBe('POST');
      expect(r.request().postDataJSON()).toEqual([initial.oracleId]);
      return r.fulfill({ json: count ? [row()] : [] });
    });
    await page.route(
      (url) => url.pathname === card,
      async (r) => {
        const req = r.request();
        const del = req.method() === 'DELETE';
        const params = new URL(req.url()).searchParams;
        const body = del ? null : req.postDataJSON();
        const seen = del
          ? params.size
            ? Object.fromEntries(
                [...params].map(([k, v]) => [k.slice(5), k === 'seen.board' ? v : Number(v)]),
              )
            : undefined
          : body.seen;
        writes.push(del ? Object.fromEntries(params) : body);
        if (hold && writes.length === 1) await delay;
        if (!count) return r.fulfill({ status: 404, json: { detail: 'Card not found' } });
        if (seen && Object.entries(snapshot(count)).some(([k, v]) => seen[k] !== v)) {
          conflicts++;
          return r.fulfill({
            status: 409,
            json: { detail: 'This card changed. Reload and try again.' },
          });
        }
        if (del) count = 0;
        else {
          expect(req.method()).toBe('PUT');
          count = body.quantity;
        }
        return r.fulfill({
          json: del
            ? { rows: [], removedIds: [initial.id], summary: summary() }
            : { ...row(), summary: summary() },
          headers: {
            'X-Compleat-Undo': '00000000-0000-4000-8000-000000000042',
            'X-Compleat-Undo-Expires': '2099-01-01T00:00:00Z',
            'X-Compleat-Undo-Collections': detail.id,
            'X-Compleat-Undo-Kind': del ? 'remove' : 'edit',
          },
        });
      },
    );
    return openRoute(page, page.context(), route);
  }
  return {
    open,
    writes,
    queries: () => queries,
    undo: () => (count = start),
    count: () => count,
    conflicts: () => conflicts,
    release: () => release(),
  };
}

async function controls(page: Page, side = false) {
  if (side) {
    await page.getByRole('button', { name: /^View:/ }).click();
    await page
      .getByRole('dialog', { name: 'View', exact: true })
      .getByRole('button', { name: 'Build', exact: true })
      .click();
    const row = page.locator('.side-list-row').first();
    return {
      plus: row.locator('.row-inc').first(),
      minus: row.locator('.row-dec').first(),
      count: row.locator('.row-qty').first(),
      suffix: 'x',
    };
  }
  const tile = page.locator('.card-wrap').first();
  const touch = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
  if (touch) await tile.locator('.ct-art').tap();
  else await tile.locator('.card-open').focus();
  const host = touch ? page.locator('.qty-sheet') : tile;
  return {
    plus: host.locator('.fc-inc').first(),
    minus: host.locator('.fc-dec').first(),
    count: host.locator('.fc-num').first(),
    suffix: '',
  };
}

test.beforeEach(({}, info) => test.skip(!['se-375', 'desktop-1280'].includes(info.project.name)));
for (const [name, start, delta, side] of [
  ['plus', 1, 1, false],
  ['minus', 2, -1, false],
  ['side list', 1, 1, true],
  ['last copy', 1, -1, false],
] as const) {
  test(name + ' applies one change after another reader added three', async ({ page, browser }) => {
    const server = binder(start);
    await server.open(page);
    const local = await controls(page, side);
    const computer = await browser.newPage();
    await resize(computer, { width: 1280, height: 800 });
    const api = await server.open(computer);
    const remote = await controls(computer);
    for (let i = 1; i <= 3; i++) {
      await remote.plus.click({ timeout: 4000 });
      await expect.poll(server.count).toBe(start + i);
    }
    noUnansweredApi(api);
    await computer.close();
    if (side) await local.plus.press('Enter');
    else await (delta > 0 ? local.plus : local.minus).click({ timeout: 4000 });
    const final = start + 3 + delta;
    await expect.poll(server.count, { timeout: 4500 }).toBe(final);
    expect(server.conflicts()).toBe(1);
    expect(server.writes.slice(3)).toEqual([
      start + delta === 0
        ? {
            'seen.board': 'main',
            'seen.quantity': '1',
            'seen.quantityFoil': '0',
            'seen.quantityEtched': '0',
          }
        : { quantity: start + delta, quantityFoil: 0, seen: snapshot(start) },
      { quantity: final, quantityFoil: 0, seen: snapshot(start + 3) },
    ]);
    await expect(page.getByText('Count changed on another device.', { exact: true })).toBeVisible();
    if (name === 'last copy') {
      await expect(page.locator('.card-wrap').first()).toHaveAttribute('data-card-id', initial.id);
      await expect(
        page.locator('[data-card-id="' + initial.id + '"] app-count-tab'),
      ).toHaveAttribute('aria-label', '3 regular');
    } else await expect(local.count).toHaveText(final + local.suffix);
    if (name === 'plus') {
      for (const scale of [1, 2] as const) {
        await textScale(page, scale);
        await settle(page);
        const toast = page.locator('.toast-stack .toast');
        await capture(page, 'count-change-' + scale * 100);
        await expect(toast).toContainText('Count changed on another device.');
        const box = (await toast.boundingBox())!;
        for (const control of [local.plus, local.minus, local.count]) {
          const target = (await control.boundingBox())!;
          expect(
            box.y + box.height <= target.y ||
              target.y + target.height <= box.y ||
              box.x + box.width <= target.x ||
              target.x + target.width <= box.x,
          ).toBe(true);
        }
      }
    }
  });
}
test('quick presses write confirmed counts without a conflict', async ({ page }) => {
  const server = binder(1);
  await server.open(page, true);
  const local = await controls(page);
  for (let i = 0; i < 3; i++) await local.plus.click({ timeout: 4000 });
  await expect(local.count).toHaveText('4');
  server.release();
  await expect.poll(server.count).toBe(4);
  expect(server.writes).toEqual(
    [1, 2, 3].map((n) => ({ quantity: n + 1, quantityFoil: 0, seen: snapshot(n) })),
  );
  expect(server.conflicts()).toBe(0);
});

test('binder move waits for three unanswered presses', async ({ page }) => {
  await routeFixtures(page);
  const server = binder(1);
  await server.open(page, true);
  const local = await controls(page);
  const moves: unknown[] = [];
  await page.route('**' + card + '/move', (r) => {
    expect(r.request().method()).toBe('POST');
    const body = r.request().postDataJSON();
    moves.push(body);
    if (Object.entries(snapshot(server.count())).some(([key, value]) => body.seen[key] !== value))
      return r.fulfill({
        status: 409,
        json: { detail: 'This card changed. Reload and try again.' },
      });
    return r.fulfill({
      json: {
        target: { ...initial, ...snapshot(server.count()) },
        sourceRemainder: null,
        summary: {
          ...detail.pageData,
          totalRows: 1,
          valuation: { ...detail.pageData.valuation, copies: 1 },
          setOptions: [],
        },
      },
    });
  });
  for (let i = 0; i < 3; i++) await local.plus.click();
  if (await page.locator('.qty-sheet').isVisible())
    await page.locator('.qty-sheet-details').click();
  else await page.locator('.card-wrap .card-open').first().press('Enter');
  await page.getByTitle('Move this card to another collection').click();
  await page.getByRole('radio', { name: /Bulk/ }).click();
  await page.getByRole('button', { name: 'Move', exact: true }).click();
  await settle(page);
  expect(moves).toEqual([]);
  server.release();
  await expect(page.locator('[data-card-id="' + initial.id + '"]')).toHaveCount(0);
  expect(moves).toEqual([
    {
      targetCollectionId: collections[1].id,
      quantity: 4,
      quantityFoil: 0,
      quantityEtched: 0,
      seen: snapshot(4),
    },
  ]);
  expect(server.count()).toBe(4);
});

test('Undo then plus uses the restored row before the page reload', async ({ page }) => {
  const server = binder(1);
  await server.open(page);
  const local = await controls(page);
  await local.plus.click();
  if (await page.locator('.qty-sheet').isVisible()) await page.locator('.qty-sheet-close').click();
  await page.route('**' + path + '/query', () => {});
  await page.route('**/api/collections/undo/00000000-0000-4000-8000-000000000042', (r) => {
    expect(r.request().method()).toBe('POST');
    expect(r.request().postDataJSON()).toEqual({});
    if (server.count() !== 2) return r.fulfill({ status: 409 });
    server.undo();
    return r.fulfill({ status: 204 });
  });
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByText('Change undone.')).toBeVisible();
  const again = await controls(page);
  await again.plus.click();
  await expect.poll(server.count).toBe(2);
  await expect(again.count).toHaveText('2');
  expect(server.conflicts()).toBe(0);
  expect(server.writes).toEqual(Array(2).fill({ quantity: 2, quantityFoil: 0, seen: snapshot(1) }));
  await expect(page.getByText(/another device/)).toHaveCount(0);
});

// The long name makes the sheet's title and the message taller: no edge is left free.
for (const name of [initial.cardDetails.name, 'Acornelia, Fashionable Filcher']) {
  test(`stalled press reloads once and the message clears the counter: ${name}`, async ({
    page,
  }, info) => {
    const server = binder(1, name);
    await page.clock.install();
    // The wider face a Linux runner draws: the message wraps to more lines in it.
    await fonts(page, 'dejavu');
    await server.open(page, true);
    const local = await controls(page);
    const queries = server.queries();
    await local.plus.click();
    await expect.poll(() => server.writes.length).toBe(1);
    await page.clock.fastForward(20001);
    const toast = page.locator('.toast-stack .toast');
    await expect(toast).toContainText(name + ' may have changed. The server did not reply.', {
      timeout: 3500,
    });
    await expect(local.count).toHaveText('1');
    expect(server.queries()).toBe(queries + 1);
    expect(server.writes).toEqual([{ quantity: 2, quantityFoil: 0, seen: snapshot(1) }]);
    for (const [width, height] of info.project.name === 'se-375'
      ? [
          [375, 667],
          [320, 568],
        ]
      : [[1280, 800]]) {
      await resize(page, { width, height });
      await textScale(page, 2);
      await settle(page);
      await capture(page, `timeout-${width}-${name.length}`);
      await tokenDump(
        page.locator('.toast-stack .toast, .toast-stack .toast *'),
        `timeout-${width}-${name.length}`,
      );
      const box = (await toast.boundingBox())!;
      await tokenDump(local.plus, `counter-${width}-${name.length}`);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(
        await toast.evaluate(
          (el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight,
        ),
      ).toBe(true);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(box.y + box.height).toBeLessThanOrEqual(height);
      // The counter, and on touch every other button of its sheet, stays in sight.
      const sheet = await page.locator('.qty-sheet-body').locator('button, .fc-num').all();
      for (const control of [local.plus, ...sheet]) {
        const at = (await control.boundingBox())!;
        expect(
          box.y + box.height <= at.y ||
            box.y >= at.y + at.height ||
            box.x >= at.x + at.width ||
            box.x + box.width <= at.x,
          await control.evaluate((el) => `the message covers ${el.className} "${el.textContent}"`),
        ).toBe(true);
      }
    }
  });
}

test('deck moves all three new copies to Maybe as soon as the rules allow it', async ({
  page,
  context,
}) => {
  await routeFixtures(page);
  await page.clock.install();
  const first = deck.cards[0];
  let count = first.quantity;
  let moved = false;
  const base = '/api/decks/' + deck.id;
  const legality = () => ({
    isLegal: count <= 4 || moved,
    isComplete: !moved,
    issues: moved ? ['DeckSize'] : [],
    cardCount: 56 + (moved ? 0 : count),
    minCards: 60,
    maxCards: null,
    cards:
      count > 4 && !moved
        ? [
            {
              oracleId: first.oracleId,
              name: first.cardDetails.name,
              copies: count,
              issues: ['TooManyCopies'],
              outsideColors: [],
              limit: 4,
            },
          ]
        : [],
  });
  const row = () => ({ ...first, ...snapshot(count), board: moved ? 'maybe' : 'main' });
  const writes: unknown[] = [];
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**' + base, (r) =>
    r.fulfill({
      json: {
        ...deck,
        format: 'modern',
        legality: legality(),
        cards: [row(), { ...deck.cards[1], quantity: 56 }],
      },
    }),
  );
  await page.route('**' + base + '/legality', (r) => r.fulfill({ json: legality() }));
  await page.route('**' + base + '/cards/' + first.id, async (r) => {
    expect(r.request().method()).toBe('PUT');
    const body = r.request().postDataJSON();
    writes.push(body);
    if (writes.length === 1) await held;
    if (Object.entries(snapshot(count)).some(([k, v]) => body.seen[k] !== v))
      return r.fulfill({
        status: 409,
        json: { detail: 'This card changed. Reload and try again.' },
      });
    count = body.quantity;
    moved = body.board === 'maybe';
    if (!moved) await r.fulfill({ json: row() });
  });
  await openRoute(page, context, {
    id: 'deck-detail',
    path: '/deck/' + deck.id,
    ready: DECK_READY,
    signedIn: true,
  });
  await page
    .getByRole('button', { name: first.cardDetails.name, exact: true })
    .first()
    .press('Enter');
  const plus = page.getByRole('button', { name: 'Add Another' });
  for (let i = 0; i < 3; i++) await plus.click();
  await page.keyboard.press('Escape');
  const panel = await openRules(page);
  const move = panel.locator('[data-fix="maybe"]');
  await expect(move).toHaveCount(0);
  expect(writes).toHaveLength(1);
  release();
  await move.click();
  await expect.poll(() => moved).toBe(true);
  await page.clock.fastForward(20001);
  await expect(page.locator('.toast-stack .toast')).toContainText(
    first.cardDetails.name + ' may have changed. The server did not reply.',
    { timeout: 3500 },
  );
  await expect(move).toHaveCount(0);
  await textScale(page, 2);
  await settle(page);
  await capture(page, 'timeout-deck');
  if (page.viewportSize()?.width === 375) {
    await resize(page, { width: 320, height: 568 });
    await settle(page);
    await capture(page, 'timeout-deck-320');
    await expect(page.locator('.toast-stack .toast')).toBeInViewport({ ratio: 1 });
  }
  expect(writes).toEqual([
    ...[4, 5, 6].map((n) => ({ quantity: n + 1, quantityFoil: 0, seen: snapshot(n) })),
    { ...snapshot(7), board: 'maybe', seen: snapshot(7) },
  ]);
});
