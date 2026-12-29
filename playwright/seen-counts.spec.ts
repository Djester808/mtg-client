import { type Page } from '@playwright/test';
import { capture, expect, openRoute, resize, settle, test, textScale } from './support/kit';
import { join } from 'node:path';
import { noUnansweredApi } from './support/open-route';
import fixture from './fixtures/collection-detail.json';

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
function binder(start: number) {
  let count = start;
  const writes: unknown[] = [];
  let conflicts = 0;
  let release: () => void;
  const delay = new Promise<void>((resolve) => (release = resolve));
  const row = () => ({ ...initial, ...snapshot(count) });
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
    await page.route('**' + path + '/query', (r) =>
      r.fulfill({ json: { ...detail, cards: [row(), detail.cards[1]], pageData: summary() } }),
    );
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
  return { open, writes, count: () => count, conflicts: () => conflicts, release: () => release() };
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
