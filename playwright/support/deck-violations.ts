import type { Page } from '@playwright/test';
import deck from '../fixtures/deck-detail.json';

export async function deckViolations(page: Page, tags: string[] = []) {
  const [sprite, land] = deck.cards;
  await page.route('**/api/decks/' + deck.id, (r) =>
    r.fulfill({
      json: {
        ...deck,
        tags,
        cards: [{ ...sprite, quantity: sprite.quantity + 1 }, ...deck.cards.slice(1)],
        format: 'commander',
        commanderOracleId: land.oracleId,
        legality: {
          isLegal: false,
          issues: [],
          cards: [
            {
              oracleId: sprite.oracleId,
              issues: ['TooManyCopies', 'Banned', 'ColorIdentity'],
              outsideColors: ['U'],
            },
          ],
        },
      },
    }),
  );
}
