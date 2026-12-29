import { CollectionUndoService } from '../../services/collection-undo.service';
import { ComponentFixture, fakeAsync, TestBed, tick } from '@angular/core/testing';
import {
  ApplicationRef,
  ChangeDetectorRef,
  EnvironmentProviders,
  ErrorHandler,
  NO_ERRORS_SCHEMA,
  Provider,
  Signal,
  signal,
} from '@angular/core';
import { By } from '@angular/platform-browser';
import { ActivatedRoute, provideRouter, Router } from '@angular/router';
import { provideStore, Store } from '@ngrx/store';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { HttpResponse, provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { of, Subject } from 'rxjs';
import { DeckDetailComponent, FreeColumn } from './deck-detail.component';
import { gridMenuPlacement } from '../../components/card-grid-filters/card-grid-filters.component';
import { ConfirmDialogComponent } from '../../components/confirm-dialog/confirm-dialog.component';
import { DeckActions } from '../../store/deck/deck.actions';
import { deckReducer } from '../../store/deck/deck.reducer';
import { forumReducer } from '../../store/forum/forum.reducer';
import { selectActiveDeck } from '../../store/deck/deck.selectors';
import { PrintingsService } from '../../services/printings.service';
import { CardApiService } from '../../services/card-api.service';
import { DeckDetailDto, DeckApiService } from '../../services/deck-api.service';
import { CollectionCardDto, CardType, ManaColor, PrintingDto } from '../../models/card.models';
import { makeCard } from '../../testing/test-factories';
import { mountStyled, styledFrame } from '../../testing/styled-frame';
import { checkedAt, radioGroup, radioStates, radios } from '../../testing/radio-group';
import { expectRadioCycle } from '../../testing/radio-cycle.spec';
import { PreferencesApiService } from '../../services/preferences-api.service';
import { CollectionApiService } from '../../services/collection-api.service';
import { ToastService } from '../../services/toast.service';
import { NEEDS_CONNECTION } from '../../shared/needs-connection.directive';
import { BreakpointsService } from '../../shared/breakpoints.service';

function makeDeckCard(overrides: Partial<CollectionCardDto> = {}): CollectionCardDto {
  return {
    id: 'card-1',
    oracleId: 'oracle-1',
    scryfallId: 'scry-1',
    quantity: 1,
    quantityFoil: 0,
    notes: null,
    addedAt: '',
    cardDetails: null,
    ...overrides,
  };
}

function makeDeck(cards: CollectionCardDto[] = [], format: string | null = null): DeckDetailDto {
  return {
    id: 'deck-1',
    name: 'Test Deck',
    coverUri: null,
    format,
    commanderOracleId: null,
    createdAt: '',
    updatedAt: '',
    tags: [],
    notes: null,
    isPublished: false,
    cards,
  };
}

const INITIAL_STATE = {
  deck: { decks: [], activeDeck: makeDeck(), loading: false, error: null },
  forum: {
    posts: [],
    activePost: null,
    loading: false,
    postLoading: false,
    publishLoading: false,
    error: null,
  },
};

/** The viewport questions, answered: a wide, tall, mouse screen unless the signals say not. */
function breakpoints(
  isShortLandscape: Signal<boolean>,
  isPhone: Signal<boolean> = signal(false),
): Provider {
  return {
    provide: BreakpointsService,
    useValue: {
      isPhone,
      isNavCollapsed: () => false,
      isShortViewport: () => false,
      isTouch: () => false,
      isShortLandscape,
    },
  };
}

async function configure(providers: (Provider | EnvironmentProviders)[]) {
  const printings = jasmine.createSpyObj('PrintingsService', ['cached', 'has', 'get']);
  printings.cached.and.returnValue(null);
  printings.has.and.returnValue(false);
  printings.get.and.returnValue(of([]));

  const gameApi = jasmine.createSpyObj<CardApiService>('CardApiService', [
    'searchCards',
    'getSets',
    'getCardRulings',
  ]);
  gameApi.searchCards.and.returnValue(of([]));
  gameApi.getSets.and.returnValue(of([]));
  gameApi.getCardRulings.and.returnValue(of([]));

  const deckApi = jasmine.createSpyObj('DeckApiService', [
    'getDecks',
    'getDeck',
    'createDeck',
    'updateDeck',
    'deleteDeck',
    'addCard',
    'updateCard',
    'removeCard',
    'importDeck',
    'analyzeSynergy',
  ]);

  const preferencesApi = jasmine.createSpyObj<PreferencesApiService>('PreferencesApiService', [
    'load',
    'save',
  ]);
  preferencesApi.load.and.returnValue(of({ deckLayout: 'visual' }));
  preferencesApi.save.and.stub();

  // Ownership greys out cards you do not hold; the page must not need the network for it.
  const collectionApi = jasmine.createSpyObj<CollectionApiService>('CollectionApiService', [
    'getOwnedOracleIds',
  ]);
  collectionApi.getOwnedOracleIds.and.returnValue(of([]));

  await TestBed.configureTestingModule({
    imports: [DeckDetailComponent],
    schemas: [NO_ERRORS_SCHEMA],
    providers: [
      {
        provide: CollectionUndoService,
        useValue: { offer: signal(null), notice: signal(''), error: signal('') },
      },
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: PrintingsService, useValue: printings },
      { provide: CardApiService, useValue: gameApi },
      { provide: DeckApiService, useValue: deckApi },
      { provide: PreferencesApiService, useValue: preferencesApi },
      { provide: CollectionApiService, useValue: collectionApi },
      provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'deck-1' } } } },
      ...providers,
    ],
  }).compileComponents();

  return TestBed.createComponent(DeckDetailComponent);
}

async function setup(extraProviders: Provider[] = []) {
  const fixture = await configure([
    provideMockStore({ initialState: INITIAL_STATE }),
    ...extraProviders,
  ]);
  const component = fixture.componentInstance;
  const store = TestBed.inject(MockStore);
  spyOn(store, 'dispatch');
  fixture.detectChanges();
  (store.dispatch as jasmine.Spy).calls.reset();
  return { component, fixture, store };
}

// ── filteredCards ────────────────────────────────────────────────────────────

describe('DeckDetailComponent — filteredCards', () => {
  afterEach(() => TestBed.resetTestingModule());

  const CARDS = [
    makeDeckCard({ id: 'c1', cardDetails: makeCard({ name: 'Lightning Bolt' }) }),
    makeDeckCard({ id: 'c2', cardDetails: makeCard({ name: 'Counterspell' }) }),
    makeDeckCard({ id: 'c3', cardDetails: makeCard({ name: 'Lightning Helix' }) }),
  ];

  it('returns all cards when filterQuery is empty', async () => {
    const { component } = await setup();
    component.filters.query = '';
    expect(component.filteredCards(makeDeck(CARDS))).toHaveSize(3);
  });

  it('filters by name case-insensitively', async () => {
    const { component } = await setup();
    component.filters.query = 'lightning';
    const results = component.filteredCards(makeDeck(CARDS));
    expect(results).toHaveSize(2);
    expect(results.map((c) => c.id)).toContain('c1');
    expect(results.map((c) => c.id)).toContain('c3');
  });

  it('returns empty when no cards match', async () => {
    const { component } = await setup();
    component.filters.query = 'goblin';
    expect(component.filteredCards(makeDeck(CARDS))).toHaveSize(0);
  });
});

// ── getDeckStats ─────────────────────────────────────────────────────────────

describe('DeckDetailComponent — getDeckStats', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('total counts quantity + quantityFoil across all cards', async () => {
    const { component } = await setup();
    const cards = [
      makeDeckCard({
        quantity: 2,
        quantityFoil: 1,
        cardDetails: makeCard({ cardTypes: [CardType.Creature] }),
      }),
      makeDeckCard({
        id: 'c2',
        quantity: 3,
        quantityFoil: 0,
        cardDetails: makeCard({ cardTypes: [CardType.Instant] }),
      }),
    ];
    const stats = component.getDeckStats(makeDeck(cards));
    expect(stats.total).toBe(6);
  });

  it('counts creatures correctly', async () => {
    const { component } = await setup();
    const cards = [
      makeDeckCard({ quantity: 4, cardDetails: makeCard({ cardTypes: [CardType.Creature] }) }),
      makeDeckCard({
        id: 'c2',
        quantity: 2,
        cardDetails: makeCard({ cardTypes: [CardType.Land] }),
      }),
    ];
    const stats = component.getDeckStats(makeDeck(cards));
    expect(stats.creatures).toBe(4);
    expect(stats.lands).toBe(2);
  });

  it('avgCmc excludes lands', async () => {
    const { component } = await setup();
    const cards = [
      makeDeckCard({
        quantity: 4,
        cardDetails: makeCard({ cardTypes: [CardType.Creature], manaValue: 2 }),
      }),
      makeDeckCard({
        id: 'land',
        quantity: 20,
        cardDetails: makeCard({ cardTypes: [CardType.Land], manaValue: 0 }),
      }),
    ];
    const stats = component.getDeckStats(makeDeck(cards));
    expect(stats.avgCmc).toBe(2);
  });

  it('avgCmc is 0 for a deck with only lands', async () => {
    const { component } = await setup();
    const cards = [
      makeDeckCard({
        quantity: 20,
        cardDetails: makeCard({ cardTypes: [CardType.Land], manaValue: 0 }),
      }),
    ];
    const stats = component.getDeckStats(makeDeck(cards));
    expect(stats.avgCmc).toBe(0);
  });
});

// ── getGroups CMC ────────────────────────────────────────────────────────────

describe('DeckDetailComponent — getGroups (CMC sort)', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('lands go into a separate Lands group at the end', async () => {
    const { component } = await setup();
    component.sortMode = 'cmc';
    const cards = [
      makeDeckCard({
        id: 'c1',
        quantity: 2,
        cardDetails: makeCard({ cardTypes: [CardType.Creature], manaValue: 2, name: 'A' }),
      }),
      makeDeckCard({
        id: 'land',
        quantity: 4,
        cardDetails: makeCard({ cardTypes: [CardType.Land], manaValue: 0, name: 'Forest' }),
      }),
    ];
    const groups = component.getGroups(makeDeck(cards));
    const last = groups[groups.length - 1];
    expect(last.key).toBe('lands');
    expect(last.label).toBe('Lands');
  });

  it('cards with CMC >= 7 go into 7+ bucket', async () => {
    const { component } = await setup();
    component.sortMode = 'cmc';
    const cards = [
      makeDeckCard({
        id: 'big',
        quantity: 1,
        cardDetails: makeCard({ cardTypes: [CardType.Creature], manaValue: 7, name: 'Titan' }),
      }),
    ];
    const groups = component.getGroups(makeDeck(cards));
    expect(groups.some((g) => g.key === 'cmc-7+')).toBeTrue();
  });

  it('name sort returns a single All Cards group', async () => {
    const { component } = await setup();
    component.sortMode = 'name';
    const cards = [
      makeDeckCard({
        id: 'c1',
        cardDetails: makeCard({ name: 'Zebra', cardTypes: [CardType.Creature] }),
      }),
      makeDeckCard({
        id: 'c2',
        cardDetails: makeCard({ name: 'Ant', cardTypes: [CardType.Instant] }),
      }),
    ];
    const groups = component.getGroups(makeDeck(cards));
    expect(groups).toHaveSize(1);
    expect(groups[0].key).toBe('all');
    expect(groups[0].cards[0].cardDetails!.name).toBe('Ant');
  });

  it('type sort groups creatures before instants', async () => {
    const { component } = await setup();
    component.sortMode = 'type';
    const cards = [
      makeDeckCard({
        id: 'inst',
        cardDetails: makeCard({ cardTypes: [CardType.Instant], name: 'Bolt' }),
      }),
      makeDeckCard({
        id: 'creat',
        cardDetails: makeCard({ cardTypes: [CardType.Creature], name: 'Bear' }),
      }),
    ];
    const groups = component.getGroups(makeDeck(cards));
    const keys = groups.map((g) => g.key);
    expect(keys.indexOf('type-Creature')).toBeLessThan(keys.indexOf('type-Instant'));
  });
});

// ── cardCount ────────────────────────────────────────────────────────────────

describe('DeckDetailComponent — cardCount', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('sums quantity and quantityFoil', async () => {
    const { component } = await setup();
    expect(component.cardCount(makeDeckCard({ quantity: 2, quantityFoil: 1 }))).toBe(3);
  });

  it('returns quantity when quantityFoil is 0', async () => {
    const { component } = await setup();
    expect(component.cardCount(makeDeckCard({ quantity: 4, quantityFoil: 0 }))).toBe(4);
  });

  it('returns quantityFoil when quantity is 0', async () => {
    const { component } = await setup();
    expect(component.cardCount(makeDeckCard({ quantity: 0, quantityFoil: 2 }))).toBe(2);
  });
});

// ── totalCount ───────────────────────────────────────────────────────────────

describe('DeckDetailComponent — totalCount', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('returns 0 for an empty deck', async () => {
    const { component } = await setup();
    expect(component.totalCount(makeDeck([]))).toBe(0);
  });

  it('sums quantity + quantityFoil across all cards', async () => {
    const { component } = await setup();
    const cards = [
      makeDeckCard({ id: 'c1', quantity: 3, quantityFoil: 1 }),
      makeDeckCard({ id: 'c2', quantity: 2, quantityFoil: 0 }),
    ];
    expect(component.totalCount(makeDeck(cards))).toBe(6);
  });

  it('counts to 100 for a full commander deck', async () => {
    const { component } = await setup();
    const cards = Array.from({ length: 100 }, (_, i) =>
      makeDeckCard({ id: `c${i}`, oracleId: `oracle-${i}`, quantity: 1, quantityFoil: 0 }),
    );
    expect(component.totalCount(makeDeck(cards))).toBe(100);
  });
});

// ── Quantity controls ────────────────────────────────────────────────────────

describe('DeckDetailComponent — quantity controls', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('increment dispatches updateCard with quantity+1', async () => {
    const { component, store } = await setup();
    const card = makeDeckCard({ id: 'c1', quantity: 2, quantityFoil: 0 });
    component.increment(card);
    expect(store.dispatch).toHaveBeenCalledWith(
      DeckActions.updateCard({
        deckId: 'deck-1',
        cardId: 'c1',
        request: { quantity: 3, quantityFoil: 0 },
      }),
    );
  });

  it('decrements etched-only rows without sending a negative foil count', async () => {
    const { component, store } = await setup();
    component.decrement(
      makeDeckCard({ id: 'etched', quantity: 0, quantityFoil: 0, quantityEtched: 3 }),
    );
    expect(store.dispatch).toHaveBeenCalledWith(
      DeckActions.updateCard({
        deckId: 'deck-1',
        cardId: 'etched',
        request: { quantity: 0, quantityFoil: 0, quantityEtched: 2 },
      }),
    );
  });

  it('deletes selected etched copies in the free layout', async () => {
    const { component, store } = await setup();
    const card = makeDeckCard({ id: 'etched', quantity: 0, quantityFoil: 0, quantityEtched: 3 });
    store.setState({
      ...INITIAL_STATE,
      deck: { ...INITIAL_STATE.deck, activeDeck: makeDeck([card]) },
    });
    component.viewMode = 'free';
    component.freeColumns = [
      { id: 'col', label: 'Etched', cardIds: ['etched', 'etched', 'etched'] },
    ];
    component.selectedCardSlots = new Map([['col/0', 'etched']]);
    component.onDocumentKeyDown(new KeyboardEvent('keydown', { key: 'Delete' }));
    expect(store.dispatch).toHaveBeenCalledWith(
      DeckActions.updateCard({
        deckId: 'deck-1',
        cardId: 'etched',
        request: { quantity: 0, quantityFoil: 0, quantityEtched: 2 },
      }),
    );
  });

  it('decrement dispatches removeCard when total count is 1', async () => {
    const { component, store } = await setup();
    const card = makeDeckCard({
      id: 'c1',
      quantity: 1,
      quantityFoil: 0,
      cardDetails: makeCard({ name: 'Sol Ring' }),
    });
    component.decrement(card);
    expect(store.dispatch).toHaveBeenCalledWith(
      DeckActions.removeCard({ deckId: 'deck-1', cardId: 'c1', name: 'Sol Ring' }),
    );
  });

  it('decrement decrements normal quantity when quantity > 0 and total > 1', async () => {
    const { component, store } = await setup();
    const card = makeDeckCard({ id: 'c1', quantity: 2, quantityFoil: 0 });
    component.decrement(card);
    expect(store.dispatch).toHaveBeenCalledWith(
      DeckActions.updateCard({
        deckId: 'deck-1',
        cardId: 'c1',
        request: { quantity: 1, quantityFoil: 0 },
      }),
    );
  });

  it('decrement decrements foil when quantity is 0', async () => {
    const { component, store } = await setup();
    const card = makeDeckCard({ id: 'c1', quantity: 0, quantityFoil: 2 });
    component.decrement(card);
    expect(store.dispatch).toHaveBeenCalledWith(
      DeckActions.updateCard({
        deckId: 'deck-1',
        cardId: 'c1',
        request: { quantity: 0, quantityFoil: 1 },
      }),
    );
  });

  it('selectedCard syncs from store so a second modal increment uses the updated quantity', async () => {
    const { component, store } = await setup();
    const originalCard = makeDeckCard({ id: 'c1', quantity: 2, quantityFoil: 0 });
    component.openCard(originalCard);
    expect(component.selectedCard?.quantity).toBe(2);

    // Simulate store update after first increment succeeds
    const updatedCard = { ...originalCard, quantity: 3 };
    store.setState({
      deck: { decks: [], activeDeck: makeDeck([updatedCard]), loading: false, error: null },
      forum: {
        posts: [],
        activePost: null,
        loading: false,
        postLoading: false,
        publishLoading: false,
        error: null,
      },
    });

    expect(component.selectedCard?.quantity).toBe(3);

    (store.dispatch as jasmine.Spy).calls.reset();
    component.increment(component.selectedCard!);
    expect(store.dispatch).toHaveBeenCalledWith(
      DeckActions.updateCard({
        deckId: 'deck-1',
        cardId: 'c1',
        request: { quantity: 4, quantityFoil: 0 },
      }),
    );
  });
});

// ── Tile flip ────────────────────────────────────────────────────────────────

describe('DeckDetailComponent — tile flip', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('toggleTileFlip adds slot key to flippedCardIds', async () => {
    const { component } = await setup();
    const card = makeDeckCard({ id: 'c1' });
    component.toggleTileFlip('grp/0', card, new MouseEvent('click'));
    expect(component.flippedCardIds.has('grp/0')).toBeTrue();
  });

  it('toggleTileFlip removes slot key on second toggle', async () => {
    const { component } = await setup();
    const card = makeDeckCard({ id: 'c1' });
    component.toggleTileFlip('grp/0', card, new MouseEvent('click'));
    component.toggleTileFlip('grp/0', card, new MouseEvent('click'));
    expect(component.flippedCardIds.has('grp/0')).toBeFalse();
  });

  it('tileImage returns front when slot is not flipped', async () => {
    const { component } = await setup();
    const card = makeDeckCard({
      id: 'c1',
      cardDetails: makeCard({ imageUriNormal: 'front.jpg', imageUriNormalBack: 'back.jpg' }),
    });
    expect(component.tileImage(card, 'grp/0')).toBe('front.jpg');
  });

  it('tileImage returns back when slot is flipped', async () => {
    const { component } = await setup();
    const card = makeDeckCard({
      id: 'c1',
      cardDetails: makeCard({ imageUriNormal: 'front.jpg', imageUriNormalBack: 'back.jpg' }),
    });
    component.toggleTileFlip('grp/0', card, new MouseEvent('click'));
    expect(component.tileImage(card, 'grp/0')).toBe('back.jpg');
  });

  it('flipping one slot does not flip other copies of the same card', async () => {
    const { component } = await setup();
    const card = makeDeckCard({
      id: 'c1',
      cardDetails: makeCard({ imageUriNormal: 'front.jpg', imageUriNormalBack: 'back.jpg' }),
    });
    component.toggleTileFlip('grp/0', card, new MouseEvent('click'));
    expect(component.tileImage(card, 'grp/0')).toBe('back.jpg');
    expect(component.tileImage(card, 'grp/1')).toBe('front.jpg');
  });

  it('openCard with slotKey initialises modalFlipped from tile flip state', async () => {
    const { component } = await setup();
    const card = makeDeckCard({ id: 'c1' });
    component.flippedCardIds = new Set(['col-1/2']);
    component.openCard(card, 'col-1/2');
    expect(component.modalFlipped).toBeTrue();
  });

  it('openCard with slotKey initialises modalFlipped as false when tile is not flipped', async () => {
    const { component } = await setup();
    const card = makeDeckCard({ id: 'c1' });
    component.flippedCardIds = new Set();
    component.openCard(card, 'col-1/2');
    expect(component.modalFlipped).toBeFalse();
  });

  it('openCard without slotKey always initialises modalFlipped as false', async () => {
    const { component } = await setup();
    const card = makeDeckCard({ id: 'c1' });
    component.flippedCardIds = new Set(['some/0']);
    component.openCard(card);
    expect(component.modalFlipped).toBeFalse();
  });

  // MtgEngine#1012: a row that names no printing is shown on its tile as the default one, which
  // the card names by set and number. The list is newest set first.
  const listed = [
    { scryfallId: 'newest', setCode: 'new', collectorNumber: '1' },
    { scryfallId: 'reprint', setCode: 'mm3', collectorNumber: '9' },
    { scryfallId: 'default', setCode: 'mm3', collectorNumber: '37' },
  ] as PrintingDto[];
  const unpinned = () =>
    makeDeckCard({
      id: 'c1',
      scryfallId: null,
      cardDetails: makeCard({ setCode: 'mm3', collectorNumber: '37' }),
    });

  for (const cached of [true, false]) {
    it(`opens an unpinned card on its default printing, printings ${cached ? 'cached' : 'loaded on open'}`, async () => {
      const { component } = await setup();
      const service = TestBed.inject(PrintingsService) as jasmine.SpyObj<PrintingsService>;
      service.cached.and.returnValue(cached ? listed : null);
      service.get.and.returnValue(of(listed));
      component.openCard(unpinned());
      expect(component.modalViewScryfallId).toBe('default');
    });
  }

  it('keeps the printing the reader chose when the list answers late', async () => {
    const { component } = await setup();
    const service = TestBed.inject(PrintingsService) as jasmine.SpyObj<PrintingsService>;
    const answer = new Subject<PrintingDto[]>();
    service.cached.and.returnValue(null);
    service.get.and.returnValue(answer);
    component.openCard(unpinned());
    expect(component.modalViewScryfallId).toBeNull();
    component.modalViewScryfallId = 'reprint';

    answer.next(listed);

    expect(component.modalViewScryfallId).toBe('reprint');
  });

  it('setting modalFlipped updates the corresponding tile flip state', async () => {
    const { component } = await setup();
    const card = makeDeckCard({ id: 'c1' });
    component.openCard(card, 'col-1/0');
    component.modalFlipped = true;
    expect(component.flippedCardIds.has('col-1/0')).toBeTrue();
    component.modalFlipped = false;
    expect(component.flippedCardIds.has('col-1/0')).toBeFalse();
  });

  it('setting modalFlipped does not modify flippedCardIds when no slotKey', async () => {
    const { component } = await setup();
    const card = makeDeckCard({ id: 'c1' });
    component.openCard(card); // no slotKey
    component.modalFlipped = true;
    expect(component.flippedCardIds.size).toBe(0);
  });

  it('toggleTileFlip syncs modalFlipped when that slot is open in the modal', async () => {
    const { component } = await setup();
    const card = makeDeckCard({ id: 'c1' });
    component.openCard(card, 'col-1/0');
    expect(component.modalFlipped).toBeFalse();
    component.toggleTileFlip('col-1/0', card, new MouseEvent('click'));
    expect(component.modalFlipped).toBeTrue();
    component.toggleTileFlip('col-1/0', card, new MouseEvent('click'));
    expect(component.modalFlipped).toBeFalse();
  });

  it('toggleTileFlip does not change modalFlipped when a different slot is open', async () => {
    const { component } = await setup();
    const card = makeDeckCard({ id: 'c1' });
    component.openCard(card, 'col-1/1');
    component.toggleTileFlip('col-1/0', card, new MouseEvent('click'));
    expect(component.modalFlipped).toBeFalse();
  });

  it('closeCard clears modalSlotKey', async () => {
    const { component } = await setup();
    const card = makeDeckCard({ id: 'c1' });
    component.openCard(card, 'col-1/0');
    component.closeCard();
    expect(component.modalSlotKey).toBeNull();
  });
});

// ── Free column target selection ─────────────────────────────────────────────

describe('DeckDetailComponent — free column target', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  it('adds a free column with a fresh id on plain http, where crypto.randomUUID does not exist', async () => {
    const { component } = await setup();
    component.freeColumns = [{ id: 'col-a', label: 'A', cardIds: [] }];
    const proto = Crypto.prototype as { randomUUID?: unknown };
    const original = Object.getOwnPropertyDescriptor(proto, 'randomUUID');
    delete proto.randomUUID;
    try {
      component.addFreeColumn();
    } finally {
      if (original) Object.defineProperty(proto, 'randomUUID', original);
    }
    expect(component.freeColumns.length).toBe(2);
    expect(component.freeColumns[1].label).toBe('New Column');
    expect(component.freeColumns[1].id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });

  it('selectFreeCol sets selectedFreeColId', async () => {
    const { component } = await setup();
    component.freeColumns = [
      { id: 'col-a', label: 'A', cardIds: [] },
      { id: 'col-b', label: 'B', cardIds: [] },
    ];
    component.selectFreeCol('col-b');
    expect(component.selectedFreeColId).toBe('col-b');
  });

  it('selectFreeCol toggles off when clicking the active column', async () => {
    const { component } = await setup();
    component.freeColumns = [{ id: 'col-a', label: 'A', cardIds: [] }];
    component.selectFreeCol('col-a');
    component.selectFreeCol('col-a');
    expect(component.selectedFreeColId).toBeNull();
  });

  it('selectFreeCol clicking a different column changes selection without reordering', async () => {
    const { component } = await setup();
    component.freeColumns = [
      { id: 'col-a', label: 'A', cardIds: [] },
      { id: 'col-b', label: 'B', cardIds: [] },
      { id: 'col-c', label: 'C', cardIds: [] },
    ];
    component.selectFreeCol('col-c');
    component.selectFreeCol('col-a');
    expect(component.freeColumns.map((c) => c.id)).toEqual(['col-a', 'col-b', 'col-c']);
    expect(component.selectedFreeColId).toBe('col-a');
  });

  it('getCardsForColumn shows unassigned cards in selected column, not first', async () => {
    const { component, store } = await setup();
    const card = makeDeckCard({ id: 'c1', quantity: 1 });
    const deck = makeDeck([card]);
    component.freeColumns = [
      { id: 'col-a', label: 'A', cardIds: [] },
      { id: 'col-b', label: 'B', cardIds: [] },
    ];
    component.selectedFreeColId = 'col-b';
    component.viewMode = 'free';
    store.setState({ ...INITIAL_STATE, deck: { ...INITIAL_STATE.deck, activeDeck: deck } });
    expect(component.getCardsForColumn(component.freeColumns[0], deck)).toHaveSize(0);
    expect(component.getCardsForColumn(component.freeColumns[1], deck)).toHaveSize(1);
  });

  it('getCardsForColumn falls back to first column when no column selected', async () => {
    const { component, store } = await setup();
    const card = makeDeckCard({ id: 'c1', quantity: 1 });
    const deck = makeDeck([card]);
    component.freeColumns = [
      { id: 'col-a', label: 'A', cardIds: [] },
      { id: 'col-b', label: 'B', cardIds: [] },
    ];
    component.selectedFreeColId = null;
    component.viewMode = 'free';
    store.setState({ ...INITIAL_STATE, deck: { ...INITIAL_STATE.deck, activeDeck: deck } });
    expect(component.getCardsForColumn(component.freeColumns[0], deck)).toHaveSize(1);
    expect(component.getCardsForColumn(component.freeColumns[1], deck)).toHaveSize(0);
  });

  it('clearFreeColSelection clears selectedFreeColId', async () => {
    const { component } = await setup();
    component.freeColumns = [{ id: 'col-a', label: 'A', cardIds: [] }];
    component.selectedFreeColId = 'col-a';
    component.clearFreeColSelection();
    expect(component.selectedFreeColId).toBeNull();
  });

  it('clearFreeColSelection is a no-op when nothing is selected', async () => {
    const { component } = await setup();
    component.selectedFreeColId = null;
    expect(() => component.clearFreeColSelection()).not.toThrow();
    expect(component.selectedFreeColId).toBeNull();
  });
});

// ── Rename ───────────────────────────────────────────────────────────────────

describe('DeckDetailComponent — rename', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('startRename sets renameDraft and isRenaming', async () => {
    const { component } = await setup();
    component.startRename(makeDeck());
    expect(component.isRenaming).toBeTrue();
    expect(component.renameDraft).toBe('Test Deck');
  });

  it('commitRename dispatches updateDeckMeta when name changed', async () => {
    const { component, store } = await setup();
    const deck = makeDeck();
    component.renameDraft = 'New Deck Name';
    component.commitRename(deck);
    expect(store.dispatch).toHaveBeenCalledWith(
      DeckActions.updateDeckMeta({ id: 'deck-1', name: 'New Deck Name' }),
    );
    expect(component.isRenaming).toBeFalse();
  });

  it('commitRename does not dispatch when name is unchanged', async () => {
    const { component, store } = await setup();
    const deck = makeDeck();
    component.renameDraft = 'Test Deck';
    component.commitRename(deck);
    expect(store.dispatch).not.toHaveBeenCalled();
    expect(component.isRenaming).toBeFalse();
  });

  it('cancelRename clears isRenaming', async () => {
    const { component } = await setup();
    component.isRenaming = true;
    component.cancelRename();
    expect(component.isRenaming).toBeFalse();
  });
});

// ── Offline: read-only, and a deck that did not load (MtgEngine#445, #443, #447) ──

