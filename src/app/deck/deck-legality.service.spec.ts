import { DeckLegalityService } from './deck-legality.service';
import { CollectionCardDto } from '../models/card.models';
import {
  CardLegalityIssue,
  DeckDetailDto,
  DeckLegalityDto,
  DeckLegalityIssue,
} from '../services/deck-api.service';
import { makeCard } from '../testing/test-factories';
import { ManaColor } from '../models/enums';

function makeDeckCard(overrides: Partial<CollectionCardDto> = {}): CollectionCardDto {
  return {
    id: 'cc-1',
    oracleId: 'oracle-1',
    scryfallId: 'sf-1',
    quantity: 1,
    quantityFoil: 0,
    notes: null,
    board: 'main',
    addedAt: '2024-01-01',
    cardDetails: makeCard(),
    ...overrides,
  };
}

function makeDeck(
  cards: CollectionCardDto[],
  overrides: Partial<DeckDetailDto> = {},
): DeckDetailDto {
  return {
    id: 'deck-1',
    name: 'Test Deck',
    coverUri: null,
    format: 'commander',
    commanderOracleId: null,
    tags: [],
    notes: null,
    isPublished: false,
    createdAt: '2024-01-01',
    updatedAt: '2024-01-01',
    cards,
    ...overrides,
  } as DeckDetailDto;
}

/** The server's verdict (GET /api/decks/{id}); the client only renders it. */
function verdict(
  cards: Record<string, CardLegalityIssue[]> = {},
  issues: DeckLegalityIssue[] = [],
  outside: Record<string, ManaColor[]> = {},
): DeckLegalityDto {
  const entries = Object.entries(cards);
  return {
    isLegal: entries.length === 0 && issues.length === 0,
    cardCount: 100,
    issues,
    cards: entries.map(([oracleId, cardIssues]) => ({
      oracleId,
      name: oracleId,
      copies: 1,
      issues: cardIssues,
      outsideColors: outside[oracleId] ?? [],
    })),
  };
}

