import { expect, type Page } from '@playwright/test';
import type {
  CardDto,
  CollectionCardDto,
  CollectionDetailDto,
} from '../../src/app/models/card.models';
import type { DeckDetailDto } from '../../src/app/services/deck-api.service';
import binder from '../fixtures/collection-detail.json';
import decks from '../fixtures/decks.json';
import collections from '../fixtures/collections.json';
import locations from '../fixtures/storage-locations.json';
import { deck100 } from './deck-100';
import { DECK } from './deck-layout-dialogs';
import { DECK_READY } from './deck-page';
import { longList } from './long-list';
import { fonts, openRoute, routeFixtures, sweepFixtures, WORST_CASE } from './kit';

export type Size = 'empty' | 'normal' | 'full';
export const screens = {
  deck: { path: DECK, header: '.detail-header', item: '.cmc-group app-card-tile' },
  binder: { path: '/collection/' + binder.id, header: '.detail-header', item: '.card-wrap' },
  decks: { path: '/deck', header: '.list-header', item: '.deck-card' },
  collections: { path: '/collection', header: '.list-header', item: '.collection-card' },
};
export type Screen = keyof typeof screens;
export const names = {
  words: 'The Grand Archive of Forgotten Ink, Trades and Wants, Vol. 2',
  solid: 'TheGrandArchiveOfForgottenInkTradesAndWantsVolumeTwentySeven',
  // Full data under the normal page's name, to tell the name's height from everything else.
  short: 'Layout check',
};
export type Name = keyof typeof names;
const tags = [
  'Reserved for the winter Commander league',
  ...WORST_CASE.tags,
  'Draft',
  'Showcase',
  'Modern',
  'Legacy',
  'Staples',
  'Tokens',
  'Spellbook',
];
const twelve = (of: (n: number) => string) => Array.from({ length: 12 }, (_, i) => of(i + 1));
export const columnNames = twelve((n) => 'Spells and permanent synergies for turn ' + n);
export const locationNames = twelve((n) => 'Trade binder shelf ' + n);
const commanders = ['Brinelin, the Moon Kraken', 'Tormod, the Desecrator'];
const id = (base: string, i: number) => base.slice(0, -6) + String(i + 1).padStart(6, '0');
const count = { empty: 0, normal: 100, full: 250 };
const tileCount = { empty: 0, normal: 1, full: 200 };

