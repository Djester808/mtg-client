import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserContext, Locator, Page, Route } from '@playwright/test';
import {
  capture,
  expect,
  fonts,
  noClippedControls,
  noCutText,
  noHorizontalScroll,
  noOverlappingText,
  openRoute,
  routeFixtures,
  settle,
  sweep,
  test,
} from './support/kit';
import { expectAtLeastPx } from './support/min-size';

// The finish counter (MtgEngine#636) on the real collection card modal: one − N + row for each
// finish the binder holds, then one add row offering only the finishes the viewed printing
// comes in that are not held yet. It replaces the three add and three remove buttons that sat
// above and below the art. The card is Arcane Signet, with Scryfall's own ids, text and art:
// SLD 589 is an old (1997) frame in regular, foil and etched; MH3 Commander 283 a standard
// frame in regular and foil; Foundations Commander 1 foil only and 245 regular only.

const BINDER = 'c0000000-0000-4000-8000-000000000001';
const ROW = '63600000-0000-4000-8000-000000000001';
const ORACLE = '0bc7f093-bef0-4f1a-852c-4b75ebf54838';
const TEXT = "{T}: Add one mana of any color in your commander's color identity.";
const FLAVOR =
  'It started as a mere drop of water. The Magic Mirror crystallized it into much more.';

const image = (size: string, id: string, v: string) =>
  `https://cards.scryfall.io/${size}/front/${id[0]}/${id[1]}/${id}.jpg?${v}`;

function printing(
  id: string,
  v: string,
  setCode: string,
  setName: string,
  collectorNumber: string,
  finishes: string[],
  artist: string,
  flavorText: string | null,
) {
  return {
    scryfallId: id,
    setCode,
    setName,
    collectorNumber,
    imageUriSmall: image('small', id, v),
    imageUriNormal: image('normal', id, v),
    imageUriLarge: image('large', id, v),
    imageUriNormalBack: null,
    oracleText: TEXT,
    flavorText,
    artist,
    manaCost: '{2}',
    finishes,
  };
}

const OLD_FRAME = printing(
  '2ac9fdee-ad50-486a-9fde-4aba6848a6c6',
  '1783926546',
  'sld',
  'Secret Lair Drop',
  '589',
  ['nonfoil', 'foil', 'etched'],
  'Dan Frazier',
  null,
);
const STANDARD = printing(
  '156a1ca1-e4b1-4e0c-a786-fd80fe189896',
  '1783911353',
  'm3c',
  'Modern Horizons 3 Commander',
  '283',
  ['nonfoil', 'foil'],
  'Dan Murayama Scott',
  FLAVOR,
);
const FOIL_ONLY = printing(
  '7b4b3e1c-1dc4-46d9-9234-f9d1d2ebb8f8',
  '1783909132',
  'fdc',
  'Foundations Commander',
  '1',
  ['foil'],
  'Dan Murayama Scott',
  FLAVOR,
);
const REGULAR_ONLY = printing(
  'ee7710cf-e73d-479f-bc8d-0e78a0e324d9',
  '1789753310',
  'fdc',
  'Foundations Commander',
  '245',
  ['nonfoil'],
  'Dan Murayama Scott',
  FLAVOR,
);
const PRINTINGS = [OLD_FRAME, STANDARD, FOIL_ONLY, REGULAR_ONLY];

type Counts = { quantity: number; quantityFoil: number; quantityEtched: number };
type Json = Record<string, unknown>;

const detail = JSON.parse(
  readFileSync(join(__dirname, 'fixtures', 'collection-detail.json'), 'utf8'),
);