describe('DeckDetailComponent — offline', () => {
  afterEach(() => TestBed.resetTestingModule());

  /** The page with one card on it and the status line up. */
  async function offline() {
    const ctx = await setup();
    ctx.store.setState({
      ...INITIAL_STATE,
      deck: { ...INITIAL_STATE.deck, activeDeck: makeDeck([makeDeckCard()], 'commander') },
    });
    TestBed.inject(ToastService).setStatus('You’re offline.');
    ctx.fixture.detectChanges();
    return { ...ctx, el: ctx.fixture.nativeElement as HTMLElement };
  }

  const control = (el: HTMLElement, selector: string) => el.querySelector<HTMLElement>(selector)!;

  it('turns off every server write in the header, each saying why', async () => {
    const { el } = await offline();
    const writes = [
      '.rename-btn',
      '.deck-tag-input',
      '.format-btn',
      '.export-btn',
      '.publish-btn',
      '.vbar-cover',
      '.vbar-add-btn',
      '.tool-btn--suggest',
      '.tool-btn--refine',
    ];

    for (const selector of writes) {
      const c = control(el, selector);
      expect(c).withContext(selector).not.toBeNull();
      expect(c.getAttribute('aria-disabled')).withContext(selector).toBe('true');
      expect(c.title).withContext(selector).toBe(NEEDS_CONNECTION);
    }
  });

  it('turns off the card steppers', async () => {
    const { el } = await offline();
    const steppers = Array.from(
      el.querySelectorAll<HTMLButtonElement>('[aria-label^="Add one"], [aria-label^="Remove one"]'),
    );

    expect(steppers.length).toBeGreaterThan(0);
    expect(steppers.every((b) => b.disabled)).toBeTrue();
  });

  it('keeps the views that need no server: the board tabs and Stats', async () => {
    const { el } = await offline();

    expect((control(el, '.board-tab') as HTMLButtonElement).disabled).toBeFalse();
    expect((control(el, '.tool-btn') as HTMLButtonElement).disabled).toBeFalse();
  });

  it('does not start a rename from a double-click on the name', async () => {
    const { component } = await offline();

    component.startRename(makeDeck());

    expect(component.isRenaming).toBeFalse();
  });

  it('gives the controls back when the status line comes down', async () => {
    const { el, fixture } = await offline();
    TestBed.inject(ToastService).setStatus(null);
    fixture.detectChanges();

    expect(control(el, '.rename-btn').getAttribute('aria-disabled')).toBeNull();
    expect(control(el, '.rename-btn').title).toBe('Rename deck');
  });

  it('offers a way back for a missing deck and retries other failures regardless of their text', async () => {
    const { store, fixture } = await setup();
    const el = fixture.nativeElement as HTMLElement;
    const fail = (status: number) => {
      const failure = { id: 'deck-1', status, error: 'Not found' };
      const deck = deckReducer(undefined, DeckActions.loadDeckFailure(failure));
      store.setState({ ...INITIAL_STATE, deck });
      fixture.detectChanges();
      return el.querySelector<HTMLButtonElement>('app-load-error button')!;
    };
    const back = fail(404);
    expect(el.textContent).toContain('Deck not found');
    expect(el.textContent).toContain('It may have been deleted or belong to someone else.');
    expect(el.textContent).not.toContain('Your deck is safe');
    expect(back.textContent!.trim()).toBe('Back to decks');
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    back.click();
    expect(navigate).toHaveBeenCalledOnceWith(['/deck']);
    const waiting = {
      id: 'deck-1',
      status: 429,
      error: 'Too many requests. Try again in 37 seconds.',
    };
    store.setState({
      ...INITIAL_STATE,
      deck: deckReducer(undefined, DeckActions.loadDeckFailure(waiting)),
    });
    fixture.detectChanges();
    expect(el.querySelector('app-load-error .empty-sub')!.textContent!.trim()).toBe(
      'Too many requests. Try again in 37 seconds.',
    );
    for (const status of [0, 403, 405, 500]) {
      const retry = fail(status);
      expect(el.textContent).toContain("This deck didn't load");
      // A failure with a general reason (offline, a fault) shows it (MtgEngine#1010).
      expect(el.textContent).toContain(
        status === 0 || status === 500
          ? 'Not found'
          : 'Check your connection and try again. Your deck is safe.',
      );
      expect(retry.textContent!.trim()).toBe('Try again');
      (store.dispatch as jasmine.Spy).calls.reset();
      retry.click();
      expect(store.dispatch).toHaveBeenCalledOnceWith(DeckActions.loadDeck({ id: 'deck-1' }));
    }
  });

  it('says the deck did not load, with Try again, instead of "Loading…" for ever', async () => {
    const { store, fixture } = await setup();
    store.setState({
      ...INITIAL_STATE,
      deck: { ...INITIAL_STATE.deck, activeDeck: null, failedDeck: { id: 'deck-1', status: 0 } },
    });
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    expect(el.textContent).toContain("This deck didn't load");
    expect(el.textContent).not.toContain('Loading…');

    el.querySelector<HTMLButtonElement>('app-load-error button')!.click();
    expect(store.dispatch).toHaveBeenCalledWith(DeckActions.loadDeck({ id: 'deck-1' }));
  });

  it('keeps "Loading…" for a deck that is on its way, and another deck’s failure is not this one’s', async () => {
    const { store, fixture } = await setup();
    store.setState({
      ...INITIAL_STATE,
      deck: {
        ...INITIAL_STATE.deck,
        activeDeck: null,
        loading: true,
        failedDeck: { id: 'deck-9', status: 404 },
      },
    });
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    expect(el.textContent).toContain('Loading…');
    expect(el.querySelector('app-load-error')).toBeNull();
  });
});

// ── Export ───────────────────────────────────────────────────────────────────

describe('DeckDetailComponent — export', () => {
  afterEach(() => {
    document.querySelectorAll('app-export-dialog').forEach((dialog) => dialog.remove());
    TestBed.resetTestingModule();
  });

  it('opens the export dialog for this deck with every maybeboard copy counted', async () => {
    const { fixture, store } = await setup();
    store.setState({
      ...INITIAL_STATE,
      deck: {
        decks: [],
        activeDeck: makeDeck([
          makeDeckCard({ id: 'm1', board: 'main', quantity: 4 }),
          makeDeckCard({ id: 's1', board: 'side', quantity: 2 }),
          makeDeckCard({
            id: 'y1',
            board: 'maybe',
            quantity: 1,
            quantityFoil: 2,
            quantityEtched: 1,
          }),
          makeDeckCard({ id: 'y2', board: 'maybe', quantity: 1 }),
        ]),
        loading: false,
        error: null,
      },
    });
    fixture.detectChanges();

    (
      fixture.nativeElement.querySelector('.header-actions .export-btn') as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    const dialog = document.querySelector('app-export-dialog')!;
    expect(dialog).not.toBeNull();
    expect(dialog.querySelector('.export-note')!.textContent!.replace(/\s+/g, ' ').trim()).toBe(
      'Leaves out the maybeboard (5 cards).',
    );
  });

  it("fetches each format from this deck's export", async () => {
    const { fixture } = await setup();
    const deckApi = TestBed.inject(DeckApiService) as jasmine.SpyObj<DeckApiService>;
    deckApi.exportDeck = jasmine
      .createSpy('exportDeck')
      .and.returnValue(of(new HttpResponse({ body: new Blob(['<Deck />']) })));
    const saved: string[] = [];
    spyOn(HTMLAnchorElement.prototype, 'click').and.callFake(function (this: HTMLAnchorElement) {
      saved.push(this.download);
    });
    (
      fixture.nativeElement.querySelector('.header-actions .export-btn') as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    (
      document.querySelector(
        'app-export-dialog button[aria-label="Download MTGO (.dek) file"]',
      ) as HTMLButtonElement
    ).click();
    await new Promise((done) => setTimeout(done));

    expect(deckApi.exportDeck).toHaveBeenCalledOnceWith('deck-1', 'mtgo');
    expect(saved).toEqual(['deck.dek']);
  });

  it('closes the dialog when it asks to close', async () => {
    const { fixture } = await setup();
    (
      fixture.nativeElement.querySelector('.header-actions .export-btn') as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    (document.querySelector('app-export-dialog .modal-close-btn') as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(document.querySelector('app-export-dialog')).toBeNull();
  });
});

// ── View mode ────────────────────────────────────────────────────────────────

describe('DeckDetailComponent — view mode', () => {
  for (const view of ['list', 'visual', 'free'] as const) {
    it('cycles through the display choices in ' + view + ' view', async () => {
      const { component, fixture } = await setup([breakpoints(signal(false))]);
      component.setViewMode(view, makeDeck());
      component.groupDir = 'h';
      component.stackDensity = 'half';
      fixture.detectChanges();
      // Below $bp-wide the clusters are in a menu, and nothing hidden takes focus.
      fixture.nativeElement.querySelector('.cgf-menu-btn').click();
      fixture.detectChanges();
      if (view === 'list') {
        expectRadioCycle(fixture, 'List display', 2);
        expectRadioCycle(fixture, 'Layout', 3);
      } else {
        expectRadioCycle(fixture, 'Card density', 4, 1);
        if (view === 'visual') expectRadioCycle(fixture, 'Group direction', 2);
      }
    });
  }

  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  it('viewMode defaults to visual', async () => {
    const { component } = await setup();
    expect(component.viewMode).toBe('visual');
  });

  it('scrolls in bounded edge zones and stops when neither axis moves', async () => {
    const { component } = await setup();
    const board = document.createElement('div');
    document.body.append(board);
    try {
      const frame = spyOn(window, 'requestAnimationFrame').and.returnValue(19);
      const cancel = spyOn(window, 'cancelAnimationFrame');
      const bounds = spyOn(board, 'getBoundingClientRect');
      const refresh = jasmine.createSpy();
      for (const [size, x, y, free, overflow, dx, dy] of [
        [300, 80, 220, true, 'auto', 0, 0],
        [300, 220, 80, true, 'auto', 0, 0],
        [300, 79, 221, true, 'auto', -0.1875, 0.1875],
        [300, 260, 40, true, 'auto', 7.5, -7.5],
        [300, -10, 310, true, 'auto', -15, 15],
        [300, 310, -10, true, 'auto', 15, -15],
        [100, 25, 75, true, 'auto', -7.5, 7.5],
        [100, 50, 50, true, 'auto', 0, 0],
        [300, 0, 0, false, 'auto', -15, 0],
        [300, 150, 0, true, 'hidden', 0, 0],
        [300, 150, 300, true, 'auto', 0, 15],
      ] as const) {
        bounds.and.returnValue(new DOMRect(10, 20, size, size));
        board.classList.toggle('is-free', free);
        board.style.overflowY = overflow;
        Object.defineProperties(board, {
          scrollLeft: { value: 0, writable: true, configurable: true },
          scrollTop: { value: 0, writable: true, configurable: true },
        });
        frame.calls.reset();
        refresh.calls.reset();
        component['updateEdgeScroll'](
          new MouseEvent('mousemove', { clientX: x + 10, clientY: y + 20 }),
          board,
          refresh,
        );
        expect(frame.calls.count()).toBe(dx || dy ? 1 : 0);
        if (frame.calls.any()) frame.calls.mostRecent().args[0](0);
        expect([board.scrollLeft, board.scrollTop]).toEqual([dx, dy]);
        expect(refresh.calls.count()).toBe(dx || dy ? 1 : 0);
        expect(frame.calls.count()).toBe(dx || dy ? 1 : 0);
      }
      const edge = new MouseEvent('mousemove');
      frame.calls.reset();
      component['updateEdgeScroll'](edge, board);
      frame.calls.mostRecent().args[0](0);
      expect(frame.calls.count()).toBe(2);
      Reflect.deleteProperty(board, 'scrollLeft');
      Reflect.deleteProperty(board, 'scrollTop');
      cancel.calls.reset();
      frame.calls.mostRecent().args[0](0);
      expect(cancel).toHaveBeenCalledOnceWith(19);
      expect(frame.calls.count()).toBe(2);
      expect(component['edgeScrollAnimId']).toBeNull();
    } finally {
      board.remove();
    }
  });

  it('places only an open menu after Free arrange renders', async () => {
    const { component } = await setup();
    const placeMenu = jasmine.createSpy();
    const filters = { menuOpen: false, placeMenu };
    Object.assign(component, { gridFilters: filters });
    component.setViewMode('free', makeDeck());
    TestBed.inject(ApplicationRef).tick();
    expect(placeMenu).not.toHaveBeenCalled();
    filters.menuOpen = true;
    component.setViewMode('visual');
    component.setViewMode('free', makeDeck());
    expect(placeMenu).not.toHaveBeenCalled();
    TestBed.inject(ApplicationRef).tick();
    expect(placeMenu).toHaveBeenCalledTimes(1);
  });

  it('setViewMode switches to visual', async () => {
    const { component } = await setup();
    component.setViewMode('visual');
    expect(component.viewMode).toBe('visual');
  });

  it('setViewMode switches back to list', async () => {
    const { component } = await setup();
    component.setViewMode('visual');
    component.setViewMode('list');
    expect(component.viewMode).toBe('list');
  });

  it('setViewMode("free") initializes freeColumns from deck groups', async () => {
    const { component } = await setup();
    const deck = makeDeck([
      makeDeckCard({
        id: 'c1',
        quantity: 2,
        cardDetails: makeCard({ cardTypes: [CardType.Creature], manaValue: 2, name: 'Bear' }),
      }),
      makeDeckCard({
        id: 'c2',
        quantity: 4,
        cardDetails: makeCard({ cardTypes: [CardType.Land], manaValue: 0, name: 'Forest' }),
      }),
    ]);
    component.setViewMode('free', deck);
    expect(component.freeColumns.length).toBeGreaterThan(0);
    const allCardIds = component.freeColumns.flatMap((c) => c.cardIds);
    expect(allCardIds).toContain('c1');
    expect(allCardIds).toContain('c2');
  });

  it('setViewMode("free") loads saved layout from localStorage', async () => {
    const { component } = await setup();
    const saved: FreeColumn[] = [{ id: 'col-1', label: 'Saved', cardIds: ['c1'] }];
    localStorage.setItem('deck-free-deck-1', JSON.stringify(saved));
    component.setViewMode('free', makeDeck());
    expect(component.freeColumns).toEqual(saved);
  });

  it('setViewMode("free") adds missing copies when saved layout is stale', async () => {
    const { component } = await setup();
    // Saved layout has card c1 only once, but deck now has qty=3
    const saved: FreeColumn[] = [{ id: 'col-1', label: 'A', cardIds: ['c1'] }];
    localStorage.setItem('deck-free-deck-1', JSON.stringify(saved));
    const deck = makeDeck([makeDeckCard({ id: 'c1', quantity: 3 })]);
    component.setViewMode('free', deck);
    const allIds = component.freeColumns.flatMap((c) => c.cardIds);
    expect(allIds.filter((id) => id === 'c1')).toHaveSize(3);
  });
});

// ── Side panel ────────────────────────────────────────────────────────────────

describe('DeckDetailComponent — side panel', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  it('openSidePanel opens the panel', async () => {
    const { component } = await setup();
    component.showSidePanel = false;
    component.openSidePanel('stats');
    expect(component.showSidePanel).toBeTrue();
  });

  it('closeDrawer closes the panel', async () => {
    const { component } = await setup();
    component.showSidePanel = true;
    component.closeDrawer('stats');
    expect(component.showSidePanel).toBeFalse();
  });

  it('side-panel element gains is-open class when showSidePanel is true and search is closed', async () => {
    const { component, fixture } = await setup();
    component.showSidePanel = true;
    component.showSearchPanel = false;
    fixture.detectChanges();
    const panel: HTMLElement = fixture.nativeElement.querySelector('.side-panel');
    expect(panel).toBeTruthy();
    expect(panel.classList.contains('is-open')).toBeTrue();
  });

  it('side-panel element does NOT get is-open when search panel is also open', async () => {
    const { component, fixture } = await setup();
    component.showSidePanel = true;
    component.showSearchPanel = true;
    fixture.detectChanges();
    const panel: HTMLElement = fixture.nativeElement.querySelector('.side-panel');
    expect(panel.classList.contains('is-open')).toBeFalse();
  });

  // MtgEngine#645: a closed drawer still slides out for 300 ms. It is inert from the first
  // frame, so neither Tab nor a click can land in it; an open one takes focus as usual.
  for (const [state, side, search, swap, open] of [
    ['chosen, search closed', true, false, false, true],
    ['chosen, search open', true, true, false, false],
    ['chosen, search open in Build mode', true, true, true, true],
    ['not chosen, search closed', false, false, false, false],
    ['not chosen in Build mode', false, true, true, false],
  ] as const)
    it(`side-panel ${state}: ${open ? 'open and focusable' : 'closed and inert'}`, async () => {
      const { component, fixture } = await setup();
      component.showSidePanel = side;
      component.showSearchPanel = search;
      component.swapMode = swap;
      fixture.detectChanges();
      const panel: HTMLElement = fixture.nativeElement.querySelector('.side-panel');
      expect(panel.classList.contains('is-open')).toBe(open);
      expect(panel.hasAttribute('inert')).toBe(!open);
    });

  it('stats tool-btn has is-active class when showSidePanel is true', async () => {
    const { component, fixture, store } = await setup();
    store.setState({
      deck: { decks: [], activeDeck: makeDeck([], 'commander'), loading: false, error: null },
      forum: {
        posts: [],
        activePost: null,
        loading: false,
        postLoading: false,
        publishLoading: false,
        error: null,
      },
    });
    component.showSidePanel = true;
    fixture.detectChanges();
    const btn: HTMLElement = fixture.nativeElement.querySelector('.tool-btn');
    expect(btn).toBeTruthy();
    expect(btn.classList.contains('is-active')).toBeTrue();
  });

  it('stats tool-btn does not have is-active class when showSidePanel is false', async () => {
    const { component, fixture, store } = await setup();
    store.setState({
      deck: { decks: [], activeDeck: makeDeck([], 'commander'), loading: false, error: null },
      forum: {
        posts: [],
        activePost: null,
        loading: false,
        postLoading: false,
        publishLoading: false,
        error: null,
      },
    });
    component.showSidePanel = false;
    fixture.detectChanges();
    const btn: HTMLElement = fixture.nativeElement.querySelector('.tool-btn');
    expect(btn).toBeTruthy();
    expect(btn.classList.contains('is-active')).toBeFalse();
  });

  // MtgEngine#494: the chart-type toggles were 22 px, named by a title alone, with no state.
  it('Stats chart-type toggles are named radios in groups, with the chart drawn checked', async () => {
    const { component, fixture, store } = await setup();
    const cards = [makeDeckCard({ cardDetails: makeCard({ cardTypes: [CardType.Creature] }) })];
    store.setState({
      deck: { decks: [], activeDeck: makeDeck(cards, 'commander'), loading: false, error: null },
      forum: {
        posts: [],
        activePost: null,
        loading: false,
        postLoading: false,
        publishLoading: false,
        error: null,
      },
    });
    component.showSidePanel = true;
    component.sideTab = 'stats';
    fixture.detectChanges();

    // One chart of three, so a radio group (MtgEngine#588).
    const card = radioGroup(
      fixture.nativeElement.querySelector('.side-panel'),
      'Card Types chart type',
    );
    const buttons = radios(card);
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Horizontal bars',
      'Vertical bars',
      'Pie chart',
    ]);
    expect(radioStates(card)).toEqual(checkedAt(0, 3));

    buttons[2].click();
    fixture.detectChanges();
    expect(component.getChartType('cardTypes')).toBe('pie');
    expect(radioStates(card)).toEqual(checkedAt(2, 3));

    const option = getComputedStyle(buttons[0]);
    expect(parseFloat(option.height)).toBeGreaterThanOrEqual(36);
    expect(parseFloat(option.width)).toBeGreaterThanOrEqual(36);
  });
});

// ── Free mode columns ─────────────────────────────────────────────────────────

describe('DeckDetailComponent — free mode columns', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  function initFree(component: DeckDetailComponent, cards: ReturnType<typeof makeDeckCard>[] = []) {
    const deck = makeDeck(cards);
    component.setViewMode('free', deck);
    return deck;
  }

  it('addFreeColumn appends a new empty column', async () => {
    const { component } = await setup();
    initFree(component);
    const before = component.freeColumns.length;
    component.addFreeColumn();
    expect(component.freeColumns.length).toBe(before + 1);
    expect(component.freeColumns[component.freeColumns.length - 1].label).toBe('New Column');
    expect(component.freeColumns[component.freeColumns.length - 1].cardIds).toHaveSize(0);
  });

  it('removeColumn moves its cards to the first column', async () => {
    const { component } = await setup();
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: ['c1'] },
      { id: 'col-2', label: 'B', cardIds: ['c2', 'c3'] },
    ];
    component.removeColumn('col-2');
    expect(component.freeColumns).toHaveSize(1);
    expect(component.freeColumns[0].cardIds).toContain('c2');
    expect(component.freeColumns[0].cardIds).toContain('c3');
  });

  it('removeColumn does nothing when only one column remains', async () => {
    const { component } = await setup();
    component.freeColumns = [{ id: 'col-1', label: 'A', cardIds: ['c1'] }];
    component.removeColumn('col-1');
    expect(component.freeColumns).toHaveSize(1);
  });

  it('startEditColumnLabel sets editingColumnId and draft', async () => {
    const { component } = await setup();
    const col: FreeColumn = { id: 'col-1', label: 'Spells', cardIds: [] };
    component.startEditColumnLabel(col);
    expect(component.editingColumnId).toBe('col-1');
    expect(component.columnLabelDraft).toBe('Spells');
  });

  it('commitColumnLabel updates the column label', async () => {
    const { component } = await setup();
    component.freeColumns = [{ id: 'col-1', label: 'Old', cardIds: [] }];
    component.editingColumnId = 'col-1';
    component.columnLabelDraft = 'New Label';
    component.commitColumnLabel();
    expect(component.freeColumns[0].label).toBe('New Label');
    expect(component.editingColumnId).toBeNull();
  });

  it('commitColumnLabel ignores blank draft', async () => {
    const { component } = await setup();
    component.freeColumns = [{ id: 'col-1', label: 'Keep', cardIds: [] }];
    component.editingColumnId = 'col-1';
    component.columnLabelDraft = '   ';
    component.commitColumnLabel();
    expect(component.freeColumns[0].label).toBe('Keep');
  });

  it('cancelColumnLabel clears editingColumnId without saving', async () => {
    const { component } = await setup();
    component.freeColumns = [{ id: 'col-1', label: 'Keep', cardIds: [] }];
    component.editingColumnId = 'col-1';
    component.columnLabelDraft = 'Changed';
    component.cancelColumnLabel();
    expect(component.editingColumnId).toBeNull();
    expect(component.freeColumns[0].label).toBe('Keep');
  });
});

// ── getCardsForColumn ─────────────────────────────────────────────────────────

describe('DeckDetailComponent — getCardsForColumn', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  it('returns cards in column order', async () => {
    const { component } = await setup();
    const c1 = makeDeckCard({ id: 'c1' });
    const c2 = makeDeckCard({ id: 'c2' });
    const deck = makeDeck([c1, c2]);
    component.freeColumns = [{ id: 'col-1', label: 'A', cardIds: ['c2', 'c1'] }];
    const result = component.getCardsForColumn(component.freeColumns[0], deck);
    expect(result.map((s) => s.card.id)).toEqual(['c2', 'c1']);
  });

  it('includes unassigned cards in the first column', async () => {
    const { component, store } = await setup();
    const c1 = makeDeckCard({ id: 'c1' });
    const c2 = makeDeckCard({ id: 'c2' }); // unassigned
    const deck = makeDeck([c1, c2]);
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: ['c1'] },
      { id: 'col-2', label: 'B', cardIds: [] },
    ];
    component.viewMode = 'free';
    store.setState({ ...INITIAL_STATE, deck: { ...INITIAL_STATE.deck, activeDeck: deck } });
    const result = component.getCardsForColumn(component.freeColumns[0], deck);
    expect(result.map((s) => s.card.id)).toContain('c2');
  });

  it('does not include unassigned cards in non-first columns', async () => {
    const { component, store } = await setup();
    const c2 = makeDeckCard({ id: 'c2' }); // unassigned
    const deck = makeDeck([c2]);
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: [] },
      { id: 'col-2', label: 'B', cardIds: [] },
    ];
    component.viewMode = 'free';
    store.setState({ ...INITIAL_STATE, deck: { ...INITIAL_STATE.deck, activeDeck: deck } });
    const result = component.getCardsForColumn(component.freeColumns[1], deck);
    expect(result.map((s) => s.card.id)).not.toContain('c2');
  });

  it('filters out card ids not present in deck', async () => {
    const { component } = await setup();
    const c1 = makeDeckCard({ id: 'c1' });
    const deck = makeDeck([c1]);
    component.freeColumns = [{ id: 'col-1', label: 'A', cardIds: ['c1', 'removed-card'] }];
    const result = component.getCardsForColumn(component.freeColumns[0], deck);
    expect(result).toHaveSize(1);
    expect(result[0].card.id).toBe('c1');
  });

  it('shows one tile per copy based on quantity', async () => {
    const { component } = await setup();
    const c1 = makeDeckCard({ id: 'c1', quantity: 3, quantityFoil: 0 });
    const deck = makeDeck([c1]);
    component.freeColumns = [{ id: 'col-1', label: 'A', cardIds: ['c1', 'c1', 'c1'] }];
    const result = component.getCardsForColumn(component.freeColumns[0], deck);
    expect(result).toHaveSize(3);
  });

  it('unassigned copies equal total minus assigned count', async () => {
    const { component, store } = await setup();
    const c1 = makeDeckCard({ id: 'c1', quantity: 4, quantityFoil: 0 });
    const deck = makeDeck([c1]);
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: ['c1'] }, // 1 assigned
      { id: 'col-2', label: 'B', cardIds: ['c1'] }, // 1 assigned
    ];
    // 4 total - 2 assigned = 2 unassigned shown in first col
    component.viewMode = 'free';
    store.setState({ ...INITIAL_STATE, deck: { ...INITIAL_STATE.deck, activeDeck: deck } });
    const result = component.getCardsForColumn(component.freeColumns[0], deck);
    expect(result).toHaveSize(3); // 1 assigned + 2 unassigned
  });
});

// ── Drag and drop ─────────────────────────────────────────────────────────────

describe('DeckDetailComponent — drag and drop', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  it('onDragEnd clears all drag state', async () => {
    const { component } = await setup();
    component.dragCardId = 'c1';
    component.dragSourceIndex = 2;
    component.dragSourceColId = 'col-1';
    component.dragOverColId = 'col-2';
    component.dragOverIndex = 3;
    component.onDragEnd();
    expect(component.dragCardId).toBeNull();
    expect(component.dragSourceIndex).toBeNull();
    expect(component.dragSourceColId).toBeNull();
    expect(component.dragOverColId).toBeNull();
    expect(component.dragOverIndex).toBeNull();
  });

  it('onColDrop moves a card from one column to another at given index', async () => {
    const { component } = await setup();
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: ['c1', 'c2'] },
      { id: 'col-2', label: 'B', cardIds: ['c3'] },
    ];
    component.dragCardId = 'c1';
    component.dragSourceColId = 'col-1';
    component.dragOverColId = 'col-2';
    component.dragOverIndex = 1;

    const event = { preventDefault: () => {} } as DragEvent;
    component.onColDrop('col-2', event);

    expect(component.freeColumns[0].cardIds).not.toContain('c1');
    expect(component.freeColumns[1].cardIds).toEqual(['c3', 'c1']);
  });

  it('onColDrop reorders a card within the same column', async () => {
    const { component } = await setup();
    component.freeColumns = [{ id: 'col-1', label: 'A', cardIds: ['c1', 'c2', 'c3'] }];
    component.dragCardId = 'c3';
    component.dragSourceColId = 'col-1';
    component.dragOverColId = 'col-1';
    component.dragOverIndex = 0;

    const event = { preventDefault: () => {} } as DragEvent;
    component.onColDrop('col-1', event);

    expect(component.freeColumns[0].cardIds).toEqual(['c3', 'c1', 'c2']);
  });

  it('onColDrop moves only one copy when card appears multiple times', async () => {
    const { component } = await setup();
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: ['c1', 'c1', 'c1'] },
      { id: 'col-2', label: 'B', cardIds: [] },
    ];
    component.dragCardId = 'c1';
    component.dragSourceColId = 'col-1';
    component.dragOverColId = 'col-2';
    component.dragOverIndex = 0;

    const event = { preventDefault: () => {} } as DragEvent;
    component.onColDrop('col-2', event);

    expect(component.freeColumns[0].cardIds).toHaveSize(2);
    expect(component.freeColumns[1].cardIds).toEqual(['c1']);
  });

  it('onColDrop transfers flip state from old slot to new slot', async () => {
    const { component } = await setup();
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: ['c1', 'c2'] },
      { id: 'col-2', label: 'B', cardIds: [] },
    ];
    component.flippedCardIds = new Set(['col-1/0']); // c1 was showing back face
    component.dragCardId = 'c1';
    component.dragSourceColId = 'col-1';
    component.dragSourceIndex = 0;
    component.dragOverIndex = 0;

    const event = { preventDefault: () => {} } as DragEvent;
    component.onColDrop('col-2', event);

    expect(component.flippedCardIds.has('col-1/0')).toBeFalse(); // old key removed
    expect(component.flippedCardIds.has('col-2/0')).toBeTrue(); // new key set
  });

  it('onColDrop clears stale flip state at the drop target slot', async () => {
    const { component } = await setup();
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: ['c1'] },
      { id: 'col-2', label: 'B', cardIds: ['c2'] },
    ];
    // col-2/0 has stale flip state from a previous operation
    component.flippedCardIds = new Set(['col-2/0']);
    component.dragCardId = 'c1';
    component.dragSourceColId = 'col-1';
    component.dragSourceIndex = 0;
    component.dragOverIndex = 0;

    const event = { preventDefault: () => {} } as DragEvent;
    component.onColDrop('col-2', event);

    // c1 was NOT flipped, so the drop slot should also not be flipped
    expect(component.flippedCardIds.has('col-2/0')).toBeFalse();
  });

  it('onColDrop shifts adjacent source-column flip keys down after removal', async () => {
    const { component } = await setup();
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: ['c1', 'c2', 'c3'] },
      { id: 'col-2', label: 'B', cardIds: [] },
    ];
    // c2 (idx 1) and c3 (idx 2) are flipped in col-1; drag c1 from idx 0
    component.flippedCardIds = new Set(['col-1/1', 'col-1/2']);
    component.dragCardId = 'c1';
    component.dragSourceColId = 'col-1';
    component.dragSourceIndex = 0;
    component.dragOverIndex = 0;

    component.onColDrop('col-2', { preventDefault: () => {} } as DragEvent);

    // c2 shifted from idx 1 to idx 0, c3 shifted from idx 2 to idx 1
    expect(component.flippedCardIds.has('col-1/0')).toBeTrue();
    expect(component.flippedCardIds.has('col-1/1')).toBeTrue();
    expect(component.flippedCardIds.has('col-1/2')).toBeFalse();
  });

  it('onColDrop shifts adjacent target-column flip keys up on insertion', async () => {
    const { component } = await setup();
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: ['c1'] },
      { id: 'col-2', label: 'B', cardIds: ['c2', 'c3'] },
    ];
    // c2 (col-2/0) and c3 (col-2/1) are flipped; drop c1 at idx 0 of col-2
    component.flippedCardIds = new Set(['col-2/0', 'col-2/1']);
    component.dragCardId = 'c1';
    component.dragSourceColId = 'col-1';
    component.dragSourceIndex = 0;
    component.dragOverIndex = 0;

    component.onColDrop('col-2', { preventDefault: () => {} } as DragEvent);

    // c2 shifts to idx 1, c3 shifts to idx 2; col-2/0 (c1) was not flipped
    expect(component.flippedCardIds.has('col-2/0')).toBeFalse();
    expect(component.flippedCardIds.has('col-2/1')).toBeTrue();
    expect(component.flippedCardIds.has('col-2/2')).toBeTrue();
  });

  it('onColDrop same-column reorder keeps unaffected flip keys stable', async () => {
    const { component } = await setup();
    component.freeColumns = [{ id: 'col-1', label: 'A', cardIds: ['c1', 'c2', 'c3'] }];
    // c3 at idx 2 is flipped; move c1 from idx 0 to the end (idx 3 → becomes idx 2 after removal)
    component.flippedCardIds = new Set(['col-1/2']);
    component.dragCardId = 'c1';
    component.dragSourceColId = 'col-1';
    component.dragSourceIndex = 0;
    component.dragOverIndex = 3;

    component.onColDrop('col-1', { preventDefault: () => {} } as DragEvent);

    // After removing c1, c2→0, c3→1; drop idx 3 → clamped to end → c1 at idx 2
    // c3 shifted from idx 2 to idx 1
    expect(component.flippedCardIds.has('col-1/2')).toBeFalse();
    expect(component.flippedCardIds.has('col-1/1')).toBeTrue();
  });

  it('onColDrop ignores a card that is no longer in its source', async () => {
    const { component } = await setup();
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: [] },
      { id: 'col-2', label: 'B', cardIds: [] },
    ];
    component.dragCardId = 'unassigned';
    component.dragSourceColId = 'col-1';
    component.dragOverColId = 'col-2';
    component.dragOverIndex = 0;

    const event = { preventDefault: () => {} } as DragEvent;
    component.onColDrop('col-2', event);

    expect(component.freeColumns[1].cardIds).toEqual([]);
    expect(component.freeLayoutDirty).toBeFalse();
    expect(component.freeColumns[0].cardIds).not.toContain('unassigned');
  });
});