export async function pageData(
  page: Page,
  size: Size,
  variant: Name = 'words',
  tagged = true,
  // One full copy in ten has no price; false prices them all.
  unpriced = true,
) {
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  await sweepFixtures(page, 'deck-detail');
  const full = size === 'full';
  const name = full ? names[variant] : 'Layout check';
  const seed = deck100();
  const unitPrice = full ? 1234.56 : 1.25;
  const boxes = full
    ? locationNames.map((name, i) => ({ id: id(locations[0].id, i), name }))
    : locations;
  // Keep all seven nonland buckets and lands in the sister-page stacks. cardId is the oracle id.
  function row(i: number): CollectionCardDto {
    const base = seed.cards[i % seed.cards.length];
    const oracleId = id(base.oracleId, i);
    const details = base.cardDetails as unknown as CardDto;

    const cardDetails: CardDto = {
      ...details,
      oracleId,
      cardId: oracleId,
      name: full && i < 2 ? commanders[i] : details.name,
      manaValue: i % seed.cards.length < 64 ? 1 + (i % 7) : 0,
      prices:
        full && i % 10 === 9
          ? null
          : {
              usd: unitPrice,
              usdFoil: unitPrice,
              usdEtched: unitPrice,
              eur: null,
              eurFoil: null,
              tix: null,
              tcgplayerId: null,
              cardmarketId: null,
              mtgoId: null,
            },
    };
    return {
      ...binder.cards[0],
      ...base,
      id: id(base.id, i),
      oracleId,
      scryfallId: i < seed.cards.length ? base.scryfallId : id(base.scryfallId, i),
      cardDetails,
    };
  }
  const cards = Array.from({ length: count[size] }, (_, i) => row(i));
  const deck: DeckDetailDto = {
    ...seed,
    name,
    cards,
    format: 'commander',
    tags: full && tagged ? tags : [],
    commanderOracleId: cards[0]?.oracleId ?? null,
    secondaryCommanderOracleId: full ? cards[1].oracleId : null,
    coverUri: null,
    notes: null,
    isPublished: false,
    createdAt: binder.createdAt,
    updatedAt: binder.updatedAt,
    legality: {
      isLegal: false,
      cardCount: cards.length,
      // Commander has one size, so the header counts against it: "250/100", the widest form.
      // Normal keeps the bare "100 cards": sister-pages compares that width with the binder's.
      minCards: full ? 100 : null,
      maxCards: full ? 100 : null,
      issues: full
        ? ['DeckSize']
        : cards.length
          ? ['IneligibleCommander']
          : ['DeckSize', 'NoCommander'],
      cards: full
        ? cards.slice(2, 6).map((c) => ({
            oracleId: c.oracleId,
            name: c.cardDetails!.name,
            copies: 1,
            issues: ['Banned'],
            outsideColors: [],
          }))
        : [],
    },
  };
  if (full) {
    const columns = columnNames.map((label, i) => ({
      id: 'column-' + i,
      label,
      cardIds: cards.filter((_, j) => j % 12 === i).map((c) => c.id),
    }));
    await page.addInitScript(
      ({ id, columns }) => {
        localStorage.setItem('deck-free-' + id, JSON.stringify(columns));
        localStorage.setItem('deck-layout-free-' + id, '0');
      },
      { id: deck.id, columns },
    );
  }
  const get = async (path: string, json: unknown) =>
    page.route('**/api/' + path, (r) => {
      expect(r.request().method(), path).toBe('GET');
      return r.fulfill({ json });
    });
  // The Stats drawer resolves each basic land subtype at load, even while closed.
  for (const [i, land] of ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'].entries()) {
    const basic = row(64 + i).cardDetails!;
    const oracleId = id('abcde000-0000-4000-8000-000000000000', i);
    await get('cards/by-name\\?name=' + land, {
      ...basic,
      cardId: oracleId,
      oracleId,
      name: land,
      supertypes: ['Basic'],
      subtypes: [land],
    });
  }
  await get('decks/' + deck.id, deck);
  await get('storage-locations', boxes);
  // Sort by last edit, with and without a cover beside one another.
  await get(
    'decks',
    longList(decks, tileCount[size]).map((d, i) => ({
      ...d,
      isPublished: false,
      updatedAt: new Date(Date.parse(decks[0].updatedAt) - i * 1000).toISOString(),
    })),
  );
  await get('collections', longList(collections, tileCount[size]));
  await page.route('**/api/preferences', (r) =>
    r.fulfill({ json: { deckLayout: 'stacks', deckGroup: 'cmc', deckDisplay: 'half' } }),
  );
  await page.route('**/api/collections/' + binder.id + '/query', (r) => {
    expect(r.request().method()).toBe('POST');
    const query = r.request().postDataJSON();
    const { page: requested, pageSize } = query;
    if (
      !Number.isInteger(requested) ||
      requested < 1 ||
      !Number.isInteger(pageSize) ||
      pageSize < 20 ||
      pageSize > 200
    )
      return r.fulfill({ status: 400, json: { title: 'Invalid collection page' } });
    expect(query).toEqual({ page: requested, pageSize: 100 });
    // One finish per row means exactly 10,000 copies, in 100 pages of 100.
    const total = full ? 10000 : count[size];
    const current = Math.min(Math.max(1, Math.ceil(total / pageSize)), requested);
    const first = (current - 1) * pageSize;
    const copies = full ? total : 3 * total;
    const priced = full && unpriced ? copies - copies / 10 : copies;
    const json: CollectionDetailDto = {
      ...binder,
      name,
      description: full
        ? 'Trade inventory for the winter Commander league. Ask before moving signed cards, showcase printings or anything marked for a tournament. Keep all reserved cards in their original sleeves.'
        : null,
      cards: Array.from({ length: Math.min(pageSize, total - first) }, (_, j) => {
        const i = first + j;
        const c = row(i);
        const finish = full ? ['nonfoil', 'foil', 'etched'][i % 3] : 'nonfoil';
        const labels = full ? tags : [];
        return {
          ...c,
          storageLocationId: boxes[i % boxes.length].id,
          tags: labels,
          quantity: full ? Number(finish === 'nonfoil') : 3,
          quantityFoil: Number(finish === 'foil'),
          quantityEtched: Number(finish === 'etched'),
          finishData: { [finish]: { ...binder.cards[0].finishData.nonfoil, tags: labels } },
        };
      }),
      pageData: {
        page: current,
        pageSize,
        total,
        totalRows: total,
        matchingCopies: copies,
        valuation: { copies, priced, value: priced * unitPrice },
        insights: [],
        setOptions: [],
        queryError: null,
      },
    };
    return r.fulfill({ json });
  });
}

export async function openPage(page: Page, screen: Screen, size: Size) {
  const { path, item } = screens[screen];
  const request =
    screen === 'binder' ? page.waitForRequest('**/api/collections/' + binder.id + '/query') : null;
  await openRoute(page, page.context(), {
    id: screen,
    path,
    ready: size === 'empty' ? '.empty-state' : screen === 'deck' ? DECK_READY : item,
    signedIn: true,
  });
  if (request) expect((await request).postDataJSON()).toEqual({ page: 1, pageSize: 100 });
  if (size !== 'empty') await expect(page.locator(item).first()).toBeVisible();
  if (screen === 'binder') await expect(page.locator(item)).toHaveCount(size === 'empty' ? 0 : 100);
  if (screen === 'decks' || screen === 'collections')
    await expect(page.locator(item)).toHaveCount(tileCount[size]);
}