/** The binder's Arcane Signet row on `on`, holding `counts`. */
function signetRow(counts: Counts, on = OLD_FRAME): Json {
  const base = detail.cards[0];
  return {
    ...base,
    id: ROW,
    oracleId: ORACLE,
    scryfallId: on.scryfallId,
    ...counts,
    cardDetails: {
      ...base.cardDetails,
      oracleId: ORACLE,
      name: 'Arcane Signet',
      manaCost: '{2}',
      manaValue: 2,
      cardTypes: ['Artifact'],
      subtypes: [],
      supertypes: [],
      oracleText: TEXT,
      keywords: [],
      colors: [],
      colorIdentity: [],
      setCode: on.setCode,
      collectorNumber: on.collectorNumber,
      artist: on.artist,
      rarity: 'rare',
      imageUriSmall: on.imageUriSmall,
      imageUriNormal: on.imageUriNormal,
      imageUriLarge: on.imageUriLarge,
      imageUriArtCrop: on.imageUriNormal!.replace('/normal/', '/art_crop/'),
    },
  };
}

interface Server {
  /** The binder's rows as the server holds them. */
  rows: Json[];
  /** Every write the page sent: method and body. */
  writes: { method: string; body: Json | null }[];
  /** The status the next write answers with; 200 when unset. */
  refuseNext?: number;
  /** Holds every add until `release` is called. */
  holdAdds?: Promise<void>;
}

const UNDO_HEADERS = {
  'X-Compleat-Undo': 'undo-636',
  'X-Compleat-Undo-Expires': '2099-01-01T00:00:00Z',
  'X-Compleat-Undo-Collections': BINDER,
  'X-Compleat-Undo-Kind': 'edit',
  'Access-Control-Expose-Headers': '*',
};

/** Answers the binder's reads and writes from `server`, the way the API does. */
async function serve(page: Page, server: Server) {
  const page1 = () => {
    const data = structuredClone(detail);
    data.cards = [...server.rows, ...detail.cards.slice(1)];
    data.pageData.totalRows = data.pageData.total = data.cards.length;
    return data;
  };
  await page.route(`**/api/collections/${BINDER}/query`, (r) => r.fulfill({ json: page1() }));
  await page.route(`**/api/collections/${BINDER}/rows*`, (r) => r.fulfill({ json: page1().cards }));
  await page.route(`**/api/collections/${BINDER}/cards**`, async (r: Route) => {
    const method = r.request().method();
    if (/\/metadata/.test(r.request().url()))
      return r.fulfill({ json: { tags: [], language: 'en', condition: 'NM' } });
    const body = (r.request().postDataJSON() as Json | null) ?? null;
    server.writes.push({ method, body });
    const refused = server.refuseNext;
    server.refuseNext = undefined;
    if (refused)
      return r.fulfill({
        status: refused,
        json: { status: refused, title: 'Refused', detail: 'This printing does not come in that.' },
      });
    if (method === 'POST') {
      await server.holdAdds;
      const row: Json = {
        ...signetRow({ quantity: 0, quantityFoil: 0, quantityEtched: 0 }),
        ...body,
        id: '63600000-0000-4000-8000-000000000002',
      };
      row['cardDetails'] = {
        ...(row['cardDetails'] as Json),
        ...pick(PRINTINGS.find((p) => p.scryfallId === body!['scryfallId'])!),
      };
      server.rows.push(row);
      return r.fulfill({ status: 201, json: { ...row, summary: null }, headers: UNDO_HEADERS });
    }
    const id = r.request().url().split('/cards/')[1]?.split(/[/?]/)[0];
    const at = server.rows.findIndex((row) => row['id'] === id);
    if (method === 'DELETE') {
      server.rows.splice(at, 1);
      return r.fulfill({
        json: { rows: [], removedIds: [id], summary: null },
        headers: UNDO_HEADERS,
      });
    }
    server.rows[at] = { ...server.rows[at], ...body };
    return r.fulfill({ json: { ...server.rows[at], summary: null }, headers: UNDO_HEADERS });
  });
}

const pick = (p: (typeof PRINTINGS)[number]) => ({
  setCode: p.setCode,
  collectorNumber: p.collectorNumber,
  imageUriNormal: p.imageUriNormal,
  imageUriSmall: p.imageUriSmall,
  imageUriLarge: p.imageUriLarge,
});

