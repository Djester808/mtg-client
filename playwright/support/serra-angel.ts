import type { BrowserContext, Page } from '@playwright/test';
import { openFirstCard } from './open-card-modal';

// A real card with everything the modal's labels draw: keywords, a full set of formats
// (one of them missing, so a not-legal chip shows), a mana value, two printings with
// prices, and a price when added. The image URLs are Scryfall's own; the suite answers
// them with its placeholder, and a capture that lets cards.scryfall.io through gets the art.

const SCRYFALL = 'https://cards.scryfall.io';
const ORACLE = '4b7ac066-e5c7-43e6-9e7e-2739b24a905d';
const FDN = 'b8c5e74c-96e7-4a1f-93b7-14d776fe4b2d';
const J25 = '533368eb-9005-45a7-94c1-ef4fa7d5debc';

const image = (size: string, id: string, stamp: number) =>
  `${SCRYFALL}/${size}/front/${id[0]}/${id[1]}/${id}.jpg?${stamp}`;

const prices = (usd: number, eur: number) => ({
  usd,
  usdFoil: null,
  usdEtched: null,
  eur,
  eurFoil: null,
  tix: null,
  tcgplayerId: null,
  cardmarketId: null,
});

const printing = (id: string, setCode: string, setName: string, number: string, stamp: number) => ({
  scryfallId: id,
  setCode,
  setName,
  collectorNumber: number,
  imageUriSmall: image('small', id, stamp),
  imageUriNormal: image('normal', id, stamp),
  imageUriLarge: image('large', id, stamp),
  imageUriNormalBack: null,
  oracleText: null,
  flavorText: null,
  artist: 'Greg Staples',
  manaCost: '{3}{W}{W}',
});

const SERRA = {
  cardId: ORACLE,
  oracleId: ORACLE,
  name: 'Serra Angel',
  manaCost: '{3}{W}{W}',
  manaValue: 5,
  cardTypes: ['Creature'],
  subtypes: ['Angel'],
  oracleText: "Flying\nVigilance (Attacking doesn't cause this creature to tap.)",
  flavorText: 'Follow the light. In its absence, follow her.',
  keywords: ['Flying', 'Vigilance'],
  power: '4',
  toughness: '4',
  artist: 'Greg Staples',
  setCode: 'fdn',
  collectorNumber: '740',
  rarity: 'uncommon',
  colors: ['W'],
  colorIdentity: ['W'],
  imageUriSmall: image('small', FDN, 1787563091),
  imageUriNormal: image('normal', FDN, 1787563091),
  imageUriLarge: image('large', FDN, 1787563091),
  imageUriArtCrop: image('art_crop', FDN, 1787563091),
  legalities: Object.fromEntries(
    [
      'standard',
      'pioneer',
      'modern',
      'legacy',
      'vintage',
      'commander',
      'oathbreaker',
      'pauper',
      'historic',
      'alchemy',
      'standardbrawl',
      'brawl',
    ].map((f) => [f, 'legal']),
  ),
  prices: prices(0.22, 0.27),
};

/** Opens Serra Angel from the collection: the owned FDN printing in view, J25 beside it. */
export async function openSerraAngel(page: Page, context: BrowserContext) {
  await page.route('**/api/cards/printings/*/price-history*', (r) => r.fulfill({ json: [] }));
  // The printings strip marks the copies the account owns from this list: FDN is this
  // copy's printing, J25 one held elsewhere ("also owned").
  await page.route('**/api/collections/owned', (r) =>
    r.fulfill({
      json: [FDN, J25].map((scryfallId) => ({
        oracleId: ORACLE,
        scryfallId,
        quantity: 1,
        quantityFoil: 0,
      })),
    }),
  );
  await openFirstCard(
    page,
    context,
    'collection',
    () => [
      { ...printing(FDN, 'fdn', 'Foundations', '740', 1787563091), prices: prices(0.22, 0.27) },
      {
        ...printing(J25, 'j25', 'Foundations Jumpstart', '251', 1783908790),
        prices: prices(0.3, 0.12),
      },
    ],
    (row) => ({
      ...row,
      oracleId: ORACLE,
      scryfallId: FDN,
      priceUsdAtAdd: 0.25,
      finishData: {
        nonfoil: { condition: null, tags: [], addedAt: row['addedAt'], priceAtAdd: 0.25 },
      },
      cardDetails: { ...row.cardDetails, ...SERRA, scryfallId: FDN },
    }),
  );
}
