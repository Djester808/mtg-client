import { TestBed } from '@angular/core/testing';
import { provideStore, ScannedActionsSubject } from '@ngrx/store';
import { deckReducer } from '../../store/deck/deck.reducer';
import { CollectionCardDto, ManaColor } from '../../models/card.models';
import { CardPricesDto } from '../../models/collection.models';
import { CardLegalityIssue, DeckDetailDto, DeckLegalityDto } from '../../services/deck-api.service';
import { CardGridFilterService } from '../../services/card-grid-filter.service';
import { EMPTY_FILTER } from '../../models/card-filters';
import { DeckActions } from '../../store/deck/deck.actions';
import { makeCard } from '../../testing/test-factories';
import { CardSearchPanelComponent } from '../../components/card-search-panel/card-search-panel.component';
import { DeckBuildService } from './deck-build.service';

describe('DeckBuildService', () => {
  const card = makeCard({
    cardId: 'oracle-1',
    name: 'Sol Ring',
    legalities: { modern: 'not_legal' },
  });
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
    TestBed.configureTestingModule({
      providers: [DeckBuildService, provideStore({ deck: deckReducer })],
    });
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

  it('starts on the cards the format allows, in the commander colors when there is one', () => {
    const green = makeCard({ colorIdentity: [ManaColor.Green] });
    const commander = {
      commanderOracleId: row.oracleId,
      cards: [{ ...row, cardDetails: green }],
    };
    const cases: [Partial<DeckDetailDto>, string | null, string | null][] = [
      [{ format: 'modern' }, 'cmc>=0 f:modern', 'f:modern'],
      [{ format: 'commander', ...commander }, 'c:gc f:commander', 'f:commander'],
      [{ format: 'brawl', ...commander }, 'c:gc f:brawl', 'f:brawl'],
      [{ format: 'commander' }, 'cmc>=0 f:commander', 'f:commander'],
      [{ format: null }, null, null],
      [{ format: '' }, null, null],
      // A space or a sign would be read as a card name, and the list would come back empty.
      [{ format: 'house rules' }, null, null],
      [{ format: 'house-rules' }, null, null],
    ];
    for (const [change, start, pool] of cases) {
      build.deck.set({ ...deck, ...change });
      expect(build.startQuery()).withContext(JSON.stringify(change)).toBe(start);
      expect(build.pool()).withContext(JSON.stringify(change)).toBe(pool);
    }
  });

  it('uses the named commander after a different Main card when browsing', () => {
    const leader = makeCard({
      oracleId: 'leader',
      cardId: 'leader',
      colorIdentity: [ManaColor.Red],
    });
    build.deck.set({
      ...deck,
      format: 'commander',
      commanderOracleId: 'leader',
      cards: [row, { ...row, id: 'commander', oracleId: 'leader', cardDetails: leader }],
    });
    expect(build.startQuery()).toBe('c:rc f:commander');
  });

  it('does not report a missing Brawl commander without a verdict', () => {
    build.deck.set({ ...deck, format: 'brawl', legality: null });
    expect(build.rules()).toEqual([]);
  });

  it('marks a card the format bans or lacks before it is added', () => {
    const inFormat = (status: string, key = 'modern') =>
      makeCard({ legalities: { [key]: status } });
    build.deck.set(deck);
    expect(build.warnings(inFormat('not_legal'), 'x')).toEqual(['Not legal']);
    expect(build.warnings(inFormat('banned'), 'x')).toEqual(['Banned']);
    expect(build.warnings(inFormat('legal'), 'x')).toEqual([]);
    expect(build.warnings(inFormat('restricted'), 'x')).toEqual([]);
    expect(build.warnings(makeCard(), 'x')).toEqual([]);
    // Brawl is the Standard Brawl pool; the catalogue's "brawl" key is another game.
    build.deck.set({ ...deck, format: 'brawl' });
    expect(build.warnings(inFormat('not_legal', 'standardbrawl'), 'x')).toEqual(['Not legal']);
    expect(build.warnings(inFormat('not_legal', 'brawl'), 'x')).toEqual([]);
    build.deck.set({ ...deck, format: null });
    expect(build.warnings(inFormat('banned'), 'x')).toEqual([]);
  });

  it('marks cards of a format stored with a capital, as the search filters them', () => {
    build.deck.set({ ...deck, format: 'Modern' });
    expect(build.warnings(makeCard({ legalities: { modern: 'banned' } }), 'x')).toEqual(['Banned']);
  });

  it('gives the pool mark beside the off-color mark, and the same list each time it is asked', () => {
    build.deck.set({
      ...deck,
      format: 'commander',
      commanderOracleId: row.oracleId,
      cards: [{ ...row, cardDetails: makeCard({ colorIdentity: [ManaColor.Blue] }) }],
    });
    const red = makeCard({
      colorIdentity: [ManaColor.Red],
      legalities: { commander: 'banned' },
    });
    expect(build.warnings(red, 'x')).toEqual(['Banned', 'Off color']);
    // The row input is compared by reference on every pass.
    expect(build.warnings(red, 'x')).toBe(build.warnings(red, 'y'));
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

  it('marks cards outside the colors of a Brawl commander before adding them', () => {
    build.deck.set({
      ...deck,
      format: 'brawl',
      commanderOracleId: row.oracleId,
      cards: [{ ...row, cardDetails: makeCard({ colorIdentity: [ManaColor.Blue] }) }],
    });
    expect(build.warnings(makeCard({ colorIdentity: [ManaColor.Red] }), 'red')).toEqual([
      'Off color',
    ]);
    expect(build.warnings(makeCard({ colorIdentity: [ManaColor.Blue] }), 'blue')).toEqual([]);
  });

  it('lists a sideboard violation and the missing Brawl commander', () => {
    build.deck.set({
      ...deck,
      format: 'brawl',
      legality: { ...verdict, issues: ['SideboardSize', 'NoCommander'] },
    });
    expect(build.rules()).toEqual(['Check the sideboard size.', 'Choose a commander.']);
  });

  it('ignores commanders and partners outside Main when marking colors', () => {
    const blue = makeCard({ colorIdentity: [ManaColor.Blue] });
    for (const board of ['side', 'maybe']) {
      build.deck.set({
        ...deck,
        format: 'commander',
        commanderOracleId: row.oracleId,
        cards: [{ ...row, board }],
      });
      expect(build.identity()).toBeNull();
      build.deck.set({
        ...build.deck(),
        secondaryCommanderOracleId: 'partner',
        cards: [row, { ...row, board, oracleId: 'partner', cardDetails: blue }],
      });
      expect(build.warnings(blue, 'blue')).toEqual(['Off color']);
    }
  });

  it('counts and prices only unowned Main copies once ownership data exists', () => {
    const foil = makeCard({ prices: { usd: 1, usdFoil: 2.75 } as CardPricesDto });
    build.deck.set({
      ...deck,
      cards: [
        { ...row, quantity: 1, quantityFoil: 2, cardDetails: foil },
        { ...row, oracleId: 'unpriced', quantity: 0, quantityEtched: 3 },
        { ...row, oracleId: 'owned', quantity: 4 },
        { ...row, board: 'side' },
        { ...row, board: 'maybe' },
      ],
    });
    expect(build.missing()).toEqual({ count: 0, cost: 0, unpriced: 0 });
    build.owned.set(new Set());
    expect(build.missing()).toEqual({ count: 0, cost: 0, unpriced: 0 });
    build.owned.set(new Set(['owned']));
    expect(build.missing()).toEqual({ count: 6, cost: 6.5, unpriced: 3 });
  });

  it('only removes the selected printing from the current board', () => {
    const first = { ...row, board: 'side', id: 'one' };
    const second = { ...first, id: 'two', scryfallId: 'b' };
    build.deck.set({ ...deck, cards: [row, first, second] });
    build.board.set('side');
    const steps: unknown[] = [];
    TestBed.inject(ScannedActionsSubject).subscribe((a) => {
      if (DeckActions.buildStep.type === a.type) steps.push(a);
    });
    build.fromSearch(card, 1, 'b');
    build.fromSearch(card, -1, 'c');
    build.fromSearch(card, -1, 'b');
    build.fromSearch(card, 1, 'c');
    expect(steps).toEqual([
      DeckActions.buildStep({ deckId: 'd', row: second, delta: 1 }),
      DeckActions.buildStep({ deckId: 'd', row: second, delta: -1 }),
      DeckActions.buildStep({
        deckId: 'd',
        row: { ...first, id: 'pending-side-c', scryfallId: 'c', quantityEtched: 0 },
        delta: 1,
      }),
    ]);
  });

  it('uses an unpinned row only for removal and keeps the chosen printing for an add', () => {
    const unpinned = { ...row, id: 'unpinned', scryfallId: null };
    build.deck.set({ ...deck, cards: [unpinned] });
    const steps: unknown[] = [];
    TestBed.inject(ScannedActionsSubject).subscribe((a) => {
      if (DeckActions.buildStep.type === a.type) steps.push(a);
    });
    build.fromSearch(card, 1, 'b');
    build.fromSearch(card, -1, 'b');
    expect(steps).toEqual([
      DeckActions.buildStep({
        deckId: 'd',
        row: { ...row, id: 'pending-main-b', scryfallId: 'b', board: 'main', quantityEtched: 0 },
        delta: 1,
      }),
      DeckActions.buildStep({ deckId: 'd', row: unpinned, delta: -1 }),
    ]);
  });

  it('joins both commanders colours, taking an unknown colour list as none', () => {
    const red = makeCard({ colorIdentity: [ManaColor.Red] });
    const blank = makeCard({ colorIdentity: undefined });
    const set = (commander: typeof card, partner?: CollectionCardDto['cardDetails'] | null) =>
      build.deck.set({
        ...deck,
        format: 'commander',
        commanderOracleId: card.oracleId,
        secondaryCommanderOracleId: 'partner',
        cards: [
          { ...row, cardDetails: commander },
          ...(partner === null
            ? []
            : [{ ...row, oracleId: 'partner', cardDetails: partner ?? null }]),
        ],
      });
    set(red, null);
    expect(build.identity()).toEqual([ManaColor.Red]);
    set(red, undefined);
    expect(build.identity()).toEqual([ManaColor.Red]);
    set(blank, blank);
    expect(build.identity()).toEqual([]);
  });

  it('marks only what the card itself says on a deck the server has not judged', () => {
    build.deck.set({ ...deck, legality: undefined });
    expect(build.errors().size).toBe(0);
    // The Rules list says the same of this card without a verdict.
    expect(build.warnings(card, card.oracleId)).toEqual(['Not legal']);
  });

  it('groups the board by card type', () => {
    const land = makeCard({ name: 'Island', cardTypes: ['Land'] } as object);
    const ring = makeCard({ name: 'Sol Ring', cardTypes: ['Artifact'] } as object);
    build.deck.set({
      ...deck,
      cards: [
        { ...row, cardDetails: ring },
        { ...row, id: 'land', oracleId: 'land', cardDetails: land },
      ],
    });
    const panel = { filters: { toState: () => EMPTY_FILTER } } as CardSearchPanelComponent;
    const group = spyOn(TestBed.inject(CardGridFilterService), 'sections').and.callThrough();
    expect(build.groups(panel)).toBe(build.groups(panel));
    expect(group).toHaveBeenCalledTimes(1);
    const labels = build.groups(panel).map((group) => group.label);
    expect(labels.length).toBe(2);
    expect(labels.join()).toMatch(/Artifact/);
    expect(labels.join()).toMatch(/Land/);
  });

  it('starts a pending row only for an add when the board lacks the printing', () => {
    build.deck.set({ ...deck, cards: [] });
    const steps: { row: CollectionCardDto; delta: number }[] = [];
    TestBed.inject(ScannedActionsSubject).subscribe((a) => {
      if (DeckActions.buildStep.type === a.type) steps.push(a as never);
    });
    build.fromSearch(card, 1, 'z');
    build.fromSearch(card, -1, 'z');
    expect(steps.map((s) => [s.row.id, s.delta])).toEqual([['pending-main-z', 1]]);
  });
});