/** Opens the binder with Arcane Signet holding `counts`, and opens its card modal. */
async function openSignet(
  page: Page,
  context: BrowserContext,
  counts: Counts,
  extra: Partial<Server> = {},
  printings: Json[] = PRINTINGS,
): Promise<{ server: Server; counter: Locator }> {
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  const server: Server = { rows: [signetRow(counts)], writes: [], ...extra };
  await serve(page, server);
  await page.route('**/api/cards/*/printings', (r) => r.fulfill({ json: printings }));
  await page.route('**/api/cards/*/rulings', (r) => r.fulfill({ json: [] }));
  // The real Scryfall art, so a capture shows the counter under a real card.
  if (process.env['CAPTURE_DIR'])
    await page.route('https://cards.scryfall.io/**', (r) => r.continue());
  await openRoute(page, context, {
    id: 'collection-detail',
    path: `/collection/${BINDER}`,
    ready: '.card-wrap',
    signedIn: true,
  });
  await page.locator('.card-wrap').first().locator('.card-open').press('Enter');
  const counter = page.locator('app-card-modal app-finish-counter');
  await expect(counter).toBeVisible();
  await settle(page);
  return { server, counter };
}

/** Each owned row as the reader sees it: its label and count. */
const rowsOf = (counter: Locator) =>
  counter
    .locator('.fc-row')
    .evaluateAll((rows) =>
      rows.map(
        (r) =>
          `${r.querySelector('.fc-label')!.textContent!.trim()} ${r.querySelector('.fc-num')!.textContent!.trim()}`,
      ),
    );

/** Views a printing, paging the strip forward until it is on screen (a phone shows fewer). */
const choosePrinting = async (page: Page, name: RegExp) => {
  const strip = page.locator('app-card-printings');
  const chip = strip.getByRole('list', { name: 'Printings' }).getByRole('button', { name });
  for (let i = 0; i < PRINTINGS.length && !(await chip.isVisible()); i++) {
    await strip.getByRole('button', { name: 'Next printings' }).click();
    await settle(page);
  }
  await chip.click();
  await settle(page);
};

const NONE = { quantity: 0, quantityFoil: 0, quantityEtched: 0 };

test('one stepper per held finish under the art, then the add row', async ({ page, context }) => {
  const { counter } = await openSignet(page, context, { ...NONE, quantity: 2, quantityFoil: 1 });
  expect(await rowsOf(counter)).toEqual(['Regular 2', '✦Foil 1']);
  // Under the art, not over it: the counter's top is below the art's bottom.
  const [art, box] = await Promise.all([
    page.locator('app-card-modal .modal-art').boundingBox(),
    counter.boundingBox(),
  ]);
  expect(box!.y).toBeGreaterThanOrEqual(art!.y + art!.height - 0.5);
  await expect(page.locator('app-card-modal .modal-action-btn')).toHaveCount(0);
  await expect(counter).toMatchAriaSnapshot(`
    - group "Regular":
      - button "Remove a regular copy"
      - status: Regular, 2 copies
      - button "Add a regular copy"
    - group "Foil":
      - button "Remove a foil copy"
      - status: Foil, 1 copy
      - button "Add a foil copy"
    - button "Add an etched copy"
  `);
  await capture(page, 'counter-old-frame');
  await capture(page, 'counter-old-frame-panel', page.locator('app-card-modal .modal-counter'));
});

test('the menu offers foil and etched; adding one gives it a row and moves focus to it', async ({
  page,
  context,
}) => {
  const { server, counter } = await openSignet(page, context, { ...NONE, quantity: 2 });
  const select = counter.getByRole('combobox', { name: 'Finish to add: Foil' });
  await select.click();
  const options = page.locator('.asm-menu [role=option]');
  await expect(options).toHaveText(['Foil', 'Etched']);
  await capture(page, 'add-menu-open');
  await options.filter({ hasText: 'Etched' }).click();
  await counter.getByRole('button', { name: 'Add an etched copy' }).click();
  await expect.poll(() => rowsOf(counter)).toEqual(['Regular 2', '◆Etched 1']);
  expect(server.writes).toEqual([
    { method: 'PUT', body: { quantity: 2, quantityFoil: 0, quantityEtched: 1 } },
  ]);
  await expect(counter.getByRole('button', { name: 'Add an etched copy' })).toBeFocused();
  // Only foil is left: no menu, the button names it.
  await expect(counter.getByRole('combobox')).toHaveCount(0);
  await expect(counter.locator('.fc-add')).toHaveText('Add foil');
  await capture(page, 'after-add-etched', page.locator('app-card-modal .modal-counter'));
});