// ── Column drag and drop ──────────────────────────────────────────────────────

describe('DeckDetailComponent — column drag and drop', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  it('onColDragEnd clears dragColId and dragOverColInsertIdx', async () => {
    const { component } = await setup();
    component.dragColId = 'col-1';
    component.dragOverColInsertIdx = 2;
    component.onColDragEnd();
    expect(component.dragColId).toBeNull();
    expect(component.dragOverColInsertIdx).toBeNull();
  });

  it('onGroupsListDrop moves column forward (earlier → later position)', async () => {
    const { component } = await setup();
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: [] },
      { id: 'col-2', label: 'B', cardIds: [] },
      { id: 'col-3', label: 'C', cardIds: [] },
    ];
    component.dragColId = 'col-1';
    component.dragOverColInsertIdx = 3; // insert at end
    const event = { preventDefault: () => {} } as DragEvent;
    component.onGroupsListDrop(event);
    expect(component.freeColumns.map((c) => c.id)).toEqual(['col-2', 'col-3', 'col-1']);
  });

  it('onGroupsListDrop moves column backward (later → earlier position)', async () => {
    const { component } = await setup();
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: [] },
      { id: 'col-2', label: 'B', cardIds: [] },
      { id: 'col-3', label: 'C', cardIds: [] },
    ];
    component.dragColId = 'col-3';
    component.dragOverColInsertIdx = 0; // insert at start
    const event = { preventDefault: () => {} } as DragEvent;
    component.onGroupsListDrop(event);
    expect(component.freeColumns.map((c) => c.id)).toEqual(['col-3', 'col-1', 'col-2']);
  });

  it('onGroupsListDrop clears drag state after drop', async () => {
    const { component } = await setup();
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: [] },
      { id: 'col-2', label: 'B', cardIds: [] },
    ];
    component.dragColId = 'col-1';
    component.dragOverColInsertIdx = 2;
    const event = { preventDefault: () => {} } as DragEvent;
    component.onGroupsListDrop(event);
    expect(component.dragColId).toBeNull();
    expect(component.dragOverColInsertIdx).toBeNull();
  });

  it('onGroupsListDrop is a no-op when dragColId is null', async () => {
    const { component } = await setup();
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: [] },
      { id: 'col-2', label: 'B', cardIds: [] },
    ];
    component.dragColId = null;
    const event = { preventDefault: () => {} } as DragEvent;
    component.onGroupsListDrop(event);
    expect(component.freeColumns.map((c) => c.id)).toEqual(['col-1', 'col-2']);
  });

  it('onColDrop is guarded when a column drag is in progress', async () => {
    const { component } = await setup();
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: ['c1'] },
      { id: 'col-2', label: 'B', cardIds: [] },
    ];
    component.dragColId = 'col-1'; // column drag active
    component.dragCardId = 'c1';
    component.dragOverIndex = 0;
    const event = { preventDefault: () => {} } as DragEvent;
    component.onColDrop('col-2', event);
    // card should NOT have moved because column drag is in progress
    expect(component.freeColumns[0].cardIds).toContain('c1');
    expect(component.freeColumns[1].cardIds).not.toContain('c1');
  });
});

// ── Rubber-band selection persistence ────────────────────────────────────────

describe('DeckDetailComponent — rubber-band selection persistence', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  it('clearFreeColSelection is absorbed when dragSelectJustEnded is true', async () => {
    const { component } = await setup();
    component.selectedCardSlots = new Map([
      ['col-a/0', 'c1'],
      ['col-a/1', 'c2'],
    ]);
    (component as any).dragSelectJustEnded = true;
    component.clearFreeColSelection();
    expect(component.selectedCardSlots.size).toBe(2);
  });

  it('clearFreeColSelection resets the dragSelectJustEnded flag when absorbing', async () => {
    const { component } = await setup();
    (component as any).dragSelectJustEnded = true;
    component.clearFreeColSelection();
    expect((component as any).dragSelectJustEnded).toBeFalse();
  });

  it('clearFreeColSelection clears selection on the next call after absorption', async () => {
    const { component } = await setup();
    component.selectedCardSlots = new Map([['col-a/0', 'c1']]);
    (component as any).dragSelectJustEnded = true;
    component.clearFreeColSelection(); // absorbed
    component.clearFreeColSelection(); // should clear
    expect(component.selectedCardSlots.size).toBe(0);
  });

  it('clearFreeColSelection also preserves dragSelectedColIds when absorbed', async () => {
    const { component } = await setup();
    component.dragSelectedColIds = new Set(['col-a', 'col-b']);
    (component as any).dragSelectJustEnded = true;
    component.clearFreeColSelection();
    expect(component.dragSelectedColIds.size).toBe(2);
  });

  it('onDocumentMouseUp sets dragSelectJustEnded when drag was active', async () => {
    const { component } = await setup();
    (component as any).dragSelectListEl = document.createElement('div');
    component.isDragSelecting = true;
    component.selectedCardSlots = new Map([['col-1/0', 'c1']]);
    component.onDocumentMouseUp();
    expect((component as any).dragSelectJustEnded).toBeTrue();
  });

  it('onDocumentMouseUp does not set dragSelectJustEnded when no drag occurred', async () => {
    const { component } = await setup();
    (component as any).dragSelectListEl = document.createElement('div');
    component.isDragSelecting = false;
    component.onDocumentMouseUp();
    expect((component as any).dragSelectJustEnded).toBeFalse();
  });

  it('onDocumentMouseUp clears dragSelectListEl and isDragSelecting', async () => {
    const { component } = await setup();
    (component as any).dragSelectListEl = document.createElement('div');
    component.isDragSelecting = true;
    component.onDocumentMouseUp();
    expect((component as any).dragSelectListEl).toBeNull();
    expect(component.isDragSelecting).toBeFalse();
  });

  it('onDocumentMouseUp is a no-op when dragSelectListEl is null', async () => {
    const { component } = await setup();
    (component as any).dragSelectListEl = null;
    component.isDragSelecting = true;
    component.onDocumentMouseUp();
    expect((component as any).dragSelectJustEnded).toBeFalse();
  });
});

// ── Multi-card drag and drop ──────────────────────────────────────────────────

describe('DeckDetailComponent — multi-card drag and drop', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  function makeDragEvent(): DragEvent {
    return {
      preventDefault: () => {},
      dataTransfer: { effectAllowed: '', setData: jasmine.createSpy('setData') },
    } as unknown as DragEvent;
  }

  it('onDragEnd clears isDraggingMultiCards, multiDragCards, and selectedCardSlots', async () => {
    const { component } = await setup();
    component.isDraggingMultiCards = true;
    (component as any).multiDragCards = [{ colId: 'col-1', cardId: 'c1', index: 0 }];
    component.selectedCardSlots = new Map([['col-1/0', 'c1']]);
    component.onDragEnd();
    expect(component.isDraggingMultiCards).toBeFalse();
    expect((component as any).multiDragCards).toHaveSize(0);
    expect(component.selectedCardSlots.size).toBe(0);
  });

  it('onColDrop moves multiple cards from different source columns to target', async () => {
    const { component } = await setup();
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: ['c1', 'c3'] },
      { id: 'col-2', label: 'B', cardIds: ['c2'] },
      { id: 'col-3', label: 'C', cardIds: [] },
    ];
    component.isDraggingMultiCards = true;
    (component as any).multiDragCards = [
      { colId: 'col-1', cardId: 'c1', index: 0 },
      { colId: 'col-2', cardId: 'c2', index: 0 },
    ];
    component.dragCardId = 'c1';
    component.dragOverIndex = 0;
    component.onColDrop('col-3', makeDragEvent());
    expect(component.freeColumns[0].cardIds).toEqual(['c3']);
    expect(component.freeColumns[1].cardIds).toEqual([]);
    expect(component.freeColumns[2].cardIds).toContain('c1');
    expect(component.freeColumns[2].cardIds).toContain('c2');
  });

  it('onColDrop moves multiple cards from the same source column', async () => {
    const { component } = await setup();
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: ['c1', 'c2', 'c3'] },
      { id: 'col-2', label: 'B', cardIds: [] },
    ];
    component.isDraggingMultiCards = true;
    (component as any).multiDragCards = [
      { colId: 'col-1', cardId: 'c1', index: 0 },
      { colId: 'col-1', cardId: 'c3', index: 2 },
    ];
    component.dragCardId = 'c1';
    component.dragOverIndex = 0;
    component.onColDrop('col-2', makeDragEvent());
    expect(component.freeColumns[0].cardIds).toEqual(['c2']);
    expect(component.freeColumns[1].cardIds).toEqual(['c1', 'c3']);
  });

  it('onColDrop adjusts drop index when source cards preceded the drop point in target column', async () => {
    const { component } = await setup();
    component.freeColumns = [{ id: 'col-1', label: 'A', cardIds: ['c1', 'c2', 'c3', 'c4', 'c5'] }];
    component.isDraggingMultiCards = true;
    // Select first two cards, drop after position 4 (after c4 in the original)
    (component as any).multiDragCards = [
      { colId: 'col-1', cardId: 'c1', index: 0 },
      { colId: 'col-1', cardId: 'c2', index: 1 },
    ];
    component.dragCardId = 'c1';
    component.dragOverIndex = 4;
    component.onColDrop('col-1', makeDragEvent());
    // c1 and c2 removed from top, then inserted after c4: [c3, c4, c1, c2, c5]
    expect(component.freeColumns[0].cardIds).toEqual(['c3', 'c4', 'c1', 'c2', 'c5']);
  });

  it('onColDrop handles duplicate card ids correctly, moving only the selected count', async () => {
    const { component } = await setup();
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: ['c1', 'c1', 'c1'] },
      { id: 'col-2', label: 'B', cardIds: [] },
    ];
    component.isDraggingMultiCards = true;
    // Select 2 of the 3 copies (both are explicit: index 0 and 1 < col length 3)
    (component as any).multiDragCards = [
      { colId: 'col-1', cardId: 'c1', index: 0 },
      { colId: 'col-1', cardId: 'c1', index: 1 },
    ];
    component.dragCardId = 'c1';
    component.dragOverIndex = 0;
    component.onColDrop('col-2', makeDragEvent());
    expect(component.freeColumns[0].cardIds).toEqual(['c1']); // 1 copy stays
    expect(component.freeColumns[1].cardIds).toEqual(['c1', 'c1']); // 2 copies moved
  });

  it('executeMultiCardDrop preserves flip state of a flipped card during multi-drag', async () => {
    const { component } = await setup();
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: ['c1', 'c2'] },
      { id: 'col-2', label: 'B', cardIds: [] },
    ];
    // c1 and c2 selected; c2 is flipped
    component.selectedCardSlots = new Map([
      ['col-1/0', 'c1'],
      ['col-1/1', 'c2'],
    ]);
    component.flippedCardIds = new Set(['col-1/1']);
    component.isDraggingMultiCards = true;
    (component as any).multiDragCards = [
      { colId: 'col-1', cardId: 'c1', index: 0 },
      { colId: 'col-1', cardId: 'c2', index: 1 },
    ];
    component.dragCardId = 'c1';
    component.dragOverIndex = 0;
    component.onColDrop('col-2', makeDragEvent());

    // c1 at col-2/0 (not flipped), c2 at col-2/1 (was flipped → stays flipped)
    expect(component.flippedCardIds.has('col-2/0')).toBeFalse();
    expect(component.flippedCardIds.has('col-2/1')).toBeTrue();
    // Old source keys are gone
    expect(component.flippedCardIds.has('col-1/0')).toBeFalse();
    expect(component.flippedCardIds.has('col-1/1')).toBeFalse();
  });

  it('executeMultiCardDrop shifts non-dragged flip keys in source column', async () => {
    const { component } = await setup();
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: ['c1', 'c2', 'c3'] },
      { id: 'col-2', label: 'B', cardIds: [] },
    ];
    // Drag c1 (idx 0) and c2 (idx 1); c3 (idx 2) stays and is flipped
    component.selectedCardSlots = new Map([
      ['col-1/0', 'c1'],
      ['col-1/1', 'c2'],
    ]);
    component.flippedCardIds = new Set(['col-1/2']);
    component.isDraggingMultiCards = true;
    (component as any).multiDragCards = [
      { colId: 'col-1', cardId: 'c1', index: 0 },
      { colId: 'col-1', cardId: 'c2', index: 1 },
    ];
    component.dragCardId = 'c1';
    component.dragOverIndex = 0;
    component.onColDrop('col-2', makeDragEvent());

    // c3 shifted from col-1/2 → col-1/0
    expect(component.flippedCardIds.has('col-1/2')).toBeFalse();
    expect(component.flippedCardIds.has('col-1/0')).toBeTrue();
  });

  it('executeMultiCardDrop shifts non-dragged flip keys in target column', async () => {
    const { component } = await setup();
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: ['c1', 'c2'] },
      { id: 'col-2', label: 'B', cardIds: ['c3', 'c4'] },
    ];
    // Drag c1 and c2 from col-1 to col-2/0; c3 at col-2/0 is flipped
    component.selectedCardSlots = new Map([
      ['col-1/0', 'c1'],
      ['col-1/1', 'c2'],
    ]);
    component.flippedCardIds = new Set(['col-2/0']);
    component.isDraggingMultiCards = true;
    (component as any).multiDragCards = [
      { colId: 'col-1', cardId: 'c1', index: 0 },
      { colId: 'col-1', cardId: 'c2', index: 1 },
    ];
    component.dragCardId = 'c1';
    component.dragOverIndex = 0;
    component.onColDrop('col-2', makeDragEvent());

    // c3 shifted from col-2/0 → col-2/2 (2 cards inserted before it)
    expect(component.flippedCardIds.has('col-2/0')).toBeFalse();
    expect(component.flippedCardIds.has('col-2/2')).toBeTrue();
  });

  it('a multi-drop with only stale slots leaves both columns clean', async () => {
    const { component } = await setup();
    // Both selected copies have disappeared since the drag began.
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: ['c1'] },
      { id: 'col-2', label: 'B', cardIds: [] },
    ];
    component.isDraggingMultiCards = true;
    // index 1 and 2 are >= col-1.cardIds.length (1), so both are unassigned
    (component as any).multiDragCards = [
      { colId: 'col-1', cardId: 'c1', index: 1 },
      { colId: 'col-1', cardId: 'c2', index: 2 },
    ];
    component.selectedCardSlots = new Map([
      ['col-1/1', 'c1'],
      ['col-1/2', 'c2'],
    ]);
    component.dragCardId = 'c1';
    component.dragOverIndex = 0;
    component.onColDrop('col-2', makeDragEvent());

    // Explicit c1 in col-1 must NOT be removed (user dragged unassigned copies)
    expect(component.freeColumns[0].cardIds).toEqual(['c1']);
    expect(component.freeColumns[1].cardIds).toEqual([]);
    expect(component.freeLayoutDirty).toBeFalse();
  });

  it('a multi-drop moves only the surviving copy of a duplicate', async () => {
    const { component } = await setup();
    // col-1 has ['c1']; user selects explicit c1 (idx 0) AND an unassigned c1 (idx 1)
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: ['c1'] },
      { id: 'col-2', label: 'B', cardIds: [] },
    ];
    component.isDraggingMultiCards = true;
    (component as any).multiDragCards = [
      { colId: 'col-1', cardId: 'c1', index: 0 }, // explicit
      { colId: 'col-1', cardId: 'c1', index: 1 }, // unassigned
    ];
    component.selectedCardSlots = new Map([
      ['col-1/0', 'c1'],
      ['col-1/1', 'c1'],
    ]);
    component.dragCardId = 'c1';
    component.dragOverIndex = 0;
    component.onColDrop('col-2', makeDragEvent());

    // Explicit copy removed from col-1 (1 removal queued for index 0)
    expect(component.freeColumns[0].cardIds).toEqual([]);
    expect(component.freeColumns[1].cardIds).toEqual(['c1']);
  });
});

// ── Multi-column drag and drop ────────────────────────────────────────────────

describe('DeckDetailComponent — multi-column drag and drop', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  function makeColDragEvent(): DragEvent {
    return {
      stopPropagation: () => {},
      preventDefault: () => {},
      dataTransfer: { effectAllowed: '', setData: jasmine.createSpy('setData') },
    } as unknown as DragEvent;
  }

  it('onColHeaderDragStart sets isDraggingMultiCols when col is in a multi-selection', async () => {
    const { component } = await setup();
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: [] },
      { id: 'col-2', label: 'B', cardIds: [] },
    ];
    component.dragSelectedColIds = new Set(['col-1', 'col-2']);
    component.onColHeaderDragStart(component.freeColumns[0], makeColDragEvent());
    expect(component.isDraggingMultiCols).toBeTrue();
  });

  it('onColHeaderDragStart builds multiDragColIds in freeColumns order', async () => {
    const { component } = await setup();
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: [] },
      { id: 'col-2', label: 'B', cardIds: [] },
      { id: 'col-3', label: 'C', cardIds: [] },
    ];
    component.dragSelectedColIds = new Set(['col-3', 'col-1']); // reversed insertion order
    component.onColHeaderDragStart(component.freeColumns[0], makeColDragEvent());
    // Should be in freeColumns order: col-1 before col-3
    expect(component.multiDragColIds).toEqual(['col-1', 'col-3']);
  });

  it('onColHeaderDragStart stays in single-col mode when col not in selection', async () => {
    const { component } = await setup();
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: [] },
      { id: 'col-2', label: 'B', cardIds: [] },
    ];
    component.dragSelectedColIds = new Set(['col-2', 'col-3']); // col-1 not selected
    component.onColHeaderDragStart(component.freeColumns[0], makeColDragEvent());
    expect(component.isDraggingMultiCols).toBeFalse();
    expect(component.multiDragColIds).toHaveSize(0);
  });

  it('onColHeaderDragStart stays in single-col mode when only one column is selected', async () => {
    const { component } = await setup();
    component.freeColumns = [{ id: 'col-1', label: 'A', cardIds: [] }];
    component.dragSelectedColIds = new Set(['col-1']); // size === 1
    component.onColHeaderDragStart(component.freeColumns[0], makeColDragEvent());
    expect(component.isDraggingMultiCols).toBeFalse();
  });

  it('onColDragEnd clears isDraggingMultiCols and multiDragColIds', async () => {
    const { component } = await setup();
    component.isDraggingMultiCols = true;
    component.multiDragColIds = ['col-1', 'col-2'];
    component.onColDragEnd();
    expect(component.isDraggingMultiCols).toBeFalse();
    expect(component.multiDragColIds).toHaveSize(0);
  });

  it('onGroupsListDrop moves a group of columns to a later position', async () => {
    const { component } = await setup();
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: [] },
      { id: 'col-2', label: 'B', cardIds: [] },
      { id: 'col-3', label: 'C', cardIds: [] },
      { id: 'col-4', label: 'D', cardIds: [] },
    ];
    component.dragColId = 'col-1';
    component.isDraggingMultiCols = true;
    component.multiDragColIds = ['col-1', 'col-2'];
    component.dragOverColInsertIdx = 4; // insert at end
    component.onGroupsListDrop(makeColDragEvent());
    expect(component.freeColumns.map((c) => c.id)).toEqual(['col-3', 'col-4', 'col-1', 'col-2']);
  });

  it('onGroupsListDrop moves a group of columns to an earlier position', async () => {
    const { component } = await setup();
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: [] },
      { id: 'col-2', label: 'B', cardIds: [] },
      { id: 'col-3', label: 'C', cardIds: [] },
      { id: 'col-4', label: 'D', cardIds: [] },
    ];
    component.dragColId = 'col-3';
    component.isDraggingMultiCols = true;
    component.multiDragColIds = ['col-3', 'col-4'];
    component.dragOverColInsertIdx = 0; // insert at start
    component.onGroupsListDrop(makeColDragEvent());
    expect(component.freeColumns.map((c) => c.id)).toEqual(['col-3', 'col-4', 'col-1', 'col-2']);
  });

  it('onGroupsListDrop moves non-contiguous columns preserving their relative order', async () => {
    const { component } = await setup();
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: [] },
      { id: 'col-2', label: 'B', cardIds: [] },
      { id: 'col-3', label: 'C', cardIds: [] },
      { id: 'col-4', label: 'D', cardIds: [] },
      { id: 'col-5', label: 'E', cardIds: [] },
    ];
    component.dragColId = 'col-1';
    component.isDraggingMultiCols = true;
    component.multiDragColIds = ['col-1', 'col-3']; // non-contiguous
    component.dragOverColInsertIdx = 5; // insert at end
    component.onGroupsListDrop(makeColDragEvent());
    expect(component.freeColumns.map((c) => c.id)).toEqual([
      'col-2',
      'col-4',
      'col-5',
      'col-1',
      'col-3',
    ]);
  });

  it('onGroupsListDrop clears multi-col drag state after drop', async () => {
    const { component } = await setup();
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: [] },
      { id: 'col-2', label: 'B', cardIds: [] },
    ];
    component.dragColId = 'col-1';
    component.isDraggingMultiCols = true;
    component.multiDragColIds = ['col-1', 'col-2'];
    component.dragOverColInsertIdx = 2;
    component.onGroupsListDrop(makeColDragEvent());
    expect(component.isDraggingMultiCols).toBeFalse();
    expect(component.multiDragColIds).toHaveSize(0);
    expect(component.dragColId).toBeNull();
    expect(component.dragOverColInsertIdx).toBeNull();
  });

  it('onGroupsListDrop falls back to single-column move when multiDragColIds has only one entry', async () => {
    const { component } = await setup();
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: [] },
      { id: 'col-2', label: 'B', cardIds: [] },
      { id: 'col-3', label: 'C', cardIds: [] },
    ];
    component.dragColId = 'col-1';
    component.isDraggingMultiCols = true;
    component.multiDragColIds = ['col-1']; // only one
    component.dragOverColInsertIdx = 3;
    component.onGroupsListDrop(makeColDragEvent());
    expect(component.freeColumns.map((c) => c.id)).toEqual(['col-2', 'col-3', 'col-1']);
  });
});

// ── Detail cover picker ───────────────────────────────────────────────────────

describe('DeckDetailComponent — detail cover picker', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('openDetailCoverPicker sets showDetailCoverPicker to true', async () => {
    const { component } = await setup();
    component.openDetailCoverPicker(makeDeck());
    expect(component.showDetailCoverPicker).toBeTrue();
  });

  it('closeDetailCoverPicker sets showDetailCoverPicker to false', async () => {
    const { component } = await setup();
    component.showDetailCoverPicker = true;
    component.closeDetailCoverPicker();
    expect(component.showDetailCoverPicker).toBeFalse();
  });

  it('onDetailCoverSelected dispatches updateDeckMeta and closes picker', async () => {
    const { component, store } = await setup();
    component.showDetailCoverPicker = true;
    component.onDetailCoverSelected('new-art.jpg');
    expect(store.dispatch).toHaveBeenCalledWith(
      DeckActions.updateDeckMeta({ id: 'deck-1', coverUri: 'new-art.jpg' }),
    );
    expect(component.showDetailCoverPicker).toBeFalse();
  });

  it('onDetailCoverSelected with null removes cover', async () => {
    const { component, store } = await setup();
    component.onDetailCoverSelected(null);
    expect(store.dispatch).toHaveBeenCalledWith(
      DeckActions.updateDeckMeta({ id: 'deck-1', coverUri: null }),
    );
  });
});

// ── freeIncrement / freeDecrement ────────────────────────────────────────────

describe('DeckDetailComponent — freeIncrement / freeDecrement', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('freeIncrement pushes card id into the column and dispatches updateCard', async () => {
    const { component, store } = await setup();
    component.freeColumns = [{ id: 'col-1', label: 'A', cardIds: ['c1'] }];
    const card = makeDeckCard({ id: 'c1', quantity: 1, quantityFoil: 0 });
    component.freeIncrement(card, 'col-1');
    expect(component.freeColumns[0].cardIds).toEqual(['c1', 'c1']);
    expect(store.dispatch).toHaveBeenCalledWith(
      DeckActions.updateCard({
        deckId: 'deck-1',
        cardId: 'c1',
        request: { quantity: 2, quantityFoil: 0 },
      }),
    );
  });

  it('freeIncrement marks layout dirty', async () => {
    const { component } = await setup();
    component.freeColumns = [{ id: 'col-1', label: 'A', cardIds: [] }];
    component.freeLayoutDirty = false;
    const card = makeDeckCard({ id: 'c1', quantity: 1, quantityFoil: 0 });
    component.freeIncrement(card, 'col-1');
    expect(component.freeLayoutDirty).toBeTrue();
  });

  it('freeDecrement removes one card id from the column and dispatches updateCard', async () => {
    const { component, store } = await setup();
    component.freeColumns = [{ id: 'col-1', label: 'A', cardIds: ['c1', 'c1'] }];
    const card = makeDeckCard({ id: 'c1', quantity: 2, quantityFoil: 0 });
    component.freeDecrement(card, 'col-1');
    expect(component.freeColumns[0].cardIds).toEqual(['c1']);
    expect(store.dispatch).toHaveBeenCalledWith(
      DeckActions.updateCard({
        deckId: 'deck-1',
        cardId: 'c1',
        request: { quantity: 1, quantityFoil: 0 },
      }),
    );
  });

  it('freeDecrement removes last copy from all columns and dispatches removeCard', async () => {
    const { component, store } = await setup();
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: ['c1'] },
      { id: 'col-2', label: 'B', cardIds: ['c2'] },
    ];
    const card = makeDeckCard({
      id: 'c1',
      quantity: 1,
      quantityFoil: 0,
      cardDetails: makeCard({ name: 'Sol Ring' }),
    });
    component.flippedCardIds.add('col-2/0');
    component.freeDecrement(card, 'col-1');
    expect([...component.flippedCardIds]).toEqual(['col-2/0']);
    expect(component.freeColumns[0].cardIds).toEqual([]);
    expect(component.freeColumns[1].cardIds).toEqual(['c2']);
    expect(store.dispatch).toHaveBeenCalledWith(
      DeckActions.removeCard({ deckId: 'deck-1', cardId: 'c1', name: 'Sol Ring' }),
    );
  });

  it('freeDecrement cleans up card from all columns when count reaches 1', async () => {
    const { component } = await setup();
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: ['c1'] },
      { id: 'col-2', label: 'B', cardIds: ['c1'] },
    ];
    const card = makeDeckCard({ id: 'c1', quantity: 1, quantityFoil: 0 });
    component.freeDecrement(card, 'col-1');
    expect(component.freeColumns[0].cardIds).toEqual([]);
    expect(component.freeColumns[1].cardIds).toEqual([]);
  });

  it('freeDecrement removes only the last occurrence from the target column', async () => {
    const { component } = await setup();
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: ['c1', 'c2', 'c1'] },
      { id: 'col-2', label: 'B', cardIds: ['c1'] },
    ];
    const card = makeDeckCard({ id: 'c1', quantity: 3, quantityFoil: 0 });
    component.freeDecrement(card, 'col-1');
    expect(component.freeColumns[0].cardIds).toEqual(['c1', 'c2']);
    expect(component.freeColumns[1].cardIds).toEqual(['c1']);
  });

  it('leaves a different card in place when the requested slot is stale', async () => {
    const { component } = await setup();
    component.freeColumns = [{ id: 'L', label: 'Left', cardIds: ['other', 'a', 'a'] }];
    component.freeDecrement(makeDeckCard({ id: 'a', quantity: 2 }), 'L', 'L/0');
    expect(component.freeColumns[0].cardIds).toEqual(['other', 'a']);
  });

  it('freeDecrement marks layout dirty', async () => {
    const { component } = await setup();
    component.freeColumns = [{ id: 'col-1', label: 'A', cardIds: ['c1', 'c1'] }];
    component.freeLayoutDirty = false;
    const card = makeDeckCard({ id: 'c1', quantity: 2, quantityFoil: 0 });
    component.freeDecrement(card, 'col-1');
    expect(component.freeLayoutDirty).toBeTrue();
  });
});

// ── Delete key ───────────────────────────────────────────────────────────────

