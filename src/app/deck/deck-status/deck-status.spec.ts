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

  it('does not send an Oathbreaker reader to reload: the format is not checked yet', () => {
    const unjudged = (format: string) =>
      deckStatus(deck(format, { isComplete: false }))!.uncheckedNote;
    expect(unjudged('oathbreaker')).toBe('Not checked for this format yet.');
    expect(unjudged('modern')).toBe(
      'This deck is not fully checked. Check your connection and reload.',
    );
  });

  it('counts each broken rule of the deck and of each card', () => {
    const status = deckStatus(
      deck(
        'commander',
        {
          isLegal: false,
          cardCount: 98,
          issues: ['DeckSize'],
          cards: [{ ...entry('o1', ['TooManyCopies', 'ColorIdentity']), limit: 1 }],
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

  it('never says Legal for an illegal verdict that lists no problem', () => {
    const status = deckStatus(deck('commander', { isLegal: false }))!;
    expect(status.state).toBe('fix');
    expect(status.label).not.toBe('Legal');
  });

  it('says a format with no largest size needs at least its minimum', () => {
    const [problem] = deckStatus(
      deck('modern', {
        isLegal: false,
        cardCount: 40,
        issues: ['DeckSize'],
        minCards: 60,
        maxCards: null,
      }),
    )!.problems;
    expect(problem.note).toBe('40 cards. Modern needs at least 60.');
  });

  it('offers no Add cards for a deck that is too large', () => {
    const status = deckStatus(
      deck('commander', { isLegal: false, cardCount: 101, issues: ['DeckSize'] }),
    )!;
    expect(status.problems[0].fixes).toEqual([]);
  });

  for (const [name, format, limit] of [
    ['Seven Dwarves', 'commander', 7],
    ['Nazgûl', 'commander', 9],
    ['a Modern card', 'modern', 4],
  ] as const) {
    it(`keeps the ${limit} copies the server allows of ${name}`, () => {
      const over = { ...entry('o1', ['TooManyCopies']), copies: limit + 1, limit };
      const [problem] = deckStatus(
        deck(format, { isLegal: false, cards: [over] }, [row()]),
      )!.problems;
      expect(problem.keep).toBe(limit);
      expect(problem.note).toBe(`${limit + 1} copies. The limit is ${limit}.`);
      expect(problem.fixes).toEqual(['keep', 'maybe', 'remove']);
    });
  }

  it('offers no Keep where an older server sends no limit', () => {
    const [problem] = deckStatus(
      deck('commander', { isLegal: false, cards: [entry('o1', ['TooManyCopies'])] }, [row()]),
    )!.problems;
    expect(problem.note).toBe('3 copies. The limit is 1.');
    expect(problem.fixes).toEqual(['maybe', 'remove']);
  });

  for (const format of ['commander', 'brawl']) {
    it(`offers no row for a card held in Side alone in ${format}`, () => {
      const cards = [row({ board: 'side' })];
      const [problem] = deckStatus(
        deck(format, { isLegal: false, cards: [entry('o1', ['Banned'])] }, cards),
      )!.problems;
      expect(problem.card).toBeNull();
    });
  }

  it('keeps four copies outside singleton formats and one of a restricted card', () => {
    const cards = [row()];
    const four = deckStatus(
      deck(
        'modern',
        { isLegal: false, cards: [{ ...entry('o1', ['TooManyCopies']), limit: 4 }] },
        cards,
      ),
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
    expect(deckStatus(deck('modern', null))?.label).toBe('Not checked');
    expect(deckStatus(deck('commander', null))!.label).toBe('Not checked');
  });

  it('names a format as the menu does', () => {
    expect(formatName('commander')).toBe('Commander');
    expect(formatName(null)).toBe('No format');
  });
});

describe('keepCopies', () => {
  const boards = () => [
    row({ id: 'side', board: 'side' }),
    row({ id: 'main', quantity: 2, quantityFoil: 1 }),
    row({ id: 'maybe', board: 'maybe' }),
  ];
  const kept = (format: string, keep: number) =>
    keepCopies(deck(format, {}, boards()), 'o1', keep).map((c) => [c.card.id, c.request]);

  for (const format of ['commander', 'brawl']) {
    it(`touches Main alone in ${format}, where Side is not counted`, () => {
      expect(kept(format, 1)).toEqual([
        ['main', { quantity: 0, quantityFoil: 1, quantityEtched: 0 }],
      ]);
      expect(kept(format, 0)).toEqual([['main', null]]);
    });
  }

  for (const format of ['modern', 'oathbreaker']) {
    it(`counts Side in ${format}, the main board's copies first`, () => {
      expect(kept(format, 1)).toEqual([
        ['main', { quantity: 0, quantityFoil: 1, quantityEtched: 0 }],
        ['side', null],
      ]);
    });
  }

  it('changes nothing when the deck already keeps to the limit', () => {
    expect(keepCopies(deck('modern', {}, [row({ quantity: 4 })]), 'o1', 4)).toEqual([]);
  });
});