test('− on the last copy of a finish takes its row away; on the card’s last copy, the row and an undo', async ({
  page,
  context,
}) => {
  const { server, counter } = await openSignet(page, context, {
    ...NONE,
    quantity: 1,
    quantityFoil: 1,
  });
  await counter.getByRole('button', { name: 'Remove a regular copy' }).click();
  await expect.poll(() => rowsOf(counter)).toEqual(['✦Foil 1']);
  await counter.getByRole('button', { name: 'Remove a foil copy' }).click();
  await expect(counter.locator('.fc-row')).toHaveCount(0);
  await expect(counter.locator('.fc-empty')).toHaveText('Not in this binder yet');
  expect(server.writes.map((w) => w.method)).toEqual(['PUT', 'DELETE']);
  // No confirm: the app's undo banner is the way back.
  await expect(page.locator('.collection-undo-banner')).toBeVisible();
  // The row that held focus is gone: focus goes to the add row's first control.
  // The choice made before (etched, the one finish left at the start) is still offered: kept.
  await expect(counter.getByRole('combobox', { name: 'Finish to add: Etched' })).toBeFocused();
  await capture(page, 'last-copy-removed');
});

const toast = (page: Page) => page.locator('app-toast-container .toast-stack[role=status] .toast');

for (const [status, verb] of [
  [409, 'Add'],
  [400, 'Remove'],
] as const) {
  test(`a step refused with ${status} puts the count back, says why and keeps focus`, async ({
    page,
    context,
  }) => {
    const { server, counter } = await openSignet(page, context, { ...NONE, quantity: 3 });
    server.refuseNext = status;
    const button = counter.getByRole('button', { name: `${verb} a regular copy` });
    await button.click();
    await expect(toast(page)).toContainText('This printing does not come in that.');
    await expect.poll(() => rowsOf(counter)).toEqual(['Regular 3']);
    // The live region reads the count put back (the digit drawn is hidden from it).
    await expect(counter.getByRole('status')).toMatchAriaSnapshot('- status: Regular, 3 copies');
    expect(server.rows[0]['quantity']).toBe(3);
    await expect(button).toBeFocused();
    if (status === 409) await capture(page, 'refused-rollback');
  });

  test(`a first copy refused with ${status} takes its row away, says why and returns focus to the add row`, async ({
    page,
    context,
  }) => {
    const { server, counter } = await openSignet(page, context, { ...NONE, quantity: 1 });
    // A first copy needs a printing the binder holds no row on.
    await choosePrinting(page, /^FDC #1,/i);
    server.refuseNext = status;
    await counter.locator('.fc-add').click();
    await expect(toast(page)).toContainText('This printing does not come in that.');
    await expect(counter.locator('.fc-row')).toHaveCount(0);
    await expect(counter.locator('.fc-empty')).toHaveText('Not in this binder yet');
    await expect(counter.getByRole('button', { name: 'Add a foil copy' })).toBeFocused();
    expect(server.rows).toHaveLength(1);
  });
}

test('a refused add of a new finish on a held row takes the row back and focus to the add row', async ({
  page,
  context,
}) => {
  const { server, counter } = await openSignet(page, context, { ...NONE, quantity: 2 });
  server.refuseNext = 400;
  await counter.getByRole('button', { name: 'Add a foil copy' }).click();
  await expect(toast(page)).toContainText('This printing does not come in that.');
  await expect.poll(() => rowsOf(counter)).toEqual(['Regular 2']);
  // The menu moved on to etched while foil was shown held, and keeps it: it is still offered.
  await expect(counter.getByRole('combobox', { name: 'Finish to add: Etched' })).toBeFocused();
});

test('undo after the card’s last copy brings its row and count back', async ({ page, context }) => {
  const { server, counter } = await openSignet(page, context, { ...NONE, quantityEtched: 1 });
  const before = structuredClone(server.rows);
  await page.route('**/api/collections/undo/undo-636', (r) => {
    server.rows = before;
    return r.fulfill({ status: 204 });
  });
  await counter.getByRole('button', { name: 'Remove an etched copy' }).click();
  await expect(counter.locator('.fc-row')).toHaveCount(0);
  await page.locator('.collection-undo-banner').getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => rowsOf(counter)).toEqual(['◆Etched 1']);
  await expect(counter.locator('.fc-empty')).toHaveCount(0);
});

