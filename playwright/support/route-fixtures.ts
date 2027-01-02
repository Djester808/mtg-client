import { deckViolations } from './deck-violations';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { forumPost, FORUM_POST } from './forum-post';
import { COMMANDER_PAGE, routeCommanderPage } from './commander-page';

// The answers specs kept writing again, in one place. mock-api.ts answers the endpoints every
// snapshotted route calls on load; this answers the ones a screen calls once a reader starts
// using it (the card modal's printings, a binder's filter choices, its export limits) and,
// with `worstCase`, swaps the lists and detail pages for the data that breaks layouts.

type Json = Record<string, unknown>;
type Row = Json & { oracleId: string; scryfallId: string; cardDetails: Json };

const fixture = (name: string) =>
  JSON.parse(readFileSync(join(__dirname, '..', 'fixtures', `${name}.json`), 'utf8'));

/** 22 tags, the most a real binder in the audit carried. */
const TAGS = [
  'Trade',
  'EDH staples',
  'Ramp',
  'Card draw',
  'Removal',
  'Board wipes',
  'Counterspells',
  'Tutors',
  'Lands',
  'Wishlist',
  'Foil upgrades',
  'Proxied',
  'Signed',
  'Altered',
  'Japanese',
  'Graded',
  'Sell',
  'Keep',
  'Cube',
  'Pauper',
  'Commander pool',
  'Needs sleeves',
];

/** The data `worstCase` puts on screen, for a spec to look for. */
export const WORST_CASE = {
  binderName: 'The Grand Archive of Forgotten Ink, Trades and Wants, Volume Two (Do Not Sell)',
  deckName: 'Kuja and the Endless Wizard Tokens of the Final Fantasy Precon, Upgraded Twice',
  /** Not Latin script: a second name for the lists. */
  otherName: 'コレクション Коллекция',
  /** 0, 1 and past 999: what a count has to fit. */
  counts: [0, 1, 1234],
  tags: TAGS,
  /** A seat name near the 40-character limit: words that wrap, and one word that cannot. */
  seatNames: ['Archmage Zephyrine of the Hollow Tide', 'Wolfeschlegelsteinhausenbergerdorff'],
  /**
   * Display names near the API's 64-character limit (ProfileDtos): words, one long word, and
   * Japanese, which has no spaces to wrap at.
   */
  displayNames: [
    'Archmage Zephyrine of the Hollow Tide, Keeper of Forgotten Ink',
    'Wolfeschlegelsteinhausenbergerdorff',
    'テフェリー・アカーマ、時を解す者の弟子にして星霜の記録係',
  ],
  /** Searches a reader types or pastes: a phrase from rules text, and a pasted card link. */
  searches: [
    'whenever another creature you control enters, put a +1/+1 counter on it',
    'https://scryfall.com/card/fin/232/kuja-genome-sorcerer-trance-kuja-fate-defied',
  ],
} as const;

// Kuja, Genome Sorcerer: a real transform card (FIN 232). Ids, text and image URLs are
// Scryfall's own, from the API's card cache; the suite answers the images with its placeholder
// and a capture that lets cards.scryfall.io through gets the real art of both faces.
const KUJA = '008782d2-72b0-4554-b1ce-2db99969a4d8';
const KUJA_ORACLE = '3998a60d-9521-4100-8d41-3e612972a3de';
const art = (size: string, face: string) =>
  `https://cards.scryfall.io/${size}/${face}/0/0/${KUJA}.jpg?1763804958`;
const KUJA_DETAILS = {
  cardId: KUJA_ORACLE,
  oracleId: KUJA_ORACLE,
  name: 'Kuja, Genome Sorcerer // Trance Kuja, Fate Defied',
  manaCost: '{2}{B}{R}',
  manaValue: 4,
  cardTypes: ['Creature'],
  subtypes: ['Human', 'Mutant', 'Wizard'],
  supertypes: ['Legendary'],
  oracleText:
    'At the beginning of your end step, create a tapped 0/1 black Wizard creature token with ' +
    '"Whenever you cast a noncreature spell, this token deals 1 damage to each opponent." Then ' +
    'if you control four or more Wizards, transform Kuja.\n//\nFlare Star — If a Wizard you ' +
    'control would deal damage to a permanent or player, it deals double that damage instead.',
  power: 3,
  toughness: 4,
  startingLoyalty: null,
  keywords: ['Transform'],
  imageUriSmall: art('small', 'front'),
  imageUriNormal: art('normal', 'front'),
  imageUriLarge: art('large', 'front'),
  imageUriNormalBack: art('normal', 'back'),
  imageUriArtCrop: art('art_crop', 'front'),
  colorIdentity: ['B', 'R'],
  colors: ['B', 'R'],
  flavorText: null,
  artist: 'Joshua Raphael',
  setCode: 'fin',
  collectorNumber: '232',
  rarity: 'rare',
  legalities: { commander: 'legal' },
  gameChanger: false,
  prices: { usd: 1.14, usdFoil: 2.36, usdEtched: null, eur: 0.95 },
};
const ADDED = '2026-06-01T12:00:00Z';

