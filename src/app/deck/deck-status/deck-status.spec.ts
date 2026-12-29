import { CollectionCardDto } from '../../models/card.models';
import { DeckDetailDto, DeckLegalityDto } from '../../services/deck-api.service';
import { makeCard } from '../../testing/test-factories';
import { deckStatus, formatName, keepCopies } from './deck-status';

const row = (over: Partial<CollectionCardDto> = {}): CollectionCardDto => ({
  id: 'r1',
  oracleId: 'o1',
  scryfallId: 's1',
  quantity: 1,
  quantityFoil: 0,
  notes: null,
  board: 'main',
  addedAt: '',
  cardDetails: makeCard(),
  ...over,
});

const deck = (
  format: string | null,
  legality: Partial<DeckLegalityDto> | null,
  cards: CollectionCardDto[] = [],
): DeckDetailDto => ({
  id: 'd',
  name: 'D',
  coverUri: null,
  format,
  commanderOracleId: null,
  tags: [],
  notes: null,
  isPublished: false,
  createdAt: '',
  updatedAt: '',
  cards,
  legality: legality && {
    isLegal: true,
    cardCount: 100,
    issues: [],
    cards: [],
    minCards: 100,
    maxCards: 100,
    ...legality,
  },
});

const entry = (oracleId: string, issues: DeckLegalityDto['cards'][number]['issues']) => ({
  oracleId,
  name: oracleId,
  copies: 3,
  issues,
  outsideColors: [] as never[],
});

describe('deckStatus', () => {
  it('says Legal only for a complete legal verdict', () => {
    const status = deckStatus(deck('commander', {}))!;
    expect(status.state).toBe('legal');
    expect(status.label).toBe('Legal');
    expect(status.checks.every((c) => c.ok)).toBeTrue();
  });

  it('never says Legal when some cards could not be read', () => {
    const status = deckStatus(deck('commander', { isComplete: false }))!;
    expect(status.label).toBe('Not checked');
  });

  it('counts each broken rule of the deck and of each card', () => {
    const status = deckStatus(
      deck(
        'commander',
        {
          isLegal: false,
          cardCount: 98,
          issues: ['DeckSize'],
          cards: [entry('o1', ['TooManyCopies', 'ColorIdentity'])],
        },
        [row()],
      ),
    )!;
    expect(status.label).toBe('3 to fix');
    expect(status.problems[0].note).toBe('98 cards. Commander needs exactly 100.');
    expect(status.problems[0].fixes).toEqual(['add']);
    expect(status.problems[1].fixes).toEqual(['keep', 'maybe', 'remove']);
    expect(status.problems[2].fixes).toEqual(['maybe', 'remove']);
    expect(status.checks.map((c) => c.ok)).toEqual([false, true, false, false, true]);
  });

  it('offers no Add cards for a deck that is too large', () => {
    const status = deckStatus(
      deck('commander', { isLegal: false, cardCount: 101, issues: ['DeckSize'] }),
    )!;
    expect(status.problems[0].fixes).toEqual([]);
  });

  it('keeps four copies outside singleton formats and one of a restricted card', () => {
    const cards = [row()];
    const four = deckStatus(
      deck('modern', { isLegal: false, cards: [entry('o1', ['TooManyCopies'])] }, cards),
    )!;
    const one = deckStatus(
      deck('vintage', { isLegal: false, cards: [entry('o1', ['Restricted'])] }, cards),
    )!;
    expect(four.problems[0].keep).toBe(4);
    expect(one.problems[0].keep).toBe(1);
    expect(one.problems[0].note).toBe('3 copies. Restricted to 1 in Vintage.');
  });

  it('sends a commander problem to the commander', () => {
    const status = deckStatus(deck('commander', { isLegal: false, issues: ['NoCommander'] }))!;
    expect(status.problems[0].fixes).toEqual(['commander']);
    expect(status.checks[1]).toEqual({ label: 'Commander', ok: false });
  });

  it('has no status without a format, and says a Commander deck is not checked yet', () => {
    expect(deckStatus(deck(null, {}))).toBeNull();
    expect(deckStatus(deck('modern', null))).toBeNull();
    expect(deckStatus(deck('commander', null))!.label).toBe('Not checked');
  });

  it('names a format as the menu does', () => {
    expect(formatName('commander')).toBe('Commander');
    expect(formatName(null)).toBe('No format');
  });
});

describe('keepCopies', () => {
  it('leaves the main board copies and removes the rest, never touching Maybe', () => {
    const cards = [
      row({ id: 'side', board: 'side' }),
      row({ id: 'main', quantity: 2, quantityFoil: 1 }),
      row({ id: 'maybe', board: 'maybe' }),
    ];
    const changes = keepCopies(deck('commander', {}, cards), 'o1', 1);
    expect(changes.map((c) => [c.card.id, c.request])).toEqual([
      ['main', { quantity: 0, quantityFoil: 1, quantityEtched: 0 }],
      ['side', null],
    ]);
  });

  it('changes nothing when the deck already keeps to the limit', () => {
    expect(keepCopies(deck('modern', {}, [row({ quantity: 4 })]), 'o1', 4)).toEqual([]);
  });
});