describe('DeckLegalityService', () => {
  let svc: DeckLegalityService;
  beforeEach(() => (svc = new DeckLegalityService()));

  it('takes the commander from a row the format counts, not a side copy listed first', () => {
    const side = makeDeckCard({ id: 'side', board: 'side' });
    const main = makeDeckCard({ id: 'main' });
    const deck = makeDeck([side, main], { format: 'commander', commanderOracleId: 'oracle-1' });
    expect(svc.commanderCard(deck)).toBe(main);
    // With nothing else to draw, the side copy is still the commander's picture.
    expect(svc.commanderCard({ ...deck, cards: [side] })).toBe(side);
  });

  // ---- the server's verdict, mapped onto rows ----------------------

  it('does not flag Relentless Rats x30 when the server finds the deck legal (#129)', () => {
    const rats = makeDeckCard({
      id: 'rats',
      oracleId: 'rats',
      quantity: 30,
      cardDetails: makeCard({ name: 'Relentless Rats' }),
    });
    const deck = makeDeck([rats], { legality: verdict() });

    expect(svc.singletonViolations(deck)).toEqual([]);
    expect(svc.cardViolationType(rats, deck)).toBeNull();
  });

  it('flags a not_legal card the server reports, which the old banned-only check missed (#129)', () => {
    const card = makeDeckCard({
      id: 'x',
      oracleId: 'x',
      cardDetails: makeCard({ legalities: { commander: 'not_legal' } }),
    });
    const deck = makeDeck([card], { legality: verdict({ x: ['NotLegal'] }) });

    expect(svc.notLegalInCommander(deck)).toEqual([card]);
    expect(svc.cardViolationType(card, deck)).toBe('not-legal');
    expect(svc.notLegalNote(card, deck)).toBe('Not legal in Commander');
  });

  it('says banned for a banned card and reads each card its own verdict', () => {
    const banned = makeDeckCard({ id: 'b', oracleId: 'b' });
    const notLegal = makeDeckCard({ id: 'n', oracleId: 'n' });
    const deck = makeDeck([banned, notLegal], {
      legality: verdict({ b: ['Banned'], n: ['NotLegal'] }),
    });

    expect(svc.notLegalInCommander(deck)).toEqual([banned, notLegal]);
    expect(svc.notLegalNote(banned, deck)).toBe('Banned in Commander');
    expect(svc.notLegalNote(notLegal, deck)).toBe('Not legal in Commander');
  });

  it('words the note without a verdict or a verdict row instead of throwing', () => {
    const card = makeDeckCard({ id: 'x', oracleId: 'x' });

    expect(svc.notLegalNote(card, makeDeck([card]))).toBe('Not legal in Commander');
    expect(
      svc.notLegalNote(card, makeDeck([card], { legality: verdict({ other: ['Banned'] }) })),
    ).toBe('Not legal in Commander');
  });

  it('flags every printing row of a card the server reports as too many copies', () => {
    const a = makeDeckCard({ id: 'a', oracleId: 'o', scryfallId: 's1' });
    const b = makeDeckCard({ id: 'b', oracleId: 'o', scryfallId: 's2' });
    const other = makeDeckCard({ id: 'c', oracleId: 'other' });
    const deck = makeDeck([a, b, other], { legality: verdict({ o: ['TooManyCopies'] }) });

    expect(svc.singletonViolations(deck)).toEqual([a, b]);
    expect(svc.cardViolationType(a, deck)).toBe('singleton');
    expect(svc.cardViolationType(other, deck)).toBeNull();
  });

  it('names the outside colours the server judged against both partners (CR 702.124c)', () => {
    // Thrasios (G/U) + Tymna (W/B): black is legal, so Rakdos Charm (B/R) is outside by red only.
    const charm = makeDeckCard({
      id: 'charm',
      oracleId: 'charm',
      cardDetails: makeCard({ colorIdentity: [ManaColor.Black, ManaColor.Red] }),
    });
    const deck = makeDeck([charm], {
      commanderOracleId: 'thrasios',
      secondaryCommanderOracleId: 'tymna',
      legality: verdict({ charm: ['ColorIdentity'] }, [], { charm: [ManaColor.Red] }),
    });

    expect(svc.outsideColors(charm, deck)).toBe('R');
  });

  it('writes several outside colours as one run of letters, in the order the server sent', () => {
    const card = makeDeckCard({ oracleId: 'gw' });
    const deck = makeDeck([card], {
      legality: verdict({ gw: ['ColorIdentity'] }, [], { gw: [ManaColor.White, ManaColor.Green] }),
    });

    expect(svc.outsideColors(card, deck)).toBe('WG');
  });

  it('names no outside colours for a card the verdict does not list', () => {
    const card = makeDeckCard({ oracleId: 'absent' });
    const deck = makeDeck([card], {
      legality: verdict({ other: ['ColorIdentity'] }, [], { other: [ManaColor.Red] }),
    });

    expect(svc.outsideColors(card, deck)).toBe('');
  });

  it('maps colour identity, both, and not-legal-first onto the row type', () => {
    const color = makeDeckCard({ id: 'c', oracleId: 'c' });
    const both = makeDeckCard({ id: 'b', oracleId: 'b' });
    const all = makeDeckCard({ id: 'a', oracleId: 'a' });
    const deck = makeDeck([color, both, all], {
      legality: verdict({
        c: ['ColorIdentity'],
        b: ['TooManyCopies', 'ColorIdentity'],
        a: ['Banned', 'TooManyCopies', 'ColorIdentity'],
      }),
    });

    expect(svc.colorIdentityViolations(deck)).toEqual([color, both, all]);
    expect(svc.cardViolationType(color, deck)).toBe('color-id');
    expect(svc.cardViolationType(both, deck)).toBe('both');
    expect(svc.gameChangerClass(both, deck)).toBe('');
    expect(svc.cardViolationType(all, deck)).toBe('banned');
  });

  it('never flags side or maybe board rows: Commander has no sideboard (CR 903.5e)', () => {
    const side = makeDeckCard({ id: 's', oracleId: 'o', board: 'side' });
    const deck = makeDeck([side], { legality: verdict({ o: ['Banned', 'TooManyCopies'] }) });

    expect(svc.notLegalInCommander(deck)).toEqual([]);
    expect(svc.singletonViolations(deck)).toEqual([]);
    expect(svc.cardViolationType(side, deck)).toBeNull();
  });

  it('shows no violations on a Commander deck the server has not judged yet', () => {
    const deck = makeDeck([makeDeckCard({ quantity: 3 })]);

    expect(svc.commanderProblem(deck)).toBeNull();
  });

  it('adds no card treatment for a rule: the triangle is the mark', () => {
    const card = makeDeckCard({ quantity: 5 });
    const deck = makeDeck([card], {
      format: 'modern',
      legality: verdict({ 'oracle-1': ['TooManyCopies'] }),
    });

    expect(svc.gameChangerClass(card, deck)).toBe('');
    expect(svc.rowWarnings(card, deck)).toEqual(['Too many']);
  });

  it('reports no commander violations outside the commander format', () => {
    const deck = makeDeck([makeDeckCard({ quantity: 3 })], {
      format: 'standard',
      legality: verdict({ 'oracle-1': ['TooManyCopies'] }, ['NoCommander']),
    });

    expect(svc.commanderProblem(deck)).toBeNull();
    expect(svc.cardViolationType(deck.cards[0], deck)).toBe('singleton');
  });

  // ---- the commander designation -----------------------------------

  it('words each commander problem the server reports', () => {
    const problem = (issue: DeckLegalityIssue) =>
      svc.commanderProblem(makeDeck([], { legality: verdict({}, ['DeckSize', issue]) }));

    expect(problem('NoCommander')).toBe('Choose a commander.');
    expect(problem('CommanderNotInDeck')).toBe('The commander is not in the main deck.');
    expect(problem('IneligibleCommander')).toBe('This card cannot be a commander.');
    expect(problem('IncompatiblePair')).toBe(
      'These two cannot be commanders together: their partner abilities do not match.',
    );
  });

  it('has no commander problem when only the deck size is wrong', () => {
    const deck = makeDeck([], { legality: verdict({}, ['DeckSize']) });

    expect(svc.commanderProblem(deck)).toBeNull();
  });

  // ---- game changers -----------------------------------------------

  it('collects game changers', () => {
    const deck = makeDeck([
      makeDeckCard({ id: 'gc', cardDetails: makeCard({ gameChanger: true }) }),
      makeDeckCard({ id: 'reg', cardDetails: makeCard({ gameChanger: false }) }),
    ]);
    expect(svc.gameChangerCards(deck).map((c) => c.id)).toEqual(['gc']);
  });

  for (const format of [
    'commander',
    'brawl',
    'standard',
    'modern',
    'legacy',
    'vintage',
    'pauper',
    'pioneer',
    'oathbreaker',
  ]) {
    it('marks the verdict on the judged boards in ' + format, () => {
      const cards = ['main', 'side', 'maybe'].map((board) =>
        makeDeckCard({ id: board, oracleId: 'x', board }),
      );
      const deck = makeDeck(cards, { format, legality: verdict({ x: ['NotLegal'] }) });
      const side = ['commander', 'brawl'].includes(format) ? null : 'not-legal';
      expect(cards.map((c) => svc.cardViolationType(c, deck))).toEqual(['not-legal', side, null]);
      for (const legalityCheck of ['pending', 'failed'] as const)
        expect(svc.cardViolationType(cards[0], { ...deck, legalityCheck })).toBeNull();
    });
  }
  it('marks every printing grouped by name for a constructed restriction', () => {
    const one = makeDeckCard({ id: 'one', oracleId: 'x', cardDetails: makeCard({ name: 'x' }) });
    const two = { ...one, id: 'two', oracleId: 'y', board: 'side' };
    const deck = makeDeck([one, two], {
      format: 'vintage',
      legality: verdict({ x: ['Restricted'] }),
    });
    expect(deck.cards.map((c) => svc.cardViolationType(c, deck))).toEqual([
      'restricted',
      'restricted',
    ]);
  });
  // ---- brackets -----------------------------------------------------

  it('rates a game-changer-heavy deck as bracket 4', () => {
    const cards = Array.from({ length: 4 }, (_, i) =>
      makeDeckCard({
        id: `gc${i}`,
        oracleId: `o${i}`,
        cardDetails: makeCard({ gameChanger: true }),
      }),
    );
    expect(svc.commanderBracket(makeDeck(cards))).toBe(4);
  });

  it('rates an extra-turn deck as bracket 2', () => {
    const deck = makeDeck([
      makeDeckCard({
        id: 'et',
        cardDetails: makeCard({ oracleText: 'Take an extra turn after this one.' }),
      }),
    ]);
    expect(svc.commanderBracket(deck)).toBe(2);
  });

  it('rates a vanilla deck as bracket 1', () => {
    expect(svc.commanderBracket(makeDeck([makeDeckCard()]))).toBe(1);
  });

  // ---- misc ---------------------------------------------------------

  it('totalOracleCount sums copies per oracle id and board', () => {
    const deck = makeDeck([
      makeDeckCard({ id: 'a', oracleId: 'o', quantity: 1, scryfallId: 's1' }),
      makeDeckCard({ id: 'b', oracleId: 'o', quantity: 2, scryfallId: 's2' }),
    ]);
    expect(svc.totalOracleCount(deck.cards[0], deck)).toBe(3);
  });

  it('formatLabel maps known formats and upcases the rest', () => {
    expect(svc.formatLabel('commander')).toBe('CMDR');
    expect(svc.formatLabel('pauper')).toBe('PAU');
    expect(svc.formatLabel('weird')).toBe('WEIRD');
    expect(svc.formatLabel(null)).toBe('FORMAT');
  });

  // MtgEngine#844: the bounds are the server's; each side of each boundary.
  for (const [min, max, total, text, wrong] of [
    [100, 100, 99, '99 of 100', true],
    [100, 100, 100, '100 of 100', false],
    [100, 100, 101, '101 of 100', true],
    [60, null, 59, '59 (at least 60)', true],
    [60, null, 60, '60 (at least 60)', false],
    [60, null, 61, '61 (at least 60)', false],
    [null, null, 61, '61', false],
  ] as const) {
    it(`deckSize: ${total} cards between ${min} and ${max}`, () => {
      const deck = makeDeck([], {
        legality: { ...verdict({}, wrong ? ['DeckSize'] : []), minCards: min, maxCards: max },
      });
      expect(svc.deckSize(deck, total)).toEqual({ text, wrong });
    });
  }

  it('never marks the size wrong just from a local total while unchecked', () => {
    const deck = makeDeck([], { legality: { ...verdict(), minCards: 60 } });
    expect(svc.deckSize(deck, 1).wrong).toBeFalse();
  });
  it('deckSize is a plain number for a deck with no verdict', () => {
    expect(svc.deckSize(makeDeck([], { legality: null }), 101)).toEqual({
      text: '101',
      wrong: false,
    });
  });

  it('caches by deck identity — same object returns the same arrays', () => {
    const deck = makeDeck([makeDeckCard()], { legality: verdict({ 'oracle-1': ['Banned'] }) });
    expect(svc.notLegalInCommander(deck)).toBe(svc.notLegalInCommander(deck));
  });
});