/** Kuja as a binder row: a count past 999 and every tag. */
const kujaInBinder: Row = {
  language: 'en',
  condition: null,
  tags: TAGS,
  id: 'b0000000-0000-4000-8000-00000000c0ff',
  oracleId: KUJA_ORACLE,
  scryfallId: KUJA,
  quantity: 1000,
  quantityFoil: 0,
  quantityEtched: 0,
  finishData: { nonfoil: { condition: null, tags: TAGS, addedAt: ADDED, priceAtAdd: 1.14 } },
  notes: null,
  board: 'main',
  addedAt: ADDED,
  priceUsdAtAdd: 1.14,
  priceUsdFoilAtAdd: null,
  priceUsdEtchedAtAdd: null,
  cardDetails: KUJA_DETAILS,
};

/** Kuja as a deck row. */
const kujaInDeck: Row = {
  id: 'f0000000-0000-4000-8000-00000000c0ff',
  oracleId: KUJA_ORACLE,
  scryfallId: KUJA,
  quantity: 1,
  quantityFoil: 0,
  notes: null,
  board: 'main',
  addedAt: ADDED,
  cardDetails: KUJA_DETAILS,
};

/** A list fixture's first entries renamed and recounted: long, not Latin, and 0 / 1 / 1234. */
function worstList(name: 'collections' | 'decks', longName: string): Json[] {
  const seed = fixture(name) as Json[];
  const names = [longName, WORST_CASE.otherName, 'One'];
  return WORST_CASE.counts.map((cardCount, i) => ({
    ...seed[i % seed.length],
    // The fixture's own ids where there is one, so its detail page still opens.
    id: i < seed.length ? seed[i]['id'] : `${String(seed[0]['id']).slice(0, -3)}e0${i}`,
    name: names[i],
    cardCount,
  }));
}

function answers(worstCase: boolean): [string, (url: URL) => unknown][] {
  const binder = fixture('collection-detail');
  const deck = fixture('deck-detail');
  if (worstCase) {
    binder.name = WORST_CASE.binderName;
    binder.cards = [{ ...binder.cards[0], tags: TAGS }, ...binder.cards.slice(1), kujaInBinder];
    deck.name = WORST_CASE.deckName;
    deck.tags = TAGS;
    deck.cards = [...deck.cards, kujaInDeck];
  }
  const rows: Row[] = [...binder.cards, ...deck.cards, kujaInBinder];
  const printings = new Map(
    rows.map((c) => [c.oracleId, [{ ...c.cardDetails, scryfallId: c.scryfallId }]]),
  );
  const list: [string, (url: URL) => unknown][] = [
    ['**/api/preferences', () => ({})],
    ['**/api/cards/*/printings', (url) => printings.get(url.pathname.split('/')[3]) ?? []],
    ['**/api/cards/*/rulings', () => []],
    ['**/api/cards/printings/*/price-history*', () => []],
    ['**/api/collections/owned', () => []],
    ['**/api/collections/owned-oracle-ids', () => []],
    ['**/api/collections/*/export/limits', () => []],
    [
      '**/api/collections/*/filter-choices',
      () => ({ types: ['Creature', 'Other'], tags: worstCase ? TAGS : [] }),
    ],
    ['**/api/collections/*/rows', () => binder.cards],
    [
      '**/api/collections/*/cards/*/metadata*',
      () => ({ language: 'en', condition: 'NM', tags: worstCase ? TAGS : [] }),
    ],
  ];
  if (worstCase)
    list.push(
      ['**/api/collections', () => worstList('collections', WORST_CASE.binderName)],
      ['**/api/decks', () => worstList('decks', WORST_CASE.deckName)],
      ['**/api/collections/*/query', () => binder],
      ['**/api/decks/*', () => deck],
    );
  return list;
}

/** What the card modal looks up by name or from Explore: nothing, as for a card it never saw. */
const NOT_FOUND = ['**/api/explore/cards/*', '**/api/cards/by-name*'];

