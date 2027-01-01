import { join } from 'node:path';
import { capture, expect, openRoute, routeFixtures, settleLayout, test } from './support/kit';
import { BINDER, NONE, signetRow } from './support/arcane-signet';
import deck from './fixtures/deck-detail.json';

const oracleId = '4457ed35-7c10-48c8-9776-456485fdf070';
const bolt = {
  cardId: oracleId,
  oracleId,
  name: 'Lightning Bolt',
  manaCost: '{R}',
  manaValue: 1,
  cardTypes: ['Instant'],
  supertypes: [],
  subtypes: [],
  colorIdentity: ['Red'],
  colors: ['Red'],
  oracleText: 'Lightning Bolt deals 3 damage to any target.',
  keywords: [],
  legalities: { pauper: 'legal' },
  gameChanger: false,
};
function printing(
  scryfallId: string,
  setCode: string,
  setName: string,
  collectorNumber: string,
  finishes: string[],
) {
  const image = (size: string) => '/art/' + size + '/' + scryfallId + '.jpg';
  return {
    scryfallId,
    setCode,
    setName,
    collectorNumber,
    finishes,
    imageUriSmall: image('small'),
    imageUriNormal: image('normal'),
    imageUriLarge: image('large'),
    imageUriNormalBack: null,
  };
}
const usual = printing(
  '7673784e-db4b-43a1-8d55-1bb9fc1e284f',
  'msc',
  'Marvel Super Heroes Commander',
  '806',
  ['nonfoil', 'foil'],
);
const shown = printing(
  '35187d28-3d8c-4120-8421-f5b1cb7c76b5',
  'slc',
  'Secret Lair Countdown',
  '114',
  ['foil'],
);

for (const host of ['binder', 'deck']) {
  test(
    host + ' Add cards keeps the set filter printing when the list arrives',
    async ({ page, context }) => {
      const binder = host === 'binder';
      await routeFixtures(page);
      if (!binder)
        await page.route('**/api/decks/' + deck.id + '/legality', (r) =>
          r.fulfill({ json: deck.legality }),
        );
      const dir = process.env['LOCAL_CARD_ART'];
      if (dir)
        await page.route('**/sets/slc.svg', (r) =>
          r.fulfill({ path: join(dir, '..', 'sets', 'slc.svg') }),
        );
      await page.route('**/art/*/*.jpg', (r) => {
        return r.fulfill({
          path: dir
            ? join(dir, new URL(r.request().url()).pathname.split('/').pop()!)
            : join(__dirname, 'fixtures', 'placeholder.png'),
        });
      });
      await page.route('**/api/cards/sets*', (r) =>
        r.fulfill({
          json: [{ code: shown.setCode, name: shown.setName, cardCount: 1, releasedAt: null }],
        }),
      );
      const card = { ...bolt, ...shown };
      await page.route('**/api/cards/search*', (r) => {
        const params = new URL(r.request().url()).searchParams;
        return r.fulfill({
          json: params.get('q') === 's:slc' && params.get('offset') === '0' ? [card] : [],
        });
      });
      let release!: () => void;
      const wait = new Promise<void>((resolve) => (release = resolve));
      await page.route('**/api/cards/' + oracleId + '/printings', async (r) => {
        await wait;
        await r.fulfill({ json: [usual, shown] });
      });
      const path = binder ? '/collection/' + BINDER : '/deck/' + deck.id;
      const endpoint = '/api/' + (binder ? 'collections/' + BINDER : 'decks/' + deck.id) + '/cards';
      const expected = {
        oracleId,
        scryfallId: shown.scryfallId,
        quantity: 0,
        quantityFoil: 1,
        ...(binder ? {} : { board: 'main' }),
      };
      await page.route('**' + endpoint, (r) => {
        if (r.request().method() !== 'POST') return r.fallback();
        const body = r.request().postDataJSON();
        const on = [usual, shown].find((p) => p.scryfallId === body.scryfallId);
        if (!on || body.oracleId !== oracleId || (binder && on === shown && body.quantity))
          return r.fulfill({ status: 400, json: { title: 'Invalid printing or finish' } });
        return r.fulfill({
          status: 201,
          json: { ...signetRow(NONE), ...body, cardDetails: { ...bolt, ...on }, summary: null },
        });
      });
      const trigger = binder ? '.header-actions .add-btn' : '.header-add-btn';
      await openRoute(page, context, { id: host, path, ready: trigger, signedIn: true });
      await page.locator(trigger).click();
      const panel = page.locator('app-card-search-panel.is-open:not(.is-board)');
      const advance = async () =>
        page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);
      await advance();
      const toggle = panel.locator('.fx-toggle[aria-expanded=false]');
      if (await toggle.isVisible()) await toggle.click();
      await panel.locator('app-set-picker .asm-btn').click();
      const request = page.waitForRequest('**/api/cards/search*');
      await page.locator('.asm-menu [role=option]').filter({ hasText: shown.setName }).click();
      await advance();
      expect(Object.fromEntries(new URL((await request).url()).searchParams)).toEqual({
        q: 's:slc',
        limit: '20',
        offset: '0',
        sortBy: 'name',
        sortDir: 'asc',
        matchCase: 'false',
        matchWord: 'false',
        useRegex: 'false',
      });
      const row = panel.locator('.result-row');
      const art = row.locator('.result-art img');
      await expect(art).toHaveAttribute('src', shown.imageUriSmall);
      const before = await art.getAttribute('src');
      const expanded = panel.locator('.fx-toggle[aria-expanded=true]');
      if (await expanded.isVisible()) await expanded.click();
      await row.scrollIntoViewIfNeeded();
      await expect(row.locator('.result-art')).toBeInViewport({ ratio: 0.99 });
      expect.soft(await row.locator('.result-set-wrap').innerText()).toContain('SLC #114');
      await settleLayout(page);
      await capture(page, host + '-before');
      const loaded = page.waitForResponse('**/api/cards/' + oracleId + '/printings');
      release();
      await (await loaded).finished();
      await expect(row.locator('.result-set-menu .asm-btn')).toHaveAttribute(
        'title',
        shown.setName,
      );
      await settleLayout(page);
      await capture(page, host + '-after');
      expect.soft(await art.getAttribute('src')).toBe(before);
      expect
        .soft(await row.locator('.result-set-menu .asm-btn').getAttribute('aria-label'))
        .toBe('Printing: SLC #114');
      const write = page.waitForRequest(
        (r) => r.method() === 'POST' && new URL(r.url()).pathname === endpoint,
      );
      await row.locator('.add-result-btn').click();
      expect((await write).postDataJSON()).toEqual(expected);
    },
  );
}
