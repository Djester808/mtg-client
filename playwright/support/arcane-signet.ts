import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type BrowserContext, type Locator, type Page, type Route } from '@playwright/test';
import { fonts } from './look';
import { openFirstCard } from './open-card-modal';

// Arcane Signet as Scryfall prints it, with its own ids, text and art, and a binder that holds
// it and answers its reads and writes the way the API does. Its printings cover every finish
// mix the finish counter meets (MtgEngine#636, #637): SLD 589 is an old (1997) frame in
// regular, foil and etched; MH3 Commander 283 a standard frame in regular and foil;
// Foundations Commander 1 foil only and 245 regular only.

export const BINDER = 'c0000000-0000-4000-8000-000000000001';
export const ROW = '63600000-0000-4000-8000-000000000001';
export const ORACLE = '0bc7f093-bef0-4f1a-852c-4b75ebf54838';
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

export const OLD_FRAME = printing(
  '2ac9fdee-ad50-486a-9fde-4aba6848a6c6',
  '1783926546',
  'sld',
  'Secret Lair Drop',
  '589',
  ['nonfoil', 'foil', 'etched'],
  'Dan Frazier',
  null,
);
export const STANDARD = printing(
  '156a1ca1-e4b1-4e0c-a786-fd80fe189896',
  '1783911353',
  'm3c',
  'Modern Horizons 3 Commander',
  '283',
  ['nonfoil', 'foil'],
  'Dan Murayama Scott',
  FLAVOR,
);
export const FOIL_ONLY = printing(
  '7b4b3e1c-1dc4-46d9-9234-f9d1d2ebb8f8',
  '1783909132',
  'fdc',
  'Foundations Commander',
  '1',
  ['foil'],
  'Dan Murayama Scott',
  FLAVOR,
);
export const REGULAR_ONLY = printing(
  'ee7710cf-e73d-479f-bc8d-0e78a0e324d9',
  '1789753310',
  'fdc',
  'Foundations Commander',
  '245',
  ['nonfoil'],
  'Dan Murayama Scott',
  FLAVOR,
);
export const PRINTINGS = [OLD_FRAME, STANDARD, FOIL_ONLY, REGULAR_ONLY];

export type Counts = { quantity: number; quantityFoil: number; quantityEtched: number };
export type Json = Record<string, unknown>;
export const NONE: Counts = { quantity: 0, quantityFoil: 0, quantityEtched: 0 };

export const detail = JSON.parse(
  readFileSync(join(__dirname, '..', 'fixtures', 'collection-detail.json'), 'utf8'),
);

/** Arcane Signet's card details, on the printing `on`. */
function signetDetails(on: (typeof PRINTINGS)[number]): Json {
  return {
    ...detail.cards[0].cardDetails,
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
  };
}

/** The binder's Arcane Signet row on `on`, holding `counts`. */
export function signetRow(counts: Counts, on = OLD_FRAME): Json {
  return {
    ...detail.cards[0],
    id: ROW,
    oracleId: ORACLE,
    scryfallId: on.scryfallId,
    ...counts,
    cardDetails: signetDetails(on),
  };
}

/** Arcane Signet as the card search answers it: the newest printing's face. */
export function signetCard(): Json {
  return {
    ...signetDetails(OLD_FRAME),
    cardId: OLD_FRAME.scryfallId,
    scryfallId: OLD_FRAME.scryfallId,
  };
}

export interface Server {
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

const counts = (row: Json): Counts => ({
  quantity: Number(row['quantity'] ?? 0),
  quantityFoil: Number(row['quantityFoil'] ?? 0),
  quantityEtched: Number(row['quantityEtched'] ?? 0),
});

/**
 * Answers the binder's reads and writes from `server`, the way the API does: an add on a
 * printing and language the binder holds a row for adds its copies to that row.
 */
export async function serve(page: Page, server: Server) {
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
      const held = server.rows.find(
        (row) =>
          row['scryfallId'] === body!['scryfallId'] &&
          (row['language'] ?? 'en') === (body!['language'] ?? 'en'),
      );
      if (held) {
        const add = counts(body!);
        const now = counts(held);
        Object.assign(held, {
          quantity: now.quantity + add.quantity,
          quantityFoil: now.quantityFoil + add.quantityFoil,
          quantityEtched: now.quantityEtched + add.quantityEtched,
        });
        return r.fulfill({ status: 201, json: { ...held, summary: null }, headers: UNDO_HEADERS });
      }
      const on = PRINTINGS.find((p) => p.scryfallId === body!['scryfallId'])!;
      const row: Json = {
        ...signetRow(NONE, on),
        ...body,
        id: '63600000-0000-4000-8000-000000000002',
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

/** Arcane Signet's printings, rulings, and, when capturing, its real Scryfall art. */
export async function servePrintings(page: Page, printings: Json[] = PRINTINGS) {
  await page.route('**/api/cards/*/printings', (r) => r.fulfill({ json: printings }));
  await page.route('**/api/cards/*/rulings', (r) => r.fulfill({ json: [] }));
  if (process.env['CAPTURE_DIR'])
    await page.route('https://cards.scryfall.io/**', (r) => r.continue());
}

/** The binder window with all three finishes. A sheet test can hold back the large scan. */
export async function openSignetModal(
  page: Page,
  context: BrowserContext,
  holdScan?: Promise<void>,
) {
  // CI's face, the wider one: it gives the tallest controls.
  await fonts(page, 'dejavu');
  // A solid scan all the way to its square corners. The real art when CAPTURE_DIR is set.
  await page.route('https://cards.scryfall.io/**', (r) =>
    r.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="672" height="936"><rect width="672" height="936" fill="#555"/></svg>',
    }),
  );
  await servePrintings(page);
  if (holdScan)
    await page.route(OLD_FRAME.imageUriLarge, async (route) => {
      await holdScan;
      await route.fallback();
    });
  await openFirstCard(
    page,
    context,
    'collection',
    () => PRINTINGS,
    (row) => ({
      ...row,
      ...signetRow({ quantity: 1, quantityFoil: 1, quantityEtched: 1 }),
    }),
  );
  await expect(page.locator('app-card-modal .fc-row')).toHaveCount(3);
}

/** The buttons under or over the card window's picture that are out of place (MtgEngine#1156):
 * any that stands before the picture, and any outside the one control block except the two the
 * picture itself carries, flip and rotate. */
export const strayButtons = (column: Locator) =>
  column.evaluate((el) => {
    const art = el.querySelector('.modal-art')!;
    return Array.from(el.querySelectorAll('button'))
      .filter(
        (button) =>
          !!(button.compareDocumentPosition(art) & Node.DOCUMENT_POSITION_FOLLOWING) ||
          !button.closest('app-card-actions, .modal-flip-btn, .modal-rotate-btn'),
      )
      .map((button) => button.getAttribute('aria-label') ?? button.textContent!.trim());
  });