test('a keyboard open rings the phone title in the app’s focus ring', async ({ page, context }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 900, 'the name is a focus stop below $bp-nav');
  await openSignet(page, context, { ...NONE, quantity: 1 });
  const name = page.locator('app-card-modal .modal-drag-name');
  await expect(name).toBeFocused();
  const ring = await name.evaluate((e) => {
    const s = getComputedStyle(e);
    return [e.matches(':focus-visible'), s.outlineStyle, s.outlineWidth, s.outlineOffset];
  });
  expect(ring).toEqual([true, 'solid', '2px', '-2px']);
});

test('a printing with no finishes list (an older cache) offers every finish', async ({
  page,
  context,
}) => {
  // JSON leaves an undefined field out: the printing arrives with no `finishes` at all.
  const { counter } = await openSignet(page, context, { ...NONE, quantity: 2 }, {}, [
    { ...OLD_FRAME, finishes: undefined },
    ...PRINTINGS.slice(1),
  ]);
  expect(await rowsOf(counter)).toEqual(['Regular 2']);
  await counter.getByRole('combobox', { name: 'Finish to add: Foil' }).click();
  await expect(page.locator('.asm-menu [role=option]')).toHaveText(['Foil', 'Etched']);
});

test('a nonfoil-only printing held in regular shows its row and no add row', async ({
  page,
  context,
}) => {
  const { counter } = await openSignet(page, context, { ...NONE, quantity: 4 }, {}, [
    { ...OLD_FRAME, finishes: ['nonfoil'] },
    ...PRINTINGS.slice(1),
  ]);
  expect(await rowsOf(counter)).toEqual(['Regular 4']);
  await expect(counter.locator('.fc-add-row')).toHaveCount(0);
  await expect(counter.locator('.fc-empty')).toHaveCount(0);
});

