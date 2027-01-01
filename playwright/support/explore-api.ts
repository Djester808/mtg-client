import { type Page } from '@playwright/test';
import commanders from '../fixtures/commanders.json';

// Explore answers for one commander with real card names, as ExploreController shapes them.
const subject = commanders[0];
const CARDS = [
  'Sol Ring',
  'Arcane Signet',
  'Birds of Paradise',
  'Swords to Plowshares',
  'Okina, Temple to the Grandfathers',
];
const art = (name: string) => `https://cards.scryfall.io/normal/front/${encodeURI(name)}.jpg`;

const entry = (name: string, index: number) => ({
  name,
  kind: 'card',
  quantity: 1,
  decks: 12345,
  potential: 20000,
  inclusion: 0.9 - index / 20,
  synergy: 0.4 - index / 20,
  trend: null,
  card: {
    ...subject,
    name,
    cardId: `${subject.oracleId}-${index}`,
    oracleId: `${subject.oracleId}-${index}`,
    imageUriNormal: art(name),
    cardTypes: ['Artifact'],
    rarity: 'uncommon',
    colorIdentity: [],
  },
});

const ranked = commanders.map((card, i) => ({
  name: card.name,
  kind: 'commander',
  quantity: 1,
  synergy: null,
  decks: card.deckCount,
  potential: null,
  inclusion: null,
  trend: null,
  rank: i + 1,
  card: { ...card, cardId: card.oracleId, imageUriSmall: card.imageUri },
}));

export const PAGES = {
  home: '/community/explore',
  directory: '/community/explore?d_sort=name',
  commander: `/explore/commanders/${subject.oracleId}`,
  average: `/explore/commanders/${subject.oracleId}/average`,
  card: `/explore/cards/${subject.oracleId}`,
};

/** Answers every Explore read, and keeps what was asked. */
export async function exploreApi(page: Page): Promise<string[]> {
  const calls: string[] = [];
  await page.route('**/api/explore/**', (r) => {
    const { pathname, search } = new URL(r.request().url());
    calls.push(pathname + search);
    const fetchedAt = '2026-06-12T00:00:00Z';
    if (pathname.endsWith('/explore/commanders'))
      return r.fulfill({ json: { commanders: ranked, fetchedAt } });
    if (pathname.endsWith('/directory'))
      return r.fulfill({
        json: { commanders: ranked, fetchedAt, total: ranked.length, page: 1, pageSize: 40 },
      });
    const kind = pathname.endsWith('/average')
      ? 'average'
      : pathname.includes('/cards/')
        ? 'card'
        : 'commander';
    return r.fulfill({
      json: {
        subject,
        kind,
        variant: '',
        hasPage: true,
        fetchedAt,
        source: 'edhrec',
        sections: [{ tag: 'artifact', title: 'Artifacts', cards: CARDS.map(entry) }],
        similar: [],
        charts: [],
        commanders: kind === 'average' ? [{ name: subject.name, card: subject }] : [],
        variants: kind === 'card' ? [] : [{ key: '', label: 'All decks', decks: null }],
        rank: 1,
        salt: null,
        deckCount: 12345,
        potentialDecks: null,
      },
    });
  });
  return calls;
}
