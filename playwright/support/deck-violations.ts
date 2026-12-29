import type { Page } from '@playwright/test';
import deck from '../fixtures/deck-detail.json';

export async function deckViolations(
  page: Page,
  tags: string[] = [],
  { offenders = 1, name = deck.name, cardName = '' } = {},
) {
  const [sprite, land] = deck.cards;
  const bad = Array.from({ length: offenders }, (_, i) => ({
    ...sprite,
    id: sprite.id + (i || ''),
    oracleId: sprite.oracleId + (i || ''),
    quantity: sprite.quantity + 1,
    cardDetails: { ...sprite.cardDetails, name: cardName || sprite.cardDetails.name },
  }));
  await page.route('**/api/decks/' + deck.id, (r) =>
    r.fulfill({
      json: {
        ...deck,
        name,
        tags,
        cards: [...bad, ...deck.cards.slice(1)],
        format: 'commander',
        commanderOracleId: land.oracleId,
        legality: {
          isLegal: false,
          issues: [],
          // As the server sends them: the Rules drawer names each card and counts its copies.
          cards: bad.map(({ oracleId, quantity, cardDetails }) => ({
            oracleId,
            name: cardDetails.name,
            copies: quantity,
            issues: ['TooManyCopies', 'Banned', 'ColorIdentity'],
            outsideColors: ['U'],
          })),
        },
      },
    }),
  );
}