describe('DeckDetailComponent — Delete key', () => {
  afterEach(() => TestBed.resetTestingModule());

  function press(key: string, tagName = 'DIV'): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, bubbles: true });
    Object.defineProperty(event, 'target', { value: { tagName } });
    return event;
  }

  it('does nothing when not in free view', async () => {
    const { component, store } = await setup();
    component.viewMode = 'list';
    component.selectedCardSlots = new Map([['col-1/0', 'c1']]);
    component.onDocumentKeyDown(press('Delete'));
    expect(component.selectedCardSlots.get('col-1/0')).toBe('c1');
    expect(store.dispatch).not.toHaveBeenCalled();
  });

  it('does nothing when no slots are selected', async () => {
    const { component, store } = await setup();
    component.viewMode = 'free';
    component.selectedCardSlots = new Map();
    component.onDocumentKeyDown(press('Delete'));
    expect(store.dispatch).not.toHaveBeenCalled();
  });

  it('does nothing when target is an input', async () => {
    const { component, store } = await setup();
    component.viewMode = 'free';
    component.selectedCardSlots = new Map([['col-1/0', 'c1']]);
    component.onDocumentKeyDown(press('Delete', 'INPUT'));
    expect(store.dispatch).not.toHaveBeenCalled();
  });

  it('dispatches removeCard and clears selection when deleting last copy', async () => {
    const { component, store } = await setup();
    const card = makeDeckCard({
      id: 'c1',
      quantity: 1,
      quantityFoil: 0,
      cardDetails: makeCard({ name: 'Sol Ring' }),
    });
    store.setState({
      deck: { decks: [], activeDeck: makeDeck([card]), loading: false, error: null },
      forum: {
        posts: [],
        activePost: null,
        loading: false,
        postLoading: false,
        publishLoading: false,
        error: null,
      },
    });
    component.viewMode = 'free';
    component.freeColumns = [{ id: 'col-1', label: 'A', cardIds: ['c1'] }];
    component.selectedCardSlots = new Map([['col-1/0', 'c1']]);
    component.onDocumentKeyDown(press('Delete'));
    await Promise.resolve();
    expect(store.dispatch).toHaveBeenCalledWith(
      DeckActions.removeCard({ deckId: 'deck-1', cardId: 'c1', name: 'Sol Ring' }),
    );
    expect(component.selectedCardSlots.size).toBe(0);
    expect(component.freeColumns[0].cardIds).toEqual([]);
  });

  it('dispatches updateCard when deleting one of multiple copies', async () => {
    const { component, store } = await setup();
    const card = makeDeckCard({ id: 'c1', quantity: 3, quantityFoil: 0 });
    store.setState({
      deck: { decks: [], activeDeck: makeDeck([card]), loading: false, error: null },
      forum: {
        posts: [],
        activePost: null,
        loading: false,
        postLoading: false,
        publishLoading: false,
        error: null,
      },
    });
    component.viewMode = 'free';
    component.freeColumns = [{ id: 'col-1', label: 'A', cardIds: ['c1', 'c1', 'c1'] }];
    component.selectedCardSlots = new Map([['col-1/0', 'c1']]);
    component.onDocumentKeyDown(press('Delete'));
    await Promise.resolve();
    expect(store.dispatch).toHaveBeenCalledWith(
      DeckActions.updateCard({
        deckId: 'deck-1',
        cardId: 'c1',
        request: { quantity: 2, quantityFoil: 0 },
      }),
    );
    expect(component.freeColumns[0].cardIds).toEqual(['c1', 'c1']);
  });

  it('removes all rubber-band selected slots across multiple cards', async () => {
    const { component, store } = await setup();
    const c1 = makeDeckCard({ id: 'c1', quantity: 2, quantityFoil: 0 });
    const c2 = makeDeckCard({
      id: 'c2',
      quantity: 1,
      quantityFoil: 0,
      cardDetails: makeCard({ name: 'Sol Ring' }),
    });
    store.setState({
      deck: { decks: [], activeDeck: makeDeck([c1, c2]), loading: false, error: null },
      forum: {
        posts: [],
        activePost: null,
        loading: false,
        postLoading: false,
        publishLoading: false,
        error: null,
      },
    });
    component.viewMode = 'free';
    component.freeColumns = [{ id: 'col-1', label: 'A', cardIds: ['c1', 'c1', 'c2'] }];
    component.selectedCardSlots = new Map([
      ['col-1/0', 'c1'],
      ['col-1/2', 'c2'],
    ]);
    component.onDocumentKeyDown(press('Delete'));
    await Promise.resolve();
    expect(store.dispatch).toHaveBeenCalledWith(
      DeckActions.updateCard({
        deckId: 'deck-1',
        cardId: 'c1',
        request: { quantity: 1, quantityFoil: 0 },
      }),
    );
    expect(store.dispatch).toHaveBeenCalledWith(
      DeckActions.removeCard({ deckId: 'deck-1', cardId: 'c2', name: 'Sol Ring' }),
    );
    expect(component.freeColumns[0].cardIds).toEqual(['c1']);
  });

  it('Backspace key works the same as Delete', async () => {
    const { component, store } = await setup();
    const card = makeDeckCard({
      id: 'c1',
      quantity: 1,
      quantityFoil: 0,
      cardDetails: makeCard({ name: 'Sol Ring' }),
    });
    store.setState({
      deck: { decks: [], activeDeck: makeDeck([card]), loading: false, error: null },
      forum: {
        posts: [],
        activePost: null,
        loading: false,
        postLoading: false,
        publishLoading: false,
        error: null,
      },
    });
    component.viewMode = 'free';
    component.freeColumns = [{ id: 'col-1', label: 'A', cardIds: ['c1'] }];
    component.selectedCardSlots = new Map([['col-1/0', 'c1']]);
    component.onDocumentKeyDown(press('Backspace'));
    await Promise.resolve();
    expect(store.dispatch).toHaveBeenCalledWith(
      DeckActions.removeCard({ deckId: 'deck-1', cardId: 'c1', name: 'Sol Ring' }),
    );
  });
});

// ── Commander format ──────────────────────────────────────────────────────────

describe('DeckDetailComponent — Commander format', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('dispatches updateDeckMeta with format:commander when Commander is selected', async () => {
    const { component, store } = await setup();
    component.toggleFormatMenu();
    component.setFormat('commander');
    // The commander is left alone: the patch carries only the format.
    expect(store.dispatch).toHaveBeenCalledWith(
      DeckActions.updateDeckMeta({ id: 'deck-1', format: 'commander' }),
    );
    expect(component.showFormatMenu).toBeFalse();
  });

  it('dispatches updateDeckMeta with format:null when No Format is selected', async () => {
    const { component, store } = await setup();
    component.setFormat(null);
    // Only the format travels; the server decides whether the commanders stay (#129), the
    // same as from the deck list's format modal.
    expect(store.dispatch).toHaveBeenCalledWith(
      DeckActions.updateDeckMeta({ id: 'deck-1', format: null }),
    );
  });

  it('shows commander panel 2 seconds after selecting Commander', async () => {
    const { component, fixture, store } = await setup();

    // Click the format dropdown button
    component.toggleFormatMenu();
    expect(component.showFormatMenu).toBeTrue();

    // Select Commander from the menu
    component.setFormat('commander');
    expect(component.showFormatMenu).toBeFalse();

    // Simulate store update (optimistic reducer + server response)
    store.setState({
      deck: {
        decks: [],
        activeDeck: { ...makeDeck(), format: 'commander', commanderOracleId: null },
        loading: false,
        error: null,
      },
      forum: {
        posts: [],
        activePost: null,
        loading: false,
        postLoading: false,
        publishLoading: false,
        error: null,
      },
    });
    fixture.detectChanges();

    // Wait 2 seconds — verifies format has not reverted
    await new Promise((resolve) => setTimeout(resolve, 2000));
    fixture.detectChanges();

    // Open the commander tab in the side panel
    component.openSidePanel('commander');
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;

    expect(el.querySelector('.cp-panel'))
      .withContext('commander panel should be visible')
      .toBeTruthy();

    expect(el.querySelector('.cp-portrait-wrap'))
      .withContext('commander portrait slot should be visible')
      .toBeTruthy();

    expect(el.querySelector('.cp-no-cmdr'))
      .withContext('"Select Commander" prompt should appear')
      .toBeTruthy();

    expect(el.querySelectorAll('.cp-check').length)
      .withContext('5 validation pills: size, commander, singleton, color ID, banned')
      .toBe(5);

    const formatBtn = el.querySelector<HTMLElement>('.format-btn');
    expect(formatBtn?.textContent?.trim())
      .withContext('format button should show CMDR label')
      .toContain('CMDR');
  }, 10000); // extend Jasmine timeout to allow the 2-second wait
});

// ── eligibleCommanders ────────────────────────────────────────────────────────

describe('DeckDetailComponent — eligibleCommanders', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('includes legendary creatures', async () => {
    const { component } = await setup();
    const card = makeDeckCard({
      id: 'c1',
      oracleId: 'o1',
      cardDetails: makeCard({ cardTypes: [CardType.Creature], supertypes: ['Legendary'] }),
    });
    const eligible = component.eligibleCommanders(makeDeck([card]));
    expect(eligible.map((c) => c.id)).toContain('c1');
  });

  it('includes legendary planeswalkers', async () => {
    const { component } = await setup();
    const card = makeDeckCard({
      id: 'c1',
      oracleId: 'o1',
      cardDetails: makeCard({ cardTypes: [CardType.Planeswalker], supertypes: ['Legendary'] }),
    });
    const eligible = component.eligibleCommanders(makeDeck([card]));
    expect(eligible.map((c) => c.id)).toContain('c1');
  });

  it('excludes non-legendary creatures', async () => {
    const { component } = await setup();
    const card = makeDeckCard({
      id: 'c1',
      cardDetails: makeCard({ cardTypes: [CardType.Creature], supertypes: [] }),
    });
    expect(component.eligibleCommanders(makeDeck([card]))).toHaveSize(0);
  });

  it('excludes legendary non-creature/non-planeswalker cards', async () => {
    const { component } = await setup();
    const card = makeDeckCard({
      id: 'c1',
      cardDetails: makeCard({ cardTypes: [CardType.Enchantment], supertypes: ['Legendary'] }),
    });
    expect(component.eligibleCommanders(makeDeck([card]))).toHaveSize(0);
  });

  it('excludes cards with no cardDetails', async () => {
    const { component } = await setup();
    const card = makeDeckCard({ id: 'c1', cardDetails: null });
    expect(component.eligibleCommanders(makeDeck([card]))).toHaveSize(0);
  });
});

// ── commanderCard ─────────────────────────────────────────────────────────────

describe('DeckDetailComponent — commanderCard', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('returns null when commanderOracleId is not set', async () => {
    const { component } = await setup();
    expect(component.commanderCard(makeDeck())).toBeNull();
  });

  it('returns the card whose oracleId matches commanderOracleId', async () => {
    const { component } = await setup();
    const card = makeDeckCard({ id: 'c1', oracleId: 'oracle-cmdr' });
    const deck = { ...makeDeck([card]), commanderOracleId: 'oracle-cmdr' };
    expect(component.commanderCard(deck)?.id).toBe('c1');
  });

  it('returns null when no card matches', async () => {
    const { component } = await setup();
    const card = makeDeckCard({ id: 'c1', oracleId: 'oracle-other' });
    const deck = { ...makeDeck([card]), commanderOracleId: 'oracle-cmdr' };
    expect(component.commanderCard(deck)).toBeNull();
  });
});

// ── totalOracleCount ──────────────────────────────────────────────────────────

describe('DeckDetailComponent — totalOracleCount', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('returns 1 for a single card with quantity 1', async () => {
    const { component } = await setup();
    const card = makeDeckCard({ id: 'c1', oracleId: 'o1', quantity: 1, quantityFoil: 0 });
    expect(component.totalOracleCount(card, makeDeck([card]))).toBe(1);
  });

  it('sums across different printings with the same oracleId', async () => {
    const { component } = await setup();
    const p1 = makeDeckCard({
      id: 'c1',
      oracleId: 'o1',
      quantity: 1,
      quantityFoil: 0,
      cardDetails: makeCard(),
    });
    const p2 = makeDeckCard({
      id: 'c2',
      oracleId: 'o1',
      quantity: 2,
      quantityFoil: 1,
      cardDetails: makeCard(),
    });
    expect(component.totalOracleCount(p1, makeDeck([p1, p2]))).toBe(4);
  });

  it('does not count cards with a different oracleId', async () => {
    const { component } = await setup();
    const c1 = makeDeckCard({ id: 'c1', oracleId: 'o1', quantity: 1 });
    const c2 = makeDeckCard({ id: 'c2', oracleId: 'o2', quantity: 3 });
    expect(component.totalOracleCount(c1, makeDeck([c1, c2]))).toBe(1);
  });
});

// ── setSortMode in free mode ──────────────────────────────────────────────────

describe('DeckDetailComponent — setSortMode (free mode sort reset)', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  it('shows sort-reset modal when changing sort in free mode', async () => {
    const { component } = await setup();
    const deck = makeDeck([
      makeDeckCard({
        id: 'c1',
        quantity: 1,
        cardDetails: makeCard({ cardTypes: [CardType.Creature], manaValue: 2, name: 'Bear' }),
      }),
    ]);
    component.setViewMode('free', deck);
    component.sortMode = 'cmc';
    component.setSortMode('type', deck);
    expect(component.showSortResetModal).toBeTrue();
  });

  it('does not show modal when setting same sort mode in free mode', async () => {
    const { component } = await setup();
    const deck = makeDeck();
    component.setViewMode('free', deck);
    component.sortMode = 'cmc';
    component.setSortMode('cmc', deck);
    expect(component.showSortResetModal).toBeFalse();
  });

  it('does not show modal when not in free mode', async () => {
    const { component } = await setup();
    component.sortMode = 'cmc';
    component.setViewMode('list');
    component.setSortMode('type');
    expect(component.showSortResetModal).toBeFalse();
    expect(component.sortMode).toBe('type');
  });

  it('confirmSortReset applies the new sort mode and rebuilds columns', async () => {
    const { component } = await setup();
    const deck = makeDeck([
      makeDeckCard({
        id: 'c1',
        quantity: 1,
        cardDetails: makeCard({ cardTypes: [CardType.Creature], manaValue: 2, name: 'Bear' }),
      }),
    ]);
    component.setViewMode('free', deck);
    component.sortMode = 'cmc';
    component.setSortMode('type', deck);
    component.confirmSortReset();
    expect(component.sortMode).toBe('type');
    expect(component.showSortResetModal).toBeFalse();
    expect(component.freeColumns.length).toBeGreaterThan(0);
  });

  it('cancelSortReset keeps original sort mode', async () => {
    const { component } = await setup();
    const deck = makeDeck();
    component.setViewMode('free', deck);
    component.sortMode = 'cmc';
    component.setSortMode('type', deck);
    component.cancelSortReset();
    expect(component.sortMode).toBe('cmc');
    expect(component.showSortResetModal).toBeFalse();
  });
});

// ── setTextStyle / setStackDensity ────────────────────────────────────────────

describe('DeckDetailComponent — setTextStyle / setStackDensity', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('setTextStyle(true) enables text style', async () => {
    const { component } = await setup();
    component.setTextStyle(true);
    expect(component.textStyle).toBeTrue();
  });

  it('setTextStyle(false) disables text style', async () => {
    const { component } = await setup();
    component.textStyle = true;
    component.setTextStyle(false);
    expect(component.textStyle).toBeFalse();
  });

  it('setStackDensity sets density and clears textStyle', async () => {
    const { component } = await setup();
    component.textStyle = true;
    component.setStackDensity('full');
    expect(component.stackDensity).toBe('full');
    expect(component.textStyle).toBeFalse();
  });

  it('setStackDensity("name") sets name density', async () => {
    const { component } = await setup();
    component.setStackDensity('name');
    expect(component.stackDensity).toBe('name');
  });
});

// ── zoom ─────────────────────────────────────────────────────────────────────

describe('DeckDetailComponent — zoom', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  it('zoomIn increments zoomLevel by 0.25', async () => {
    const { component } = await setup();
    component.zoomLevel = 1.0;
    component.zoomIn();
    expect(component.zoomLevel).toBe(1.25);
  });

  it('zoomOut decrements zoomLevel by 0.25', async () => {
    const { component } = await setup();
    component.zoomLevel = 1.0;
    component.zoomOut();
    expect(component.zoomLevel).toBe(0.75);
  });

  it('zoomIn does not exceed 3.0', async () => {
    const { component } = await setup();
    component.zoomLevel = 3.0;
    component.zoomIn();
    expect(component.zoomLevel).toBe(3.0);
  });

  it('zoomOut does not go below 0.5', async () => {
    const { component } = await setup();
    component.zoomLevel = 0.5;
    component.zoomOut();
    expect(component.zoomLevel).toBe(0.5);
  });

  it('zoomLabel returns percentage string', async () => {
    const { component } = await setup();
    component.zoomLevel = 1.5;
    expect(component.zoomLabel).toBe('150%');
  });

  it('zoomIn persists to localStorage', async () => {
    const { component } = await setup();
    component.zoomLevel = 1.0;
    component.zoomIn();
    expect(localStorage.getItem('deck-zoom')).toBe('1.25');
  });

  it('zoomOut persists to localStorage', async () => {
    const { component } = await setup();
    component.zoomLevel = 1.0;
    component.zoomOut();
    expect(localStorage.getItem('deck-zoom')).toBe('0.75');
  });
});

// ── toggleSearchPanel ─────────────────────────────────────────────────────────

describe('DeckDetailComponent — toggleSearchPanel', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('toggleSearchPanel opens panel', async () => {
    const { component } = await setup();
    component.showSearchPanel = false;
    component.toggleSearchPanel();
    expect(component.showSearchPanel).toBeTrue();
  });

  it('toggleSearchPanel closes panel', async () => {
    const { component } = await setup();
    component.showSearchPanel = true;
    component.toggleSearchPanel();
    expect(component.showSearchPanel).toBeFalse();
  });

  it('toggleSearchPanel clears commanderSearchMode on close', async () => {
    const { component } = await setup();
    component.showSearchPanel = true;
    component.commanderSearchMode = true;
    component.toggleSearchPanel();
    expect(component.commanderSearchMode).toBeFalse();
  });

  it('toggleSearchPanel does not clear commanderSearchMode on open', async () => {
    const { component } = await setup();
    component.showSearchPanel = false;
    component.commanderSearchMode = true;
    component.toggleSearchPanel();
    expect(component.commanderSearchMode).toBeTrue();
  });
});

// ── Add landing targets ───────────────────────────────────────────────────────

describe('DeckDetailComponent — board switch', () => {
  afterEach(() => TestBed.resetTestingModule());

  const deck = () =>
    makeDeck([
      makeDeckCard({ id: 'a', oracleId: 'o-a', quantity: 3, quantityFoil: 1 }),
      makeDeckCard({ id: 'b', oracleId: 'o-b', quantity: 2, board: 'side' }),
      makeDeckCard({ id: 'c', oracleId: 'o-c', quantity: 1, board: 'maybe' }),
      makeDeckCard({ id: 'd', oracleId: 'o-d', quantity: 4, board: 'maybe' }),
    ]);

  it('offers all three boards on the page, in order, empty ones too', async () => {
    // Above the cards: the Karma window must not decide which home the switch takes.
    const { fixture } = await setup([breakpoints(signal(false))]);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const names = Array.from(el.querySelectorAll('.board-row .board-tab')).map(
      (b) => b.textContent?.trim().split(/\s+/)[0],
    );
    expect(names).toEqual(['Mainboard', 'Sideboard', 'Maybeboard']);
    fixture.destroy();
  });

  it('counts every copy on each board', async () => {
    const { component } = await setup();
    expect(component.boardCounts(deck())).toEqual({ main: 4, side: 2, maybe: 5 });
  });

  it('hands the switch the same counts until the deck changes', async () => {
    const { component } = await setup();
    const first = deck();
    expect(component.boardCounts(first)).toBe(component.boardCounts(first));
    const second = makeDeck([
      makeDeckCard({ id: 'e', oracleId: 'o-e', quantity: 7, board: 'side' }),
    ]);
    expect(component.boardCounts(second)).toEqual({ main: 0, side: 7, maybe: 0 });
  });
});

describe('DeckDetailComponent — where an added card lands', () => {
  afterEach(() => TestBed.resetTestingModule());

  // A drop from the search panel carries no flight, so the target only bumps.
  const drop = { oracleId: 'new-card', scryfallId: 'scry-new' };

  function bumped(fixture: ComponentFixture<DeckDetailComponent>, selector: string): string[] {
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    return Array.from(el.querySelectorAll(`${selector}.is-bumped`)).map(
      (b) => b.textContent?.trim().split(/\s+/)[0] ?? '',
    );
  }

  it('bumps the active board tab in the board view', async () => {
    const { component, fixture } = await setup();
    component.activeBoard = 'side';
    fixture.detectChanges();

    component.onPanelCardAdd(drop);

    expect(bumped(fixture, '.board-tab')).toEqual(['Sideboard']);
    fixture.destroy();
  });

  it('bumps the header Commander button when the commander portrait is not on screen', async () => {
    const { component, fixture } = await setup();
    component.commanderSearchMode = true;
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.cp-portrait-wrap')).toBeNull();

    component.onPanelCardAdd({ ...drop, isCommanderEligible: true });

    expect(component.commanderBumped).toBeTrue();
    expect(bumped(fixture, '.tool-btn--cmdr')).toEqual(['Notes']);
    fixture.destroy();
  });
});

// ── resetColWidth ─────────────────────────────────────────────────────────────

describe('DeckDetailComponent — resetColWidth', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('clears width on the target column', async () => {
    const { component } = await setup();
    component.freeColumns = [{ id: 'col-1', label: 'A', cardIds: [], width: 400 }];
    component.resetColWidth('col-1');
    expect(component.freeColumns[0].width).toBeUndefined();
  });

  it('leaves other columns untouched', async () => {
    const { component } = await setup();
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: [], width: 400 },
      { id: 'col-2', label: 'B', cardIds: [], width: 300 },
    ];
    component.resetColWidth('col-1');
    expect(component.freeColumns[1].width).toBe(300);
  });

  it('marks layout dirty', async () => {
    const { component } = await setup();
    component.freeColumns = [{ id: 'col-1', label: 'A', cardIds: [], width: 400 }];
    component.freeLayoutDirty = false;
    component.resetColWidth('col-1');
    expect(component.freeLayoutDirty).toBeTrue();
  });
});

// ── unsaved layout modal ──────────────────────────────────────────────────────

describe('DeckDetailComponent — unsaved layout modal', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  function enterDirtyFreeMode(component: DeckDetailComponent) {
    const deck = makeDeck([makeDeckCard({ id: 'c1' })]);
    component.setViewMode('free', deck);
    component.freeLayoutDirty = true;
    return deck;
  }

  it('switching away from dirty free mode shows modal', async () => {
    const { component } = await setup();
    enterDirtyFreeMode(component);
    component.setViewMode('list');
    expect(component.showUnsavedLayoutModal).toBeTrue();
    expect(component.viewMode).toBe('free');
  });

  it('switching modes when layout is clean does not show modal', async () => {
    const { component } = await setup();
    const deck = makeDeck();
    component.setViewMode('free', deck);
    component.freeLayoutDirty = false;
    component.setViewMode('list');
    expect(component.showUnsavedLayoutModal).toBeFalse();
    expect(component.viewMode).toBe('list');
  });

  it('unsavedDiscard closes modal and completes the pending switch', async () => {
    const { component } = await setup();
    enterDirtyFreeMode(component);
    component.setViewMode('list');
    component.unsavedDiscard();
    expect(component.showUnsavedLayoutModal).toBeFalse();
    expect(component.viewMode).toBe('list');
  });

  it('unsavedCancel closes modal and stays in free mode', async () => {
    const { component } = await setup();
    enterDirtyFreeMode(component);
    component.setViewMode('list');
    component.unsavedCancel();
    expect(component.showUnsavedLayoutModal).toBeFalse();
    expect(component.viewMode).toBe('free');
  });

  it('unsavedSave saves layout, closes modal and completes the pending switch', async () => {
    const { component } = await setup();
    enterDirtyFreeMode(component);
    component.setViewMode('list');
    component.unsavedSave();
    expect(component.showUnsavedLayoutModal).toBeFalse();
    expect(component.freeLayoutDirty).toBeFalse();
    expect(component.viewMode).toBe('list');
  });
});

// ── gameChangerCards ──────────────────────────────────────────────────────────

describe('DeckDetailComponent — gameChangerCards', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('returns cards where gameChanger is true', async () => {
    const { component } = await setup();
    const gc = makeDeckCard({ id: 'gc1', cardDetails: makeCard({ gameChanger: true }) });
    const reg = makeDeckCard({ id: 'gc2', cardDetails: makeCard({ gameChanger: false }) });
    const deck = makeDeck([gc, reg]);
    expect(component.gameChangerCards(deck)).toEqual([gc]);
  });

  it('returns empty when no game changers present', async () => {
    const { component } = await setup();
    const deck = makeDeck([makeDeckCard({ cardDetails: makeCard({ gameChanger: false }) })]);
    expect(component.gameChangerCards(deck)).toHaveSize(0);
  });

  it('gameChangerNames joins game changer card names', async () => {
    const { component } = await setup();
    const g1 = makeDeckCard({
      id: 'g1',
      cardDetails: makeCard({ name: 'Sol Ring', gameChanger: true }),
    });
    const g2 = makeDeckCard({
      id: 'g2',
      cardDetails: makeCard({ name: 'Rhystic Study', gameChanger: true }),
    });
    const deck = makeDeck([g1, g2]);
    expect(component.gameChangerNames(deck)).toBe('Sol Ring, Rhystic Study');
  });
});

// ── cardViolationClass (is-game-changer) ──────────────────────────────────────

describe('DeckDetailComponent — cardViolationClass game changer', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('adds is-game-changer class for a commander game changer card', async () => {
    const { component } = await setup();
    const card = makeDeckCard({
      id: 'gc1',
      cardDetails: makeCard({ gameChanger: true, legalities: { commander: 'legal' } }),
    });
    const deck = { ...makeDeck([card]), format: 'commander' };
    expect(component.cardViolationClass(card, deck)).toContain('is-game-changer');
  });

  it('does not add is-game-changer for non-commander format', async () => {
    const { component } = await setup();
    const card = makeDeckCard({ id: 'gc1', cardDetails: makeCard({ gameChanger: true }) });
    const deck = { ...makeDeck([card]), format: 'standard' };
    expect(component.cardViolationClass(card, deck)).not.toContain('is-game-changer');
  });

  it('combines violation-banned and is-game-changer when both apply', async () => {
    const { component } = await setup();
    const card = makeDeckCard({
      id: 'bc1',
      cardDetails: makeCard({ gameChanger: true, legalities: { commander: 'banned' } }),
    });
    const deck = {
      ...makeDeck([card]),
      format: 'commander',
      legality: {
        isLegal: false,
        cardCount: 1,
        issues: [],
        cards: [
          {
            oracleId: 'oracle-1',
            name: 'x',
            copies: 1,
            issues: ['Banned' as const],
            outsideColors: [],
          },
        ],
      },
    };
    const cls = component.cardViolationClass(card, deck);
    expect(cls).toContain('violation-banned');
    expect(cls).toContain('is-game-changer');
  });

  it('returns empty string for a clean card in a non-commander deck', async () => {
    const { component } = await setup();
    const card = makeDeckCard({ cardDetails: makeCard({ gameChanger: false }) });
    const deck = { ...makeDeck([card]), format: 'standard' };
    expect(component.cardViolationClass(card, deck)).toBe('');
  });
});

// ── extraTurnCards ────────────────────────────────────────────────────────────

describe('DeckDetailComponent — extraTurnCards', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('returns cards whose oracle text contains "take an extra turn"', async () => {
    const { component } = await setup();
    const et = makeDeckCard({
      id: 'et',
      cardDetails: makeCard({ oracleText: 'Target player takes an extra turn after this one.' }),
    });
    const norm = makeDeckCard({
      id: 'norm',
      cardDetails: makeCard({ oracleText: 'Draw two cards.' }),
    });
    const result = component.extraTurnCards(makeDeck([et, norm]));
    expect(result).toHaveSize(1);
    expect(result[0].id).toBe('et');
  });

  it('is case-insensitive', async () => {
    const { component } = await setup();
    const et = makeDeckCard({
      id: 'et',
      cardDetails: makeCard({ oracleText: 'You Take An Extra Turn after this one.' }),
    });
    expect(component.extraTurnCards(makeDeck([et]))).toHaveSize(1);
  });

  it('returns empty when no extra-turn cards present', async () => {
    const { component } = await setup();
    const card = makeDeckCard({
      cardDetails: makeCard({ oracleText: 'Deal 3 damage to any target.' }),
    });
    expect(component.extraTurnCards(makeDeck([card]))).toHaveSize(0);
  });

  it('returns empty for a card with no cardDetails', async () => {
    const { component } = await setup();
    const card = makeDeckCard({ id: 'c1', cardDetails: null });
    expect(component.extraTurnCards(makeDeck([card]))).toHaveSize(0);
  });
});

// ── mldCards ──────────────────────────────────────────────────────────────────

describe('DeckDetailComponent — mldCards', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('detects "Destroy all lands."', async () => {
    const { component } = await setup();
    const mld = makeDeckCard({
      id: 'arm',
      cardDetails: makeCard({ oracleText: 'Destroy all lands.' }),
    });
    expect(component.mldCards(makeDeck([mld]))).toHaveSize(1);
  });

  it('detects "Destroy all nonbasic lands."', async () => {
    const { component } = await setup();
    const mld = makeDeckCard({
      id: 'ruin',
      cardDetails: makeCard({ oracleText: 'Destroy all nonbasic lands.' }),
    });
    expect(component.mldCards(makeDeck([mld]))).toHaveSize(1);
  });

  it('detects "Destroy all permanents."', async () => {
    const { component } = await setup();
    const mld = makeDeckCard({
      id: 'oblit',
      cardDetails: makeCard({ oracleText: "Can't be countered. Destroy all permanents." }),
    });
    expect(component.mldCards(makeDeck([mld]))).toHaveSize(1);
  });

  it('detects "Exile all permanents."', async () => {
    const { component } = await setup();
    const mld = makeDeckCard({
      id: 'decree',
      cardDetails: makeCard({ oracleText: 'Exile all permanents. Players discard their hands.' }),
    });
    expect(component.mldCards(makeDeck([mld]))).toHaveSize(1);
  });

  it('does not flag targeted single-land destruction', async () => {
    const { component } = await setup();
    const strip = makeDeckCard({ cardDetails: makeCard({ oracleText: 'Destroy target land.' }) });
    expect(component.mldCards(makeDeck([strip]))).toHaveSize(0);
  });

  it('returns empty for a clean deck', async () => {
    const { component } = await setup();
    const card = makeDeckCard({ cardDetails: makeCard({ oracleText: 'Draw two cards.' }) });
    expect(component.mldCards(makeDeck([card]))).toHaveSize(0);
  });
});

// ── hasChainingExtraTurns ─────────────────────────────────────────────────────

describe('DeckDetailComponent — hasChainingExtraTurns', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('returns false for a deck with no extra-turn cards', async () => {
    const { component } = await setup();
    expect(component.hasChainingExtraTurns(makeDeck([]))).toBeFalse();
  });

  it('returns false for a single extra-turn card with no recursion', async () => {
    const { component } = await setup();
    const et = makeDeckCard({
      id: 'et',
      cardDetails: makeCard({ oracleText: 'Target player takes an extra turn after this one.' }),
    });
    const norm = makeDeckCard({
      id: 'n',
      cardDetails: makeCard({ oracleText: 'Tap: add one mana.' }),
    });
    expect(component.hasChainingExtraTurns(makeDeck([et, norm]))).toBeFalse();
  });

  it('returns true when there are 2 extra-turn cards', async () => {
    const { component } = await setup();
    const et1 = makeDeckCard({
      id: 'et1',
      cardDetails: makeCard({ oracleText: 'Target player takes an extra turn after this one.' }),
    });
    const et2 = makeDeckCard({
      id: 'et2',
      cardDetails: makeCard({ oracleText: 'You take an extra turn after this one.' }),
    });
    expect(component.hasChainingExtraTurns(makeDeck([et1, et2]))).toBeTrue();
  });

  it('returns true when 1 extra-turn card is paired with generic graveyard recursion', async () => {
    const { component } = await setup();
    const et = makeDeckCard({
      id: 'et',
      cardDetails: makeCard({ oracleText: 'Target player takes an extra turn after this one.' }),
    });
    const witness = makeDeckCard({
      id: 'ew',
      cardDetails: makeCard({ oracleText: 'Return target card from your graveyard to your hand.' }),
    });
    expect(component.hasChainingExtraTurns(makeDeck([et, witness]))).toBeTrue();
  });

  it('returns true when 1 extra-turn card is paired with instant/sorcery recursion', async () => {
    const { component } = await setup();
    const et = makeDeckCard({
      id: 'et',
      cardDetails: makeCard({ oracleText: 'Target player takes an extra turn after this one.' }),
    });
    const arch = makeDeckCard({
      id: 'arch',
      cardDetails: makeCard({
        oracleText: 'Return target instant or sorcery card from your graveyard to your hand.',
      }),
    });
    expect(component.hasChainingExtraTurns(makeDeck([et, arch]))).toBeTrue();
  });

  it('returns true when 1 extra-turn card is paired with cast-from-graveyard effect', async () => {
    const { component } = await setup();
    const et = makeDeckCard({
      id: 'et',
      cardDetails: makeCard({ oracleText: 'Target player takes an extra turn after this one.' }),
    });
    const snap = makeDeckCard({
      id: 'snap',
      cardDetails: makeCard({
        oracleText: 'You may cast target instant or sorcery card from your graveyard.',
      }),
    });
    expect(component.hasChainingExtraTurns(makeDeck([et, snap]))).toBeTrue();
  });
});

