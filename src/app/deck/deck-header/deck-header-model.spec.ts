import { DeckDto } from '../../services/deck-api.service';
import { deckStatus } from '../deck-status/deck-status';
import { awaitedDeck } from './deck-header-model';

const row: DeckDto = {
  id: 'd-1',
  name: 'Partners',
  coverUri: 'cover.jpg',
  format: 'commander',
  commanderOracleId: 'a',
  commanderName: 'Brinelin // Deep',
  secondaryCommanderName: 'Tormod',
  cardCount: 98,
  priceUsd: 12345,
  unpricedCount: 3,
  isPublished: false,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-02T00:00:00Z',
};

describe('A deck on its way (MtgEngine#1194)', () => {
  it('names the deck, both commanders, the count and the price the list row has', () => {
    const awaited = awaitedDeck('d-1', row);

    expect([awaited.deck.name, awaited.deck.coverUri]).toEqual(['Partners', 'cover.jpg']);
    expect(awaited.commander).toEqual({
      full: 'Brinelin // Deep + Tormod',
      front: 'Brinelin + Tormod',
    });
    expect(awaited.copies).toBe(98);
    expect(awaited.price).toEqual({ value: 12345, unpriced: 3 });
    // The count names its size, and no verdict is claimed.
    expect(awaited.deck.legality!.minCards).toBe(100);
    expect(deckStatus(awaited.deck)!.state).toBe('checking');
  });

  it('offers no front faces when they are the full names', () => {
    const awaited = awaitedDeck('d-1', { ...row, commanderName: 'Brinelin' });

    expect(awaited.commander.front).toBeNull();
  });

  it('gives a constructed deck no deck size and no price it does not have', () => {
    const awaited = awaitedDeck('d-1', { ...row, format: 'modern', priceUsd: null });

    expect(awaited.deck.legality).toBeUndefined();
    expect(awaited.price).toBeNull();
  });

  it('keeps the usual room with no row: a Commander deck with nothing chosen', () => {
    const awaited = awaitedDeck('d-2');

    expect([awaited.deck.id, awaited.deck.name, awaited.deck.format]).toEqual([
      'd-2',
      'Loading…',
      'commander',
    ]);
    expect(awaited.commander).toEqual({ full: null, front: null });
    expect(awaited.copies).toBe(0);
    expect(awaited.price).toBeNull();
  });
});