test('a foil-only printing offers foil alone; its first copy waits busy, then gets a row', async ({
  page,
  context,
}) => {
  let release!: () => void;
  const { server, counter } = await openSignet(
    page,
    context,
    { ...NONE, quantity: 1 },
    { holdAdds: new Promise<void>((done) => (release = done)) },
  );
  await choosePrinting(page, /^FDC #1,/i);
  await expect(counter.locator('.fc-row')).toHaveCount(0);
  await expect(counter.locator('.fc-add')).toHaveText('Add foil');
  await capture(page, 'foil-only-standard-frame');
  await counter.locator('.fc-add').click();
  const count = counter.locator('.fc-row[data-finish=foil] .fc-count');
  await expect(count).toHaveClass(/is-busy/);
  await expect(counter.getByRole('button', { name: 'Add a foil copy' })).toBeDisabled();
  await capture(page, 'first-copy-busy', page.locator('app-card-modal .modal-counter'));
  release();
  await expect(count).not.toHaveClass(/is-busy/);
  expect(await rowsOf(counter)).toEqual(['✦Foil 1']);
  expect(server.writes[0]).toEqual({
    method: 'POST',
    body: {
      oracleId: ORACLE,
      scryfallId: FOIL_ONLY.scryfallId,
      language: 'en',
      quantity: 0,
      quantityFoil: 1,
      quantityEtched: 0,
    },
  });
  await expect(counter.locator('.fc-add-row')).toHaveCount(0);
});

test('a regular-only standard-frame printing offers regular alone', async ({ page, context }) => {
  const { counter } = await openSignet(page, context, { ...NONE, quantityFoil: 1 });
  await choosePrinting(page, /^FDC #245,/i);
  await expect(counter.locator('.fc-add')).toHaveText('Add regular');
  await expect(counter.getByRole('combobox')).toHaveCount(0);
  await choosePrinting(page, /^M3C #283,/i);
  await expect(counter.getByRole('combobox', { name: 'Finish to add: Regular' })).toBeVisible();
  await capture(page, 'standard-frame');
});

test('offline, every counter control is disabled and says why', async ({ page, context }) => {
  const { counter } = await openSignet(page, context, { ...NONE, quantity: 2 });
  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  for (const button of await counter.locator('.fc-btn, .fc-add').all()) {
    await expect(button).toBeDisabled();
    await expect(button).toHaveAttribute('title', 'Needs a connection');
  }
  await capture(page, 'offline', page.locator('app-card-modal .modal-counter'));
  await context.setOffline(false);
});

const WIDTHS = [320, 375, { width: 667, height: 375 }, 1280, 1920];

for (const [state, counts] of [
  ['rows and menu', { ...NONE, quantity: 1234 }],
  ['three full rows', { quantity: 9999, quantityFoil: 9999, quantityEtched: 9999 }],
] as const) {
  test(`${state}: nothing clipped, cut or overlapping at every width and text size`, async ({
    page,
    context,
  }, info) => {
    test.setTimeout(240_000);
    const { counter } = await openSignet(page, context, counts);
    const touch = !!info.project.use.hasTouch;
    await sweep(page, {
      widths: WIDTHS,
      scales: [1, 1.6, 2],
      each: async ({ where, width, scale }) => {
        await counter.scrollIntoViewIfNeeded();
        await settle(page);
        await noClippedControls(page, 'app-card-modal .modal-counter', { where });
        await noCutText(page, 'app-card-modal .modal-counter', { where });
        await noOverlappingText(page, 'app-card-modal .modal-counter', { where });
        await noHorizontalScroll(page, where);
        // Every target meets the control height: 44 px on touch, 36 px with a mouse.
        const heights = await counter
          .locator('button')
          .evaluateAll((all) => all.map((b) => b.getBoundingClientRect().height));
        for (const h of heights) expectAtLeastPx(h, touch ? 44 : 36, where, true);
        // A finish name is one word on one line: never broken ("Regul / ar" at 320 px, 200 %).
        const lines = await counter.locator('.fc-label').evaluateAll((labels) =>
          labels.map((l) => {
            const range = document.createRange();
            range.selectNodeContents(l.lastChild!);
            const tops = new Set(Array.from(range.getClientRects(), (r) => Math.round(r.top)));
            return `${l.textContent!.trim()}: ${tops.size}`;
          }),
        );
        for (const line of lines) expect.soft(line, where).toMatch(/: 1$/);
        // Everything in the counter stays inside the modal's column.
        const [panel, inner] = await Promise.all([
          page.locator('app-card-modal .modal-counter').boundingBox(),
          counter.boundingBox(),
        ]);
        expect(inner!.x + inner!.width, where).toBeLessThanOrEqual(panel!.x + panel!.width + 0.5);
        await capture(
          page,
          `${state.replace(/ /g, '-')}-${width}-${(scale ?? 1) * 100}`,
          page.locator('app-card-modal .modal-counter'),
        );
      },
    });
  });
}

test('forced colours draw the stepper edge and dividers in the system ink', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'forced-colors', 'the forced-colours project');
  const { counter } = await openSignet(page, context, { ...NONE, quantity: 2, quantityFoil: 1 });
  const edges = await counter.locator('.fc-stepper, .fc-dec, .fc-inc').evaluateAll((all) =>
    all.map((e) => {
      const s = getComputedStyle(e);
      return [s.borderTopStyle, s.borderLeftColor, s.borderRightColor];
    }),
  );
  const ink = await counter
    .locator('.fc-label')
    .first()
    .evaluate((e) => getComputedStyle(e).color);
  // The stepper's own edge, then each square's inner divider, all in the text colour.
  expect(edges[0]).toEqual(['solid', ink, ink]);
  expect(edges[1][2]).toBe(ink);
  expect(edges[2][1]).toBe(ink);
  await capture(page, 'forced-colors', page.locator('app-card-modal .modal-counter'));
});