// ── commanderBracket ──────────────────────────────────────────────────────────

describe('DeckDetailComponent — commanderBracket', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('returns 1 for a clean deck with no flags', async () => {
    const { component } = await setup();
    const card = makeDeckCard({ cardDetails: makeCard({ oracleText: 'Draw two cards.' }) });
    expect(component.commanderBracket(makeDeck([card]))).toBe(1);
  });

  it('returns 2 for a deck with a single extra-turn card and no recursion', async () => {
    const { component } = await setup();
    const et = makeDeckCard({
      cardDetails: makeCard({ oracleText: 'Target player takes an extra turn after this one.' }),
    });
    expect(component.commanderBracket(makeDeck([et]))).toBe(2);
  });

  it('returns 3 for a deck with 1 game changer', async () => {
    const { component } = await setup();
    const gc = makeDeckCard({ cardDetails: makeCard({ gameChanger: true }) });
    expect(component.commanderBracket(makeDeck([gc]))).toBe(3);
  });

  it('returns 3 for a deck with exactly 3 game changers', async () => {
    const { component } = await setup();
    const cards = Array.from({ length: 3 }, (_, i) =>
      makeDeckCard({ id: `gc${i}`, cardDetails: makeCard({ gameChanger: true }) }),
    );
    expect(component.commanderBracket(makeDeck(cards))).toBe(3);
  });

  it('returns 4 for a deck with 4 game changers', async () => {
    const { component } = await setup();
    const cards = Array.from({ length: 4 }, (_, i) =>
      makeDeckCard({ id: `gc${i}`, cardDetails: makeCard({ gameChanger: true }) }),
    );
    expect(component.commanderBracket(makeDeck(cards))).toBe(4);
  });

  it('returns 4 when MLD is present regardless of GC count', async () => {
    const { component } = await setup();
    const mld = makeDeckCard({ cardDetails: makeCard({ oracleText: 'Destroy all lands.' }) });
    expect(component.commanderBracket(makeDeck([mld]))).toBe(4);
  });

  it('returns 4 when extra turns chain', async () => {
    const { component } = await setup();
    const et1 = makeDeckCard({
      id: 'et1',
      cardDetails: makeCard({ oracleText: 'Target player takes an extra turn after this one.' }),
    });
    const et2 = makeDeckCard({
      id: 'et2',
      cardDetails: makeCard({ oracleText: 'You take an extra turn after this one.' }),
    });
    expect(component.commanderBracket(makeDeck([et1, et2]))).toBe(4);
  });

  it('returns 4 when MLD is present alongside game changers', async () => {
    const { component } = await setup();
    const gc = makeDeckCard({ id: 'gc', cardDetails: makeCard({ gameChanger: true }) });
    const mld = makeDeckCard({
      id: 'mld',
      cardDetails: makeCard({ oracleText: 'Destroy all nonbasic lands.' }),
    });
    expect(component.commanderBracket(makeDeck([gc, mld]))).toBe(4);
  });
});

// ── Violation panel ───────────────────────────────────────────────────────────

describe('DeckDetailComponent — violation panel', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('violationPanelTitle covers banned and never-legal cards', async () => {
    const { component } = await setup();
    component.violationPanelType = 'banned';
    expect(component.violationPanelTitle()).toBe('Not Legal in Commander');
  });

  it('violationPanelTitle returns "Singleton Violations" for singleton', async () => {
    const { component } = await setup();
    component.violationPanelType = 'singleton';
    expect(component.violationPanelTitle()).toBe('Singleton Violations');
  });

  it('violationPanelTitle returns "Color Identity Violations" for color-id', async () => {
    const { component } = await setup();
    component.violationPanelType = 'color-id';
    expect(component.violationPanelTitle()).toBe('Color Identity Violations');
  });

  // The panel lists what the server's verdict names, per issue.
  const judged = (cards: CollectionCardDto[]): DeckDetailDto => ({
    ...makeDeck(cards, 'commander'),
    legality: {
      isLegal: false,
      cardCount: 100,
      issues: [],
      cards: [
        { oracleId: 'nl', name: 'nl', copies: 1, issues: ['NotLegal'], outsideColors: [] },
        { oracleId: 'dup', name: 'dup', copies: 2, issues: ['TooManyCopies'], outsideColors: [] },
        {
          oracleId: 'off',
          name: 'off',
          copies: 1,
          issues: ['ColorIdentity'],
          outsideColors: [ManaColor.Red],
        },
      ],
    },
  });
  const panelCards = [
    makeDeckCard({ id: 'nl', oracleId: 'nl' }),
    makeDeckCard({ id: 'dup', oracleId: 'dup' }),
    makeDeckCard({ id: 'off', oracleId: 'off' }),
    makeDeckCard({ id: 'ok', oracleId: 'ok' }),
  ];

  it('violationPanelCards lists each issue the server reports under its own panel', async () => {
    const { component } = await setup();
    const deck = judged(panelCards);
    const ids = (type: 'banned' | 'singleton' | 'color-id') => {
      component.violationPanelType = type;
      return component.violationPanelCards(deck).map((c) => c.id);
    };
    expect(ids('banned')).toEqual(['nl']);
    expect(ids('singleton')).toEqual(['dup']);
    expect(ids('color-id')).toEqual(['off']);
  });

  it('renders the Legality check bad with its count and the not-legal note in the panel', async () => {
    const { component, fixture, store } = await setup();
    store.setState({
      ...INITIAL_STATE,
      deck: { ...INITIAL_STATE.deck, activeDeck: judged(panelCards) },
    });
    component.violationPanelType = 'banned';
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent?.replace(/\s+/g, ' ') ?? '';
    expect(text).toContain('Legality (1)');
    expect(text).toContain('Not legal in Commander');
  });

  it('says why the commander check failed, as text on every screen size', async () => {
    const { fixture, store } = await setup();
    const deck = judged([]);
    store.setState({
      ...INITIAL_STATE,
      deck: {
        ...INITIAL_STATE.deck,
        activeDeck: { ...deck, legality: { ...deck.legality!, issues: ['IneligibleCommander'] } },
      },
    });
    fixture.detectChanges();
    const problem = (fixture.nativeElement as HTMLElement).querySelector('.cp-problem');
    expect(problem?.textContent?.trim()).toBe('This card cannot be a commander.');
  });

  it('violationPanelCards returns empty when type is null', async () => {
    const { component } = await setup();
    component.violationPanelType = null;
    expect(component.violationPanelCards(makeDeck([]))).toHaveSize(0);
  });

  it('openViolationPanel sets type and closes bracket panel', async () => {
    const { component } = await setup();
    component.bracketInfoOpen = true;
    component.openViolationPanel('banned', new MouseEvent('click'));
    expect(component.violationPanelType).toBe('banned');
    expect(component.bracketInfoOpen).toBeFalse();
  });

  it('openViolationPanel toggles off when same type clicked again', async () => {
    const { component } = await setup();
    component.openViolationPanel('singleton', new MouseEvent('click'));
    component.openViolationPanel('singleton', new MouseEvent('click'));
    expect(component.violationPanelType).toBeNull();
  });

  it('openViolationPanel switches type when a different type is clicked', async () => {
    const { component } = await setup();
    component.openViolationPanel('singleton', new MouseEvent('click'));
    component.openViolationPanel('banned', new MouseEvent('click'));
    expect(component.violationPanelType).toBe('banned');
  });

  it('closeViolationPanel sets type to null', async () => {
    const { component } = await setup();
    component.violationPanelType = 'banned';
    component.closeViolationPanel();
    expect(component.violationPanelType).toBeNull();
  });

  it('removeSuggestedCard names the card it removes', async () => {
    const { component, store } = await setup();
    const card = makeDeckCard({
      id: 'c1',
      cardDetails: makeCard({ name: 'Sol Ring', oracleId: 'sol' }),
    });
    store.setState({
      ...INITIAL_STATE,
      deck: { ...INITIAL_STATE.deck, activeDeck: makeDeck([card]) },
    });
    component.removeSuggestedCard('sol');
    expect(store.dispatch).toHaveBeenCalledWith(
      DeckActions.removeCard({ deckId: 'deck-1', cardId: 'c1', name: 'Sol Ring' }),
    );
  });

  it('removeViolatingCard dispatches DeckActions.removeCard', async () => {
    const { component, store } = await setup();
    const card = makeDeckCard({ id: 'bad-card', cardDetails: makeCard({ name: 'Sol Ring' }) });
    component.removeViolatingCard(card);
    expect(store.dispatch).toHaveBeenCalledWith(
      DeckActions.removeCard({ deckId: 'deck-1', cardId: 'bad-card', name: 'Sol Ring' }),
    );
  });

  // MtgEngine#243: the checks that open a list were spans with a click handler, so Tab
  // skipped them and a keyboard could never see which cards broke the rule.
  describe('by keyboard (MtgEngine#243)', () => {
    async function judgedPage() {
      const ctx = await setup();
      ctx.store.setState({
        ...INITIAL_STATE,
        deck: { ...INITIAL_STATE.deck, activeDeck: judged(panelCards) },
      });
      ctx.fixture.detectChanges();
      const el: HTMLElement = ctx.fixture.nativeElement;
      const check = (type: string) =>
        el.querySelector<HTMLButtonElement>(`.cp-check[data-check="${type}"]`)!;
      return { ...ctx, el, check };
    }
    const escape = (target: Element) =>
      target.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );

    for (const [type, label, title] of [
      ['singleton', 'Singleton (1)', 'Singleton Violations'],
      ['color-id', 'Color ID (1)', 'Color Identity Violations'],
      ['banned', 'Legality (1)', 'Not Legal in Commander'],
    ]) {
      it(`${label} is a button in the Tab order that opens its list and closes back to itself`, async () => {
        const { el, fixture, check, component } = await judgedPage();
        const btn = check(type);
        expect(btn.tagName).toBe('BUTTON');
        expect(btn.type).toBe('button');
        expect(btn.tabIndex).toBe(0);
        expect(btn.disabled).toBeFalse();
        expect(btn.textContent!.replace(/\s+/g, ' ').trim()).toBe(label);
        expect(btn.getAttribute('aria-expanded')).toBe('false');

        // Enter and Space on a native button are a click: the browser guarantees it.
        btn.focus();
        btn.click();
        fixture.detectChanges();

        const panel = el.querySelector<HTMLElement>('#violation-panel')!;
        expect(panel.getAttribute('role')).toBe('dialog');
        expect(panel.getAttribute('aria-modal')).toBe('true');
        expect(
          el.querySelector('#' + panel.getAttribute('aria-labelledby'))!.textContent!.trim(),
        ).toBe(title);
        expect(btn.getAttribute('aria-expanded')).toBe('true');
        expect(btn.getAttribute('aria-controls')).toBe('violation-panel');
        expect(panel.contains(document.activeElement)).toBeTrue();

        escape(document.activeElement!);
        fixture.detectChanges();
        expect(component.violationPanelType).toBeNull();
        expect(el.querySelector('#violation-panel')).toBeNull();
        expect(document.activeElement).toBe(check(type));
        expect(check(type).getAttribute('aria-expanded')).toBe('false');
      });
    }

    // The opener turns back into text when its count reaches 0, so the dialog has nothing to
    // return focus to. It closes, and focus goes to a control that is still there.
    it('removing the last card a list shows closes it and moves focus to the next failing check', async () => {
      const { el, fixture, store, check, component } = await judgedPage();
      const dispatch = store.dispatch as jasmine.Spy;
      check('singleton').click();
      fixture.detectChanges();
      el.querySelector<HTMLButtonElement>('.violation-panel .vp-remove-btn')!.click();
      expect(dispatch).toHaveBeenCalledWith(
        jasmine.objectContaining({ type: DeckActions.removeCard.type, cardId: 'dup' }),
      );

      // The store answers with the deck without that card.
      const withoutDup = judged(panelCards.filter((c) => c.id !== 'dup'));
      store.setState({ ...INITIAL_STATE, deck: { ...INITIAL_STATE.deck, activeDeck: withoutDup } });
      fixture.detectChanges();

      expect(component.violationPanelType).toBeNull();
      expect(el.querySelector('#violation-panel')).toBeNull();
      expect(check('singleton')).toBeNull();
      expect(document.activeElement).toBe(check('color-id'));
    });

    // Not the "Validation" caption: a phone hides it, and a hidden element cannot take
    // focus (in the running app at 375 focus fell to <body> that way). The checks group is
    // shown at every width, and the caption still names it.
    it('when no check is left failing, focus goes to the checks group named Validation', async () => {
      const { el, fixture, store, check, component } = await judgedPage();
      check('banned').click();
      fixture.detectChanges();
      const clean = judged(panelCards.filter((c) => c.id === 'ok'));
      store.setState({ ...INITIAL_STATE, deck: { ...INITIAL_STATE.deck, activeDeck: clean } });
      fixture.detectChanges();

      expect(component.violationPanelType).toBeNull();
      const group = el.querySelector<HTMLElement>('.validation-bar [role="group"]')!;
      expect(document.activeElement).toBe(group);
      expect(group.tabIndex).toBe(-1);
      const name = el.querySelector('#' + group.getAttribute('aria-labelledby'))!;
      expect(name.textContent!.trim()).toBe('Validation');
    });

    // In the running app the panel's deck subscriber saw the new deck one change-detection
    // pass before the template did: the dialog closed, focus went to the fixed check while
    // it was still a button, and then it turned to text under the focus (<body>).
    it('waits for the fixed check to turn into text before moving focus', async () => {
      const { el, fixture, store, check, component } = await judgedPage();
      check('banned').click();
      fixture.detectChanges();
      const clean = judged(panelCards.filter((c) => c.id === 'ok'));
      // The subscriber runs; the template still shows the old deck.
      (component as unknown as { closeEmptyViolationPanel(d: DeckDetailDto): void })[
        'closeEmptyViolationPanel'
      ](clean);
      fixture.detectChanges();
      expect(el.querySelector('#violation-panel')).toBeNull();

      store.setState({ ...INITIAL_STATE, deck: { ...INITIAL_STATE.deck, activeDeck: clean } });
      fixture.detectChanges();
      expect(document.activeElement).toBe(el.querySelector('.validation-bar [role="group"]'));
    });

    it('a list that still has cards stays open when the deck updates', async () => {
      const { fixture, store, check, component } = await judgedPage();
      check('singleton').click();
      fixture.detectChanges();
      store.setState({
        ...INITIAL_STATE,
        deck: { ...INITIAL_STATE.deck, activeDeck: { ...judged(panelCards) } },
      });
      fixture.detectChanges();
      expect(component.violationPanelType).toBe('singleton');
    });

    // Removing a card or any other edit sends a new deck object. The check under the
    // keyboard must be the same element afterwards, or focus drops to <body>.
    it('keeps the focused check, and its focus, when the deck is replaced by an update', async () => {
      const { fixture, store, check, component } = await judgedPage();
      const before = check('color-id');
      before.focus();
      const first = component.violationChecks(judged(panelCards));
      const updated = { ...judged(panelCards) };
      store.setState({ ...INITIAL_STATE, deck: { ...INITIAL_STATE.deck, activeDeck: updated } });
      fixture.detectChanges();
      expect(check('color-id')).toBe(before);
      expect(document.activeElement).toBe(before);
      // Worked out once per deck, not once per change detection.
      expect(component.violationChecks(updated)).toBe(component.violationChecks(updated));
      expect(component.violationChecks(updated)).not.toBe(first);
    });

    it('a check that passes is text, not a control', async () => {
      const { el, store, fixture } = await judgedPage();
      const deck = judged([makeDeckCard({ id: 'ok', oracleId: 'ok' })]);
      store.setState({
        ...INITIAL_STATE,
        deck: {
          ...INITIAL_STATE.deck,
          activeDeck: { ...deck, legality: { ...deck.legality!, cards: [] } },
        },
      });
      fixture.detectChanges();
      const singleton = el.querySelector<HTMLElement>('.cp-check.ok:not([data-check])');
      expect(singleton).not.toBeNull();
      expect(el.querySelector('button.cp-check')).toBeNull();
    });

    it('names each card in the list: its name opens it, and Remove says which card it removes', async () => {
      const { el, fixture, check } = await judgedPage();
      check('singleton').click();
      fixture.detectChanges();
      const panel = el.querySelector<HTMLElement>('#violation-panel')!;
      const remove = panel.querySelector<HTMLButtonElement>('.vp-remove-btn')!;
      // The fixture card has no details, so its name falls back to the oracle id.
      expect(remove.getAttribute('aria-label')).toBe('Remove dup from deck');
      expect(panel.querySelector('.vp-card-name')!.tagName).toBe('BUTTON');
      expect(panel.querySelector('.vp-card-name')!.textContent!.trim()).toBe('dup');
      expect(panel.querySelector('.vp-thumb')!.getAttribute('aria-hidden')).toBe('true');
      expect(panel.querySelector('.vp-close')!.getAttribute('aria-label')).toBe('Close');
    });
  });

  it('shows the illegal colours the server judged against both partners (CR 702.124c)', async () => {
    // Thrasios (G/U) + Tymna (W/B): black is legal, so Rakdos Charm (B/R) is illegal by red only.
    // Measured against the first commander alone it would wrongly read "BR".
    const { component, fixture, store } = await setup();
    const thrasios = makeDeckCard({
      id: 'thrasios',
      oracleId: 'thrasios',
      cardDetails: makeCard({ colorIdentity: [ManaColor.Green, ManaColor.Blue] }),
    });
    const tymna = makeDeckCard({
      id: 'tymna',
      oracleId: 'tymna',
      cardDetails: makeCard({ colorIdentity: [ManaColor.White, ManaColor.Black] }),
    });
    const charm = makeDeckCard({
      id: 'charm',
      oracleId: 'charm',
      cardDetails: makeCard({ colorIdentity: [ManaColor.Black, ManaColor.Red] }),
    });
    const deck: DeckDetailDto = {
      ...makeDeck([thrasios, tymna, charm], 'commander'),
      commanderOracleId: 'thrasios',
      secondaryCommanderOracleId: 'tymna',
      legality: {
        isLegal: false,
        cardCount: 3,
        issues: ['DeckSize'],
        cards: [
          {
            oracleId: 'charm',
            name: 'Rakdos Charm',
            copies: 1,
            issues: ['ColorIdentity'],
            outsideColors: [ManaColor.Red],
          },
        ],
      },
    };
    store.setState({ ...INITIAL_STATE, deck: { ...INITIAL_STATE.deck, activeDeck: deck } });
    component.violationPanelType = 'color-id';
    fixture.detectChanges();

    const notes = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('.vp-card-note'),
    ).map((n) => n.textContent?.replace(/\s+/g, ' ').trim());
    expect(notes).toEqual(['Illegal colors: R']);
  });
});

// ── tagHistory ────────────────────────────────────────────────────────────────

describe('DeckDetailComponent — tagHistory', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  it('tagHistory is empty on init when localStorage has no entry', async () => {
    const { component } = await setup();
    expect(component.tagHistory).toEqual([]);
  });

  it('tagHistory is loaded from localStorage on init', async () => {
    localStorage.setItem('mtg-tag-history', JSON.stringify(['aggro', 'combo']));
    const { component } = await setup();
    expect(component.tagHistory).toEqual(['aggro', 'combo']);
  });

  it('addTag and removeTag dispatch only the new tag list', async () => {
    const { component, store } = await setup();
    const deck = { ...makeDeck(), tags: ['combo'] };
    component.addTag(deck, 'Ramp');
    expect(store.dispatch).toHaveBeenCalledWith(
      DeckActions.updateDeckMeta({ id: 'deck-1', tags: ['combo', 'ramp'] }),
    );
    component.removeTag(deck, 'combo');
    expect(store.dispatch).toHaveBeenCalledWith(
      DeckActions.updateDeckMeta({ id: 'deck-1', tags: [] }),
    );
  });

  it('saveNotes and setSecondaryCommander dispatch only their own field', async () => {
    const { component, store } = await setup();
    component.notesDraft = 'Mulligan aggressively';
    component.saveNotes();
    expect(store.dispatch).toHaveBeenCalledWith(
      DeckActions.updateDeckMeta({ id: 'deck-1', notes: 'Mulligan aggressively' }),
    );
    component.setSecondaryCommander('partner');
    expect(store.dispatch).toHaveBeenCalledWith(
      DeckActions.updateDeckMeta({ id: 'deck-1', secondaryCommanderOracleId: 'partner' }),
    );
  });

  it('addTag saves tag to localStorage and prepends to tagHistory', async () => {
    const { component } = await setup();
    component.addTag(makeDeck(), 'ramp');
    expect(component.tagHistory[0]).toBe('ramp');
    expect(JSON.parse(localStorage.getItem('mtg-tag-history') || '[]')[0]).toBe('ramp');
  });

  it('tagHistory deduplicates: re-adding a tag moves it to front', async () => {
    localStorage.setItem('mtg-tag-history', JSON.stringify(['ramp', 'aggro']));
    const { component } = await setup();
    component.addTag(makeDeck(), 'aggro');
    expect(component.tagHistory[0]).toBe('aggro');
    expect(component.tagHistory.filter((t) => t === 'aggro')).toHaveSize(1);
  });

  it('tagHistory survives corrupt localStorage gracefully', async () => {
    localStorage.setItem('mtg-tag-history', 'not-json');
    const { component } = await setup();
    expect(component.tagHistory).toEqual([]);
  });
});

// ── The commander slot's controls ────────────────────────────────────────────
//
// Two ways the commander became unremovable, both fixed by the controls being ordinary
// visible layout rather than a hover overlay:
//
//   1. The overlay's reveal was `.cp-portrait-wrap:hover &` inside `app-deck-detail {}`,
//      which compiles to `.cp-portrait-wrap:hover app-deck-detail .cp-portrait-actions` —
//      it asks for the wrap to contain the component, so it matched nothing on any device
//      while the invisible box still swallowed every click on the card.
//   2. The oracle id outlives its card. Delete the commander from the deck and
//      `commanderCard()` returns null, the portrait falls to the empty slot, and the
//      Remove button goes with it.

describe('DeckDetailComponent — the commander slot controls', () => {
  afterEach(() => TestBed.resetTestingModule());

  function openCommanderPanel(fixture: ComponentFixture<DeckDetailComponent>, deck: DeckDetailDto) {
    const store = TestBed.inject(MockStore);
    store.setState({ ...INITIAL_STATE, deck: { ...INITIAL_STATE.deck, activeDeck: deck } });
    fixture.componentInstance.openSidePanel('commander');
    fixture.detectChanges();
  }

  const CMDR = makeDeckCard({
    id: 'c-cmdr',
    oracleId: 'o-cmdr',
    cardDetails: makeCard({ cardTypes: [CardType.Creature], supertypes: ['Legendary'] }),
  });

  // Deliberately structural only. TestBed hosts the component in a plain <div>, so the
  // "app-deck-detail .cp-portrait-actions" rules in global.scss never match here, and any
  // getComputedStyle assertion would pass whatever the stylesheet says. That the controls
  // are visible without a hover is measured in e2e, which renders the real host tag.
  it('renders all three portrait controls when a commander is set', async () => {
    const { fixture } = await setup();
    openCommanderPanel(fixture, { ...makeDeck([CMDR], 'commander'), commanderOracleId: 'o-cmdr' });

    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.cp-portrait-actions')).toBeTruthy();
    const labels = Array.from(el.querySelectorAll('.cp-portrait-actions > button')).map((b) =>
      b.textContent!.trim(),
    );
    expect(labels).toEqual(['View details', 'Change', 'Remove']);
  });

  // Remove is the danger button, and one tap must not take the commander off the deck: it
  // asks first (MtgEngine#521). Only the confirmation dispatches the null commander.
  describe('Remove', () => {
    const removeAction = DeckActions.updateDeckMeta({ id: 'deck-1', commanderOracleId: null });

    async function tapRemove() {
      const ctx = await setup();
      openCommanderPanel(ctx.fixture, {
        ...makeDeck([CMDR], 'commander'),
        commanderOracleId: 'o-cmdr',
      });
      (ctx.store.dispatch as jasmine.Spy).calls.reset();
      const el: HTMLElement = ctx.fixture.nativeElement;
      el.querySelector<HTMLButtonElement>('.cp-clear-btn-overlay')!.click();
      ctx.fixture.detectChanges();
      // The dialog re-parents itself to <body>.
      const dialog = () => document.querySelector<HTMLElement>('app-confirm-dialog [role]');
      return { ...ctx, dialog };
    }

    it('sends nothing on the first tap and asks which commander it would remove', async () => {
      const { store, dialog } = await tapRemove();
      expect(store.dispatch).not.toHaveBeenCalledWith(removeAction);
      expect(dialog()!.getAttribute('role')).toBe('alertdialog');
      expect(dialog()!.textContent).toContain('Remove commander?');
    });

    it('dispatches updateDeckMeta with a null commander once confirmed', async () => {
      const { fixture, store, dialog } = await tapRemove();
      document.querySelector<HTMLButtonElement>('app-confirm-dialog .confirm-ok')!.click();
      fixture.detectChanges();
      expect(store.dispatch).toHaveBeenCalledWith(removeAction);
      expect(dialog()).toBeNull();
    });

    it('keeps the commander when the question is cancelled', async () => {
      const { fixture, store, dialog } = await tapRemove();
      document.querySelector<HTMLButtonElement>('app-confirm-dialog .confirm-cancel')!.click();
      fixture.detectChanges();
      expect(store.dispatch).not.toHaveBeenCalledWith(removeAction);
      expect(dialog()).toBeNull();
    });
  });

  // Reported, and right: a slot showing no commander must not offer to remove one. A
  // `commanderOracleId` pointing at a card the deck no longer holds is stale data, not a
  // commander, and it is replaced by picking a new one through the placeholder.
  it('offers no controls in the empty slot, even when the deck still names a commander', async () => {
    const { fixture } = await setup();
    openCommanderPanel(fixture, {
      ...makeDeck([], 'commander'),
      commanderOracleId: 'orphaned-oracle',
    });

    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.cp-no-cmdr')!.textContent)
      .withContext('the portrait falls back to the plain empty slot')
      .toContain('Click or drop');
    expect(el.querySelector('.cp-empty-actions'))
      .withContext('nothing to remove when nothing is there')
      .toBeNull();
    expect(el.querySelector('.cp-clear-stale-btn')).toBeNull();
  });

  /** The validation pill labelled exactly "Commander" (the others carry counts). */
  function commanderPill(el: HTMLElement): HTMLElement {
    return Array.from(el.querySelectorAll<HTMLElement>('.cp-check')).find(
      (p) => p.textContent!.trim() === 'Commander',
    )!;
  }

  // The server judges the designation (#129, CR 903.5a); the pill shows its verdict and why.
  it('the validation bar fails Commander when the named card is not in the deck', async () => {
    const { fixture } = await setup();
    openCommanderPanel(fixture, {
      ...makeDeck([], 'commander'),
      commanderOracleId: 'orphaned-oracle',
      legality: { isLegal: false, cardCount: 0, issues: ['CommanderNotInDeck'], cards: [] },
    });

    const pill = commanderPill(fixture.nativeElement);
    expect(pill.classList)
      .withContext('an oracle id with no card behind it is not a commander')
      .toContain('bad');
    expect(pill.classList).not.toContain('ok');
    expect(pill.title).toBe('The commander is not in the main deck.');
  });

  it('the validation bar passes Commander when the card is in the deck', async () => {
    const { fixture } = await setup();
    openCommanderPanel(fixture, {
      ...makeDeck([CMDR], 'commander'),
      commanderOracleId: 'o-cmdr',
    });

    expect(commanderPill(fixture.nativeElement).classList).toContain('ok');
  });

  // The placeholder is the only way in. A separate 'Add Commander' button beside it was a
  // second control for the same action, which reads as a second action.
  it('offers no button at all when no commander is set', async () => {
    const { fixture } = await setup();
    openCommanderPanel(fixture, makeDeck([], 'commander'));
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.cp-no-cmdr'))
      .withContext('the clickable placeholder is what adds a commander')
      .toBeTruthy();
    expect(el.querySelector('.cp-empty-actions'))
      .withContext('and nothing else is offered alongside it')
      .toBeNull();
  });
});

describe('Publication draft restoration', () => {
  it('keeps a description when the publication dialog is cancelled and reopened', async () => {
    localStorage.setItem(
      'auth_token',
      'x.' + btoa(JSON.stringify({ sub: 'publish-owner' })) + '.x',
    );
    const { component, fixture } = await setup();
    component.openPublishModal();
    component.publishDescription = 'Keep this publication description';
    component.closePublishModal();
    component.openPublishModal();
    expect(component.publishDescription).toBe('Keep this publication description');
    fixture.destroy();
    localStorage.removeItem('auth_token');
    localStorage.removeItem('compleat.draft.v1.publish-owner.publish.deck-1');
  });
});

// ── Keyboard and screen readers (MtgEngine#92) ───────────────────────────────

