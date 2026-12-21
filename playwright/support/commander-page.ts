import type { Page } from '@playwright/test';

/** The commander page's data (MtgEngine#739): `/commanders/:id` and every call it makes. */
const ID = '0000bbbb-0000-4000-8000-000000000739';
export const COMMANDER_ROUTE = {
  id: 'commander-detail',
  path: `/commanders/${ID}`,
  ready: '.cd-hero',
};

// Every other host is blocked and answered with one placeholder picture (mock-api.ts).
const ART = 'https://cards.scryfall.io/art_crop/front/7/7/hero-art.jpg';

const card = (name: string, types: string[], manaCost: string, mv: number) => ({
  cardId: `c-${name}`,
  oracleId: `o-${name}`,
  name,
  manaCost,
  manaValue: mv,
  cardTypes: types,
  subtypes: [],
  supertypes: [],
  oracleText: '',
  power: null,
  toughness: null,
  startingLoyalty: null,
  keywords: [],
  imageUriSmall: null,
  imageUriNormal: null as string | null,
  imageUriLarge: null,
  imageUriNormalBack: null,
  imageUriArtCrop: null as string | null,
  colorIdentity: ['G'],
  colors: ['G'],
  flavorText: null,
  artist: null,
  setCode: 'cmm',
  collectorNumber: '1',
  rarity: 'rare',
  legalities: { commander: 'legal' },
  prices: { usd: 1, usdFoil: null, usdEtched: null, eur: null },
});

const CARDS = (
  [
    ['Sol Ring', ['Artifact'], '{1}', 1, true],
    ['Rhystic Study', ['Enchantment'], '{2}{U}', 3, true],
    ['Swords to Plowshares', ['Instant'], '{W}', 1, false],
    ['Cultivate', ['Sorcery'], '{2}{G}', 3, false],
    ['Doubling Season', ['Enchantment'], '{4}{G}', 5, false],
    ['Jace, the Mind Sculptor', ['Planeswalker'], '{2}{U}{U}', 4, false],
    ['Eternal Witness', ['Creature'], '{1}{G}{G}', 3, false],
    ['Craterhoof Behemoth', ['Creature'], '{5}{G}{G}{G}', 8, false],
    ['Counterspell', ['Instant'], '{U}{U}', 2, false],
  ] as [string, string[], string, number, boolean][]
).map(([name, types, cost, mv, isGameChanger], i) => ({
  card: card(name, types, cost, mv),
  deckCount: 1200 - i * 90,
  totalDecks: 1234,
  inclusionPercent: Math.round(((1200 - i * 90) / 1234) * 100),
  isGameChanger,
}));

const suggested = (name: string) => ({
  name,
  reason: `${name} proliferates every counter on the table at once, which this commander rewards.`,
  score: 88,
  scryfallId: null,
  card: null,
});

/** A commander with data in every section of its page. */
export const COMMANDER_PAGE = {
  profile: {
    oracleId: ID,
    name: "Atraxa, Praetors' Voice",
    imageUri: null as string | null,
    imageUriArtCrop: ART,
    colorIdentity: ['W', 'U', 'B', 'G'],
    manaCost: '{G}{W}{U}{B}',
    deckCount: 1234,
    rank: 3,
    oracleText:
      'Flying, vigilance, deathtouch, lifelink\nAt the beginning of your end step, proliferate.',
    topTags: [
      { tag: 'Proliferate', count: 312 },
      { tag: 'Superfriends', count: 188 },
      { tag: 'Counters', count: 97 },
    ],
  },
  cards: { totalDecks: 1234, cards: CARDS },
  decks: [1, 2, 3, 4].map((b) => ({
    forumPostId: `f000000${b}-0000-4000-8000-000000000739`,
    deckId: `d000000${b}-0000-4000-8000-000000000739`,
    name: `Atraxa Bracket ${b} Counters`,
    description: null,
    authorUsername: `player${b}`,
    publishedAt: `2026-0${b + 1}-1${b}T12:00:00Z`,
    cardCount: 100,
    bracket: b,
    tags: ['Counters', 'Proliferate', 'Superfriends'],
    colorIdentity: ['W', 'U', 'B', 'G'],
  })),
  suggestions: {
    latestSet: [suggested('Evolution Sage')],
    topSynergy: [suggested('Flux Channeler'), suggested('Contagion Engine')],
    gameChangers: [suggested('Doubling Season')],
  },
  history: Array.from({ length: 12 }, (_, i) => ({
    month: `2026-${String(i + 1).padStart(2, '0')}`,
    deckCount: 20 + ((i * 37) % 90),
  })),
  similar: ['Ghave', 'Vorinclex', 'Atraxa, Grand Unifier'].map((name, i) => ({
    oracleId: `0000cccc-0000-4000-8000-00000000073${i}`,
    name,
    imageUri: null as string | null,
    imageUriArtCrop: null,
    colorIdentity: ['G', 'W'],
    deckCount: 300 - i * 40,
    sharedCards: 61 - i * 7,
    rank: 10 + i,
  })),
};

/**
 * One call's answer: its JSON, an HTTP error status, or `'never'`, a call that stays pending. A
 * pending call keeps `openRoute` waiting for a quiet network: open the page first, then route
 * again and move to another commander.
 */
type Answer = object | number | 'never';

/**
 * Answers every call the commander page makes, whichever commander it shows, with `answers` in
 * place of the full data. Called again, the later answers win.
 */
export async function routeCommanderPage(
  page: Page,
  answers: Partial<Record<keyof typeof COMMANDER_PAGE, Answer>> = {},
): Promise<void> {
  for (const [call, full] of Object.entries(COMMANDER_PAGE)) {
    const answer = answers[call as keyof typeof COMMANDER_PAGE] ?? full;
    const path = call === 'profile' ? '' : `/${call}`;
    await page.route(new RegExp(`/api/commanders/[^/?]+${path}(\\?.*)?$`), (r) => {
      if (answer === 'never') return;
      return typeof answer === 'number'
        ? r.fulfill({ status: answer, json: {} })
        : r.fulfill({ json: answer });
    });
  }
}
