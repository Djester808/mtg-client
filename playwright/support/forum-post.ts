import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const FORUM_POST = 'f0000000-0000-4000-8000-000000000001';

/**
 * A published deck with a sideboard, so the board tabs show, as a forum post the viewer can
 * open. `author` is who wrote the post; the viewer is the fixture user.
 */
export function forumPost(author = 'stax-enjoyer'): string {
  const deck = JSON.parse(
    readFileSync(join(__dirname, '..', 'fixtures', 'deck-detail.json'), 'utf8'),
  ) as { cards: { board: string; [k: string]: unknown }[] };
  const main = deck.cards.slice(0, 3).map((c) => ({ ...c, board: 'main' }));
  const side = deck.cards.slice(0, 1).map((c) => ({ ...c, id: `${c['id']}-side`, board: 'side' }));
  return JSON.stringify({
    id: FORUM_POST,
    deckId: 'd0000000-0000-4000-8000-000000000101',
    authorUsername: author,
    deckName: 'Orb and Chill',
    deckCoverUri: null,
    deckFormat: 'commander',
    commanderOracleId: null,
    commanderImageUri: null,
    commanderName: null,
    description: 'Prison that actually wins.',
    colorIdentity: ['W', 'U'],
    publishedAt: '2026-06-12T18:00:00Z',
    updatedAt: '2026-06-12T18:00:00Z',
    cards: [...main, ...side],
    comments: [],
  });
}