describe('DeckDetailComponent — keyboard and screen readers', () => {
  afterEach(() => TestBed.resetTestingModule());

  async function page(deck: DeckDetailDto = makeDeck([], 'commander')) {
    const ctx = await setup();
    ctx.store.setState({ ...INITIAL_STATE, deck: { ...INITIAL_STATE.deck, activeDeck: deck } });
    ctx.fixture.detectChanges();
    return { ...ctx, el: ctx.fixture.nativeElement as HTMLElement };
  }
  const press = (target: Element, key: string) =>
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

  it('Publish opens a labelled dialog at the description; Escape closes it back to Publish', async () => {
    const { el, fixture, component } = await page();
    const opener = el.querySelector<HTMLButtonElement>('button.publish-btn')!;
    opener.focus();
    opener.click();
    fixture.detectChanges();

    const dialog = el.querySelector<HTMLElement>('.publish-modal')!;
    expect(dialog.getAttribute('role')).toBe('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(
      el.querySelector('#' + dialog.getAttribute('aria-labelledby'))!.textContent!.trim(),
    ).toBe('Publish to Forum');
    const description = dialog.querySelector('textarea')!;
    expect(description.getAttribute('aria-label')).toBe('Description');
    expect(document.activeElement).toBe(description);

    press(description, 'Escape');
    fixture.detectChanges();
    expect(component.showPublishModal).toBeFalse();
    expect(document.activeElement).toBe(opener);
  });

  it('the format picker is a menu: focus goes in, arrows move, Escape closes it back to its button', async () => {
    const { el, fixture, component } = await page();
    const trigger = el.querySelector<HTMLButtonElement>('.format-btn')!;
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu');
    // Starts with the label it shows, so voice control can say "CMDR" (WCAG 2.5.3).
    expect(trigger.textContent!.trim()).toBe('CMDR');
    expect(trigger.getAttribute('aria-label')).toBe('CMDR: Commander format');
    trigger.click();
    fixture.detectChanges();

    const menu = el.querySelector<HTMLElement>('#format-menu')!;
    expect(menu.getAttribute('role')).toBe('menu');
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    // One format is chosen of many: radio items, the chosen one checked.
    const items = Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitemradio"]'));
    expect(menu.querySelectorAll('[aria-current]').length).toBe(0);
    expect(items.map((i) => i.textContent!.trim())).toEqual([
      'No Format',
      'Commander',
      'Brawl',
      'Oathbreaker',
      'Standard',
      'Pioneer',
      'Modern',
      'Legacy',
      'Vintage',
      'Pauper',
    ]);
    expect(items.map((i) => i.getAttribute('aria-checked'))).toEqual([
      'false',
      'true',
      'false',
      'false',
      'false',
      'false',
      'false',
      'false',
      'false',
      'false',
    ]);
    expect(document.activeElement).toBe(items[0]);
    press(document.activeElement!, 'ArrowDown');
    expect(document.activeElement).toBe(items[1]);

    press(document.activeElement!, 'Escape');
    fixture.detectChanges();
    expect(component.showFormatMenu).toBeFalse();
    expect(document.activeElement).toBe(trigger);
  });

  it('names the format button in words, also when the deck has no format', async () => {
    const { el } = await page(makeDeck([], null));
    const button = el.querySelector('.format-btn')!;
    expect(button.textContent!.trim()).toBe('FORMAT');
    expect(button.getAttribute('aria-label')).toBe('FORMAT: none chosen');
  });

  it('choosing a format closes the menu, sends that format, and leaves focus on the button', async () => {
    const { el, fixture, component, store } = await page();
    const trigger = el.querySelector<HTMLButtonElement>('.format-btn')!;
    trigger.click();
    fixture.detectChanges();
    const modern = Array.from(
      el.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'),
    ).find((i) => i.textContent!.trim() === 'Modern')!;
    modern.focus();
    modern.click();
    fixture.detectChanges();
    expect(store.dispatch).toHaveBeenCalledWith(
      DeckActions.updateDeckMeta({ id: 'deck-1', format: 'modern' }),
    );
    expect(component.showFormatMenu).toBeFalse();
    expect(document.activeElement).toBe(trigger);
  });

  it('gives every icon-only control in the header a name', async () => {
    const { el } = await page({ ...makeDeck([], 'commander'), tags: ['tokens'] });
    expect(el.querySelector('.rename-btn')!.getAttribute('aria-label')).toBe('Rename deck');
    expect(el.querySelector('.deck-tag-remove')!.getAttribute('aria-label')).toBe(
      'Remove tag tokens',
    );
    const cover = el.querySelector<HTMLElement>('.vbar-cover')!;
    expect(cover.tagName).toBe('BUTTON');
    expect(cover.getAttribute('aria-label')).toBe('Set a cover image');
  });

  it('the sort reset warning is an alert dialog that Escape cancels', async () => {
    const { fixture, component } = await page();
    component.showSortResetModal = true;
    fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
    fixture.detectChanges();
    // The shared confirm dialog re-parents itself to <body>.
    const dialog = document.querySelector<HTMLElement>('[role="alertdialog"]')!;
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(
      document.getElementById(dialog.getAttribute('aria-labelledby')!)!.textContent!.trim(),
    ).toBe('Reset Layout?');
    expect(dialog.contains(document.activeElement)).toBeTrue();
    press(document.activeElement!, 'Escape');
    fixture.detectChanges();
    expect(component.showSortResetModal).toBeFalse();
  });
});

// ── Touch quantity sheet and keyboard open (MtgEngine#244, #258) ─────────────

describe('DeckDetailComponent — tiles by touch and by keyboard', () => {
  afterEach(() => {
    localStorage.removeItem('deck-layout-free-deck-1');
    TestBed.resetTestingModule();
  });

  const BOLT = makeDeckCard({
    id: 'bolt',
    oracleId: 'o-bolt',
    cardDetails: makeCard({ name: 'Lightning Bolt', cardTypes: [CardType.Instant] }),
  });
  const touch = () => new PointerEvent('click', { pointerType: 'touch', bubbles: true });
  const mouse = () => new PointerEvent('click', { pointerType: 'mouse', bubbles: true, detail: 1 });
  const key = () => new MouseEvent('click', { bubbles: true, detail: 0 });

  async function page(view: 'visual' | 'free' | 'list' = 'visual', deck = makeDeck([BOLT])) {
    const ctx = await setup();
    ctx.store.setState({ ...INITIAL_STATE, deck: { ...INITIAL_STATE.deck, activeDeck: deck } });
    if (view !== 'visual') ctx.component.setViewMode(view, deck);
    ctx.fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
    ctx.fixture.detectChanges();
    const el = ctx.fixture.nativeElement as HTMLElement;
    const sheet = () => document.querySelector<HTMLElement>('.qty-sheet[role=dialog]');
    const update = (d: DeckDetailDto) => {
      ctx.store.setState({ ...INITIAL_STATE, deck: { ...INITIAL_STATE.deck, activeDeck: d } });
      ctx.fixture.detectChanges();
    };
    const fire = (target: Element, e: Event) => {
      target.dispatchEvent(e);
      ctx.fixture.detectChanges();
    };
    return { ...ctx, el, sheet, update, fire };
  }

  it('one touch tap on a visual tile raises the sheet with that card’s controls', async () => {
    const { el, sheet, fire } = await page();
    fire(el.querySelector('.visual-card .ct-art')!, touch());
    expect(sheet()?.querySelector('.qty-sheet-title')?.textContent?.trim()).toBe('Lightning Bolt');
    expect(
      Array.from(sheet()!.querySelectorAll('.ctrl-btn')).map((b) => b.getAttribute('aria-label')),
    ).toEqual(['Remove one Lightning Bolt', 'Add one Lightning Bolt']);
    expect(sheet()!.querySelector('.ctrl-label')!.textContent!.trim()).toBe('1');
    expect(el.querySelector('.visual-card.has-info'))
      .withContext('no description overlay under the sheet')
      .toBeNull();
  });

  // A tap focuses nothing; the sheet hands focus back to whatever had it when it closes.
  it('the tap focuses the tapped card, so closing the sheet returns focus to it', async () => {
    const { el, sheet, fire } = await page();
    fire(el.querySelector('.visual-card .ct-art')!, touch());
    expect(sheet()!.contains(document.activeElement)).withContext('the sheet has focus').toBeTrue();
    fire(sheet()!, new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(sheet()).toBeNull();
    expect(document.activeElement).toBe(el.querySelector('.visual-card .card-open'));
  });

  it('a mouse click still toggles the description, with no sheet', async () => {
    const { el, sheet, fire } = await page();
    fire(el.querySelector('.visual-card .ct-art')!, mouse());
    expect(sheet()).toBeNull();
    expect(el.querySelector('.visual-card.has-info')).not.toBeNull();
  });

  it('the sheet’s + and − change the tapped card', async () => {
    const { component, el, sheet, fire } = await page();
    const inc = spyOn(component, 'increment');
    const dec = spyOn(component, 'decrement');
    fire(el.querySelector('.visual-card .ct-art')!, touch());
    sheet()!.querySelector<HTMLButtonElement>('[aria-label="Add one Lightning Bolt"]')!.click();
    sheet()!.querySelector<HTMLButtonElement>('[aria-label="Remove one Lightning Bolt"]')!.click();
    expect(inc).toHaveBeenCalledOnceWith(jasmine.objectContaining({ id: 'bolt' }));
    expect(dec).toHaveBeenCalledOnceWith(jasmine.objectContaining({ id: 'bolt' }));
  });

  it('on a free-layout tile the sheet edits that column', async () => {
    const { component, el, sheet, fire } = await page('free');
    const inc = spyOn(component, 'freeIncrement');
    const tile = el.querySelector('.free-card .ct-art')!;
    fire(tile, touch());
    const colId = component.qtySheet!.colId;
    expect(colId).withContext('the tapped tile’s column').toBe(component.freeColumns[0].id);
    sheet()!.querySelector<HTMLButtonElement>('[aria-label="Add one Lightning Bolt"]')!.click();
    expect(inc).toHaveBeenCalledOnceWith(jasmine.objectContaining({ id: 'bolt' }), colId!);
  });

  it('the count follows the deck, and the sheet closes when the last copy goes', async () => {
    const { sheet, update, fire, el } = await page();
    fire(el.querySelector('.visual-card .ct-art')!, touch());
    // Another card ahead of it in the deck: the sheet follows its own card, not the first.
    const OTHER = makeDeckCard({
      id: 'other',
      oracleId: 'o-other',
      quantity: 7,
      cardDetails: makeCard({ name: 'Opt', cardTypes: [CardType.Instant] }),
    });
    update(makeDeck([OTHER, { ...BOLT, quantity: 3 }]));
    expect(sheet()!.querySelector('.qty-sheet-title')!.textContent!.trim()).toBe('Lightning Bolt');
    expect(sheet()!.querySelector('.ctrl-label')!.textContent!.trim()).toBe('3');
    update(makeDeck([OTHER]));
    expect(sheet()).withContext('its own card left; the other one is no reason to stay').toBeNull();
    update(makeDeck([]));
    expect(sheet()).toBeNull();
    update(makeDeck([BOLT]));
    expect(sheet()).withContext('an undo does not reopen it').toBeNull();
  });

  it('Card details swaps the sheet for the card modal on that slot', async () => {
    const { component, el, sheet, fire } = await page();
    const open = spyOn(component, 'openCard');
    fire(el.querySelector('.visual-card .ct-art')!, touch());
    const slot = component.qtySheet!.slotKey;
    sheet()!.querySelector<HTMLButtonElement>('.qty-sheet-details')!.click();
    expect(component.qtySheet).toBeNull();
    expect(open).toHaveBeenCalledOnceWith(jasmine.objectContaining({ id: 'bolt' }), slot);
  });

  it('Card details with no sheet open does nothing', async () => {
    const { component } = await page();
    const open = spyOn(component, 'openCard');
    component.openCardFromSheet();
    expect(open).not.toHaveBeenCalled();
  });

  // MtgEngine#258: one named stop per card, in every view, with nothing nested inside it.
  const views: {
    view: 'visual' | 'free' | 'list';
    text?: boolean;
    row: string;
    slot: (c: DeckDetailComponent) => [string] | [];
  }[] = [
    {
      view: 'visual',
      row: '.visual-card',
      slot: (c) => [`${c.getGroups(makeDeck([BOLT]))[0].key}/0`],
    },
    { view: 'free', row: '.free-card', slot: (c) => [`${c.freeColumns[0].id}/0`] },
    { view: 'free', text: true, row: '.list-row', slot: (c) => [`${c.freeColumns[0].id}/0`] },
    // A list row opens the card itself, with no tile slot to flip.
    { view: 'list', row: '.list-drag-row', slot: () => [] },
  ];
  for (const { view, text, row, slot } of views) {
    it(`Enter on a ${view}${text ? ' text' : ''} card opens its details`, async () => {
      const { component, el, sheet, fire, fixture } = await page(view);
      if (text) {
        component.setTextStyle(true);
        fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
        fixture.detectChanges();
      }
      const open = spyOn(component, 'openCard');
      const button = el.querySelector<HTMLButtonElement>(`${row} .card-open`)!;
      expect(button.getAttribute('aria-label')).toBe('Lightning Bolt');
      expect(button.children.length).withContext('nothing nested inside it').toBe(0);

      fire(button, key());
      expect(open).toHaveBeenCalledOnceWith(
        jasmine.objectContaining({ id: 'bolt' }),
        ...slot(component),
      );
      expect(sheet()).toBeNull();
      expect(el.querySelector('.has-info')).withContext('no description overlay').toBeNull();
    });
  }

  // The open button covers the art and the row, and every reorder drag ignores a press on a
  // button. A real hit test, so the press lands wherever a mouse would land it.
  const drags: {
    view: 'visual' | 'free' | 'list';
    point: string;
    dragging: (c: DeckDetailComponent) => string | null;
    expected: (c: DeckDetailComponent) => string;
  }[] = [
    {
      view: 'visual',
      point: '.visual-card .card-open',
      dragging: (c) => c.stackDragGroupKey,
      expected: (c) => c.getGroups(makeDeck([BOLT]))[0].key,
    },
    {
      view: 'free',
      point: '.free-card .card-open',
      dragging: (c) => c.dragCardId,
      expected: () => 'bolt',
    },
    {
      view: 'list',
      point: '.list-drag-row .card-name span',
      dragging: (c) => c.listDragGroupKey,
      expected: (c) => c.getGroups(makeDeck([BOLT]))[0].key,
    },
  ];
  /** Resolves true once no reorder-drag ghost (`.drag-ghost`) is left in the body. */
  async function dragGhostGone(): Promise<boolean> {
    const ghost = () => document.querySelector('body > .drag-ghost');
    for (let waited = 0; ghost() && waited < 1000; waited += 20) {
      await new Promise((r) => setTimeout(r, 20));
    }
    return !ghost();
  }

  for (const { view, point, dragging, expected } of drags) {
    it(`a mouse press on a ${view} card, over its open button, starts the reorder drag`, async () => {
      const { component, el } = await page(view);
      const target = el.querySelector<HTMLElement>(point)!;
      target.scrollIntoView({ block: 'center' });
      const r = target.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      const hit = document.elementFromPoint(x, y)!;
      expect(hit.closest('button'))
        .withContext('the press lands on the card, not a button')
        .toBeNull();

      const at = (type: string, dx: number) =>
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          clientX: x + dx,
          clientY: y + dx,
          button: 0,
          pointerType: 'mouse',
          isPrimary: true,
        });
      hit.dispatchEvent(at('pointerdown', 0));
      window.dispatchEvent(at('pointermove', 60));
      try {
        expect(dragging(component)).toBe(expected(component));
        // The picked-up card is drawn on the drag layer, over every sheet, dialog and toast
        // ($z-drag in styles/_layers.scss; MtgEngine#706).
        const ghost = document.querySelector<HTMLElement>('body > .drag-ghost');
        expect(ghost).withContext('the picked-up card follows the pointer').not.toBeNull();
        expect(Number(getComputedStyle(ghost!).zIndex)).toBeGreaterThan(1700);
      } finally {
        window.dispatchEvent(at('pointercancel', 60));
        // The cancelled drag's ghost glides back and removes itself on a timer; wait for
        // that, or it outlives this spec and lands in whichever spec runs next.
        await expectAsync(dragGhostGone()).toBeResolvedTo(true);
      }
    });
  }

  // The button that opened the sheet survives the edit and takes focus back on close.
  it('closing the sheet after an edit returns focus to the original free tile', async () => {
    const { el, sheet, fire, update } = await page('free');
    fire(el.querySelector('.free-card .ct-art')!, touch());
    const before = el.querySelector('.free-card .card-open')!;
    update(makeDeck([{ ...BOLT, quantity: 2 }]));
    expect(before.isConnected).toBeTrue();

    fire(sheet()!, new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(sheet()).toBeNull();
    expect(document.activeElement).toBe(before);
  });
});

// ── Build: one toggle in, the same toggle out (MtgEngine#446) ────────────────

describe('DeckDetailComponent — Build toggle', () => {
  let fixture: ComponentFixture<DeckDetailComponent>;
  let component: DeckDetailComponent;
  let store: MockStore;

  beforeEach(async () => {
    // Build is remembered per device; every case starts on the board.
    localStorage.removeItem('deck-swap-mode');
    ({ fixture, component, store } = await setup([breakpoints(signal(false))]));
    // On the page, so focus and layout are real.
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
  });

  afterEach(() => {
    // An overridden selector is memoised module-wide; later suites need the real one.
    store.resetSelectors();
    fixture.nativeElement.remove();
    localStorage.removeItem('deck-swap-mode');
    TestBed.resetTestingModule();
  });

  /**
   * Presses the header toggle, then renders the way the app does: the board is drawn first
   * and the after-render work (where focus moves) runs after it. (A DOM click here would
   * tick the application before the fixture, which is not attached to it, had redrawn.)
   */
  const leave = () => {
    fixture.debugElement.query(By.css('app-deck-build')).triggerEventHandler('closed');
    fixture.detectChanges();
    TestBed.inject(ApplicationRef).tick();
  };

  const toggles = (): HTMLButtonElement[] =>
    Array.from(fixture.nativeElement.querySelectorAll('app-build-toggle button'));
  const entry = () => toggles()[0];
  const exit = () =>
    fixture.nativeElement.querySelector('.side-list-header button:last-child') as HTMLButtonElement;
  const enter = () => {
    entry().click();
    fixture.detectChanges();
  };

  it('shows both boards with a labelled Close Build exit and a working Find cards action', () => {
    enter();
    const host: HTMLElement = fixture.nativeElement;
    const build = host.querySelector('app-deck-build');
    expect(build?.textContent).toContain('Main is empty.');
    expect(build?.textContent).toContain('Close Build');
    const find = Array.from(build?.querySelectorAll('button') ?? []).find(
      (btn) => btn.textContent?.trim() === 'Find cards',
    );
    find?.click();
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Search cards');
  });

  it('enters from a labelled toggle that is not pressed', () => {
    expect(entry().textContent!.trim()).toBe('Build');
    expect(entry().getAttribute('aria-pressed')).toBe('false');
    enter();
    expect(component.swapMode).toBeTrue();
  });

  it('leaves through Close Build at the control height', () => {
    enter();
    expect(exit().textContent!.trim()).toBe('Close Build');
    const ctlH = parseFloat(getComputedStyle(exit()).getPropertyValue('--ctl-h'));
    expect(exit().getBoundingClientRect().height).toBe(ctlH);
  });

  /** The bar at a given width, whatever the test window's own width is. */
  const withBar = (css: string, run: () => void) => {
    const style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);
    try {
      run();
    } finally {
      style.remove();
    }
  };
  const WIDE = '.cgf-clusters { display: contents !important; }';
  // A phone folds the bar's controls into a closed menu, where nothing can take focus.
  const FOLDED =
    '.cgf-clusters { display: none !important; } .cgf-menu-btn { display: flex !important; }';

  it('returns focus to the toolbar toggle that opened Build', () => {
    withBar(WIDE, () => {
      entry().focus();
      enter();
      TestBed.inject(ApplicationRef).tick();
      expect(document.activeElement).toBe(
        fixture.nativeElement.querySelector('app-deck-build .tools input'),
      );
      exit().focus();
      leave();

      expect(component.swapMode).toBeFalse();
      expect(toggles().length).toBe(1);
      expect(document.activeElement).toBe(entry());
    });
  });

  it('returns focus to the bar menu when the toggle is folded into it', () => {
    withBar(FOLDED, () => {
      enter();
      leave();
      expect(document.activeElement).toBe(fixture.nativeElement.querySelector('.cgf-menu-btn'));
    });
  });

  it('leaves Build quietly when neither the toggle nor the bar menu is on the page', () => {
    const errors = spyOn(TestBed.inject(ErrorHandler), 'handleError');
    enter();
    // The deck has gone (deleted elsewhere), taking the bar's projected toggle with it.
    store.overrideSelector(selectActiveDeck, null);
    store.refreshState();
    fixture.detectChanges();
    fixture.nativeElement.querySelector('.cgf-menu-btn')?.remove();

    component.toggleSwapMode();
    fixture.detectChanges();
    TestBed.inject(ApplicationRef).tick();

    expect(component.swapMode).toBeFalse();
    expect(toggles().length).toBe(0);
    expect(errors).not.toHaveBeenCalled();
  });
});

describe('DeckDetailComponent — Commander board controls', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  async function commanderBoard() {
    const { component, fixture, store } = await setup([breakpoints(signal(false))]);
    spyOnProperty(component, 'isPhone').and.returnValue(true);
    const activeDeck = makeDeck([makeDeckCard({ cardDetails: makeCard() })], 'commander');
    store.setState({ ...INITIAL_STATE, deck: { ...INITIAL_STATE.deck, activeDeck } });
    fixture.detectChanges();
    return { component, fixture, root: fixture.nativeElement as HTMLElement, activeDeck };
  }

  it('lets a View control take a tap over Add Cards in each layout', async () => {
    const { component, fixture, root, activeDeck } = await commanderBoard();
    const frame = await styledFrame(375, 667);
    const { doc } = frame;
    try {
      doc.documentElement.style.setProperty('--font-body', 'DejaVu Sans');
      doc.documentElement.style.setProperty('--font-display', 'DejaVu Sans');
      for (const mode of ['visual', 'list', 'free'] as const) {
        component.setViewMode(mode, activeDeck);
        fixture.detectChanges();
        const host = mountStyled(frame, 'app-deck-detail', root.innerHTML);
        const panel = host.querySelector<HTMLElement>('.cgf-clusters')!;
        const area = host.querySelector<HTMLElement>('.groups-area')!;
        const add = host.querySelector('.vbar-add-btn')!.getBoundingClientRect();
        const trigger = host.querySelector('.cgf-menu-btn')!;
        // Reproduce the 207px of room measured on the SE, independent of Karma's viewport.
        panel.style.setProperty('--cgf-menu-room', '207px');
        panel.classList.add('is-open', 'opens-up');
        for (const animation of doc.getAnimations()) animation.cancel();
        // This copy of the markup has no live placeMenu() or board scroll listener.
        panel.style.setProperty(
          '--cgf-menu-bottom',
          667 - trigger.getBoundingClientRect().top + 8 + 'px',
        );
        // An inline-size container can trap fixed descendants in older Safari.
        const bar = host.querySelector('.filter-bar')!;
        expect(frame.win.getComputedStyle(area).containerType).withContext(mode).toBe('normal');
        expect(frame.win.getComputedStyle(bar).containerType)
          .withContext(mode + ' up')
          .toBe('normal');
        expect(trigger.getBoundingClientRect().top - panel.getBoundingClientRect().bottom)
          .withContext(mode + ' above')
          .toBeCloseTo(8, 1);
        const chip = Array.from(panel.querySelectorAll('button')).find((button) => {
          const box = button.getBoundingClientRect();
          const x = box.left + box.width / 2;
          return box.width && x > add.left && x < add.right;
        })!;
        expect(chip).withContext(mode).toBeDefined();
        const box = chip.getBoundingClientRect();
        panel.scrollTop += box.top + box.height / 2 - (add.top + add.height / 2);
        const target = chip.getBoundingClientRect();
        const x = target.left + target.width / 2;
        const y = target.top + target.height / 2;
        expect(y).withContext(mode).toBeGreaterThan(add.top);
        expect(y).withContext(mode).toBeLessThan(add.bottom);
        const hit = doc.elementFromPoint(x, y);
        expect(chip.contains(hit))
          .withContext(mode + ' hit ' + hit?.className)
          .toBeTrue();

        // A menu opened below can also cross the checks as the board scrolls.
        panel.classList.remove('opens-up');
        host.querySelector<HTMLElement>('.groups-list')!.style.minHeight = '1000px';
        panel.style.setProperty(
          '--cgf-menu-top',
          trigger.getBoundingClientRect().bottom + 8 + 'px',
        );
        area.scrollTop = chip.getBoundingClientRect().top - add.top;
        panel.style.setProperty(
          '--cgf-menu-top',
          trigger.getBoundingClientRect().bottom + 8 + 'px',
        );
        const scrolled = chip.getBoundingClientRect();
        expect(frame.win.getComputedStyle(bar).containerType)
          .withContext(mode + ' down')
          .toBe('normal');
        expect(panel.getBoundingClientRect().top - trigger.getBoundingClientRect().bottom)
          .withContext(mode + ' below')
          .toBeCloseTo(8, 1);
        const after = doc.elementFromPoint(x, scrolled.top + scrolled.height / 2);
        expect(chip.contains(after))
          .withContext(mode + ' scrolled hit ' + after?.className)
          .toBeTrue();
        host.remove();
      }
    } finally {
      frame.frame.remove();
    }
  });

  it('keeps the phone tool strip the same width when Add Cards opens', async () => {
    const { root, fixture } = await commanderBoard();
    const frame = await styledFrame(375, 667);
    try {
      // Emulate the phone's overlay scrollbar in desktop Chrome.
      const style = frame.doc.createElement('style');
      style.textContent = 'app-deck-detail .groups-area { scrollbar-width: none; }';
      frame.doc.head.appendChild(style);
      const host = mountStyled(frame, 'app-deck-detail', root.innerHTML);
      const width = () =>
        host.querySelector('.board-row .vbar-panel-btns')!.getBoundingClientRect().width;
      expect(width()).toBe(343);
      root.querySelector<HTMLButtonElement>('.vbar-add-btn')!.click();
      fixture.detectChanges();
      host.innerHTML = root.innerHTML;
      expect(host.querySelector('.groups-area.is-panel-open')).not.toBeNull();
      expect(width()).toBe(343);
    } finally {
      frame.frame.remove();
    }
  });
});

// ── board switch and drawer buttons on a short landscape screen (MtgEngine#555) ──────────

describe('DeckDetailComponent — board tools on a short landscape screen', () => {
  afterEach(() => TestBed.resetTestingModule());

  /** The page with the short-landscape question answered by a switch the test holds. */
  async function render(shortLandscape: boolean) {
    const isShortLandscape = signal(shortLandscape);
    const { fixture } = await setup([breakpoints(isShortLandscape)]);
    const el = fixture.nativeElement as HTMLElement;
    /** The titles of the boards and the drawer buttons inside `scope`, in document order. */
    const tools = (scope: string) =>
      Array.from(el.querySelectorAll<HTMLElement>(`${scope} :is(.board-tab, .tool-btn)`)).map(
        (b) => b.title,
      );
    return { fixture, el, isShortLandscape, tools };
  }

  const ALL = [
    'View main deck cards',
    'View sideboard cards',
    'View maybeboard cards',
    // No format: the drawer holds notes (MtgEngine#844).
    'Stats',
    'Notes',
    'Mana analysis',
    'Card suggestions',
    'Refine deck',
  ];

  it('keeps the board switch and the drawer buttons above the cards on any other screen', async () => {
    const { tools } = await render(false);
    expect(tools('.groups-area .board-row')).toEqual(ALL);
    expect(tools('.detail-header')).toEqual([]);
  });

  it('moves them into the header rail, after Export and Publish, on a short landscape screen', async () => {
    const { el, tools } = await render(true);
    expect(tools('.detail-header')).toEqual(ALL);
    expect(el.querySelector('.board-row')).toBeNull();
    // After the header's own actions: the rail reads back, name, actions, then the boards.
    const [switcher, buttons] = Array.from(el.querySelector('.detail-header')!.children).slice(-2);
    expect(switcher.tagName).toBe('APP-BOARD-SWITCH');
    expect(buttons.classList).toContain('vbar-panel-btns');
    expect(switcher.previousElementSibling!.classList).toContain('header-actions');
  });

  it('leaves them out of the rail in swap mode, where the side list carries the boards', async () => {
    const { fixture, tools } = await render(true);
    fixture.componentInstance.swapMode = true;
    fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
    fixture.detectChanges();
    expect(tools('.detail-header')).toEqual([]);
  });

  it('follows the screen when it turns', async () => {
    const { fixture, isShortLandscape, tools } = await render(false);
    isShortLandscape.set(true);
    fixture.detectChanges();
    expect(tools('.detail-header')).toEqual(ALL);
    isShortLandscape.set(false);
    fixture.detectChanges();
    expect(tools('.groups-area .board-row')).toEqual(ALL);
    expect(tools('.detail-header')).toEqual([]);
  });

  /** Turns the screen, then renders as the app does: the board, then the after-render work. */
  function turn(
    fixture: ComponentFixture<DeckDetailComponent>,
    isShortLandscape: { set(on: boolean): void },
    on: boolean,
  ) {
    isShortLandscape.set(on);
    fixture.detectChanges();
    TestBed.inject(ApplicationRef).tick();
  }

  /** One frame: what `forgetToolFocus` waits for before it forgets a blurred button. */
  const frame = () => new Promise((done) => requestAnimationFrame(done));

  it('keeps focus on the focused board or drawer button as it moves, both ways', async () => {
    const { fixture, el, isShortLandscape } = await render(false);
    el.querySelector<HTMLElement>('.board-row .board-tab[title="View sideboard cards"]')!.focus();
    turn(fixture, isShortLandscape, true);
    expect(document.activeElement).toBe(
      el.querySelector('.detail-header .board-tab[title="View sideboard cards"]'),
    );
    // From one button to another, and a frame later: the move is remembered, not forgotten.
    el.querySelector<HTMLElement>('.detail-header .tool-btn[title="Mana analysis"]')!.focus();
    await frame();
    turn(fixture, isShortLandscape, false);
    expect(document.activeElement).toBe(
      el.querySelector('.board-row .tool-btn[title="Mana analysis"]'),
    );
  });

  it('does not pull focus back to a button the user had left', async () => {
    const { fixture, el, isShortLandscape } = await render(false);
    const stats = el.querySelector<HTMLElement>('.board-row .tool-btn[title="Stats"]')!;
    stats.focus();
    stats.blur();
    await frame();
    turn(fixture, isShortLandscape, true);
    expect(document.activeElement).toBe(document.body);
  });

  it('leaves focus where the page put it while the buttons moved', async () => {
    const { fixture, el, isShortLandscape } = await render(false);
    el.querySelector<HTMLElement>('.board-row .tool-btn[title="Stats"]')!.focus();
    // A dialog, outside the page, taking focus in the same pass as the turn.
    const dialog = document.body.appendChild(document.createElement('button'));
    try {
      dialog.focus();
      turn(fixture, isShortLandscape, true);
      expect(document.activeElement).toBe(dialog);
    } finally {
      dialog.remove();
    }
  });

  it('lets focus go quietly when the focused button leaves with no twin (swap mode)', async () => {
    const { fixture, el } = await render(true);
    const errors = spyOn(TestBed.inject(ErrorHandler), 'handleError');
    el.querySelector<HTMLElement>('.detail-header .tool-btn[title="Stats"]')!.focus();
    fixture.componentInstance.swapMode = true;
    fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
    fixture.detectChanges();
    TestBed.inject(ApplicationRef).tick();
    expect(el.querySelector('.tool-btn[title="Stats"]')).toBeNull();
    expect(errors).not.toHaveBeenCalled();
  });

  it('a drawer button in the rail still opens its drawer', async () => {
    const { fixture, el } = await render(true);
    const component = fixture.componentInstance;
    el.querySelector<HTMLButtonElement>('.detail-header .tool-btn[title="Stats"]')!.click();
    fixture.detectChanges();
    expect(component.showSidePanel).toBeTrue();
    expect(component.sideTab).toBe('stats');
    expect(el.querySelector('.detail-header .tool-btn[title="Stats"]')!.classList).toContain(
      'is-active',
    );
  });
});

