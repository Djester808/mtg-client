import { type Page } from '@playwright/test';
import {
  capture,
  tokenDump,
  routeFixtures,
  expect,
  fonts,
  noCutText,
  openRoute,
  resize,
  settle,
  test,
  textScale,
} from './support/kit';
import { join } from 'node:path';
import { noUnansweredApi } from './support/open-route';
import fixture from './fixtures/collection-detail.json';
import { deck100 } from './support/deck-100';
import { servePrintings, signetCard } from './support/arcane-signet';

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
function binder(
  start: number,
  rest: { id: string }[] = [detail.cards[1]],
  name = detail.name,
  cardName = initial.cardDetails.name,
) {
  let count = start;
  const writes: unknown[] = [];
  let conflicts = 0;
  let queries = 0;
  let release: () => void;
  const delay = new Promise<void>((resolve) => (release = resolve));
  const card1 = { ...initial, cardDetails: { ...initial.cardDetails, name: cardName } };
  const row = () => ({ ...card1, ...snapshot(count) });
  const summary = () => ({
    ...detail.pageData,
    valuation: { ...detail.pageData.valuation, copies: count + rest.length },
    total: rest.length + 1,
    totalRows: rest.length + 1,
    matchingCopies: count + rest.length,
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
      return r.fulfill({ json: { ...detail, name, cards: [row(), ...rest], pageData: summary() } });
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
    // A touch row counts every finish in one tab; a mouse row prints "4x".
    const fingers = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
    return {
      plus: row.locator('.row-inc').first(),
      minus: row.locator('.row-dec').first(),
      count: row.locator(fingers ? '.count-tab-total' : '.row-qty').first(),
      suffix: fingers ? '' : 'x',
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

/** Binder Build with a catalog that answers every search with `found`. */
async function buildSearch(page: Page, found: readonly unknown[], name?: string) {
  const rest = deck100()
    .cards.slice(0, 12)
    .map((c) => ({ ...c, cardDetails: { ...c.cardDetails, cardId: c.oracleId } }));
  await binder(4, rest, name).open(page);
  await page.route('**/api/cards/search*', (r) => r.fulfill({ json: found }));
  await servePrintings(page);
  // The results ask which of them the binder holds: none.
  await page.route('**' + path + '/rows', (r) => r.fulfill({ json: [] }));
  await controls(page, true);
  await settle(page);
}

/** The search debounce runs on Date.now, which openRoute fixed: move the clock past it. */
async function runDebounce(page: Page) {
  const now = await page.evaluate(() => Date.now());
  await page.clock.setFixedTime(now + 5000);
}

async function search(page: Page, text: string) {
  await page.locator('app-card-search-panel .search-input').fill(text);
  await runDebounce(page);
}

const wholeRows = (page: Page) =>
  page.locator('app-card-side-list .side-list-row').evaluateAll((rows) => {
    const pane = rows[0].closest('.side-list-rows')!.getBoundingClientRect();
    return rows.filter((r) => {
      const b = r.getBoundingClientRect();
      return b.top >= pane.top && b.bottom <= Math.min(pane.bottom, innerHeight);
    }).length;
  });

test.beforeEach(({}, info) => {
  const projects = ['se-375', 'desktop-1280'];
  if (info.title.startsWith('Build rows')) projects.push('forced-colors', 'ipad-744');
  // These set their own screen: the phone projects add their engines' text metrics.
  if (info.title.includes('short screen')) projects.push('android-412', 'phone-landscape');
  test.skip(!projects.includes(info.project.name));
});

test('Build rows only change counts on visible buttons and clear Undo', async ({ page }, info) => {
  const rest = deck100()
    .cards.slice(0, 12)
    .map((card) => ({
      ...card,
      cardDetails: { ...card.cardDetails, cardId: card.oracleId },
    }));
  const server = binder(4, rest);
  await server.open(page);
  const { plus, count } = await controls(page, true);
  const rows = page.locator('app-card-side-list .side-list-row');
  const row = rows.first();
  await settle(page);
  const group = row.locator('.row-ctrls');
  if (!info.project.use.hasTouch) {
    await expect(group).toHaveCSS('opacity', '0');
    await expect(plus).toHaveCSS('width', '20px');
    await row.locator('.row-dec').first().focus();
    await page.keyboard.press('Tab');
    await expect(plus).toBeFocused();
    await expect(group).toHaveCSS('opacity', '1', { timeout: 1000 });
    await capture(page, 'keyboard');
    await plus.blur();
    await expect(group).toHaveCSS('opacity', '0');
    await row.hover();
    await settle(row);
    await capture(page, 'hover');
    await expect(group).toHaveCSS('opacity', '1');
    // A click leaves focus on the button: the pair must still go with the pointer.
    await plus.click();
    await page.mouse.move(0, 0);
    await expect(group).toHaveCSS('opacity', '0');
    return;
  }
  const visible = () =>
    rows.evaluateAll((rs) => {
      const pane = rs[0].closest('.side-list-rows')!.getBoundingClientRect();
      const undo = document.querySelector('.collection-undo-banner')?.getBoundingClientRect();
      return rs.filter((r) => {
        const b = r.getBoundingClientRect();
        return (
          b.top >= Math.max(0, pane.top) &&
          b.bottom <= Math.min(innerHeight, pane.bottom, undo?.top ?? Infinity)
        );
      }).length;
    });

  expect.soft(await visible()).toBeGreaterThanOrEqual(4);
  // One pair, regular copies, on the name's line; foil is in the sheet.
  const card = (await row.locator('.row-name').textContent())!.trim();
  await expect.soft(row.getByRole('button', { name: 'Add one regular ' + card })).toBeVisible();
  // The focus ring stands outside the button, at the row's edge: the row must not cut it.
  await expect.soft(row).toHaveCSS('overflow', 'visible');
  const sizes = await row.locator('.row-btn:visible').evaluateAll((bs) =>
    bs.map((b) => {
      const r = b.getBoundingClientRect();
      return Math.min(r.width, r.height);
    }),
  );
  expect.soft(sizes).toEqual([44, 44]);
  const name = (await row.locator('.row-name').boundingBox())!;
  const pair = (await row.locator('.row-ctrls').boundingBox())!;
  const whole = (await row.boundingBox())!;
  expect.soft(name.y + name.height).toBeGreaterThan(pair.y);
  expect.soft(name.x + name.width).toBeLessThanOrEqual(pair.x);
  expect.soft(whole.x + whole.width - pair.x - pair.width).toBeLessThanOrEqual(1);
  const box = (await plus.boundingBox())!;
  const minus = (await row.locator('.row-dec').first().boundingBox())!;
  // On the broken row tap the invisible plus itself. Once drawn, tap the empty
  // gap next to it instead. Chrome can redirect that tap to the nearby minus.
  const hidden = await group.evaluate((el) => getComputedStyle(el).opacity === '0');
  await page.touchscreen.tap(hidden ? box.x + box.width / 2 : box.x - 4, box.y + box.height / 2);
  await settle(page);
  await expect.soft(count).toHaveText('4', { timeout: 500 });
  expect.soft(server.writes).toEqual([]);
  await expect.soft(page.locator('.qty-sheet')).toBeHidden();
  await expect(group).toHaveCSS('opacity', '1');
  expect.soft(hidden).toBe(false);
  expect.soft(box.x - minus.x - minus.width).toBeGreaterThanOrEqual(8);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.locator('.collection-undo-banner')).toBeVisible();
  await settle(page);

  await capture(page, 'undo');
  expect(await plus.boundingBox()).toEqual(box);
  expect.soft(await visible()).toBeGreaterThanOrEqual(3);
  expect(server.writes).toEqual([{ quantity: 5, quantityFoil: 0, seen: snapshot(4) }]);
  await expect(count).toHaveText('5');
  await rows.last().evaluate((el) => el.scrollIntoView({ block: 'end' }));
  // Scroll positions are whole pixels, so a fraction of the 1 px divider can stay outside.
  await expect(rows.last()).toBeInViewport({ ratio: 0.99 });
  const last = (await rows.last().boundingBox())!;
  expect(last.y + last.height).toBeLessThanOrEqual(
    (await page.locator('.collection-undo-banner').boundingBox())!.y + 0.5,
  );
});

test('Build rows open the live quantity sheet at 320px', async ({ page }, info) => {
  test.skip(!info.project.use.hasTouch);
  await resize(page, { width: 320, height: 568 });
  const server = binder(4);
  await server.open(page);
  const { count, plus } = await controls(page, true);
  await settle(page);
  const row = page.locator('.side-list-row').first();
  // The pair is in the row at this size too, as on the deck: minus, the total, plus.
  await expect(plus).toBeVisible({ timeout: 1000 });
  const boxes = await Promise.all(
    ['.row-dec', '.row-count', '.row-inc'].map(
      async (s) => (await row.locator(s).first().boundingBox())!,
    ),
  );
  const [dec, total, inc] = boxes;
  expect.soft([dec.width, dec.height, inc.width, inc.height]).toEqual([44, 44, 44, 44]);
  expect.soft(dec.x + dec.width).toBeLessThanOrEqual(total.x);
  expect.soft(total.x + total.width).toBeLessThanOrEqual(inc.x);
  expect.soft((await row.locator('.card-open').boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await noCutText(page, 'app-card-side-list .side-list-row', { where: '320 px' });
  await textScale(page, 2);
  await noCutText(page, 'app-card-side-list .side-list-row', { where: '320 px at 200%' });
  await expect(plus).toBeVisible();
  await textScale(page, 1);
  await row.locator('.row-thumb').tap({ force: true });
  const sheet = page.locator('.qty-sheet');
  await expect(sheet).toBeVisible();
  await settle(page);
  await capture(page, 'narrow-sheet');
  await sheet.locator('.fc-inc').first().tap();
  await expect(sheet.locator('.fc-num').first()).toHaveText('5');
  await page.keyboard.press('Escape');
  await expect(row.locator('.card-open')).toBeFocused();
  await expect(count).toHaveText('5');
  expect(server.writes).toEqual([{ quantity: 5, quantityFoil: 0, seen: snapshot(4) }]);
});

test('Build rows open the sheet, foil included, from anywhere but the pair', async ({
  page,
}, info) => {
  test.skip(!info.project.use.hasTouch);
  const server = binder(4);
  await server.open(page);
  const { minus } = await controls(page, true);
  await settle(page);
  const sheet = page.locator('.qty-sheet');
  const box = (await minus.boundingBox())!;
  // Just left of the pair, where the chevron is, and then the name.
  for (const [x, y] of [
    [box.x - 10, box.y + box.height / 2],
    await page
      .locator('.side-list-row .row-name')
      .first()
      .boundingBox()
      .then((b) => [b!.x + 10, b!.y + b!.height / 2]),
  ]) {
    await page.touchscreen.tap(x, y);
    await expect(sheet).toBeVisible();
    await expect(sheet).toContainText('Foil');
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
  }
  expect(server.writes).toEqual([]);
});

test('Build rows keep a foil-only card to its foils', async ({ page }, info) => {
  test.skip(!info.project.use.hasTouch);
  const foil = { ...detail.cards[1], quantity: 0, quantityFoil: 2 };
  const server = binder(4, [foil]);
  await server.open(page);
  await controls(page, true);
  await settle(page);
  const row = page.locator('.side-list-row[data-oracle-id="' + foil.oracleId + '"]');
  await expect(row.getByRole('img', { name: '2 foil' }).locator('.count-tab-face')).toHaveText(
    '2✦',
  );
  const minus = row.getByRole('button', { name: /^Remove one regular .+: none owned$/ });
  await expect(minus).toBeDisabled();
  const box = (await minus.boundingBox())!;
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await settle(page);
  const sheet = page.locator('.qty-sheet');
  await expect(sheet).toBeHidden();
  // The sheet button lies over the name, so tap the point rather than the text.
  const name = (await row.locator('.row-name').boundingBox())!;
  await page.touchscreen.tap(name.x + 10, name.y + name.height / 2);
  await expect(sheet).toContainText('Foil');
  expect(server.writes).toEqual([]);
});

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
// The last case draws the message as tall as a Linux runner wraps it: six lines. No place is then
// free at 320 px, and the free-place search once took a third of a pixel of the count.
for (const [name, lines] of [
  [initial.cardDetails.name, 0],
  ['Acornelia, Fashionable Filcher', 0],
  ['Acornelia, Fashionable Filcher', 6],
] as const) {
  const drawnIn = lines ? ` in ${lines} lines` : '';
  test(`stalled press reloads once and the message clears the counter: ${name}${drawnIn}`, async ({
    page,
  }, info) => {
    const server = binder(1, undefined, undefined, name);
    await page.clock.install();
    // The wider face a Linux runner draws: the message wraps to more lines in it.
    await fonts(page, 'dejavu');
    await server.open(page, true);
    if (lines)
      await page.addStyleTag({ content: `.toast-stack .toast-msg { min-height: ${lines}lh }` });
    const local = await controls(page);
    const queries = server.queries();
    await local.plus.click();
    await expect.poll(() => server.writes.length).toBe(1);
    await page.clock.fastForward(20001);
    const toast = page.locator('.toast-stack .toast');
    await expect(toast).toContainText(name + ' may have changed. The server did not reply.', {
      timeout: 3500,
    });
    // An error message lasts five seconds, less than a slow runner takes to measure two sizes:
    // the clock is held here, and each frame the page asks for is stepped by hand.
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1500);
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
      await page.clock.runFor(100);
      await settle(page);
      await capture(page, `timeout-${width}-${name.length}-${lines}`);
      await tokenDump(
        page.locator('.toast-stack .toast, .toast-stack .toast *'),
        `timeout-${width}-${name.length}-${lines}`,
      );
      const box = (await toast.boundingBox())!;
      await tokenDump(local.plus, `counter-${width}-${name.length}-${lines}`);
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
  // The window adds as Build does: one relative copy at a time.
  await page.route('**' + base + '/cards', async (r) => {
    expect(r.request().method()).toBe('POST');
    const body = r.request().postDataJSON();
    writes.push(body);
    if (writes.length === 1) await held;
    count += body.quantity;
    await r.fulfill({ json: row() });
  });
  await page.route('**' + base + '/cards/' + first.id, async (r) => {
    expect(r.request().method()).toBe('PUT');
    const body = r.request().postDataJSON();
    writes.push(body);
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
  const cardWindow = page.locator('.card-modal');
  const plus = cardWindow.getByRole('button', { name: 'Add to Main', exact: true });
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
    ...[1, 2, 3].map(() => ({
      board: 'main',
      oracleId: first.oracleId,
      scryfallId: first.scryfallId,
      quantity: 1,
    })),
    { ...snapshot(7), board: 'maybe', seen: snapshot(7) },
  ]);
});

test('Build rows open Insights under the header, above the panes', async ({ page }, info) => {
  test.skip(!info.project.use.hasTouch);
  const server = binder(4);
  await server.open(page);
  await controls(page, true);
  await settle(page);
  const header = page.locator('app-collection-detail .detail-header');
  const bottom = async () => {
    const box = (await header.boundingBox())!;
    return box.y + box.height;
  };
  // Build adds no page scroll: the header is one row above the panes, the way out, the
  // name and Insights.
  await expect(header).toBeInViewport({ ratio: 1 });
  expect((await header.boundingBox())!.height).toBeLessThanOrEqual(60);
  await expect(header.locator('.header-name')).toBeVisible();
  await expect(header.getByRole('button', { name: 'Import' })).toBeHidden();
  const panes = (await page.locator('app-collection-detail .detail-body').boundingBox())!;
  expect(await bottom()).toBeLessThanOrEqual(panes.y + 1);
  expect(
    await page
      .locator('app-collection-detail .detail-shell')
      .evaluate((e) => e.scrollHeight - e.clientHeight),
  ).toBe(0);

  await page.route('**/api/collections/*/value-history*', (r) => r.fulfill({ json: [] }));
  await header.getByRole('button', { name: 'Insights' }).focus();
  await page.keyboard.press('Enter');
  const insights = page.locator('app-collection-insights');
  await expect(insights).toBeAttached();
  await settle(page);
  await expect(insights).toBeInViewport();
  expect((await insights.boundingBox())!.y).toBeGreaterThanOrEqual((await bottom()) - 1);
});

for (const [via, rest] of [
  ['row', 'another card'],
  ['sheet', 'another card'],
  ['row', 'no card'],
] as const)
  test(`Build rows keep focus when the ${via} removes a last copy, ${rest} left`, async ({
    page,
  }, info) => {
    test.skip(!info.project.use.hasTouch);
    const server = binder(1, rest === 'no card' ? [] : undefined);
    await server.open(page);
    await controls(page, true);
    await settle(page);
    const rows = page.locator('app-card-side-list .side-list-row');
    if (via === 'row') await rows.first().locator('.row-dec').first().tap();
    else {
      await rows.first().locator('.card-open').tap();
      await page.locator('.qty-sheet .fc-dec').first().tap();
    }
    await expect.poll(() => server.count()).toBe(0);
    await settle(page);
    await expect(
      rest === 'no card'
        ? page.locator('app-card-search-panel .search-input')
        : page.locator('app-card-side-list .card-open').first(),
    ).toBeFocused();
  });

for (const [width, height, shown] of [
  [414, 896, 6],
  [744, 1024, 7],
] as const)
  test(`Build rows give the search room only for results, ${width} x ${height}`, async ({
    page,
  }, info) => {
    test.skip(!info.project.use.hasTouch);
    await resize(page, { width, height });
    await buildSearch(page, [signetCard()]);
    expect(await wholeRows(page)).toBeGreaterThanOrEqual(shown);
    const field = page.locator('app-card-search-panel .search-input');
    await field.focus();
    const before = await field.boundingBox();
    await search(page, 'Arcane Signet');
    const result = page.locator('app-card-search-panel .results-list > *').first();
    await expect(result).toBeInViewport({ ratio: 1 });
    await expect(field).toBeFocused();
    expect(await field.boundingBox()).toEqual(before);
  });

for (const [width, height, scale] of [
  [375, 667, 1],
  [320, 568, 1],
  [375, 380, 1],
  [414, 700, 2],
  [414, 736, 2],
  [414, 896, 2],
  [375, 667, 2],
  [320, 568, 2],
] as const)
  for (const [answer, found] of [
    ['a result', [signetCard()]],
    ['no cards', []],
  ] as const)
    test(`Build rows put ${answer} in view on a short screen, ${width} x ${height} at ${scale}`, async ({
      page,
    }, info) => {
      test.skip(!info.project.use.hasTouch);
      await resize(page, { width, height });
      await buildSearch(page, found);
      await textScale(page, scale);
      await settle(page);
      const panel = page.locator('app-card-search-panel');
      const field = panel.locator('.search-input');
      await field.focus();
      const before = (await field.boundingBox())!;
      await search(page, 'Arcane Signet');
      const answered = panel
        .locator(found.length ? '.results-list .result-row' : '.search-empty')
        .first();
      await expect(answered).toBeAttached();
      await settle(page);
      // At 320 and 375 px with large text a card is taller than the room: its start shows.
      const tall = scale === 2 && width < 414 && found.length > 0;
      await expect(answered).toBeInViewport({ ratio: tall ? 0.2 : 1 });
      await expect(field).toBeFocused();
      // The field moves up at most once, and stays on the screen.
      const after = (await field.boundingBox())!;
      expect(after.y).toBeLessThanOrEqual(before.y);
      expect(after.y).toBeGreaterThanOrEqual((await panel.boundingBox())!.y);
      await search(page, 'Arcane Sig');
      await settle(page);
      expect(await field.boundingBox()).toEqual(after);
      // With the keyboard up the field and the answer come before the list.
      if (height > 500) {
        const list = page.locator('app-card-side-list');
        await expect(list.locator('.side-list-header')).toBeInViewport({ ratio: 1 });
        await expect(list.getByRole('button', { name: /Build/ }).first()).toBeInViewport({
          ratio: 1,
        });
        expect(await wholeRows(page)).toBeGreaterThanOrEqual(scale === 1 ? 2 : 1);
      }
      // Tab goes on from the field and never back up the pane.
      const at = () =>
        page.evaluate(() => {
          const el = document.activeElement!;
          const host = el.closest('app-card-search-panel');
          if (!host || el.closest('.panel-body')) return null;
          // The field and its flags are stuck to the top: they have no place in the flow.
          if (el.closest('.search-wrap')) return 'stuck';
          return el.getBoundingClientRect().bottom + host.scrollTop;
        });
      let last = 0;
      for (let i = 0; i < 8; i++) {
        await page.keyboard.press('Tab');
        const next = await at();
        if (next === null) break;
        if (next === 'stuck') continue;
        expect(next).toBeGreaterThanOrEqual(last - 8);
        last = next;
      }
    });

/** Whether a tap on the middle of the element lands on it. */
const uncovered = (el: Element) => {
  const r = el.getBoundingClientRect();
  return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
};

for (const [width, height, scale] of [
  [667, 375, 1],
  [667, 375, 2],
  [320, 568, 1],
  [320, 568, 2],
  [375, 667, 1],
  [375, 667, 2],
] as const)
  test(`Build rows keep a tapped filter in place, ${width} x ${height} at ${scale}`, async ({
    page,
  }, info) => {
    test.skip(!info.project.use.hasTouch);
    await resize(page, { width, height });
    await buildSearch(page, [signetCard()]);
    await textScale(page, scale);
    await settle(page);
    const panel = page.locator('app-card-search-panel');
    const filters = panel.getByRole('button', { name: 'Filters' });
    await filters.tap();
    await settle(page);
    const toggle = (await filters.boundingBox())!;
    const chip = panel.locator('[data-chips="types"]').getByRole('button', { name: 'Artifact' });
    await chip.scrollIntoViewIfNeeded();
    await settle(page);
    const before = (await chip.boundingBox())!;
    await chip.tap();
    await runDebounce(page);
    await expect(panel.locator('.results-list .result-row').first()).toBeAttached();
    await settle(page);
    expect((await chip.boundingBox())!.y).toBe(before.y);
    expect(await chip.evaluate(uncovered)).toBe(true);
    // The answer shows beside Filters, in sight, and is not a second announcement.
    const count = panel.locator('.facet-count');
    await expect(count).toHaveText('1 result');
    await expect(count).toBeInViewport({ ratio: 1 });
    expect(await count.evaluate(uncovered)).toBe(true);
    const after = (await filters.boundingBox())!;
    expect([after.x, after.width]).toEqual([toggle.x, toggle.width]);
    await expect(count).not.toHaveAttribute('aria-live');
    await expect(count).not.toHaveAttribute('role');
    // Nothing that scrolls under the stuck row paints over it.
    const over = await panel.evaluate((pane) => {
      const toggle = pane.querySelector('.fx-toggle')!;
      const found = new Set<string>();
      for (let top = 0; top <= pane.scrollHeight - pane.clientHeight; top += 8) {
        pane.scrollTop = top;
        const r = toggle.getBoundingClientRect();
        const floor = pane.querySelector('.search-wrap')!.getBoundingClientRect().bottom;
        if (Math.abs(r.top - floor) > 1) continue;
        for (let x = r.left + 4; x < r.right; x += 12)
          for (let y = r.top + 4; y < r.bottom; y += 8) {
            const hit = document.elementFromPoint(x, y)!;
            if (!toggle.contains(hit)) found.add(hit.textContent!.trim());
          }
      }
      return [...found];
    });
    expect(over).toEqual([]);
  });

for (const [width, height, scale] of [
  [414, 700, 2],
  [320, 568, 1],
] as const)
  for (const moved of [false, true])
    test(`Build rows answer a typed search after the field lost focus, ${width} x ${height}, moved on ${moved}`, async ({
      page,
    }, info) => {
      test.skip(!info.project.use.hasTouch);
      await resize(page, { width, height });
      await buildSearch(page, [signetCard()]);
      await textScale(page, scale);
      await settle(page);
      const panel = page.locator('app-card-search-panel');
      const field = panel.locator('.search-input');
      await field.fill('Arcane Signet');
      await field.blur();
      if (moved) await page.locator('app-card-side-list .side-list-row .row-inc').first().focus();
      await runDebounce(page);
      const result = panel.locator('.results-list .result-row').first();
      await expect(result).toBeAttached();
      await settle(page);
      if (moved) expect(await panel.evaluate((e) => e.scrollTop)).toBe(0);
      else await expect(result).toBeInViewport({ ratio: width === 320 ? 0.9 : 1 });
    });

for (const gesture of ['wheel', 'touchmove'])
  test(`Build rows leave the panel alone after a ${gesture} on the list`, async ({
    page,
  }, info) => {
    test.skip(!info.project.use.hasTouch);
    await resize(page, { width: 320, height: 568 });
    await buildSearch(page, [signetCard()]);
    await textScale(page, 2);
    await settle(page);
    const panel = page.locator('app-card-search-panel');
    await panel.locator('.search-input').fill('Arcane Signet');
    await page.locator('app-card-side-list .side-list-row').first().dispatchEvent(gesture);
    await runDebounce(page);
    await expect(panel.locator('.results-list .result-row').first()).toBeAttached();
    await settle(page);
    expect(await panel.evaluate((e) => e.scrollTop)).toBe(0);
  });

for (const open of [false, true])
  test(`Build rows Shift+Tab to Filters never stops under the field, open ${open}`, async ({
    page,
  }, info) => {
    test.skip(!info.project.use.hasTouch);
    await resize(page, { width: 320, height: 568 });
    await buildSearch(page, [signetCard()]);
    const panel = page.locator('app-card-search-panel');
    const filters = panel.getByRole('button', { name: 'Filters' });
    if (open) await filters.tap();
    await panel.locator('.search-input').focus();
    await search(page, 'Arcane Signet');
    await expect(panel.locator('.results-list .result-row').first()).toBeAttached();
    await settle(page);
    await panel.locator('.results-list button').last().focus();
    const stops: string[] = [];
    for (let i = 0; i < 60; i++) {
      await page.keyboard.press('Shift+Tab');
      const covered = await page.evaluate(() => {
        const el = document.activeElement!;
        if (!el.closest('.panel-filters')) return null;
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return el.contains(hit) || hit?.contains(el) ? '' : el.textContent!.trim() || el.tagName;
      });
      if (covered) stops.push(covered);
      if (await filters.evaluate((b) => b === document.activeElement)) break;
    }
    await expect(filters).toBeFocused();
    expect(stops).toEqual([]);
  });

const LONG_NAME =
  'Commander staples and old foils for trade, second box from the closet, sorted by colour too';

/** The one control that closes Build. */
const wayOut = (page: Page) =>
  page.locator('app-card-side-list').getByRole('button', { name: 'Build' });

for (const [width, height, scale] of [
  [320, 568, 2],
  [375, 380, 1],
] as const)
  test(`Build rows keep the way out under a long binder name, ${width} x ${height}`, async ({
    page,
  }, info) => {
    test.skip(!info.project.use.hasTouch);
    await resize(page, { width, height });
    await buildSearch(page, [signetCard()], LONG_NAME);
    await textScale(page, scale);
    await settle(page);
    const header = page.locator('app-collection-detail .detail-header');
    expect((await header.boundingBox())!.height).toBeLessThanOrEqual(60);
    await expect(header.getByRole('heading', { level: 1 })).toHaveText(LONG_NAME);
    await expect(header.getByRole('button', { name: /full name/ })).toBeHidden();
    await expect(wayOut(page)).toBeInViewport({ ratio: 1 });
  });

for (const [width, height] of [
  [320, 568],
  [375, 667],
  [667, 375],
  [375, 380],
] as const)
  test(`Build rows keep the way out while the list scrolls, ${width} x ${height}`, async ({
    page,
  }, info) => {
    test.skip(!info.project.use.hasTouch);
    await resize(page, { width, height });
    await buildSearch(page, [signetCard()]);
    await textScale(page, 2);
    await settle(page);
    const list = page.locator('app-card-side-list');
    const row = list.locator('.side-list-row').nth(5);
    await expect(wayOut(page)).toBeInViewport({ ratio: 1 });
    await row.evaluate((el) => el.scrollIntoView({ block: 'end' }));
    await settle(page);
    await expect(wayOut(page)).toBeInViewport({ ratio: 1 });
    expect(await wayOut(page).evaluate(uncovered)).toBe(true);
    // With the keyboard up (380 high) there is room for the way out alone.
    if (height === 380) return;
    // A whole row fits between the way out and the foot of the list.
    const toggle = (await wayOut(page).boundingBox())!;
    const pane = (await list.boundingBox())!;
    expect(pane.y + pane.height - (toggle.y + toggle.height)).toBeGreaterThanOrEqual(
      (await row.boundingBox())!.height,
    );
  });

for (const scale of [1, 2] as const)
  test(`Build rows keep the way out with Undo showing and the keyboard up, at ${scale}`, async ({
    page,
  }, info) => {
    test.skip(!info.project.use.hasTouch);
    await resize(page, { width: 375, height: 667 });
    await buildSearch(page, [signetCard()]);
    await page.locator('app-card-side-list .side-list-row .row-inc').first().tap();
    await expect(page.locator('.collection-undo-banner')).toBeVisible();
    await resize(page, { width: 375, height: 380 });
    await textScale(page, scale);
    await settle(page);
    await fonts(page, 'dejavu');
    await settle(page);
    // Measured once: a retrying check passes when the Undo line times out.
    const toggle = (await wayOut(page).boundingBox())!;
    const undo = (await page.locator('.collection-undo-banner').boundingBox())!;
    expect(toggle.y + toggle.height).toBeLessThanOrEqual(undo.y);
    expect(await wayOut(page).evaluate(uncovered)).toBe(true);
    await expect(page.locator('.collection-undo-banner')).toBeVisible();
  });

// With an answer the list still scrolls as a whole on a screen on its side or very short.
for (const [width, height] of [
  [667, 375],
  [375, 380],
] as const)
  test(`Build rows keep the way out over an answer while the list scrolls, ${width} x ${height}`, async ({
    page,
  }, info) => {
    test.skip(!info.project.use.hasTouch);
    await resize(page, { width, height });
    await buildSearch(page, [signetCard()]);
    await textScale(page, 2);
    await settle(page);
    await search(page, 'Arcane Signet');
    await expect(page.locator('app-card-search-panel .results-list > *').first()).toBeAttached();
    await settle(page);
    const list = page.locator('app-card-side-list');
    await list
      .locator('.side-list-row')
      .nth(5)
      .evaluate((el) => el.scrollIntoView({ block: 'end' }));
    await settle(page);
    await expect(wayOut(page)).toBeInViewport({ ratio: 1 });
    expect(await wayOut(page).evaluate(uncovered)).toBe(true);
  });

test('Build rows show Insights as a named icon at large text, without the other actions', async ({
  page,
}, info) => {
  test.skip(!info.project.use.hasTouch);
  await resize(page, { width: 320, height: 568 });
  await buildSearch(page, [signetCard()]);
  await textScale(page, 2);
  await settle(page);
  const header = page.locator('app-collection-detail .detail-header');
  const insights = header.getByRole('button', { name: 'Insights', exact: true });
  await expect(insights).toHaveCSS('font-size', '0px');
  await expect(insights.locator('i').first()).toBeVisible();
  await expect(header.locator('.export-btn')).toBeHidden();
  await expect(header.locator('.scan-btn-header')).toBeHidden();
  await expect(page.locator('app-card-search-panel .panel-header')).toBeHidden();
});