/**
 * Answers the endpoints a screen calls once it is in use, from the fixtures: preferences, the
 * card modal's printings (each card's own), rulings, owned counts, a binder's rows, filter
 * choices, export limits and card metadata. With `worstCase`, the binder and deck lists, a
 * binder and a deck also come back with long and non-Latin names, counts of 0, 1 and 1234, 22
 * tags and a double-faced card (Kuja) with Scryfall's real image URLs.
 *
 * Page routes win over the context's catch-all, so call this before `openRoute`. Anything it
 * does not answer still goes to mock-api.ts, and a call nobody answers fails the kit's test.
 */
export async function routeFixtures(
  page: Page,
  options: { worstCase?: boolean } = {},
): Promise<void> {
  for (const [glob, answer] of answers(options.worstCase ?? false))
    await page.route(glob, (r) => r.fulfill({ json: answer(new URL(r.request().url())) }));
  for (const glob of NOT_FOUND) await page.route(glob, (r) => r.fulfill({ status: 404, json: {} }));
}

/** Additional reads and reversible controls exercised by the main screen sweep. */
export async function sweepFixtures(page: Page, screen: string) {
  if (screen === 'account')
    await page.route('**/api/profile/me/avatar/limits', (r) =>
      r.fulfill({
        json: { maxBytes: 512 * 1024, maxDimension: 1024, acceptedContentTypes: ['image/jpeg'] },
      }),
    );
  if (screen === 'commander-detail') await routeCommanderPage(page);
  if (screen === 'forum-post')
    await page.route('**/api/forum/' + FORUM_POST + '*', (r) =>
      r.fulfill({ contentType: 'application/json', body: forumPost() }),
    );
  if (screen === 'explore') {
    const { profile, cards } = COMMANDER_PAGE;
    const entry = {
      name: profile.name,
      card: { ...cards.cards[0].card, ...profile, cardId: profile.oracleId },
      rank: profile.rank,
      decks: profile.deckCount,
      quantity: 1,
      synergy: null,
      potential: null,
      inclusion: null,
      trend: null,
    };
    await page.route('**/api/explore/commanders', (r) =>
      r.fulfill({ json: { fetchedAt: '2026-06-15T00:00:00Z', commanders: [entry] } }),
    );
  }
  if (screen === 'profile') {
    const profile = { ...fixture('my-profile').profile, username: 'other-player' };
    await page.route('**/api/users/other-player', (r) => r.fulfill({ json: profile }));
    await page.route('**/api/users/other-player/comments*', (r) =>
      r.fulfill({ json: { items: [], total: 0, page: 1, pageSize: 20 } }),
    );
  }
  if (screen === 'security') {
    await page.route('**/api/account/deck-privacy', (r) =>
      r.fulfill({
        json:
          r.request().method() === 'PUT' ? r.request().postDataJSON() : { hideProfileDecks: false },
      }),
    );
    await page.route('**/api/profile/me/collection-visibility', (r) =>
      r.request().method() === 'PUT'
        ? r.fulfill({ status: 204 })
        : r.fulfill({ json: { public: false } }),
    );
  }
  for (const path of [
    'cards/search*',
    'account/sessions',
    'safety/hidden',
    'safety/blocks',
    'collections/*/value-history*',
  ])
    await page.route('**/api/' + path, (r) => r.fulfill({ json: [] }));
  // An account always has at least the device it is read from.
  if (screen === 'security') {
    await page.route('**/api/account/sessions', (r) =>
      r.fulfill({
        json: [
          {
            id: 'here',
            deviceLabel: 'Mozilla/5.0 (Windows NT 10.0) Chrome/128.0 Safari/537.36',
            current: true,
            createdAt: '2026-06-01T00:00:00Z',
            lastUsedAt: '2026-06-14T18:42:00Z',
            expiresAt: '2027-02-01T00:00:00Z',
          },
        ],
      }),
    );
  }
  if (screen === 'deck-violations') {
    await deckViolations(page);
    await page.route('**/api/explore/commanders/**', (r) => r.fulfill({ status: 404, body: '' }));
  }
  if (screen === 'deck-detail' || screen === 'deck-violations') {
    await page.route('**/api/decks/mana-tune', (r) =>
      r.fulfill({ json: { advice: [], landSuggestions: [] } }),
    );
  }
  // A tiny placeholder leaves no right edge to hover on the phone sheet.
  if (screen === 'Card modal')
    await page.route('https://cards.scryfall.io/**', (r) =>
      r.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="672" height="936"><rect width="672" height="936" fill="white"/></svg>',
      }),
    );
}