// ── a phone's header draws Add Cards and Format on the back button's row (MtgEngine#844) ──

describe('DeckDetailComponent — the phone header', () => {
  afterEach(() => TestBed.resetTestingModule());

  async function render(phone: boolean, format: string | null = 'modern') {
    const isPhone = signal(phone);
    const { fixture, store } = await setup([breakpoints(signal(false), isPhone)]);
    store.setState({
      ...INITIAL_STATE,
      deck: { ...INITIAL_STATE.deck, activeDeck: { ...makeDeck([]), format }, loading: false },
    });
    fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    /** Back, Add Cards, Format and Export, in the order Tab meets them. */
    const order = () =>
      Array.from(
        el.querySelectorAll<HTMLElement>(
          '.detail-header :is(.back-btn, .header-add-btn, .format-btn, .export-btn)',
        ),
      ).map((b) => b.classList.item(b.classList.contains('add-btn') ? 1 : 0));
    return { fixture, el, isPhone, order };
  }

  it('on a phone, Add Cards and Format follow the back button', async () => {
    const { el, order } = await render(true);
    expect(order()).toEqual(['back-btn', 'header-add-btn', 'format-btn', 'export-btn']);
    expect(el.querySelectorAll('.header-top-end :is(.header-add-btn, .format-btn)').length).toBe(2);
    expect(el.querySelector('.header-add-btn')!.textContent!.trim()).toBe('Add Cards');
  });

  it('on a wider screen they stay where they were: Format, then the actions', async () => {
    const { el, order } = await render(false);
    expect(order()).toEqual(['back-btn', 'format-btn', 'export-btn', 'header-add-btn']);
    expect(el.querySelector('.header-top-end')).toBeNull();
    expect(el.querySelector('.header-actions .header-add-btn')).not.toBeNull();
  });

  it('a Commander deck has no Add Cards in either place', async () => {
    const { order } = await render(true, 'commander');
    expect(order()).toEqual(['back-btn', 'format-btn', 'export-btn']);
  });

  for (const control of ['.format-btn', '.header-add-btn']) {
    it(`keeps focus on ${control} when the screen crosses the phone width`, async () => {
      const { fixture, el, isPhone } = await render(true);
      document.body.appendChild(el);
      try {
        el.querySelector<HTMLElement>(control)!.focus();
        for (const phone of [false, true]) {
          isPhone.set(phone);
          fixture.detectChanges();
          TestBed.inject(ApplicationRef).tick();
          expect(document.activeElement).toBe(el.querySelector(control));
        }
      } finally {
        el.remove();
      }
    });
  }
});

// ── drawers hand focus back to the control that opened them (MtgEngine#660) ──────────────

describe('DeckDetailComponent — closing a drawer returns focus to its opener', () => {
  let fixture: ComponentFixture<DeckDetailComponent>;
  let el: HTMLElement;

  beforeEach(async () => {
    ({ fixture } = await setup());
    // On the page, so focus is real.
    document.body.appendChild(fixture.nativeElement);
    el = fixture.nativeElement;
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.nativeElement.remove();
    TestBed.resetTestingModule();
  });

  const OPENERS = [
    { drawer: 'stats', opener: '.tool-btn[title="Stats"]' },
    { drawer: 'commander', opener: '.tool-btn--cmdr' },
  ] as const;

  const opener = (selector: string) => el.querySelector<HTMLElement>(selector)!;
  const close = () => el.querySelector<HTMLElement>('.side-panel-close')!;

  /** Opens the drawer from its button and leaves keyboard focus on its close button. */
  function openFocused(selector: string) {
    opener(selector).click();
    fixture.detectChanges();
    close().focus();
    expect(document.activeElement).withContext('focus starts in the drawer').toBe(close());
  }

  for (const { drawer, opener: selector } of OPENERS) {
    it(`${drawer}: the close button hands focus back to the button that opened it`, () => {
      openFocused(selector);
      close().click();
      fixture.detectChanges();
      expect(fixture.componentInstance.showSidePanel).toBeFalse();
      expect(document.activeElement).toBe(opener(selector));
    });

    it(`${drawer}: Escape inside the drawer closes it and hands focus back`, () => {
      openFocused(selector);
      close().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      fixture.detectChanges();
      expect(fixture.componentInstance.showSidePanel).toBeFalse();
      expect(document.activeElement).toBe(opener(selector));
    });

    it(`${drawer}: the opener, pressed again, closes it and keeps focus on itself`, () => {
      opener(selector).focus();
      opener(selector).click();
      fixture.detectChanges();
      opener(selector).click();
      fixture.detectChanges();
      expect(fixture.componentInstance.showSidePanel).toBeFalse();
      expect(document.activeElement).toBe(opener(selector));
    });
  }

  it('a close that focus was not part of leaves focus where it is', () => {
    opener('.tool-btn[title="Stats"]').click();
    fixture.detectChanges();
    const elsewhere = opener('.tool-btn--mana');
    elsewhere.focus();
    fixture.componentInstance.closeDrawer('stats');
    fixture.detectChanges();
    expect(document.activeElement).toBe(elsewhere);
  });

  it('falls back to another drawer button when the opener cannot take focus', () => {
    openFocused('.tool-btn[title="Stats"]');
    (opener('.tool-btn[title="Stats"]') as HTMLButtonElement).disabled = true;
    close().click();
    fixture.detectChanges();
    expect(document.activeElement).toBe(opener('.tool-btn--cmdr'));
  });

  // The panels of these three are drawn by components of their own, so the page's close wiring
  // is tried with a button standing in for focus inside each drawer's element.
  const FLAGS = {
    stats: 'showSidePanel',
    commander: 'showSidePanel',
    mana: 'showManaSuggestPanel',
    suggest: 'showSuggestionsPanel',
    refine: 'showRefinePanel',
  } as const;
  const REGIONS = {
    stats: '.side-panel',
    commander: '.side-panel',
    mana: '.mana-panel-wrap',
    suggest: '.suggestions-panel-wrap',
    refine: '.refine-panel-wrap',
  } as const;
  const OPENER_OF = {
    stats: '.tool-btn[title="Stats"]',
    commander: '.tool-btn--cmdr',
    mana: '.tool-btn--mana',
    suggest: '.tool-btn--suggest',
    refine: '.tool-btn--refine',
  } as const;

  for (const drawer of ['stats', 'commander', 'mana', 'suggest', 'refine'] as const) {
    it(`closeDrawer(${drawer}) closes only that drawer and hands focus from inside it to its opener`, () => {
      const component = fixture.componentInstance as unknown as Record<string, boolean>;
      // The side drawer drawn open, so it is not inert; the three panels are only flagged, never
      // drawn, since each is a component with services of its own.
      opener(OPENER_OF.stats).click();
      fixture.detectChanges();
      for (const flag of new Set(Object.values(FLAGS))) component[flag] = true;
      const inside = el
        .querySelector(REGIONS[drawer])!
        .appendChild(document.createElement('button'));
      inside.focus();
      expect(document.activeElement).withContext('focus starts in the drawer').toBe(inside);
      const focus = spyOn(opener(OPENER_OF[drawer]), 'focus').and.callThrough();
      fixture.componentInstance.closeDrawer(drawer);
      for (const [name, flag] of Object.entries(FLAGS))
        expect(component[flag])
          .withContext(`${drawer} closed, ${name} flag`)
          .toBe(FLAGS[name as keyof typeof FLAGS] !== FLAGS[drawer]);
      expect(document.activeElement).toBe(opener(OPENER_OF[drawer]));
      // A scroll jump to the button is not wanted: the page is where the user left it.
      expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    });
  }

  it('Escape that closes a drawer keeps the free board selection; Escape on the board clears it', () => {
    openFocused('.tool-btn[title="Stats"]');
    const component = fixture.componentInstance;
    component.viewMode = 'free';
    component.selectedFreeColId = 'col';
    const escape = () =>
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    close().dispatchEvent(escape());
    expect(component.showSidePanel).toBeFalse();
    expect(component.selectedFreeColId).withContext('after Escape in the drawer').toBe('col');
    document.body.dispatchEvent(escape());
    expect(component.selectedFreeColId).withContext('after Escape on the board').toBeNull();
  });

  it('Escape in a field inside the drawer leaves the drawer open', () => {
    openFocused('.tool-btn[title="Stats"]');
    const field = close().parentElement!.appendChild(document.createElement('input'));
    field.focus();
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(fixture.componentInstance.showSidePanel).toBeTrue();
  });
});

// ── Layout dialogs: each answer, and where focus goes after (MtgEngine#719, #734) ──

describe('DeckDetailComponent — layout dialogs', () => {
  let fixture: ComponentFixture<DeckDetailComponent>;
  let component: DeckDetailComponent;
  const style = document.createElement('style');

  beforeEach(async () => {
    ({ fixture, component } = await setup());
    // On the page, so focus and layout are real.
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
  });

  afterEach(() => {
    style.remove();
    fixture.destroy();
    fixture.nativeElement.remove();
    TestBed.resetTestingModule();
    // Leaving free view saves the layout choice; later suites expect the default.
    localStorage.clear();
  });

  /** Free view with an unsaved layout, then List view: the Unsaved Layout dialog opens. */
  const askUnsaved = () => {
    component.setViewMode('free', makeDeck([makeDeckCard({ id: 'c1' })]));
    component.freeLayoutDirty = true;
    component.setViewMode('list');
    fixture.detectChanges();
    return document.querySelector<HTMLElement>('[role="alertdialog"]')!;
  };
  /** Closes the way the app renders: the page first, then its after-render work. */
  const settle = () => {
    fixture.detectChanges();
    TestBed.inject(ApplicationRef).tick();
  };
  const answer = (dialog: HTMLElement, name: string) =>
    Array.from(dialog.querySelectorAll<HTMLButtonElement>('button'))
      .find((b) => b.textContent!.trim() === name)!
      .click();
  /**
   * Cancel as the app renders it: the dialog closes, then the after-render work runs. (A DOM
   * click here would tick the application before the fixture, which is not attached to it, had
   * redrawn, as in the Build toggle cases.)
   */
  const cancelFromDialog = () => {
    fixture.debugElement
      .query(By.directive(ConfirmDialogComponent))
      .triggerEventHandler('cancelled');
    settle();
  };
  const menuButton = () => fixture.nativeElement.querySelector('.cgf-menu-btn') as HTMLElement;

  it('Escape keeps the unsaved layout and stays in free view', () => {
    const dialog = askUnsaved();
    expect(dialog.contains(document.activeElement)).toBeTrue();
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    settle();
    expect(component.showUnsavedLayoutModal).toBeFalse();
    expect(component.viewMode).toBe('free');
    expect(component.freeLayoutDirty).toBeTrue();
  });

  it('Cancel keeps the unsaved layout; Discard drops it and leaves free view', () => {
    answer(askUnsaved(), 'Cancel');
    settle();
    expect(component.viewMode).toBe('free');
    expect(component.freeLayoutDirty).toBeTrue();

    answer(askUnsaved(), 'Discard');
    settle();
    expect(component.showUnsavedLayoutModal).toBeFalse();
    expect(component.viewMode).toBe('list');
    expect(component.freeLayoutDirty).toBeFalse();
  });

  /** Free view, then a new Group By: the Reset Layout? dialog opens. */
  const askReset = () => {
    const deck = makeDeck([makeDeckCard({ id: 'c1' })]);
    component.setViewMode('free', deck);
    component.setSortMode('type', deck);
    fixture.detectChanges();
  };
  const ANSWERS = [
    { dialog: 'Reset Layout?', ask: askReset, output: 'confirmed' },
    { dialog: 'Reset Layout?', ask: askReset, output: 'cancelled' },
    { dialog: 'Unsaved Layout', ask: askUnsaved, output: 'confirmed' },
    { dialog: 'Unsaved Layout', ask: askUnsaved, output: 'discarded' },
    { dialog: 'Unsaved Layout', ask: askUnsaved, output: 'cancelled' },
  ] as const;
  for (const { dialog, ask, output } of ANSWERS) {
    it(`gives focus to the bar menu after "${dialog}" is ${output} with its opener folded away`, () => {
      // A phone: the bar folds its controls into a closed menu, so nothing in it takes focus.
      style.textContent =
        '.cgf-clusters { display: none !important; } .cgf-menu-btn { display: flex !important; }';
      document.head.appendChild(style);
      ask();
      fixture.debugElement.query(By.directive(ConfirmDialogComponent)).triggerEventHandler(output);
      settle();
      expect(document.activeElement).toBe(menuButton());
    });
  }

  it('closes quietly when the bar has no menu button', () => {
    const errors = spyOn(TestBed.inject(ErrorHandler), 'handleError');
    askUnsaved();
    menuButton().remove();
    cancelFromDialog();
    expect(component.showUnsavedLayoutModal).toBeFalse();
    expect(errors).not.toHaveBeenCalled();
  });

  it('leaves focus on the opener when it is still on screen', () => {
    style.textContent = '.cgf-menu-btn { display: flex !important; }';
    document.head.appendChild(style);
    const opener = menuButton().ownerDocument.createElement('button');
    fixture.nativeElement.appendChild(opener);
    opener.focus();
    askUnsaved();
    cancelFromDialog();
    expect(document.activeElement).toBe(opener);
  });
});

