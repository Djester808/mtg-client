import { TestBed } from '@angular/core/testing';
import { provideMockStore, MockStore } from '@ngrx/store/testing';
import { CollectionCardDto, ManaColor } from '../../models/card.models';
import { CardPricesDto } from '../../models/collection.models';
import { CardLegalityIssue, DeckDetailDto, DeckLegalityDto } from '../../services/deck-api.service';
import { DeckActions } from '../../store/deck/deck.actions';
import { makeCard } from '../../testing/test-factories';
import { DeckBuildService } from './deck-build.service';

describe('DeckBuildService', () => {
  const card = makeCard({ name: 'Sol Ring', legalities: { modern: 'not_legal' } });
  const row: CollectionCardDto = {
    id: 'ring',
    oracleId: card.oracleId,
    scryfallId: 'a',
    quantity: 1,
    quantityFoil: 0,
    addedAt: '',
    notes: null,
    cardDetails: card,
  };
  const deck = { id: 'd', cards: [row], format: 'modern' } as DeckDetailDto;
  const verdict: DeckLegalityDto = { cardCount: 1, isLegal: false, issues: [], cards: [] };
  let build: DeckBuildService;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [DeckBuildService, provideMockStore()] });
    build = TestBed.inject(DeckBuildService);
  });

  it('explains the reported Main size for each format', () => {
    for (const format of [
      'commander',
      'brawl',
      'standard',
      'pioneer',
      'modern',
      'legacy',
      'vintage',
      'pauper',
      'historic',
      'timeless',
    ]) {
      build.deck.set({
        ...deck,
        cards: [],
        format,
        legality: { ...verdict, issues: ['DeckSize'] },
      });
      const expected: Record<string, string> = {
        commander: 'Main must have 100 cards.',
        brawl: 'Main must have exactly 60 cards.',
      };
      expect(build.rules())
        .withContext(format)
        .toEqual([expected[format] ?? 'Main must have at least 60 cards.']);
    }
  });

  function violation(...issues: CardLegalityIssue[]) {
    return { name: card.name, oracleId: card.oracleId, copies: 2, issues, outsideColors: [] };
  }

  it('uses local format flags only without a verdict, never doubling a server line', () => {
    for (const legality of [null, undefined]) {
      build.deck.set({ ...deck, legality });
      expect(build.rules()).toEqual(['Sol Ring · Not legal']);
    }
    build.deck.set({ ...deck, legality: { ...verdict, cards: [violation('NotLegal')] } });
    expect(build.rules()).toEqual(['Sol Ring · Not legal']);
    build.deck.set({ ...deck, legality: { ...verdict, isLegal: true } });
    expect(build.rules()).toEqual([]);
  });

  it('names the Vintage restriction on Main and in Rules, leaving other boards clean', () => {
    build.deck.set({
      ...deck,
      format: 'vintage',
      legality: { ...verdict, cards: [violation('Restricted')] },
    });
    expect(build.warnings(card, card.oracleId)).toEqual(['Too many']);
    expect(build.rules()).toEqual(['Sol Ring · Too many']);
    for (const board of ['side', 'maybe'] as const) {
      build.board.set(board);
      expect(build.warnings(card, card.oracleId)).toEqual([]);
    }
  });

  it('lists commander problems and each card issue, using both commanders for search warnings', () => {
    const blue = makeCard({ colorIdentity: [ManaColor.Blue] });
    const red = makeCard({ colorIdentity: [ManaColor.Red] });
    build.deck.set({
      ...deck,
      format: 'commander',
      commanderOracleId: card.oracleId,
      secondaryCommanderOracleId: 'partner',
      cards: [row, { ...row, oracleId: 'partner', cardDetails: blue }],
      legality: {
        ...verdict,
        issues: ['NoCommander'],
        cards: [violation('ColorIdentity', 'TooManyCopies', 'Banned')],
      },
    });
    expect(build.rules()).toEqual([
      'Choose a commander.',
      'Sol Ring · Off color',
      'Sol Ring · Too many',
      'Sol Ring · Banned',
    ]);
    expect(build.warnings(red, card.oracleId)).toEqual(['Off color', 'Too many', 'Banned']);
    build.board.set('side');
    expect(build.warnings(red, card.oracleId)).toEqual(['Off color']);
    expect(build.warnings(card, 'green')).toEqual([]);
    expect(build.warnings(blue, 'blue')).toEqual([]);
    expect(build.warnings(null, 'unknown')).toEqual([]);
    build.deck.set({ ...build.deck(), format: 'modern' });
    expect(build.warnings(red, 'red')).toEqual([]);
  });

  it('counts and prices only unowned Main copies once ownership data exists', () => {
    const foil = makeCard({ prices: { usd: 1, usdFoil: 2.75 } as CardPricesDto });
    build.deck.set({
      ...deck,
      cards: [
        { ...row, quantity: 0, quantityFoil: 2, cardDetails: foil },
        { ...row, oracleId: 'unpriced', quantity: 0, quantityEtched: 3 },
        { ...row, oracleId: 'owned', quantity: 4 },
        { ...row, board: 'side' },
        { ...row, board: 'maybe' },
      ],
    });
    expect(build.missing()).toEqual({ count: 0, cost: 0 });
    build.owned.set(new Set());
    expect(build.missing()).toEqual({ count: 0, cost: 0 });
    build.owned.set(new Set(['owned']));
    expect(build.missing()).toEqual({ count: 5, cost: 5.5 });
  });

  it('steps the selected printing on this board, falling back to its first row only for minus', () => {
    const first = { ...row, board: 'side', id: 'one' };
    const second = { ...first, id: 'two', scryfallId: 'b' };
    build.deck.set({ ...deck, cards: [row, first, second] });
    build.board.set('side');
    const steps: unknown[] = [];
    TestBed.inject(MockStore).scannedActions$.subscribe((a) => {
      if (DeckActions.buildStep.type === a.type) steps.push(a);
    });
    build.fromSearch(card, 1, 'b');
    build.fromSearch(card, -1, 'c');
    build.fromSearch(card, 1, 'c');
    expect(steps).toEqual([
      DeckActions.buildStep({ deckId: 'd', row: second, delta: 1 }),
      DeckActions.buildStep({ deckId: 'd', row: first, delta: -1 }),
      DeckActions.buildStep({
        deckId: 'd',
        row: { ...first, id: 'pending-side-c', scryfallId: 'c', quantityEtched: 0 },
        delta: 1,
      }),
    ]);
  });
});
