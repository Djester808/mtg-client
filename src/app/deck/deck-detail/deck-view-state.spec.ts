import { TestBed } from '@angular/core/testing';
import { CollectionCardDto } from '../../models/card.models';
import { DeckDetailDto } from '../../services/deck-api.service';
import { DeckViewState } from './deck-view-state';

const card = (
  id: string,
  board: string,
  quantity: number,
  details: Record<string, unknown> = {},
): CollectionCardDto =>
  ({
    id,
    oracleId: 'oracle-' + id,
    board,
    quantity,
    quantityFoil: 0,
    cardDetails: {
      oracleId: 'oracle-' + id,
      name: id,
      cardTypes: ['Creature'],
      colorIdentity: ['U'],
      manaValue: 2,
      rarity: 'common',
      setCode: 'MM3',
      legalities: { pauper: 'legal' },
      oracleText: '',
      supertypes: [],
      subtypes: [],
      ...details,
    },
  }) as unknown as CollectionCardDto;

const deckOf = (cards: CollectionCardDto[]): DeckDetailDto =>
  ({ id: 'd', format: 'pauper', cards }) as unknown as DeckDetailDto;

describe('DeckViewState', () => {
  const sprite = card('sprite', 'main', 4);
  const bolt = card('bolt', 'main', 1, {
    cardTypes: ['Instant'],
    colorIdentity: ['R'],
    manaValue: 1,
    rarity: 'rare',
    setCode: 'm11',
    legalities: { pauper: 'not_legal' },
  });
  const serpent = card('serpent', 'side', 2);
  const deck = {
    ...deckOf([sprite, bolt, serpent]),
    legality: {
      isLegal: false,
      cardCount: 5,
      issues: [],
      cards: [
        {
          oracleId: sprite.oracleId,
          name: 'sprite',
          copies: 4,
          issues: ['NotLegal' as const],
          outsideColors: [],
        },
      ],
    },
  };
  let view: DeckViewState;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [DeckViewState] });
    view = TestBed.inject(DeckViewState);
    view.owned = new Set(['oracle-sprite', 'oracle-serpent']);
  });

  const shown = () => view.filtered(deck).map((c) => c.id);

  it('narrows the open board by ownership, and unknown ownership hides nothing', () => {
    view.filters.owned = 'missing';
    expect(shown()).toEqual(['bolt']);
    view.filters.owned = 'owned';
    expect(shown()).toEqual(['sprite']);
    view.owned = null;
    expect(shown()).toEqual(['bolt', 'sprite']);
  });

  it('shows only the cards that break a rule of the format', () => {
    view.filters.breaksRule = true;
    expect(shown()).toEqual(['sprite']);
    expect(view.filtered({ ...deck, legality: null })).toEqual([]);
    expect(view.filtered({ ...deck, legalityCheck: 'failed' })).toEqual([]);
    view.board = 'side';
    expect(shown()).toEqual([]);
  });

  it('reuses the sorted board when only the verdict changes, until either commander changes', () => {
    const original = view.filtered(deck);
    expect(view.filtered({ ...deck, legality: null })).toBe(original);
    const leader = { ...deck, commanderOracleId: sprite.oracleId };
    expect(view.filtered(leader)).toEqual([bolt]);
    expect(view.filtered({ ...leader, secondaryCommanderOracleId: bolt.oracleId })).toEqual([]);
    expect(
      view
        .filtered({
          ...leader,
          secondaryCommanderOracleId: bolt.oracleId,
          cards: [card('third', 'main', 1)],
        })
        .map((c) => c.id),
    ).toEqual(['third']);
  });

  it('keeps one array while nothing changes, so the sections memo holds', () => {
    view.filters.owned = 'owned';
    expect(view.filtered(deck)).toBe(view.filtered(deck));
  });

  it('counts copies of the open board, all and shown', () => {
    expect(view.copies(deck)).toBe(5);
    view.filters.owned = 'missing';
    expect(view.shownCopies(deck)).toBe(1);
    view.board = 'side';
    view.filters.owned = '';
    view.filters.query = 'serp';
    expect([view.shownCopies(deck), view.copies(deck)]).toEqual([2, 2]);
  });

  it('offers the values of the open board, and calls uniform only what every card has', () => {
    const main = view.choices(deck);
    expect(main.choices.types).toEqual(['Creature', 'Instant']);
    expect(main.choices.set).toEqual([
      { code: 'm11', name: 'M11' },
      { code: 'mm3', name: 'MM3' },
    ]);
    expect(main.choices.uniform).toEqual([]);
    expect([main.ownership, main.rules]).toEqual([true, true]);

    view.board = 'side';
    const side = view.choices(deck);
    expect(side.choices.uniform).toEqual(['types', 'colors', 'cmc', 'rarities', 'set']);
    expect([side.ownership, side.rules]).toEqual([false, false]);
  });

  it('does not call a lone value uniform when a card has no details', () => {
    const bare = { ...card('bare', 'side', 1), cardDetails: null };
    view.board = 'side';
    expect(view.choices(deckOf([serpent, bare])).choices.uniform).toEqual([]);
  });

  it('leaves the selected commander out of the main board', () => {
    const led = { ...deck, format: 'commander', commanderOracleId: 'oracle-sprite' };
    expect(view.boardCards(led).map((c) => c.id)).toEqual(['bolt']);
  });
});