describe('Free arrange — board and filter changes', () => {
  const savedKey = 'deck-free-deck-1';
  const choice = 'deck-layout-free-deck-1';
  function row(id: string, board: 'main' | 'side' | 'maybe' = 'main', quantity = 1) {
    return makeDeckCard({
      id,
      board,
      quantity,
      oracleId: id,
      cardDetails: makeCard({
        name: id === 'x' ? 'Island' : 'Forest ' + id,
        subtypes: [],
        imageUriNormalBack: 'back.png',
        cardTypes: [id === 'x' ? CardType.Land : CardType.Creature],
      }),
    });
  }
  const deck = {
    ...makeDeck([
      row('a', 'main', 2),
      row('x'),
      row('b'),
      row('s', 'side'),
      row('m', 'maybe'),
      row('leader'),
    ]),
    commanderOracleId: 'leader',
  };
  const left = ['stale', 'a', 's', 'a', 'x'];
  const right = ['m', 'b', 'leader'];
  const layout = [
    { id: 'L', label: 'Left', cardIds: left },
    { id: 'R', label: 'Right', cardIds: right },
    { id: 'E', label: 'Spare', cardIds: [] },
  ];
  const state = (d: DeckDetailDto) => ({
    ...INITIAL_STATE,
    deck: { ...INITIAL_STATE.deck, activeDeck: d },
  });
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  async function open(query = 'forest', providers: Provider[] = []) {
    localStorage.setItem(savedKey, JSON.stringify(layout));
    const ctx = await setup(providers);
    const { component: c, fixture, store } = ctx;
    store.setState(state(deck));
    const root = fixture.nativeElement as HTMLElement;
    const filter = (q: string) => {
      c.filters.query = q;
      c.onFiltersChanged();
      fixture.detectChanges();
    };
    filter(query);
    const tiles = () => Array.from(root.querySelectorAll<HTMLElement>('.free-card'));
    const keys = () => tiles().map((t) => t.dataset['slotKey']);
    const ids = () => c.freeColumns.map((col) => col.cardIds);
    const changeBoard = (i: number) => {
      root.querySelectorAll<HTMLButtonElement>('.board-tab')[i]?.click();
      fixture.detectChanges();
    };
    return { ...ctx, c, root, filter, tiles, keys, ids, changeBoard };
  }

  it('deck emissions neither build columns in Visual nor sync parked columns in List', async () => {
    const { component, store } = await setup();
    store.setState(state(deck));
    expect(component.freeColumns).toEqual([]);
    component.setViewMode('free', deck);
    const ids = () => component.freeColumns.flatMap((col) => col.cardIds);
    expect(ids()).toContain('a');
    component.setViewMode('list', deck);
    store.setState(state(makeDeck([...deck.cards, row('new')])));
    expect(ids()).not.toContain('new');
  });

  it('offers Add Cards above the Free columns with the instructions for each empty board', async () => {
    localStorage.setItem(choice, '1');
    const { component: c, fixture } = await setup([breakpoints(signal(false))]);
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelectorAll('.free-col')).toHaveSize(0);
    const hints = [
      'Click "Add Cards" to search and add cards to your deck.',
      'Switch to the Sideboard tab in the search panel to add cards here.',
      'Switch to the Maybeboard tab in the search panel to add cards here.',
    ];
    hints.forEach((hint, i) => {
      root.querySelectorAll<HTMLButtonElement>('.board-tab')[i].click();
      fixture.detectChanges();
      expect(root.querySelector('.empty-title')?.textContent).toBe('No cards yet');
      expect(root.querySelector('.empty-sub')?.textContent?.trim()).toBe(hint);
      expect(root.querySelector('.empty-state + .groups-list.is-free .add-col-btn')).not.toBeNull();
    });
    for (const width of [320, 375, 1280]) {
      const frame = await styledFrame(width, width === 1280 ? 800 : 667);
      try {
        const { doc } = frame;
        doc.documentElement.style.setProperty('--font-body', 'DejaVu Sans');
        doc.documentElement.style.setProperty('--font-display', 'DejaVu Sans');
        const host = mountStyled(frame, 'app-deck-detail', root.innerHTML);
        for (const scale of [1, 2]) {
          doc.documentElement.style.setProperty('--text-scale', String(scale));
          doc.documentElement.toggleAttribute('data-large-text', scale === 2);
          for (const animation of doc.getAnimations()) animation.cancel();
          const add = host.querySelector('.empty-state .add-btn-primary');
          const column = host.querySelector('.add-col-btn')!.getBoundingClientRect();
          expect(add?.getBoundingClientRect().bottom).toBeLessThanOrEqual(column.top);
          const area = host.querySelector('.groups-area')!;
          expect(area.scrollWidth)
            .withContext(width + ' x' + scale)
            .toBe(area.clientWidth);
        }
      } finally {
        frame.frame.remove();
      }
    }
    root.querySelector<HTMLButtonElement>('.empty-state .add-btn-primary')?.click();
    expect(c.showSearchPanel).toBeTrue();
  });

  it('clears a filter with no matches while keeping the Free drop columns mounted', async () => {
    const { root, filter, fixture, keys } = await open();
    const spare = root.querySelectorAll('.free-col')[2];
    filter('no such card');
    expect(root.querySelector('.empty-title')?.textContent).toBe('No cards match these filters');
    expect(root.querySelectorAll('.free-col')[2]).toBe(spare);
    expect(spare.querySelector('.free-empty')?.textContent?.trim()).toBe('Drop cards here');
    root.querySelector<HTMLButtonElement>('.empty-action:last-child')?.click();
    fixture.detectChanges();
    expect(keys()).toEqual(['L/1', 'L/3', 'L/4', 'R/1']);
    expect(root.querySelector('.empty-state')).toBeNull();
  });

  it('fits all five tools at 375px and lets only longer labels widen their tracks', async () => {
    const { root, store, fixture } = await open('', [breakpoints(signal(false))]);
    store.setState(
      state(makeDeck([row('a', 'main', 85), row('s', 'side', 10), row('m', 'maybe', 5)])),
    );
    fixture.detectChanges();
    for (const width of [320, 375]) {
      const frame = await styledFrame(width, 667);
      try {
        const { doc, win } = frame;
        doc.documentElement.style.setProperty('--font-body', 'DejaVu Sans');
        doc.documentElement.style.setProperty('--font-display', 'DejaVu Sans');
        const host = mountStyled(frame, 'app-deck-detail', root.innerHTML);
        for (const animation of doc.getAnimations()) animation.cancel();
        const tabs = host.querySelectorAll('.board-row .board-tab');
        const tools = host.querySelectorAll('.board-row .tool-btn');
        expect(tabs.length).toBe(3);
        expect(tools.length).toBe(5);
        const row = (buttons: NodeListOf<Element>) => {
          const first = buttons[0].getBoundingClientRect();
          for (const button of Array.from(buttons)) {
            const box = button.getBoundingClientRect();
            expect(box.top).withContext(String(width)).toBe(first.top);
            const label = buttons === tools && button.querySelector('span');
            // Stats is the shortest label. Wider tracks need only their own
            // label, the tight padding and the two borders.
            const minimum = label ? label.getBoundingClientRect().width + 2 * (6 + 1) : 0;
            expect(box.width).toBeCloseTo(Math.max(first.width, minimum), 1);
            expect(box.height).toBe(first.height);
            expect(box.height).toBeGreaterThanOrEqual(44);
            expect(button.scrollWidth).toBeLessThanOrEqual(button.clientWidth);
          }
        };
        row(tabs);
        expect(host.querySelector('.board-tabs')!.getBoundingClientRect().height).toBe(44);
        const top = host.querySelector('.detail-header')!.getBoundingClientRect().bottom;
        const y = host.querySelector('.free-card')!.getBoundingClientRect().top;
        // Two rows of bar on a phone: the search field, then Filters and View, and 8px below them.
        expect(y - top)
          .withContext('height below header at ' + width)
          .toBeLessThanOrEqual(246);
        for (const scale of [1, 2]) {
          doc.documentElement.style.setProperty('--text-scale', String(scale));
          doc.documentElement.toggleAttribute('data-large-text', scale === 2);
          row(tools);
          if (width === 375 && scale === 1) {
            const strip = host.querySelector('.board-row .vbar-panel-btns')!;
            expect(strip.scrollWidth).withContext('all five tools').toBe(strip.clientWidth);
          }
          expect(
            host.querySelector('.filter-input')!.getBoundingClientRect().height,
          ).toBeGreaterThanOrEqual(44);
          const label = tools[1].querySelector('span')!;
          expect(parseFloat(win.getComputedStyle(label).fontSize)).toBeGreaterThanOrEqual(
            12 * scale,
          );
          expect(tools[1].querySelector('i')!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
            label.getBoundingClientRect().top,
          );
          const area = host.querySelector('.groups-area')!;
          expect(area.scrollWidth).toBe(area.clientWidth);
        }
      } finally {
        frame.frame.remove();
      }
    }
  });

  it('restores old labels and full slots, counts only matching copies and distinguishes empty columns', async () => {
    const { c, keys, root, filter, changeBoard } = await open();
    expect(c.freeColumns).toEqual(layout);
    expect(keys()).toEqual(['L/1', 'L/3', 'R/1']);
    expect(
      Array.from(root.querySelectorAll('.free-col .group-count'), (e) => e.textContent?.trim()),
    ).toEqual(['2', '1', '0']);
    expect(root.querySelector('.filter-input')).not.toBeNull();
    expect(root.querySelector('app-collection-filters')).not.toBeNull();
    expect(root.querySelectorAll('.board-tab')).toHaveSize(3);
    changeBoard(1);
    expect(keys()).toEqual(['L/2']);
    expect(Array.from(root.querySelectorAll('.free-empty'), (e) => e.textContent?.trim())).toEqual([
      '2 cards hidden by the filter or on another board',
      'Drop cards here',
    ]);
    changeBoard(2);
    expect(keys()).toEqual(['R/0']);
    c.saveFreeLayout();
    expect(JSON.parse(localStorage.getItem(savedKey)!)).toEqual(layout);
    changeBoard(0);
    filter('');
    expect(keys()).toEqual(['L/1', 'L/3', 'L/4', 'R/1']);
    expect(c.freeLayoutDirty).toBeFalse();
  });

  it('prunes hidden selections on filter and board changes, including after clearing', async () => {
    const { c, store, filter, changeBoard, ids } = await open('');
    c.selectedCardSlots.set('L/4', 'x');
    filter('forest');
    expect(c.selectedCardSlots.size).toBe(0);
    filter('');
    c.selectedCardSlots.set('L/1', 'a');
    changeBoard(1);
    expect(c.selectedCardSlots.size).toBe(0);
    changeBoard(0);
    c.onDocumentKeyDown(new KeyboardEvent('keydown', { key: 'Delete' }));
    expect(store.dispatch).not.toHaveBeenCalled();
    expect(ids()).toEqual([left, right, []]);
  });

  it('Delete reconciles once after removing Bolt and one Island, leaving both Islands in place', async () => {
    const columns = [
      { id: 'L', label: 'Left', cardIds: ['Sol'] },
      { id: 'M', label: 'Middle', cardIds: ['Bolt'] },
      { id: 'R', label: 'Right', cardIds: ['Island', 'Island', 'Island'] },
    ];
    localStorage.setItem(savedKey, JSON.stringify(columns));
    const fixture = await configure([provideStore({ deck: deckReducer, forum: forumReducer })]);
    fixture.detectChanges();
    const c = fixture.componentInstance;
    const store = TestBed.inject(Store);
    store.dispatch(
      DeckActions.loadDeckSuccess({
        deck: makeDeck([row('Sol'), row('Bolt'), row('Island', 'main', 3)]),
      }),
    );
    fixture.detectChanges();
    expect(c.freeColumns).toEqual(columns);
    const sync = spyOn(c, 'syncFreeColumns' as never).and.callThrough();
    c.selectedCardSlots.set('M/0', 'Bolt');
    c.selectedCardSlots.set('R/1', 'Island');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    expect(c.freeColumns).toEqual(columns);
    expect(sync).not.toHaveBeenCalled();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete' }));
    fixture.detectChanges();
    expect(c.currentDeck?.cards.map((card) => [card.id, card.quantity])).toEqual([
      ['Sol', 1],
      ['Island', 2],
    ]);
    expect(c.freeColumns.map((col) => col.cardIds)).toEqual([['Sol'], [], ['Island', 'Island']]);
    expect(sync).toHaveBeenCalledTimes(1);
    store.dispatch(DeckActions.removeCard({ deckId: 'deck-1', cardId: 'Sol' }));
    expect(c.freeColumns.map((col) => col.cardIds)).toEqual([[], [], ['Island', 'Island']]);
  });

  for (const [name, openDialog] of [
    ['Build', (c: DeckDetailComponent) => c.toggleSwapMode()],
    ['Reset Layout', (c: DeckDetailComponent) => c.resetFreeLayout(deck)],
    ['Group by', (c: DeckDetailComponent) => c.setSortMode('type', deck)],
    ['Unsaved Layout', (c: DeckDetailComponent) => c.setViewMode('list')],
    ['Remove column', (c: DeckDetailComponent) => c.removeColumn('R')],
    ['Publish', (c: DeckDetailComponent) => c.openPublishModal()],
    ['Add Cards preview', (c: DeckDetailComponent) => c.searchPanel!.openPreview(makeCard())],
  ] as const) {
    it(name + ' keeps Delete and Backspace away from selected cards', async () => {
      const { c, fixture, store, ids } = await open('forest', [breakpoints(signal(false))]);
      c.freeLayoutDirty = true;
      c.selectedCardSlots.set('L/1', 'a');
      openDialog(c);
      // OnPush: these are called from template events in the app, which mark the view.
      c['cdr'].markForCheck();
      fixture.detectChanges();
      const dialog = document.querySelector<HTMLElement>(
        // Not the Filters panel, which waits in the page, hidden.
        'app-deck-build .workspace, [role="dialog"]:not([hidden]), [role="alertdialog"]',
      )!;
      expect(dialog).not.toBeNull();
      for (const key of ['Delete', 'Backspace']) {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        dialog.querySelector('button')!.dispatchEvent(event);
        expect(event.defaultPrevented).toBeFalse();
        expect(c.selectedCardSlots.get('L/1')).toBe('a');
        expect(ids()).toEqual([left, right, []]);
        expect(store.dispatch).not.toHaveBeenCalled();
      }
    });
  }

  for (const leaving of [false, true]) {
    it(
      'keeps edits and allows retry after a failed ' + (leaving ? 'Save and leave' : 'Save Layout'),
      async () => {
        const { c, fixture, root } = await open();
        if (leaving) c.addFreeColumn();
        c.layoutSaved = true;
        if (leaving) c.setViewMode('list');
        // OnPush: a field set by hand needs the mark that the app's own save gives.
        c.onFiltersChanged();
        fixture.detectChanges();
        const error = spyOn(TestBed.inject(ToastService), 'error');
        const write = spyOn(Storage.prototype, 'setItem').and.throwError('storage unavailable');
        const save = () => (leaving ? c.unsavedSave() : c.saveLayoutExplicit());
        const button = root.querySelector<HTMLButtonElement>('.free-save-btn')!;
        expect(button.textContent?.trim()).toBe('Saved');
        const app = TestBed.inject(ApplicationRef);
        app.attachView(fixture.componentRef.hostView);
        try {
          app.tick();
          expect(save).not.toThrow();
          app.tick();
          expect(button.textContent?.trim()).toBe('Save Layout');
          expect(button.classList.contains('is-saved')).toBeFalse();
        } finally {
          app.detachView(fixture.componentRef.hostView);
        }
        expect(error).toHaveBeenCalledOnceWith(
          'Could not save layout. Allow site storage or free up space and try again.',
        );
        expect(c.freeLayoutDirty).toBeTrue();
        expect(c.layoutSaved).toBeFalse();
        expect(c.viewMode).toBe('free');
        expect(c.showUnsavedLayoutModal).toBe(leaving);
        expect(localStorage.getItem(savedKey)).toBe(JSON.stringify(layout));
        write.and.callThrough();
        save();
        expect(localStorage.getItem(savedKey)).toBe(JSON.stringify(c.freeColumns));
        expect(c.freeLayoutDirty).toBeFalse();
        expect(c.layoutSaved).toBeTrue();
        expect(c.showUnsavedLayoutModal).toBeFalse();
        expect(c.viewMode).toBe(leaving ? 'list' : 'free');
      },
    );
  }

  it('ignores selection keys from a column that has disappeared', async () => {
    const { c, store, ids } = await open();
    c.selectedCardSlots.set('gone/1', 'b');
    c.selectedCardSlots.set('L/3', 'a');
    // RxJS reports subscription errors on the next turn. Catch a stale lookup in this spec.
    fakeAsync(() => {
      c.onDocumentKeyDown(new KeyboardEvent('keydown', { key: 'Backspace' }));
      tick();
    })();
    expect(ids()).toEqual([['stale', 'a', 's', 'x'], right, []]);
    expect(store.dispatch).toHaveBeenCalledOnceWith(
      DeckActions.updateCard({
        deckId: deck.id,
        cardId: 'a',
        request: { quantity: 1, quantityFoil: 0 },
      }),
    );
  });

  it('skips filtering an empty selection when the board changes', async () => {
    const { c } = await open();
    const filter = spyOn(c, 'filteredCards').and.callThrough();
    c.changeBoard('side');
    expect(filter).not.toHaveBeenCalled();
  });

  it('reuses visible copies with stable identities across hidden slots until the filter changes', async () => {
    const { c, filter } = await open();
    const col = c.freeColumns[0];
    const copies = c.getCardsForColumn(col, deck);
    expect(copies.map(({ key, trackId }) => [key, trackId])).toEqual([
      ['L/1', 'a/0'],
      ['L/3', 'a/1'],
    ]);
    expect(c.getCardsForColumn(col, deck)).toBe(copies);
    expect(c['trackColumn'](2, col)).toBe('L');
    filter('island');
    expect(c.getCardsForColumn(col, deck).map((slot) => slot.trackId)).toEqual(['x/0']);
  });

  it('ignores another deck and a loading placeholder when restoring saved columns', async () => {
    const { c, store, ids } = await open();
    const other = makeDeck([row('new')]);
    c['syncFreeColumns']({ ...other, id: 'deck-2' });
    expect(ids()).toEqual([left, right, []]);
    store.setState({ ...INITIAL_STATE, deck: { ...INITIAL_STATE.deck, loading: true } });
    c['syncFreeColumns'](other);
    expect(ids()).toEqual([left, right, []]);
    expect(c.freeLayoutDirty).toBeFalse();
  });

  it('trims only surplus copies and marks the layout unsaved even without additions', async () => {
    const { c, store, ids } = await open();
    expect(c.freeLayoutDirty).toBeFalse();
    store.setState(state({ ...deck, cards: deck.cards.filter((card) => card.id !== 'a') }));
    expect(ids()).toEqual([['stale', 's', 'x'], right, []]);
    expect(c.freeLayoutDirty).toBeTrue();
  });

  it('creates a first column when there are copies to sync into an empty layout', async () => {
    const { component: c } = await setup();
    c['syncFreeColumns'](makeDeck([row('a', 'main', 2)]));
    expect(c.freeColumns.map((col) => [col.label, ...col.cardIds])).toEqual([
      ['New Column', 'a', 'a'],
    ]);
  });

  it('renders column removal and restores menu focus without scrolling if the opener disappears', async () => {
    const { c, fixture, root } = await open();
    const menu = root.querySelector<HTMLElement>('.cgf-menu-btn')!;
    menu.style.setProperty('display', 'flex', 'important');
    const focus = spyOn(menu, 'focus').and.callThrough();
    const app = TestBed.inject(ApplicationRef);
    app.attachView(fixture.componentRef.hostView);
    try {
      app.tick();
      c.removeColumn('R');
      app.tick();
      const dialog = document.querySelector('[role=alertdialog]');
      expect(dialog?.contains(document.activeElement)).toBeTrue();
      const scroll = window.scrollY;
      c['cancelColumnRemoval']();
      app.tick();
      expect(document.querySelector('[role=alertdialog]')).toBeNull();
      expect(document.activeElement).toBe(menu);
      expect(focus).toHaveBeenCalledOnceWith({ preventScroll: true });
      expect(window.scrollY).toBe(scroll);
    } finally {
      app.detachView(fixture.componentRef.hostView);
    }
  });

  it('Delete checks visibility again, splices exact copies and shifts flips past hidden slots', async () => {
    const { c, ids, store } = await open();
    c.selectedCardSlots.set('L/4', 'x');
    c.onDocumentKeyDown(new KeyboardEvent('keydown', { key: 'Delete' }));
    expect(c.freeLayoutDirty).toBeFalse();
    expect(c.selectedCardSlots.size).toBe(0);
    c.selectedCardSlots = new Map([
      ['L/1', 'a'],
      ['L/2', 'b'], // Stale selection: a different id now occupies this slot.
      ['L/4', 'x'],
      ['R/0', 'm'],
      ['R/1', 'b'],
    ]);
    c.flippedCardIds = new Set(['L/1', 'L/3', 'R/1']);
    c.onDocumentKeyDown(new KeyboardEvent('keydown', { key: 'Delete' }));
    expect(ids()).toEqual([['stale', 's', 'a', 'x'], ['m', 'leader'], []]);
    expect(c.flippedCardIds).toEqual(new Set(['L/2']));
    expect((store.dispatch as jasmine.Spy).calls.allArgs().map(([a]) => a.cardId)).toEqual([
      'a',
      'b',
    ]);
  });

  it('flip and the card dialog share the exact filtered copy', async () => {
    const { tiles, c, filter } = await open();
    const copy = tiles().filter((e) => e.dataset['cardId'] === 'a')[1];
    copy.querySelector<HTMLButtonElement>('.ct-flip')!.click();
    expect(c.flippedCardIds).toEqual(new Set(['L/3']));
    copy.querySelector<HTMLButtonElement>('.card-open')!.click();
    expect(c.modalSlotKey).toBe('L/3');
    expect(c.modalFlipped).toBeTrue();
    c.closeCard();
    filter('');
    expect(
      tiles()
        .find((e) => e.dataset['slotKey'] === 'L/3')
        ?.querySelector('.ct-flip')
        ?.getAttribute('aria-pressed'),
    ).toBe('true');
  });

  it('minus removes the pressed copy, plus adds to that column, and both update the view', async () => {
    const { c, tiles, ids, keys, fixture } = await open();
    c.flippedCardIds.add('L/3');
    tiles()
      .find((t) => t.dataset['cardId'] === 'a')!
      .querySelector<HTMLButtonElement>('.ctrl-dec')!
      .click();
    fixture.detectChanges();
    expect(ids()).toEqual([['stale', 's', 'a', 'x'], right, []]);
    expect(c.flippedCardIds).toEqual(new Set(['L/2']));
    expect(keys()).toEqual(['L/2', 'R/1']);
    tiles()[0].querySelector<HTMLButtonElement>('.ctrl-inc')!.click();
    fixture.detectChanges();
    expect(ids()).toEqual([['stale', 's', 'a', 'x', 'a'], right, []]);
    expect(keys()).toEqual(['L/2', 'L/4', 'R/1']);
  });

  for (const [where, index, expected] of [
    ['before', 1, ['stale', 'b', 'a', 's', 'a', 'x']],
    ['between', 3, ['stale', 'a', 's', 'b', 'a', 'x']],
    ['after', 4, ['stale', 'a', 's', 'a', 'b', 'x']],
  ] as const) {
    it('pointer drop ' + where + ' matching cards uses the full column boundary', async () => {
      const { c, tiles, ids, root } = await open();
      const source = tiles().find((e) => e.dataset['cardId'] === 'b')!;
      const col = root.querySelector<HTMLElement>('.free-col')!;
      // Give the pointer deterministic browser geometry, independent of Karma's viewport.
      spyOn(col, 'getBoundingClientRect').and.returnValue(new DOMRect(10, 10, 100, 500));
      tiles()
        .filter((t) => t.dataset['cardId'] === 'a')
        .forEach((t, i) =>
          spyOn(t, 'getBoundingClientRect').and.returnValue(
            new DOMRect(10, 100 + 100 * i, 100, 100),
          ),
        );
      c.flippedCardIds.add('R/1');
      spyOn(source.closest('.free-col')!, 'getBoundingClientRect').and.returnValue(
        new DOMRect(200, 10, 150, 500),
      );
      source.dispatchEvent(new PointerEvent('pointerdown', { clientX: 300, clientY: 90 }));
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: 280, clientY: 90 }));
      expect(c.dragOverIndex)
        .withContext('the dragged tile is not a destination')
        .toBe(right.length);
      window.dispatchEvent(
        new PointerEvent('pointermove', {
          clientX: 50,
          clientY: where === 'before' ? 149 : where === 'between' ? 150 : 250,
        }),
      );
      expect(c.dragOverIndex).toBe(index);
      window.dispatchEvent(new PointerEvent('pointerup'));
      await new Promise((resolve) => setTimeout(resolve, 220));
      expect(ids()).toEqual([[...expected], ['m', 'leader'], []]);
      expect(c.flippedCardIds).toEqual(new Set(['L/' + index]));
      expect(c.freeLayoutDirty).toBeTrue();
    });
  }

  it('column drop moves the second copy to a fully hidden column with its flip', async () => {
    const { c, ids, filter } = await open('forest a');
    c.dragCardId = 'a';
    c.dragSourceColId = 'L';
    c.dragSourceIndex = 3;
    c.flippedCardIds = new Set(['L/3', 'R/1']);
    c.onColDrop('R', new DragEvent('drop'));
    expect(ids()).toEqual([['stale', 'a', 's', 'x'], [...right, 'a'], []]);
    expect(c.flippedCardIds).toEqual(new Set(['R/3', 'R/1']));
    filter('');
    expect(ids()[1]).toEqual([...right, 'a']);
    c.dragCardId = 'a';
    c.dragSourceColId = 'R';
    c.dragSourceIndex = 3;
    c.onColDrop('missing', new DragEvent('drop'));
    expect(ids()).toEqual([['stale', 'a', 's', 'x'], [...right, 'a'], []]);
  });

  for (const [query, multi] of [
    ['forest', false],
    ['', false],
    ['forest', true],
  ] as const) {
    it(
      'leaves a pointer drop between the same neighbours clean: ' + query + ' multi=' + multi,
      async () => {
        const { c, ids, tiles } = await open(query);
        if (multi)
          c.selectedCardSlots = new Map([
            ['L/1', 'a'],
            ['L/3', 'a'],
          ]);
        const source = tiles()[1];
        spyOn(source.closest('.free-col')!, 'getBoundingClientRect').and.returnValue(
          new DOMRect(10, 10, 100, 500),
        );
        tiles().forEach((tile, i) =>
          spyOn(tile, 'getBoundingClientRect').and.returnValue(
            new DOMRect(10, 100 + i * 100, 100, 100),
          ),
        );
        c.flippedCardIds.add('L/3');
        source.dispatchEvent(new PointerEvent('pointerdown', { clientX: 30, clientY: 210 }));
        window.dispatchEvent(new PointerEvent('pointermove', { clientX: 50, clientY: 220 }));
        expect(c.dragOverColId).toBe('L');
        expect(c.isDraggingMultiCards).toBe(multi);
        window.dispatchEvent(new PointerEvent('pointerup'));
        await new Promise((resolve) => setTimeout(resolve, 220));
        expect(c.dragCardId).toBeNull();
        expect(ids()).toEqual([left, right, []]);
        expect(c.flippedCardIds).toEqual(new Set(['L/3']));
        expect(c.freeLayoutDirty).toBeFalse();
        if (!multi) {
          source.dispatchEvent(new PointerEvent('pointerdown', { clientX: 30, clientY: 210 }));
          window.dispatchEvent(new PointerEvent('pointermove', { clientX: 50, clientY: 110 }));
          window.dispatchEvent(new PointerEvent('pointerup'));
          await new Promise((resolve) => setTimeout(resolve, 220));
          expect(ids()).toEqual([['stale', 'a', 'a', 's', 'x'], right, []]);
          expect(c.flippedCardIds).toEqual(new Set(['L/1']));
          expect(c.freeLayoutDirty).toBeTrue();
        }
      },
    );
  }

  it('a second minus from the same phone sheet removes the last remaining matching slot', async () => {
    const { c, store, fixture, tiles, ids } = await open('');
    const copies = (quantity: number) => makeDeck([row('a', 'main', quantity), row('b')]);
    c.freeColumns = [{ id: 'L', label: 'Left', cardIds: ['a', 'a', 'a', 'b'] }];
    store.setState(state(copies(3)));
    fixture.detectChanges();
    tiles()[2]
      .querySelector('.ct-art')!
      .dispatchEvent(new PointerEvent('click', { pointerType: 'touch', bubbles: true }));
    fixture.detectChanges();
    const minus = () => document.querySelector<HTMLButtonElement>('.qty-sheet .ctrl-dec')!.click();
    minus();
    expect(ids()).toEqual([['a', 'a', 'b']]);
    store.setState(state(copies(2)));
    fixture.detectChanges();
    minus();
    expect(ids()).toEqual([['a', 'b']]);
    expect(store.dispatch).toHaveBeenCalledWith(
      DeckActions.updateCard({
        deckId: 'deck-1',
        cardId: 'a',
        request: { quantity: 1, quantityFoil: 0 },
      }),
    );
  });

  for (const [query, count] of [
    ['forest a', '2 cards'],
    ['forest', '1 card'],
  ] as const) {
    it(
      'warns about ' +
        count +
        ' hidden before moving the column, restores focus on Cancel and Remove',
      async () => {
        const { c, root, fixture, ids } = await open(query);
        const remove = root.querySelectorAll<HTMLButtonElement>('.col-remove-btn')[1];
        remove.focus();
        c.selectedCardSlots.set('L/1', 'a');
        remove.click();
        fixture.detectChanges();
        expect(ids()).toEqual([left, right, []]);
        expect(document.querySelector('.confirm-lead')?.textContent?.trim()).toBe(
          'Move all cards to the first column, including ' +
            count +
            ' hidden by the filter or on another board?',
        );
        expect(
          document.querySelector('[role=alertdialog]')?.contains(document.activeElement),
        ).toBeTrue();
        document.activeElement!.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }),
        );
        expect(c.selectedCardSlots.get('L/1')).toBe('a');
        document.querySelector<HTMLButtonElement>('.confirm-cancel')?.click();
        fixture.detectChanges();
        expect(document.activeElement).toBe(remove);
        expect(c.freeLayoutDirty).toBeFalse();
        expect(c.selectedCardSlots.get('L/1')).toBe('a');
        expect(ids()).toEqual([left, right, []]);
        remove.click();
        fixture.detectChanges();
        // As in the layout-dialog tests, render this detached fixture before the app tick.
        fixture.debugElement
          .query(By.directive(ConfirmDialogComponent))
          ?.triggerEventHandler('confirmed');
        fixture.detectChanges();
        TestBed.inject(ApplicationRef).tick();
        expect(ids()).toEqual([[...left, ...right], []]);
        expect(c.freeLayoutDirty).toBeTrue();
        expect(c.selectedCardSlots.size).toBe(0);
        expect(document.activeElement).toBe(root.querySelector('.col-edit-hint'));
      },
    );
  }

  it('removing a visible column clears the selection before another drag', async () => {
    const { c, ids, root } = await open('');
    c.freeColumns[2].cardIds = ['b'];
    c.freeColumns[1].cardIds = ['m', 'leader'];
    c.selectedCardSlots.set('E/0', 'b');
    c.dragSelectedColIds.add('E');
    c.selectedFreeColId = 'E';
    root.querySelectorAll<HTMLButtonElement>('.col-remove-btn')[2].click();
    expect(ids()).toEqual([
      [...left, 'b'],
      ['m', 'leader'],
    ]);
    expect(c.selectedCardSlots.size).toBe(0);
    expect(c.dragSelectedColIds.size).toBe(0);
    expect(c.selectedFreeColId).toBeNull();
  });

  it('drops only copies still present when a multi-drag ends', async () => {
    const { c, ids, tiles } = await open();
    c.selectedCardSlots = new Map([
      ['gone/0', 'b'],
      ['L/2', 'a'],
      ['L/3', 'a'],
    ]);
    c.flippedCardIds = new Set(['L/3']);
    tiles()[1].dispatchEvent(new PointerEvent('pointerdown'));
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 40, clientY: 40 }));
    c.onColDrop('E', new DragEvent('drop'));
    window.dispatchEvent(new PointerEvent('pointercancel'));
    expect(ids()).toEqual([['stale', 'a', 's', 'x'], right, ['a']]);
    expect(c.flippedCardIds).toEqual(new Set(['E/0']));
  });

  it('keeps the selection on a press that never drags, and ends the drag state after one that does', async () => {
    const { c, tiles } = await open();
    const picked = new Map([['R/1', 'b']]);
    c.selectedCardSlots = new Map(picked);
    const tile = tiles()[0]!;
    tile.dispatchEvent(new PointerEvent('pointerdown'));
    window.dispatchEvent(new PointerEvent('pointerup'));
    expect(c.selectedCardSlots).toEqual(picked);
    tile.dispatchEvent(new PointerEvent('pointerdown'));
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 40, clientY: 40 }));
    expect(c.dragCardId).toBe('a');
    window.dispatchEvent(new PointerEvent('pointercancel'));
    expect(c.dragCardId).toBeNull();
    expect(c.selectedCardSlots.size).toBe(0);
  });

  it('multi-drag removes exact duplicates and adjusts the original gap once per preceding source', async () => {
    const { c, ids, tiles } = await open();
    c.selectedCardSlots = new Map([
      ['R/1', 'b'],
      ['L/3', 'a'],
    ]);
    c.flippedCardIds = new Set(['L/3', 'L/2']);
    const [first, source] = tiles().filter((e) => e.dataset['cardId'] === 'a');
    spyOn(source.closest('.free-col')!, 'getBoundingClientRect').and.returnValue(
      new DOMRect(10, 10, 100, 500),
    );
    spyOn(first, 'getBoundingClientRect').and.returnValue(new DOMRect(10, 100, 100, 100));
    spyOn(source, 'getBoundingClientRect').and.returnValue(new DOMRect(10, 200, 100, 100));
    source.dispatchEvent(new PointerEvent('pointerdown'));
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 50, clientY: 220 }));
    expect(c.dragOverIndex).withContext('skip the selected copy').toBe(2);
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 50, clientY: 110 }));
    expect(c.dragOverIndex).toBe(1);
    c.onColDrop('L', new DragEvent('drop'));
    window.dispatchEvent(new PointerEvent('pointercancel'));
    expect(ids()).toEqual([['stale', 'b', 'a', 'a', 's', 'x'], ['m', 'leader'], []]);
    expect(c.flippedCardIds).toEqual(new Set(['L/2', 'L/4']));
    expect(c.selectedCardSlots.size).toBe(0);
  });

  it('build and search drop assign hidden additions even on a previously empty deck', async () => {
    const { component: c, store, fixture } = await setup();
    c.filters.query = 'nothing';
    c.setViewMode('free', makeDeck());
    c.onPanelCardAdd({ oracleId: 'a', scryfallId: 'a' });
    store.setState(state(makeDeck([row('a')])));
    expect(c.freeColumns.map((col) => col.cardIds)).toEqual([['a']]);
    c.addFreeColumn();
    const dataTransfer = new DataTransfer();
    dataTransfer.setData(
      'application/x-search-card',
      JSON.stringify({ oracleId: 'b', scryfallId: 'b' }),
    );
    c.onColDrop(c.freeColumns.at(-1)!.id, new DragEvent('drop', { dataTransfer }));
    store.setState(state(makeDeck([row('a'), row('b')])));
    fixture.detectChanges();
    expect(c.freeColumns.map((col) => col.cardIds)).toEqual([['a'], ['b']]);
    const shown = () =>
      Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('.free-card'), (e) =>
        e.getAttribute('data-card-id'),
      );
    expect(shown()).toEqual([]);
    c.filters.query = '';
    c.onFiltersChanged();
    fixture.detectChanges();
    expect(shown()).toEqual(['a', 'b']);
  });

  it('groups all boards on entry from Side and regroup from Maybe despite filters', async () => {
    const { component: c } = await setup();
    const mixed = {
      ...deck,
      cards: deck.cards.map((card) =>
        card.id === 's'
          ? {
              ...card,
              cardDetails: makeCard({ name: 'Zap', manaValue: 4, cardTypes: [CardType.Instant] }),
            }
          : card,
      ),
    };
    c.activeBoard = 'side';
    c.filters.query = 'island';
    c.filters.toggleType('Land');
    c.setViewMode('free', mixed);
    const groups = () => c.freeColumns.map((col) => [col.label, ...col.cardIds]);
    expect(groups()).toEqual([
      ['CMC 2', 'a', 'a', 'b', 'm'],
      ['CMC 4', 's'],
      ['Lands', 'x'],
    ]);
    expect(c.freeLayoutDirty).toBeFalse();
    c.activeBoard = 'maybe';
    c.selectedCardSlots.set(c.freeColumns[0].id + '/3', 'm');
    c.setSortMode('type', mixed);
    c.confirmSortReset();
    expect(c.selectedCardSlots.size).toBe(0);
    expect(groups()).toEqual([
      ['Creatures', 'a', 'a', 'b', 'm'],
      ['Instants', 's'],
      ['Lands', 'x'],
    ]);
    c.activeBoard = 'main';
    expect(c.filteredCards(mixed).map((x) => x.id)).toEqual(['x']);
  });

  it('asks before Reset on Side and preserves the saved columns until Save', async () => {
    const { c, root, fixture, changeBoard } = await open();
    changeBoard(1);
    const reset = root.querySelector<HTMLButtonElement>('.free-reset-btn')!;
    reset.click();
    fixture.detectChanges();
    expect(document.querySelector('.confirm-lead')?.textContent?.trim()).toBe(
      'Rebuild the columns on all boards by mana value? Your saved layout stays unchanged until you save.',
    );
    expect(c.freeColumns).toEqual(layout);
    expect(localStorage.getItem(savedKey)).toBe(JSON.stringify(layout));
    expect(document.querySelector('.confirm-ok')?.textContent?.trim()).toBe('Reset');
    document.querySelector<HTMLButtonElement>('.confirm-cancel')?.click();
    fixture.detectChanges();
    expect(c.freeLayoutDirty).toBeFalse();
    expect(c.freeColumns).toEqual(layout);
    reset.click();
    fixture.detectChanges();
    document.querySelector<HTMLButtonElement>('.confirm-ok')?.click();
    fixture.detectChanges();
    expect(c.freeColumns.map((col) => [col.label, ...col.cardIds])).toEqual([
      ['CMC 2', 'a', 'a', 'b', 'm', 's'],
      ['Lands', 'x'],
    ]);
    expect(c.freeLayoutDirty).toBeTrue();
    expect(localStorage.getItem(savedKey)).toBe(JSON.stringify(layout));
    c.saveLayoutExplicit();
    expect(localStorage.getItem(savedKey)).toBe(JSON.stringify(c.freeColumns));
  });

  it('keeps one copy per quantity when a card belongs to two type groups', async () => {
    const { component: c } = await setup();
    const mixed = makeDeck([
      row('a'),
      {
        ...row('s', 'main', 2),
        cardDetails: makeCard({ name: 'Tool', cardTypes: [CardType.Creature, CardType.Artifact] }),
      },
    ]);
    c.setViewMode('free', mixed);
    c.setSortMode('type', mixed);
    c.confirmSortReset();
    expect(c.freeColumns.flatMap((col) => col.cardIds)).toEqual(['a', 's', 's']);
  });

  it('keeps unsaved columns when Free arrange is chosen again', async () => {
    const { c, ids } = await open();
    c.addFreeColumn();
    c.setViewMode('free', deck);
    expect(ids()).toEqual([left, right, [], []]);
    expect(c.freeLayoutDirty).toBeTrue();
  });

  it('opens the page and enters Free arrange with blocked storage reads', async () => {
    spyOn(Storage.prototype, 'getItem').and.throwError('blocked');
    const { component: c } = await setup();
    expect(c.viewMode).toBe('visual');
    c.setViewMode('free', deck);
    expect(c.freeColumns.map((col) => col.cardIds)).toEqual([['a', 'a', 'b', 'm', 's'], ['x']]);
  });

  it('switches layouts even when storage writes fail', async () => {
    const { component: c } = await setup();
    spyOn(Storage.prototype, 'setItem').and.throwError('full');
    c.setViewMode('free', deck);
    expect(c.viewMode).toBe('free');
    expect(c.freeColumns).toHaveSize(2);
    c.setViewMode('list');
    expect(c.viewMode).toBe('list');
  });

  it('trims surplus copies across columns and shifts flips and selected copies', async () => {
    const { c, store, ids, keys, fixture } = await open('');
    c.freeColumns[1].cardIds = ['a', 'a', ...right];
    c.selectedCardSlots = new Map([
      ['L/3', 'a'],
      ['L/4', 'x'],
      ['R/3', 'b'],
    ]);
    c.flippedCardIds = new Set(['L/3', 'L/4', 'R/3']);
    const fewer = { ...deck, cards: deck.cards.map((card) => ({ ...card, quantity: 1 })) };
    store.setState(state({ ...fewer, id: 'another' }));
    expect(ids()).toEqual([left, ['a', 'a', ...right], []]);
    store.setState({
      ...INITIAL_STATE,
      deck: { ...INITIAL_STATE.deck, loading: true, activeDeck: fewer },
    });
    expect(ids()).toEqual([left, ['a', 'a', ...right], []]);
    store.setState(state(fewer));
    fixture.detectChanges();
    expect(ids()).toEqual([['stale', 'a', 's', 'x'], right, []]);
    expect(keys()).toEqual(['L/1', 'L/3', 'R/1']);
    expect(c.selectedCardSlots).toEqual(
      new Map([
        ['L/3', 'x'],
        ['R/1', 'b'],
      ]),
    );
    expect(c.flippedCardIds).toEqual(new Set(['L/3', 'R/1']));
    expect(c.freeLayoutDirty).toBeTrue();
  });

  it('reconciles a lower count and a removal made in List on re-entry', async () => {
    const { c, store, ids } = await open();
    c.setViewMode('list');
    const fewer = {
      ...deck,
      cards: deck.cards.filter((card) => card.id !== 'b').map((card) => ({ ...card, quantity: 1 })),
    };
    store.setState(state(fewer));
    expect(ids()).toEqual([left, right, []]);
    store.setState({
      ...INITIAL_STATE,
      deck: { ...INITIAL_STATE.deck, loading: true, activeDeck: fewer },
    });
    c.setViewMode('free', fewer);
    expect(ids()).toEqual([left, right, []]);
    store.setState(state(fewer));
    expect(ids()).toEqual([['stale', 'a', 's', 'x'], ['m', 'leader'], []]);
  });

  it('keeps focus on a second copy across an update, removal and addition of another card', async () => {
    const { c, store, fixture, tiles } = await open('');
    c.freeColumns[0].cardIds = ['x', 'a', 's', 'a'];
    const first = { ...deck };
    store.setState(state(first));
    fixture.detectChanges();
    const button = tiles()[2].querySelector<HTMLButtonElement>('.card-open')!;
    button.focus();
    expect(document.activeElement).toBe(button);
    for (const cards of [
      deck.cards.map((card) => ({ ...card })),
      deck.cards.filter((card) => card.id !== 'x'),
      [...deck.cards, row('n')],
    ]) {
      store.setState(state({ ...deck, cards }));
      fixture.detectChanges();
      expect(document.activeElement).toBe(button);
      expect(button.closest('.free-card')?.getAttribute('data-card-id')).toBe('a');
    }
    expect(button.closest('.free-card')?.getAttribute('data-slot-key')).toBe('L/2');
  });

  it('remembers Free without a saved layout, and writes 0 only after actually leaving', async () => {
    localStorage.setItem(choice, '1');
    const { component: c, store } = await setup();
    expect(c.viewMode).toBe('free');
    store.setState(state(deck));
    expect(c.freeColumns.flatMap((col) => col.cardIds)).toEqual(['a', 'a', 'b', 'm', 's', 'x']);
    c.addFreeColumn();
    c.setViewMode('list');
    expect(localStorage.getItem(choice)).toBe('1');
    c.unsavedDiscard();
    expect(localStorage.getItem(choice)).toBe('0');
    c.setViewMode('free', deck);
    expect(localStorage.getItem(choice)).toBe('1');
    c.setViewMode('visual');
    expect(localStorage.getItem(choice)).toBe('0');
  });

  it('uses account layout despite an old save when this deck opted out of Free', async () => {
    localStorage.setItem(savedKey, JSON.stringify(layout));
    localStorage.setItem(choice, '0');
    const { component: c } = await setup();
    expect(c.viewMode).toBe('visual');
    c.setViewMode('free', deck);
    expect(c.freeColumns).toEqual(layout);
    expect(localStorage.getItem(choice)).toBe('1');
  });

  it('starts with a real column even if the open board has no cards', async () => {
    const { component: c, store, fixture } = await setup();
    const side = makeDeck([row('s', 'side')]);
    store.setState(state(side));
    c.setViewMode('free', side);
    expect(c.freeColumns.map((col) => col.cardIds)).toEqual([['s']]);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.free-empty')?.textContent?.trim()).toBe(
      '1 card hidden by the filter or on another board',
    );
    root.querySelectorAll<HTMLButtonElement>('.board-tab')[1]?.click();
    fixture.detectChanges();
    expect(root.querySelector('.free-card')?.getAttribute('data-slot-key')).toBe(
      c.freeColumns[0]?.id + '/0',
    );
  });

  it('keeps the board, query, pickers and Layout buttons reachable at both text sizes', async () => {
    // Keep the tools in the board row even when Karma's own window is short.
    // Open the menu in the frame below so it doesn't inherit the runner's placement.
    const { root } = await open('forest a', [breakpoints(signal(false))]);
    for (const [width, height] of [
      [320, 667],
      [375, 667],
      [768, 1024],
      [1280, 800],
      [1920, 1080],
    ]) {
      const frame = await styledFrame(width, height);
      const { doc, win } = frame;
      try {
        doc.documentElement.style.setProperty('--font-body', 'DejaVu Sans');
        doc.documentElement.style.setProperty('--font-display', 'DejaVu Sans');
        const host = mountStyled(frame, 'app-deck-detail', root.innerHTML);
        const area = host.querySelector<HTMLElement>('.groups-area')!;
        const board = host.querySelector<HTMLElement>('.groups-list.is-free')!;
        const panel = host.querySelector<HTMLElement>('.cgf-clusters')!;
        for (const scale of [1, 2]) {
          const where = width + ' x' + scale;
          doc.documentElement.style.setProperty('--text-scale', String(scale));
          doc.documentElement.toggleAttribute('data-large-text', scale === 2);
          panel.classList.remove('is-open');
          for (const animation of doc.getAnimations()) animation.cancel();
          const reachable = (el: Element) => {
            el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
            const box = el.getBoundingClientRect();
            expect(
              el.contains(doc.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)),
            )
              .withContext(where + ' ' + el.className)
              .toBeTrue();
          };
          const controls = host.querySelectorAll('.board-row .board-tab, .filter-input');
          expect(controls.length).withContext(where).toBe(4);
          controls.forEach(reachable);
          board.scrollIntoView({ block: 'start', behavior: 'instant' });
          const r = board.getBoundingClientRect(),
            a = area.getBoundingClientRect();
          expect(Math.min(r.bottom, a.bottom, height) - Math.max(r.top, a.top))
            .withContext(where)
            .toBeGreaterThan(100);
          expect(
            parseFloat(win.getComputedStyle(host.querySelector('.free-empty')!).fontSize),
          ).toBeGreaterThanOrEqual(12 * scale);
          area.scrollTop = 0;
          const trigger = host.querySelector('.cgf-menu-btn')!;
          // Placed as the component places it: a tall header leaves more room above (#844).
          const box = trigger.getBoundingClientRect();
          const place = gridMenuPlacement(box, height, area.getBoundingClientRect().top, 0);
          panel.classList.toggle('opens-up', place.up);
          panel.style.setProperty('--cgf-menu-top', box.bottom + 8 + 'px');
          panel.style.setProperty('--cgf-menu-bottom', height - box.top + 8 + 'px');
          panel.style.setProperty('--cgf-menu-room', place.height + 'px');
          panel.classList.add('is-open');
          for (const animation of doc.getAnimations()) animation.cancel();
          reachable(panel.querySelector('.sort-select-menu .asm-btn')!);
          const buttons = host.querySelectorAll('.layout-line .sort-btn');
          expect(buttons.length).toBe(3);
          buttons.forEach(reachable);
          expect(area.scrollWidth).withContext(where).toBe(area.clientWidth);
        }
      } finally {
        frame.frame.remove();
      }
    }
  });
});
