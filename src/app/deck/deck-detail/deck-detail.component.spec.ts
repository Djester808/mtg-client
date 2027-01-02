import { DeckStatsService } from '../deck-stats.service';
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
import { ActionsSubject, provideStore, Store } from '@ngrx/store';
import { OfflineNoticeService } from '../../shared/offline-notice.service';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { HttpResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { of, Subject } from 'rxjs';
import { CountWrites } from '../../services/count-writes.service';
import { DeckDetailComponent, FreeColumn } from './deck-detail.component';
import { ConfirmDialogComponent } from '../../components/confirm-dialog/confirm-dialog.component';
import { DeckActions } from '../../store/deck/deck.actions';
import { deckReducer } from '../../store/deck/deck.reducer';
import { forumReducer } from '../../store/forum/forum.reducer';
import { ForumActions } from '../../store/forum/forum.actions';
import { PublishWindow } from '../../store/forum/publish-window';
import { selectActiveDeck } from '../../store/deck/deck.selectors';
import { PrintingsService } from '../../services/printings.service';
import { CardApiService } from '../../services/card-api.service';
import { DeckDetailDto, DeckApiService } from '../../services/deck-api.service';
import {
  CardPricesDto,
  CardDto,
  CollectionCardDto,
  CardType,
  ManaColor,
  PrintingDto,
} from '../../models/card.models';
import { CardGroupMode } from '../../services/card-grid-filter.service';
import { makeCard } from '../../testing/test-factories';
import { CardFilters } from '../../models/card-filters';
import { keepFilters, restoreFilters } from '../../services/kept-filters';
import { signedInAs } from '../../services/kept-filters.spec';
import { mountStyled, styledFrame } from '../../testing/styled-frame';
import { PreferencesApiService, UserPreferences } from '../../services/preferences-api.service';
import { CollectionApiService } from '../../services/collection-api.service';
import { ToastService } from '../../services/toast.service';
import { DeckBuildComponent } from '../deck-build/deck-build.component';
import { CardSearchPanelComponent } from '../../components/card-search-panel/card-search-panel.component';
import { NEEDS_CONNECTION } from '../../shared/needs-connection.directive';
import { BreakpointsService } from '../../shared/breakpoints.service';
import { answerSave } from '../../testing/answer-save';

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
    publishing: [],
    error: null,
  },
};

/** The viewport questions, answered: a wide, tall, mouse screen unless the signals say not. */
function breakpoints(
  isShortLandscape: Signal<boolean>,
  isPhone: Signal<boolean> = signal(false),
  isNavCollapsed: Signal<boolean> = signal(false),
): Provider {
  return {
    provide: BreakpointsService,
    useValue: {
      isPhone,
      isNavCollapsed,
      isShortViewport: () => false,
      isTouch: () => false,
      isShortLandscape,
    },
  };
}

async function configure(providers: (Provider | EnvironmentProviders)[]) {
  const printings = jasmine.createSpyObj('PrintingsService', ['cached', 'has', 'get', 'failure']);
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
    'getCardByName',
  ]);
  deckApi.getCardByName.and.returnValue(of(null));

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
    // Karma's window is low, which reads as a phone held sideways: a test that wants the rail
    // or a phone says so.
    breakpoints(signal(false)),
    ...extraProviders,
  ]);
  const component = fixture.componentInstance;
  const store = TestBed.inject(MockStore);
  spyOn(store, 'dispatch');
  fixture.detectChanges();
  (store.dispatch as jasmine.Spy).calls.reset();
  return { component, fixture, store };
}

// ── Kept filters (MtgEngine#1081) ────────────────────────────────────────────

describe('DeckDetailComponent — kept filters', () => {
  beforeEach(() => {
    sessionStorage.clear();
    signedInAs('ann');
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    sessionStorage.clear();
  });

  function keep(change: (f: CardFilters) => void): void {
    const f = new CardFilters();
    change(f);
    keepFilters('ann', 'deck', 'deck-1', f);
  }
  function kept(): CardFilters {
    const f = new CardFilters();
    restoreFilters('ann', 'deck', 'deck-1', f);
    return f;
  }
  const card = (setCode: string) =>
    makeDeckCard({ cardDetails: makeCard({ setCode: setCode.toUpperCase() }) });

  /** The page, then its deck arriving from the API. */
  async function arrive(cards: CollectionCardDto[]) {
    const fixture = await configure([
      provideMockStore({
        initialState: { ...INITIAL_STATE, deck: { ...INITIAL_STATE.deck, activeDeck: null } },
      }),
      breakpoints(signal(false)),
    ]);
    fixture.detectChanges();
    const deck = { ...makeDeck(cards), id: 'deck-1' };
    TestBed.inject(MockStore).setState({
      ...INITIAL_STATE,
      deck: { ...INITIAL_STATE.deck, activeDeck: deck },
    });
    return fixture.componentInstance;
  }

  it('opens with this deck as it was left, and keeps each change', async () => {
    keep((f) => (f.query = 'elf'));
    const { component } = await setup();
    expect(component.filters.query).toBe('elf');
    component.filters.query = 'ogre';
    component.onFiltersChanged();
    expect(kept().query).toBe('ogre');
  });

  it('keeps a set that a card of the deck is from', async () => {
    keep((f) => f.selectSet('neo'));
    expect((await arrive([card('m11'), card('neo')])).filters.set).toBe('neo');
  });

  it('drops a set no card of the deck is from any more', async () => {
    keep((f) => f.selectSet('zen'));
    expect((await arrive([card('m11')])).filters.set).toBeNull();
    expect(kept().set).toBeNull();
  });

  it('judges no set while a card has no details', async () => {
    keep((f) => f.selectSet('zen'));
    const bare = makeDeckCard({ id: 'bare', cardDetails: null });
    expect((await arrive([card('m11'), bare])).filters.set).toBe('zen');
  });
});

describe('DeckDetailComponent — Build and board edits', () => {
  const island = makeDeckCard({ cardDetails: makeCard({ name: 'Island' }) });
  const other = makeDeckCard({ id: 'other', oracleId: 'other', scryfallId: 'other-print' });
  const deck = makeDeck([island, other]);
  let fixture: ComponentFixture<DeckDetailComponent>;
  let page: DeckDetailComponent;
  let root: HTMLElement;
  const frame = window.frameElement as HTMLElement;
  let oldWidth: string;
  const settings = ['deck-swap-mode', 'deck-layout-free-deck-1', 'deck-free-deck-1'];
  let savedSettings: (string | null)[];
  let previousEntry: unknown;

  beforeEach(async () => {
    oldWidth = frame.style.width;
    savedSettings = settings.map((key) => localStorage.getItem(key));
    previousEntry = history.state;
    frame.style.width = '375px';
    history.replaceState({ deckBuild: true }, '');
    for (const key of settings) localStorage.removeItem(key);
    fixture = await configure([
      CollectionUndoService,
      DeckApiService,
      provideStore({ deck: deckReducer, forum: forumReducer }),
    ]);
    page = fixture.componentInstance;
    root = fixture.nativeElement;
    fixture.detectChanges();
    TestBed.inject(Store).dispatch(DeckActions.loadDeckSuccess({ deck }));
    fixture.detectChanges();
  });
  afterEach(() => {
    frame.style.width = oldWidth;
    history.replaceState(previousEntry, '');
    settings.forEach((key, index) => {
      const value = savedSettings[index];
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    });
    TestBed.resetTestingModule();
  });

  it('deletes a selected Free slot even when its card details are missing', () => {
    page.setViewMode('free', deck);
    const col = page.freeColumns.find((c) => c.cardIds.includes(other.id))!;
    page.selectedCardSlots.set(col.id + '/' + col.cardIds.indexOf(other.id), other.id);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete' }));
    expect(page.currentDeck?.cards).toEqual([island]);
  });

  it('removes only the suggested card from the open deck', () => {
    page.removeSuggestedCard(island.oracleId);
    expect(page.currentDeck?.cards).toEqual([other]);
  });

  it('removes just the last copy of a row missing details from the board', () => {
    page.decrement(other);
    expect(page.currentDeck?.cards).toEqual([island]);
  });

  it('leaves phone focus on Done when Build opens from the board', () => {
    expect(innerWidth).toBe(375);
    page.toggleSwapMode();
    fixture.detectChanges();
    TestBed.inject(ApplicationRef).tick();
    expect(document.activeElement).toBe(root.querySelector('.summary [data-undo-focus]'));
  });

  it('returns to the saved board scroll position after Build hid the board', () => {
    const board = root.querySelector<HTMLElement>('.groups-area')!;
    board.style.cssText = 'height:80px;max-height:80px;overflow:auto;flex:none';
    const view = root.querySelector<HTMLElement>('app-collection-view')!;
    view.style.cssText = 'display:block;height:30px;overflow:auto';
    const viewButton = view.querySelector<HTMLElement>('.view-trigger')!;
    viewButton.style.marginTop = '180px';
    expect(viewButton.getBoundingClientRect().top).toBeGreaterThan(
      view.getBoundingClientRect().bottom,
    );
    const spacer = document.createElement('div');
    spacer.style.minHeight = '600px';
    board.append(spacer);
    board.scrollTop = 125;
    expect(board.scrollTop).toBe(125);
    page.toggleSwapMode();
    fixture.detectChanges();
    board.scrollTop = 0;
    page.toggleSwapMode();
    fixture.detectChanges();
    TestBed.inject(ApplicationRef).tick();
    expect(board.scrollTop).toBe(125);
    expect(document.activeElement).toBe(viewButton);
    expect(view.scrollTop).toBe(0);
  });

  const commanderCard = makeCard({
    name: 'Captain',
    oracleId: 'captain',
    cardId: 'captain',
    colorIdentity: [ManaColor.Green],
  });
  for (const surface of ['Build', 'Add Cards']) {
    function openPanel() {
      if (surface === 'Build') page.toggleSwapMode();
      else page.toggleSearchPanel();
      fixture.detectChanges();
      return surface === 'Build' ? page.build!.panel : page.searchPanel!;
    }

    it('shows a color identity conflict in ' + surface + ' without requesting a score', () => {
      const panel = openPanel();
      const offColor = makeCard({ colorIdentity: [ManaColor.Red] });
      panel.fitRequested.emit({ card: offColor, commanderCard });
      expect(panel.getSynergyScore(offColor.oracleId)).toEqual({
        score: 0,
        reason: 'Color identity violation — cannot be played in a Captain deck.',
      });
      TestBed.inject(HttpTestingController).expectNone('/api/decks/synergy');
    });

    it('puts a returned fit score on the requested card in ' + surface, () => {
      const panel = openPanel();
      const land = makeCard({ name: 'Forest', oracleId: 'forest', cardId: 'forest' });
      panel.fitRequested.emit({ card: land, commanderCard });
      const request = TestBed.inject(HttpTestingController).expectOne({
        method: 'POST',
        url: '/api/decks/synergy',
      });
      expect(request.request.body).toEqual({
        commanderOracleId: 'captain',
        commanderName: 'Captain',
        commanderText: '',
        cardOracleId: 'forest',
        cardName: 'Forest',
        cardText: '',
        deckCardNames: ['Island'],
      });
      request.flush({ score: 7, reason: 'Makes green mana.' });
      expect(panel.getSynergyScore(land.oracleId)).toEqual({
        score: 7,
        reason: 'Makes green mana.',
      });
    });
  }
});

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
    await setup();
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
    const stats = TestBed.inject(DeckStatsService).getDeckStats(makeDeck(cards));
    expect(stats.total).toBe(6);
  });

  it('counts creatures correctly', async () => {
    await setup();
    const cards = [
      makeDeckCard({ quantity: 4, cardDetails: makeCard({ cardTypes: [CardType.Creature] }) }),
      makeDeckCard({
        id: 'c2',
        quantity: 2,
        cardDetails: makeCard({ cardTypes: [CardType.Land] }),
      }),
    ];
    const stats = TestBed.inject(DeckStatsService).getDeckStats(makeDeck(cards));
    expect(stats.creatures).toBe(4);
    expect(stats.lands).toBe(2);
  });

  it('avgCmc excludes lands', async () => {
    await setup();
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
    const stats = TestBed.inject(DeckStatsService).getDeckStats(makeDeck(cards));
    expect(stats.avgCmc).toBe(2);
  });

  it('avgCmc is 0 for a deck with only lands', async () => {
    await setup();
    const cards = [
      makeDeckCard({
        quantity: 20,
        cardDetails: makeCard({ cardTypes: [CardType.Land], manaValue: 0 }),
      }),
    ];
    const stats = TestBed.inject(DeckStatsService).getDeckStats(makeDeck(cards));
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
        publishing: [],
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
  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.removeItem('mtg-tag-history'); // a committed tag is remembered
  });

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
      jasmine.objectContaining(DeckActions.updateDeckMeta({ id: 'deck-1', name: 'New Deck Name' })),
    );
    answerSave(store.dispatch as jasmine.Spy);
    expect(component.isRenaming).toBeFalse();
  });

  it('keeps the rename field, the typed name and the reason when the save is refused', async () => {
    const { component, fixture, store } = await setup();
    component.startRename(makeDeck());
    component.renameDraft = 'New Deck Name';
    component.commitRename(makeDeck());
    component.cancelRename();
    component.commitRename(makeDeck());
    expect(store.dispatch).toHaveBeenCalledTimes(1);

    answerSave(store.dispatch as jasmine.Spy, 'Server broke');
    fixture.detectChanges();
    component.commitRename(makeDeck(), true);

    const el: HTMLElement = fixture.nativeElement;
    expect(component.isRenaming).toBeTrue();
    expect(component.renameDraft).toBe('New Deck Name');
    expect(el.querySelector('.header-rename-status [role=alert]')!.textContent!.trim()).toBe(
      'Server broke',
    );
    expect(store.dispatch).toHaveBeenCalledTimes(1);
  });

  it('says Saving only after half a second, and Escape frees the field after 5', async () => {
    const { component, fixture, store } = await setup();
    const shown = spyOn(TestBed.inject(ToastService), 'show');
    jasmine.clock().install();
    try {
      component.startRename(makeDeck());
      component.renameDraft = 'New Deck Name';
      component.commitRename(makeDeck());
      const line = () => {
        fixture.detectChanges();
        return (fixture.nativeElement as HTMLElement).querySelector('.header-rename-status')!;
      };
      jasmine.clock().tick(499);
      expect(line().textContent!.trim()).toBe('');
      expect(line().classList).toContain('is-quiet');
      jasmine.clock().tick(1);
      expect(line().textContent!.trim()).toBe('Saving…');
      expect(line().classList).not.toContain('is-quiet');
      component.cancelRename();
      expect(component.isRenaming).toBeTrue();

      jasmine.clock().tick(4500);
      component.cancelRename();
      expect(component.isRenaming).toBeFalse();
      answerSave(store.dispatch as jasmine.Spy);

      expect(shown).toHaveBeenCalledOnceWith('Renamed to “New Deck Name”.', 'success');
    } finally {
      jasmine.clock().uninstall();
    }
  });

  it('puts a refused tag back in its field and says why', async () => {
    const { component, store } = await setup();
    const toast = spyOn(TestBed.inject(ToastService), 'error');
    component.tagDraft = 'Combo';
    component.commitTagInput(makeDeck());
    expect(component.tagDraft).toBe('');

    answerSave(store.dispatch as jasmine.Spy, 'Server broke');

    expect(component.tagDraft).toBe('combo');
    expect(toast).toHaveBeenCalledOnceWith('Server broke');
  });

  const tagged = (tags: string[]) => ({
    ...INITIAL_STATE,
    deck: { ...INITIAL_STATE.deck, activeDeck: { ...makeDeck(), tags } },
  });

  it('does not put back a tag the deck has by the time it is refused', async () => {
    const { component, store } = await setup();
    component.tagDraft = 'combo';
    component.commitTagInput(makeDeck());
    store.setState(tagged(['combo']));

    answerSave(store.dispatch as jasmine.Spy, 'Server broke');

    expect(component.tagDraft).toBe('');
  });

  it('gives back both of two refused tags, and Enter sends both', async () => {
    const { component, store } = await setup();
    const dispatch = store.dispatch as jasmine.Spy;
    component.tagDraft = 'combo';
    component.commitTagInput(makeDeck());
    component.tagDraft = 'ram';
    component.commitTagInput({ ...makeDeck(), tags: ['combo'] });

    // The second write is still on its way, so the deck shows both.
    store.setState(tagged(['combo', 'ram']));
    answerSave(dispatch, 'Server broke', 0);
    store.setState(tagged([]));
    answerSave(dispatch, 'Server broke', 1);
    expect(component.tagDraft).toBe('combo, ram');

    component.commitTagInput(makeDeck());

    expect(dispatch.calls.mostRecent().args[0].tags).toEqual(['combo', 'ram']);
    expect(component.tagDraft).toBe('');
  });

  it('puts focus on Rename once the server accepts a name entered with Enter', async () => {
    const { component, fixture, store } = await setup();
    store.setState(tagged([]));
    fixture.detectChanges();
    component.startRename(makeDeck());
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    document.body.appendChild(el);
    el.querySelector<HTMLInputElement>('.rename-input')!.focus();
    component.renameDraft = 'New Deck Name';
    component.commitRename(makeDeck());

    answerSave(store.dispatch as jasmine.Spy);

    expect(document.activeElement?.matches('.rename-btn, .deck-more-btn')).toBeTrue();
    el.remove();
  });

  it('leaves a tag typed since alone when an earlier one is refused', async () => {
    const { component, store } = await setup();
    component.tagDraft = 'combo';
    component.commitTagInput(makeDeck());
    component.tagDraft = 'ram';

    answerSave(store.dispatch as jasmine.Spy, 'Server broke');

    expect(component.tagDraft).toBe('ram');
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

describe('DeckDetailComponent — recovery (MtgEngine#1110)', () => {
  afterEach(() => {
    localStorage.removeItem('deck-swap-mode');
    TestBed.resetTestingModule();
  });

  const deckWith = (notes: string) => ({ ...makeDeck([makeDeckCard()], 'commander'), notes });

  async function page(notes = 'saved') {
    const ctx = await setup();
    const show = (next: string, pendingMeta: unknown[] = []) => {
      ctx.store.setState({
        ...INITIAL_STATE,
        deck: { ...INITIAL_STATE.deck, activeDeck: deckWith(next), pendingMeta },
      });
      ctx.fixture.detectChanges();
    };
    show(notes);
    const el = ctx.fixture.nativeElement as HTMLElement;
    const read = (type: 'success' | 'failure', answer = notes) => {
      TestBed.inject(ActionsSubject).next(
        type === 'success'
          ? DeckActions.loadDeckSuccess({ deck: deckWith(answer) })
          : DeckActions.loadDeckFailure({ id: 'deck-1', status: 500, error: 'No', kind: 'server' }),
      );
      ctx.fixture.detectChanges();
    };
    return { ...ctx, el, show, read };
  }

  const writes = (store: MockStore) => (store.dispatch as jasmine.Spy).calls.allArgs().flat();

  it('takes newer notes the reader has not touched, and writes nothing on leaving', async () => {
    const { component, show, store } = await page();

    show('newer');

    expect(component.notesDraft).toBe('newer');
    component.saveNotes();
    expect(writes(store)).toEqual([]);
  });

  it('keeps typed notes when the server’s changed too, and says which would win', async () => {
    const { component, fixture, el, show, store } = await page();
    component['openSidePanel']('notes');
    component.notesDraft = 'mine';

    show('theirs');

    expect(component.notesDraft).toBe('mine');
    expect(el.querySelector('.cp-notes-conflict')?.textContent?.trim()).toBe(
      'These notes changed on another device. Yours replace them when you leave this box.',
    );
    component.saveNotes();
    fixture.detectChanges();
    expect(writes(store)).toContain(
      DeckActions.updateDeckMeta({ id: 'deck-1', notes: 'mine' }) as never,
    );
    expect(el.querySelector('.cp-notes-conflict')!.textContent!.trim()).toBe('');
  });

  it('does not take a failed save’s rollback for newer notes', async () => {
    const { component, show } = await page();
    component.notesDraft = 'mine';
    component.saveNotes();

    show('mine', [{ edit: { id: 'deck-1', notes: 'mine' } }]);
    show('saved');

    expect(component.notesDraft).toBe('mine');
  });

  it('does not call the reader’s own save a change made elsewhere', async () => {
    const { component, show } = await page();
    component.notesDraft = 'mine';
    component.saveNotes();
    // Typed again before the answer to the first save came back.
    component.notesDraft = 'mine, and more';

    show('mine');

    expect(component.notesConflict).toBeFalse();
    expect(component.notesDraft).toBe('mine, and more');
  });

  it('ignores the notes of a saved copy that is older than what it has', async () => {
    const { component, show } = await page();
    component.notesDraft = 'mine';
    component.saveNotes();
    show('mine');
    component.notesDraft = 'mine, and more';
    TestBed.inject(OfflineNoticeService).showingSaved(1);

    show('saved');

    expect(component.notesDraft).toBe('mine, and more');
    expect(component.notesConflict).toBeFalse();
  });

  for (const theirs of [false, true])
    it(
      'saves text left while held once the real read is in, changed elsewhere: ' + theirs,
      async () => {
        const { component, el, show, read, store } = await page();
        const notice = TestBed.inject(OfflineNoticeService);
        component['openSidePanel']('notes');
        component.notesDraft = 'typed before the hold';
        notice.showingSaved(1);
        read('success');
        component.saveNotes();
        notice.reachedServer();

        show(theirs ? 'theirs' : 'saved');
        read('success');

        const sent = DeckActions.updateDeckMeta({ id: 'deck-1', notes: 'typed before the hold' });
        if (theirs) {
          expect(writes(store)).not.toContain(sent as never);
          expect(el.querySelector('.cp-notes-conflict')!.textContent).toContain('another device');
        } else expect(writes(store)).toContain(sent as never);
      },
    );

  it('has its conflict line in place, empty, before there is anything to announce', async () => {
    const { component, fixture, el, show } = await page();
    component['openSidePanel']('notes');
    fixture.detectChanges();
    const line = el.querySelector('.cp-notes-conflict')!;
    expect(line?.getAttribute('role')).toBe('status');
    expect(line?.textContent!.trim()).toBe('');

    component.notesDraft = 'mine';
    show('theirs');

    expect(el.querySelector('.cp-notes-conflict')).toBe(line);
    expect(line.textContent!.trim()).toBe(
      'These notes changed on another device. Yours replace them when you leave this box.',
    );
  });

  it('does not promise that leaving the box saves while the page is a saved copy', async () => {
    const { component, el, show, read, store } = await page();
    const notice = TestBed.inject(OfflineNoticeService);
    const line = () => el.querySelector('.cp-notes-conflict')!.textContent!.trim();
    component['openSidePanel']('notes');
    component.notesDraft = 'mine';
    show('theirs');

    notice.showingSaved(1);
    read('success', 'theirs');
    component.saveNotes();

    expect(line()).toBe('These notes changed on another device. Yours are not saved yet.');
    expect(writes(store)).toEqual([]);

    notice.reachedServer();
    read('success', 'theirs');

    expect(line()).toBe(
      'These notes changed on another device. Yours replace them when you leave this box.',
    );
  });

  // The saved copy already said B, so the real read saying B changes nothing in the store.
  for (const typed of [false, true])
    it('shows the newer notes a saved copy hid, typed over them: ' + typed, async () => {
      const { component, el, show, read } = await page();
      const notice = TestBed.inject(OfflineNoticeService);
      component['openSidePanel']('notes');
      if (typed) component.notesDraft = 'mine';
      notice.showingSaved(1);
      show('theirs');
      notice.reachedServer();

      read('success', 'theirs');

      expect(component.notesDraft).toBe(typed ? 'mine' : 'theirs');
      expect(el.querySelector('.cp-notes-conflict')!.textContent!.includes('another device')).toBe(
        typed,
      );
    });

  it('takes no notes from a read while a notes save is still waiting', async () => {
    const { component, show, read } = await page();
    component.notesDraft = 'mine';
    component.saveNotes();
    show('mine', [{ edit: { id: 'deck-1', notes: 'mine' } }]);

    read('success', 'older');

    expect(component.notesDraft).toBe('mine');
    expect(component.notesConflict).toBeFalse();
  });

  it('reads the deck again after a refused notes save', async () => {
    const { component, store } = await page();
    component.notesDraft = 'mine';
    component.saveNotes();

    TestBed.inject(ActionsSubject).next(DeckActions.updateDeckMetaFailure({ error: 'No' }));

    expect(writes(store)).toContain(DeckActions.refreshDeck({ id: 'deck-1' }) as never);
  });

  it('offers Try again in Build, outside the inert board, when a held deck’s reread fails', async () => {
    // Build is remembered, so the page opens straight into it.
    localStorage.setItem('deck-swap-mode', '1');
    const { component, el, read } = await page();
    const notice = TestBed.inject(OfflineNoticeService);
    expect(component.swapMode).toBeTrue();
    notice.showingSaved(1);
    read('success');
    notice.reachedServer();
    read('failure');

    const again = Array.from(el.querySelectorAll<HTMLButtonElement>('.stale-rows button'));
    expect(again.length).toBe(1);
    expect(again[0]?.closest('[inert]')).toBeNull();
    expect(again[0]?.closest('app-deck-build')).not.toBeNull();
    const reread = spyOn(component, 'reread');
    again[0]?.click();
    expect(reread).toHaveBeenCalled();
  });

  it('holds a saved copy read-only until a real read, and says when one fails', async () => {
    const { el, read, fixture, component, store } = await page();
    const notice = TestBed.inject(OfflineNoticeService);
    component['openSidePanel']('notes');
    notice.showingSaved(1);
    read('success');
    notice.reachedServer();
    fixture.detectChanges();

    expect(el.querySelector('.rename-btn')!.getAttribute('title')).toBe('Needs the latest cards');
    expect(el.querySelector<HTMLTextAreaElement>('#deck-notes')!.readOnly).toBeTrue();
    component.notesDraft = 'typed before the hold';
    component.saveNotes();
    expect(writes(store).map((a) => (a as { type: string }).type)).not.toContain(
      DeckActions.updateDeckMeta.type,
    );

    read('failure');
    const panel = el.querySelector('app-load-error.stale-rows')!;
    expect(panel.textContent).toContain('Showing what was last loaded.');
    (store.dispatch as jasmine.Spy).calls.reset();
    panel.querySelector('button')!.click();
    expect(writes(store)).toContain(DeckActions.refreshDeck({ id: 'deck-1' }) as never);

    read('success');
    expect(el.querySelector('app-load-error.stale-rows')).toBeNull();
    expect(el.querySelector('.rename-btn')!.getAttribute('title')).toBe('Rename deck');
  });

  it('lets go of the hold when the page is left', async () => {
    const { read, fixture } = await page();
    const notice = TestBed.inject(OfflineNoticeService);
    notice.showingSaved(1);
    read('success');

    fixture.destroy();

    expect(notice.holding()).toBeFalse();
  });
});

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
    const { el, fixture } = await offline();
    control(el, '.deck-status-btn').click();
    fixture.detectChanges();
    expect(control(el, '.format-btn').getAttribute('aria-disabled')).toBe('true');
    expect(control(el, '.format-btn').title).toBe(NEEDS_CONNECTION);
    control(el, '.side-panel-close').click();
    fixture.detectChanges();
    control(el, '.deck-tag-summary').click();
    fixture.detectChanges();
    const writes = ['.rename-btn', '.deck-tag-input', '.deck-cover', '.header-add-btn'];

    for (const selector of writes) {
      const c = control(el, selector);
      expect(c).withContext(selector).not.toBeNull();
      expect(c.getAttribute('aria-disabled')).withContext(selector).toBe('true');
      expect(c.title).withContext(selector).toBe(NEEDS_CONNECTION);
    }
  });

  it('turns off the server writes in More, and keeps Notes', async () => {
    const { el, fixture } = await offline();
    el.querySelector<HTMLElement>('.deck-more-btn')!.click();
    fixture.detectChanges();
    const off = Array.from(document.querySelectorAll('.tile-menu .menu-item'))
      .filter((i) => i.getAttribute('aria-disabled') === 'true')
      .map((i) => i.getAttribute('data-id'));
    expect(off).toEqual(['publish', 'suggest', 'refine', 'export', 'cover']);
  });

  it('turns off the card steppers', async () => {
    const { el } = await offline();
    const steppers = Array.from(
      el.querySelectorAll<HTMLButtonElement>('[aria-label^="Add one"], [aria-label^="Remove one"]'),
    );

    expect(steppers.length).toBeGreaterThan(0);
    expect(steppers.every((b) => b.disabled)).toBeTrue();
  });

  it('keeps the views that need no server: the board tabs and Insights', async () => {
    const { el, fixture } = await offline();

    expect((control(el, '.board-tab') as HTMLButtonElement).disabled).toBeFalse();
    const insights = control(el, '.deck-insights-btn') as HTMLButtonElement;
    expect(insights.disabled).toBeFalse();
    insights.click();
    fixture.detectChanges();
    expect(el.querySelector('app-deck-insights [data-section=types]')).not.toBeNull();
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
      const failure = { id: 'deck-1', status, error: 'Not found', kind: 'server' as const };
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
      kind: 'server' as const,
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

  it('gives the arrived name its own heading, never "Loading…" renamed in place', async () => {
    const { store, fixture } = await setup();
    const show = (activeDeck: DeckDetailDto | null) => {
      store.setState({
        ...INITIAL_STATE,
        deck: { ...INITIAL_STATE.deck, activeDeck, loading: !activeDeck },
      });
      fixture.detectChanges();
    };
    show(null);
    const el = fixture.nativeElement as HTMLElement;
    const loading = el.querySelector<HTMLElement>('h1')!;
    expect(loading.textContent!.trim()).toBe('Loading…');

    show({ ...makeDeck([], 'commander'), id: 'deck-1', name: 'Arrived' });

    // The route focus takes a new h1; one it already focused is left alone, unannounced.
    const named = el.querySelector<HTMLElement>('h1')!;
    expect(named.textContent!.trim()).toBe('Arrived');
    expect(named).not.toBe(loading);
    expect(loading.isConnected).toBeFalse();
  });

  it('keeps the focus on Back when the deck does not load', async () => {
    const { store, fixture } = await setup();
    const el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    store.setState({
      ...INITIAL_STATE,
      deck: { ...INITIAL_STATE.deck, activeDeck: null, loading: true },
    });
    fixture.detectChanges();
    const back = el.querySelector<HTMLElement>('.back-btn')!;
    back.focus();

    store.setState({
      ...INITIAL_STATE,
      deck: { ...INITIAL_STATE.deck, activeDeck: null, failedDeck: { id: 'deck-1', status: 0 } },
    });
    fixture.detectChanges();

    expect(document.activeElement).toBe(back);
    // Only the way back is left of the header.
    const header = el.querySelector('.detail-header')!;
    expect(header.querySelectorAll('button').length).toBe(1);
    expect(header.querySelector('h1')).toBeNull();
    el.remove();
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

    const host = fixture.nativeElement as HTMLElement;
    host.querySelector<HTMLElement>('.deck-more-btn')!.click();
    fixture.detectChanges();
    document.querySelector<HTMLElement>('.tile-menu [data-id="export"]')!.click();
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
    const host = fixture.nativeElement as HTMLElement;
    host.querySelector<HTMLElement>('.deck-more-btn')!.click();
    fixture.detectChanges();
    document.querySelector<HTMLElement>('.tile-menu [data-id="export"]')!.click();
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
    const host = fixture.nativeElement as HTMLElement;
    host.querySelector<HTMLElement>('.deck-more-btn')!.click();
    fixture.detectChanges();
    document.querySelector<HTMLElement>('.tile-menu [data-id="export"]')!.click();
    fixture.detectChanges();

    (document.querySelector('app-export-dialog .modal-close-btn') as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(document.querySelector('app-export-dialog')).toBeNull();
  });
});

// ── View mode ────────────────────────────────────────────────────────────────

describe('DeckDetailComponent — view mode', () => {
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

  it('switches the drawer immediately and never reopens a closed tab', async () => {
    const { component } = await setup();
    component.openSidePanel('rules');
    component.openSidePanel('stats');
    expect(component.sideTab).toBe('stats');
    expect(component.sidePanelOpen).toBeTrue();
    component.openSidePanel('stats');
    expect(component.sidePanelOpen).toBeFalse();
  });

  it('openSidePanel opens the panel', async () => {
    const { component } = await setup();
    component.showSidePanel = false;
    component.openSidePanel('stats');
    expect(component.showSidePanel).toBeTrue();
  });

  it('asks for the deck check again from "Try again" (MtgEngine#1024)', async () => {
    const { component } = await setup();
    component.recheck();
    expect(TestBed.inject(MockStore).dispatch).toHaveBeenCalledOnceWith(
      DeckActions.recheckLegality({ deckId: 'deck-1' }),
    );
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
    fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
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
      fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
      fixture.detectChanges();
      const panel: HTMLElement = fixture.nativeElement.querySelector('.side-panel');
      expect(panel.classList.contains('is-open')).toBe(open);
      expect(panel.hasAttribute('inert')).toBe(!open);
    });

  it('Insights is expanded when showSidePanel is true', async () => {
    const { component, fixture, store } = await setup();
    store.setState({
      deck: { decks: [], activeDeck: makeDeck([], 'commander'), loading: false, error: null },
      forum: {
        posts: [],
        activePost: null,
        loading: false,
        postLoading: false,
        publishing: [],
        error: null,
      },
    });
    component.showSidePanel = true;
    fixture.detectChanges();
    const btn: HTMLElement = fixture.nativeElement.querySelector('.deck-insights-btn');
    expect(btn).toBeTruthy();
    expect(btn.getAttribute('aria-expanded')).toBe('true');
  });

  it('Insights is not expanded when showSidePanel is false', async () => {
    const { component, fixture, store } = await setup();
    store.setState({
      deck: { decks: [], activeDeck: makeDeck([], 'commander'), loading: false, error: null },
      forum: {
        posts: [],
        activePost: null,
        loading: false,
        postLoading: false,
        publishing: [],
        error: null,
      },
    });
    component.showSidePanel = false;
    fixture.detectChanges();
    const btn: HTMLElement = fixture.nativeElement.querySelector('.deck-insights-btn');
    expect(btn).toBeTruthy();
    expect(btn.getAttribute('aria-expanded')).toBe('false');
  });

  it('distinguishes a pending deck from an empty one and keeps the charts on a failed reread', async () => {
    const { component, fixture, store } = await setup();
    const panel: HTMLElement = fixture.nativeElement.querySelector('.side-panel');
    component.showSidePanel = true;
    component.sideTab = 'stats';
    const read = (activeDeck: DeckDetailDto | null, failed = false) => {
      store.setState({
        ...INITIAL_STATE,
        deck: {
          ...INITIAL_STATE.deck,
          activeDeck,
          loading: !activeDeck,
          failedDeck: failed ? { id: 'deck-1', status: 503 } : null,
        },
      });
      fixture.detectChanges();
    };
    read(null);
    expect(panel.textContent).toContain('Loading insights\u2026');
    read(makeDeck());
    expect(panel.textContent).toContain('Insights appear once cards are added.');
    expect(panel.querySelector('article')).toBeNull();
    const held = makeDeck([
      makeDeckCard({
        cardDetails: makeCard({ cardTypes: [CardType.Artifact], manaCost: '{3}', manaValue: 3 }),
      }),
    ]);
    read(held);
    const curve = panel.querySelector('[data-section=manaCurve]');
    expect(curve).not.toBeNull();
    expect(panel.querySelector('[data-section=colorBalance]')).toBeNull();
    read(held, true);
    expect(panel.querySelector('[data-section=manaCurve]')).toBe(curve);
  });
  async function insights(providers: Provider[] = []) {
    const { component, fixture, store } = await setup(providers);
    const card = makeDeckCard({
      cardDetails: makeCard({
        cardTypes: [CardType.Creature],
        manaValue: 3,
        manaCost: '{R}',
        subtypes: ['Wolf'],
        rarity: 'rare',
        oracleText: 'Create a Wolf token.',
      }),
    });
    Object.assign(card.cardDetails!, { prices: { usd: 2 }, producedMana: ['G'] });
    store.setState({
      ...INITIAL_STATE,
      deck: { ...INITIAL_STATE.deck, activeDeck: makeDeck([card]) },
    });
    component.showSidePanel = true;
    component.showPrices = true;
    component.sideTab = 'stats';
    fixture.detectChanges();
    const panel: HTMLElement = fixture.nativeElement.querySelector('.side-panel');
    return { component, fixture, store, panel, card };
  }
  describe('Price by group', () => {
    const priced = (
      id: string,
      usd: number | null,
      details: Partial<CardDto> = {},
      quantity = 1,
    ) => {
      const row = makeDeckCard({
        id,
        oracleId: id,
        quantity,
        cardDetails: makeCard({
          name: id,
          cardTypes: [CardType.Creature],
          manaValue: 1,
          manaCost: '{R}',
          colorIdentity: [ManaColor.Red],
          rarity: 'rare',
          ...details,
        }),
      });
      Object.assign(row.cardDetails!, { prices: usd == null ? {} : { usd } });
      return row;
    };
    const land = (usd: number | null) =>
      priced('Land card', usd, {
        cardTypes: [CardType.Land],
        manaValue: 0,
        manaCost: '',
        colorIdentity: [],
        rarity: 'common',
      });
    const DECK = [
      priced('One', 10),
      priced('Two', 2.5, { manaValue: 2, manaCost: '{1}{G}', rarity: 'uncommon' }, 2),
      land(3),
      priced('Bare', null, {}, 2),
    ];
    async function open(rows = DECK, commander?: string) {
      const view = await insights();
      const deck = makeDeck(rows);
      deck.commanderOracleId = commander ?? null;
      view.store.setState({
        ...INITIAL_STATE,
        deck: { ...INITIAL_STATE.deck, activeDeck: deck },
      });
      view.fixture.detectChanges();
      const price = () => view.panel.querySelector<HTMLElement>('[data-section=priceByGroup]')!;
      const tiles = () =>
        Array.from(price().querySelectorAll<HTMLElement>('.layout:not([inert]) .set-tile'));
      const names = () => tiles().map((t) => t.getAttribute('aria-label'));
      const tile = (label: string) =>
        tiles().find((t) => t.getAttribute('aria-label')!.startsWith(label + ','))!;
      const group = (mode: CardGroupMode) => {
        view.component.setSortMode(mode);
        view.fixture.detectChanges();
      };
      const click = (el: HTMLElement) => {
        el.click();
        view.fixture.detectChanges();
      };
      const tokens = () =>
        Array.from(view.fixture.nativeElement.querySelectorAll('.filter-token'), (t) =>
          (t as HTMLElement).textContent!.trim(),
        );
      return { ...view, price, tiles, names, tile, group, click, tokens };
    }

    it('groups money by mana value, dearest first, with the unpriced line only here', async () => {
      const { price, names, panel } = await open();
      expect(price().querySelector('h3')!.textContent).toBe('Price by mana value');
      expect(names()).toEqual([
        'Mana value 1, $10.00, 3 copies',
        'Mana value 2, $5.00, 2 copies',
        'Lands, $3.00, 1 copy',
      ]);
      expect(price().querySelector('.note')!.textContent!.trim()).toBe('2 cards have no price.');
      expect(panel.querySelector('[data-section=mostValuable] .note')).toBeNull();
    });

    it('counts the commander and says so', async () => {
      const { price, names } = await open(DECK, 'One');
      expect(names()[0]).toBe('Mana value 1, $10.00, 3 copies');
      expect(price().querySelector('.note')!.textContent!.trim()).toBe(
        '2 cards have no price. Includes the commander.',
      );
    });

    it('follows the board grouping, and shows types without one', async () => {
      const { price, names, group } = await open();
      const heading = () => price().querySelector('h3')!.textContent;
      for (const mode of ['none', 'name', 'type'] as const) {
        group(mode);
        expect(heading()).withContext(mode).toBe('Price by type');
        expect(names())
          .withContext(mode)
          .toEqual(['Creatures, $15.00, 5 copies', 'Lands, $3.00, 1 copy']);
      }
      group('rarity');
      expect(heading()).toBe('Price by rarity');
      expect(names()).toEqual([
        'Rare, $10.00, 3 copies',
        'Uncommon, $5.00, 2 copies',
        'Common, $3.00, 1 copy',
      ]);
    });

    it('says why a deck of two-type cards adds up to more', async () => {
      const both = priced('Golem', 4, { cardTypes: [CardType.Artifact, CardType.Creature] });
      const { price, names, group } = await open([both]);
      group('type');
      expect(names()).toEqual(['Creatures, $4.00, 1 copy', 'Artifacts, $4.00, 1 copy']);
      expect(price().querySelector('.note')!.textContent!.trim()).toBe(
        'A card with two types counts in both.',
      );
    });

    it('filters the board to a mana value or the lands, and undoes it', async () => {
      const { tile, click, tokens } = await open();
      click(tile('Mana value 2'));
      expect(tokens()).toEqual(['Mana value: 2']);
      expect(tile('Mana value 2').getAttribute('aria-pressed')).toBe('true');
      click(tile('Mana value 2'));
      expect(tokens()).toEqual([]);
      expect(tile('Mana value 2').getAttribute('aria-pressed')).toBe('false');
      click(tile('Lands'));
      expect(tokens()).toEqual(['Type: Land']);
    });

    it('filters by a color of the identity and by rarity', async () => {
      const { tile, click, tokens, group } = await open();
      group('color-identity');
      click(tile('Red'));
      expect(tokens()).toEqual(['Exactly red']);
      expect(tile('Red').getAttribute('aria-pressed')).toBe('true');
      click(tile('Red'));
      expect(tokens()).toEqual([]);
      group('rarity');
      click(tile('Uncommon'));
      expect(tokens()).toEqual(['Rarity: Uncommon']);
    });

    it('offers no click on a color by mana cost, which the color filter does not match', async () => {
      const { tile, click, tokens, group } = await open();
      group('color');
      expect(tile('Red').getAttribute('role')).toBe('img');
      click(tile('Red'));
      expect(tokens()).toEqual([]);
    });

    it('filters to mythic, which the board calls Mythic Rare', async () => {
      const { tile, click, tokens, group } = await open([
        priced('Myth', 10, { rarity: 'mythic' }),
        priced('Plain', 5, { rarity: 'common' }),
      ]);
      group('rarity');
      expect(tile('Mythic Rare').getAttribute('role')).toBe('button');
      click(tile('Mythic Rare'));
      expect(tokens()).toEqual(['Rarity: Mythic']);
    });

    it('offers no click where the board has no filter for the group', async () => {
      // Two groups: a map of one compares nothing and is left out.
      const { tile, click, tokens, group } = await open([
        priced('One', 10, { subtypes: ['Elf'] }),
        priced('Two', 5, { subtypes: ['Goblin'] }),
      ]);
      group('subtype');
      expect(tile('Elf').getAttribute('role')).toBe('img');
      expect(tile('Elf').getAttribute('aria-pressed')).toBeNull();
      expect(getComputedStyle(tile('Elf')).cursor).not.toBe('pointer');
      click(tile('Elf'));
      expect(tokens()).toEqual([]);
    });

    it('says in one line that no card has a price, and draws no $0', async () => {
      const { price } = await open([land(null)]);
      expect(price().querySelector('app-set-tiles')).toBeNull();
      expect(price().querySelector('p')!.textContent!.trim()).toBe('No card here has a price.');
      expect(price().textContent).not.toContain('$');
    });

    it('leaves the card out while prices are hidden', async () => {
      const { component, fixture, price } = await open();
      expect(price()).not.toBeNull();
      component.setShowPrices(false);
      fixture.detectChanges();
      expect(price()).toBeNull();
    });
  });
  it('opens the chosen printing and the token creator, leaving made-only mana passive', async () => {
    const { component, fixture, panel, card } = await insights();
    const open = spyOn(component, 'openCard');
    panel.querySelector<HTMLElement>('app-top-cards [role=button]')!.click();
    expect(open).toHaveBeenCalledOnceWith(card);
    panel.querySelector<HTMLButtonElement>('.stats-extra-row')!.click();
    expect(open.calls.allArgs()).toEqual([[card], [card]]);
    // All cards match, so the count alone cannot tell the filter bar to refresh.
    panel.querySelector<HTMLElement>('[data-section=types] [aria-pressed]')!.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.filter-token')?.textContent).toContain('Creature');
    const rows = panel.querySelectorAll('[data-section=colorBalance] tbody tr');
    expect(rows.length).toBe(2);
    expect(rows[0].querySelector('[role=button]')?.textContent).toContain('Red');
    expect(rows[1].querySelector('[role=button]')).toBeNull();
    expect(Array.from(rows[1].querySelectorAll('td b')).map((e) => e.textContent)).toEqual([
      '0',
      '1',
    ]);
  });
  it('orders the compact cards, starts Types on Icons and omits prices when switched off', async () => {
    const { component, fixture, panel, store, card } = await insights();
    // A second mana value, so that the price map has two groups to compare.
    const second = makeDeckCard({
      id: 'second',
      oracleId: 'second',
      cardDetails: makeCard({ cardTypes: [CardType.Instant], manaValue: 1, manaCost: '{R}' }),
    });
    Object.assign(second.cardDetails!, { prices: { usd: 1 } });
    store.setState({
      ...INITIAL_STATE,
      deck: { ...INITIAL_STATE.deck, activeDeck: makeDeck([card, second]) },
    });
    component.onFiltersChanged();
    fixture.detectChanges();
    expect(Array.from(panel.querySelectorAll('article')).map((e) => e.dataset['section'])).toEqual([
      'manaCurve',
      'colorBalance',
      'types',
      'priceByGroup',
      'mostValuable',
      'subtypes',
      'deckRarity',
      'tokens',
    ]);
    expect(panel.querySelector('[data-section=types] app-view-menu')?.textContent).toContain(
      'Icons',
    );
    expect(panel.querySelector('[data-section=subtypes] [role=button]')).toBeNull();
    expect(panel.querySelector('[data-section=colorBalance] app-view-menu')?.textContent).toContain(
      'Donut',
    );
    component.setShowPrices(false);
    fixture.detectChanges();
    expect(panel.querySelector('[data-section=mostValuable]')).toBeNull();
  });
  for (const [copies, note] of [
    [1, '1 card has no price.'],
    [30, '30 cards have no price.'],
    [1234, '1,234 cards have no price.'],
  ] as const) {
    it('says once, on the price card, that ' + note, async () => {
      const { component, fixture, store, panel, card } = await insights();
      const none = makeDeckCard({
        id: 'unpriced',
        oracleId: 'unpriced',
        quantity: copies,
        cardDetails: makeCard({ cardTypes: [CardType.Instant] }),
      });
      store.setState({
        ...INITIAL_STATE,
        deck: { ...INITIAL_STATE.deck, activeDeck: makeDeck([card, none]) },
      });
      component.onFiltersChanged();
      fixture.detectChanges();
      const value = panel.querySelector('[data-section=priceByGroup]')!;
      expect(value.querySelector('.note')?.textContent?.trim()).toBe(note);
      const whole = panel.querySelector('app-deck-insights')!.textContent!;
      expect(whole.split(/without a price|no price/).length).toBe(2);
      expect(panel.querySelector('.summary')!.textContent).not.toContain('$');
    });
  }
  const zero = (id: string, cardTypes: CardType[], quantity: number) =>
    makeDeckCard({
      id,
      oracleId: id,
      quantity,
      cardDetails: makeCard({ cardTypes, manaValue: 0, manaCost: '{0}' }),
    });
  it('explains a card counted twice under Types only where a card has two types', async () => {
    const { component, fixture, store, panel } = await insights();
    const types = (cardTypes: CardType[]) => {
      const deck = makeDeck([zero('one', cardTypes, 1)]);
      store.setState({ ...INITIAL_STATE, deck: { ...INITIAL_STATE.deck, activeDeck: deck } });
      component.onFiltersChanged();
      fixture.detectChanges();
      return panel.querySelector('[data-section=types]')!.textContent!;
    };
    const note = 'A card with two types counts in both.';
    expect(types([CardType.Artifact])).not.toContain(note);
    expect(types([CardType.Artifact, CardType.Creature])).toContain(note);
  });
  it('leaves lands out of mana value 0, as the curve and the Lands group do', async () => {
    const { component, fixture, store, panel, card } = await insights();
    const deck = makeDeck([
      card,
      zero('rock', [CardType.Artifact], 2),
      zero('forest', [CardType.Land], 10),
      zero('arbor', [CardType.Land, CardType.Creature], 1),
    ]);
    store.setState({ ...INITIAL_STATE, deck: { ...INITIAL_STATE.deck, activeDeck: deck } });
    component.onFiltersChanged();
    fixture.detectChanges();
    panel.querySelector<HTMLElement>('[data-section=manaCurve] [aria-pressed]')!.click();
    fixture.detectChanges();
    expect(component.filters.cmc).toBe('0');
    expect(component.filteredCards(deck).map((c) => c.id)).toEqual(['rock']);
    expect(panel.querySelector('.selection [role=status]')!.textContent).toContain('2 cards');
  });
  it('offers no mana value 0 where only lands have it, and keeps the choice that drops them', async () => {
    const { component, card } = await insights();
    const forest = zero('forest', [CardType.Land], 10);
    expect(component.view.choices(makeDeck([card, forest])).choices.cmc).toEqual(['3']);
    expect(component.view.choices(makeDeck([card, forest])).choices.uniform).not.toContain('cmc');
    expect(component.view.choices(makeDeck([card])).choices.uniform).toContain('cmc');
    const rock = zero('rock', [CardType.Artifact], 1);
    expect(component.view.choices(makeDeck([rock, forest])).choices.cmc).toEqual(['0']);
  });
  it('makes a column or color with nothing in it no button, unless it is chosen', async () => {
    const { component, fixture, panel } = await insights();
    const column = (i: number) =>
      panel.querySelectorAll<HTMLElement>('[data-section=manaCurve] .sc-vbar-col')[i];
    const green = () =>
      panel.querySelectorAll<HTMLElement>('[data-section=colorBalance] tbody th span')[1];
    expect(column(3).getAttribute('role')).toBe('button');
    expect(column(1).getAttribute('role')).toBe('img');
    column(1).click();
    expect(component.filters.cmc).toBeNull();
    // Green is only made by this card, never needed.
    expect(green().getAttribute('role')).toBe('img');
    expect(green().getAttribute('tabindex')).toBeNull();
    component.filters.toggleCmc('1');
    component.filters.toggleColor('G');
    component.onFiltersChanged();
    fixture.detectChanges();
    expect(column(1).getAttribute('aria-pressed')).toBe('true');
    expect(green().getAttribute('aria-pressed')).toBe('true');
    column(1).click();
    green().click();
    expect(component.filters.cmc).toBeNull();
    expect(component.filters.colors.size).toBe(0);
  });
  // Chromium drops focus from a box that stopped being focusable at the next frame.
  const nextFrame = () => new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
  // The curve as a table: columns redraw as bars when a narrow test window squeezes them.
  async function curveTable() {
    const prefs = jasmine.createSpyObj<PreferencesApiService>('prefs', ['load', 'save'], {
      insightViews: { manaCurve: 'table' },
    });
    prefs.load.and.returnValue(of({ deckLayout: 'visual' }));
    const made = await insights([{ provide: PreferencesApiService, useValue: prefs }]);
    const mark = (value: number) =>
      made.panel.querySelectorAll<HTMLElement>(
        '[data-section=manaCurve] tbody [tabindex], [data-section=manaCurve] tbody .chart-empty',
      )[value];
    return { ...made, mark };
  }

  it('keeps focus on a chosen empty mark undone by the Enter key', async () => {
    const { component, fixture, mark } = await curveTable();
    component.filters.toggleCmc('1');
    component.onFiltersChanged();
    fixture.detectChanges();
    const row = mark(1);
    row.focus();
    expect(document.activeElement).toBe(row);
    row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    fixture.detectChanges();
    await nextFrame();
    expect(component.filters.cmc).toBeNull();
    expect(document.activeElement).toBe(row);
    expect(row.getAttribute('tabindex')).toBe('-1');
  });
  it('keeps focus on a mark that emptied while chosen when Clear undoes it', async () => {
    const { component, fixture, store, panel, card, mark } = await curveTable();
    const row = mark(3);
    row.click();
    fixture.detectChanges();
    const moved = { ...card, cardDetails: { ...card.cardDetails!, manaValue: 2 } };
    store.setState({
      ...INITIAL_STATE,
      deck: { ...INITIAL_STATE.deck, activeDeck: makeDeck([moved]) },
    });
    component.onFiltersChanged();
    fixture.detectChanges();
    panel.querySelector<HTMLElement>('.selection .clear')!.click();
    fixture.detectChanges();
    await nextFrame();
    expect(component.filters.cmc).toBeNull();
    expect(document.activeElement).toBe(row);
  });
  /** One Color balance card over the given deck cards, in a saved view or the first one. */
  async function balance(cards: CollectionCardDto[], view?: string) {
    localStorage.clear();
    const prefs = jasmine.createSpyObj<PreferencesApiService>('prefs', ['load', 'save'], {
      insightViews: view ? { colorBalance: view } : {},
    });
    prefs.load.and.returnValue(of({ deckLayout: 'visual' }));
    const made = await insights([{ provide: PreferencesApiService, useValue: prefs }]);
    made.store.setState({
      ...INITIAL_STATE,
      deck: { ...INITIAL_STATE.deck, activeDeck: makeDeck(cards) },
    });
    made.component.onFiltersChanged();
    made.fixture.detectChanges();
    const card = made.panel.querySelector<HTMLElement>('[data-section=colorBalance]')!;
    const all = (selector: string) => Array.from(card.querySelectorAll<HTMLElement>(selector));
    const text = (selector: string) =>
      all(selector).map((e) => e.textContent!.replace(/\s+/g, ' ').trim());
    return { ...made, card, all, text };
  }
  const mana = (id: string, manaCost: string, producedMana: string[], quantity = 1) => {
    const details = makeCard({ cardTypes: [CardType.Creature], manaValue: 1, manaCost });
    Object.assign(details, { producedMana });
    return makeDeckCard({ id, oracleId: id, quantity, cardDetails: details });
  };
  const strokes = (marks: HTMLElement[]) => marks.map((m) => m.getAttribute('stroke'));

  it('draws what is needed as a ring around what is made, and names both', async () => {
    const { card, all, text } = await balance([mana('a', '{R}', ['G'])]);
    expect(card.querySelector('app-view-menu')!.textContent).toContain('Donut');
    expect(strokes(all('circle.outer'))).toEqual(['var(--chart-r)']);
    expect(strokes(all('circle.inner'))).toEqual(['var(--chart-g)']);
    expect(+all('circle.outer')[0].getAttribute('r')!).toBeGreaterThan(
      +all('circle.inner')[0].getAttribute('r')!,
    );
    expect(text('.rings-note')).toEqual(['Outer ring needed, inner ring made.']);
    expect(all('.pc-legend-row').length).toBe(0);
    expect(text('tbody th')).toEqual(['Red', 'Green']);
  });
  it('folds made-only colors with one count into one row that still names each', async () => {
    const { all, text } = await balance([mana('a', '{R}', ['W', 'U', 'B'])]);
    expect(text('tbody th')).toEqual(['Red']);
    expect(text('tbody tr.rest')).toEqual(['White, Blue, Black: none needed, 1 each made']);
    expect(all('tbody tr.rest .ms').length).toBe(3);
    expect(all('tbody tr.rest [role=button]').length).toBe(0);
  });
  it('gives made-only colors their own rows when their counts differ', async () => {
    const { all, text } = await balance([mana('a', '{R}', ['W']), mana('b', '{R}', ['U'], 2)]);
    expect(text('tbody th')).toEqual(['White', 'Blue', 'Red']);
    expect(all('tbody tr.rest').length).toBe(0);
  });
  it('keeps the row and the focus of a once-chosen color that only the deck makes', async () => {
    const { component, fixture, all, text } = await balance([mana('a', '{R}', ['W', 'U', 'B'])]);
    component.filters.toggleColor('W');
    component.onFiltersChanged();
    fixture.detectChanges();
    const white = all('tbody th [role=button]')[0];
    expect(white.textContent).toContain('White');
    white.focus();
    white.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    fixture.detectChanges();
    await nextFrame();
    expect(component.filters.colors.size).toBe(0);
    expect(text('tbody th')).toEqual(['White', 'Red']);
    expect(document.activeElement).toBe(white);
  });
  it('filters from a needed slice and offers nothing on a made one', async () => {
    const { component, fixture, all } = await balance([mana('a', '{R}', ['G'])]);
    const inner = all('circle.inner')[0];
    expect(inner.classList).not.toContain('chart-action');
    inner.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(component.filters.colors.size).toBe(0);
    const outer = all('circle.outer')[0];
    expect(outer.classList).toContain('chart-action');
    outer.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    fixture.detectChanges();
    expect(Array.from(component.filters.colors)).toEqual(['R']);
    expect(all('circle.outer')[0].classList).toContain('chart-selected');
    expect(all('tbody th [role=button]')[0].getAttribute('aria-pressed')).toBe('true');
  });
  it('draws the saved split bar as two named bars, only the needed one pressable', async () => {
    const { component, fixture, all, text } = await balance([mana('a', '{R}', ['G'])], 'splitBar');
    expect(text('.bar h4')).toEqual(['Needed', 'Made']);
    expect(all('circle').length).toBe(0);
    const [needed, made] = all('app-split-bar');
    expect(needed.querySelector('.key')).toBeNull();
    const segment = (bar: HTMLElement) => bar.querySelector<HTMLElement>('.stack > div')!;
    expect(segment(needed).style.background).toBe('var(--chart-r)');
    expect(segment(made).style.background).toBe('var(--chart-g)');
    segment(made).click();
    expect(component.filters.colors.size).toBe(0);
    expect(segment(made).classList).not.toContain('chart-action');
    segment(needed).click();
    fixture.detectChanges();
    expect(Array.from(component.filters.colors)).toEqual(['R']);
    expect(text('tbody th')).toEqual(['Red', 'Green']);
  });
  it('keeps the table view whole: every color a row, and no drawing', async () => {
    const { all, text } = await balance([mana('a', '{R}', ['W', 'U', 'B'])], 'table');
    expect(text('tbody th')).toEqual(['White', 'Blue', 'Black', 'Red']);
    expect(all('circle, app-split-bar, tr.rest').length).toBe(0);
  });
  it('draws one ring and says why when nothing is made', async () => {
    const { all, text } = await balance([mana('a', '{R}', [])]);
    expect(all('circle.outer, circle.inner').length).toBe(1);
    expect(text('.rings-note')).toEqual(['The ring shows mana needed. No card here makes mana.']);
  });
  it('draws one ring and says why when no cost has a color', async () => {
    const { all, text } = await balance([mana('a', '{3}', ['G'])]);
    expect(all('circle.outer, circle.inner').length).toBe(1);
    expect(text('.rings-note')).toEqual([
      'The ring shows mana made. No cost here has a mana symbol.',
    ]);
  });
  it('writes a share under one percent as <1%', async () => {
    const { all } = await balance([mana('a', '{R}', []), mana('b', '{G}', [], 200)]);
    expect(all('tbody tr:first-child td span')[0].textContent).toBe('<1%');
  });
  for (const [section, facet, value] of [
    ['types', 'types', 'Creature'],
    ['deckRarity', 'rarities', 'rare'],
    ['colorBalance', 'colors', 'R'],
  ] as const) {
    it('reflects and removes the board selection for ' + section, async () => {
      const { component, fixture, panel } = await insights();
      const mark = () =>
        panel.querySelector<HTMLElement>('[data-section=' + section + '] [aria-pressed]');
      expect(mark()?.getAttribute('aria-pressed')).toBe('false');
      component.filters[facet].add(value);
      component.onFiltersChanged();
      fixture.detectChanges();
      expect(mark()?.getAttribute('aria-pressed')).toBe('true');
      mark()!.click();
      fixture.detectChanges();
      expect(component.filters[facet].size).toBe(0);
      expect(mark()?.getAttribute('aria-pressed')).toBe('false');
    });
  }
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
    component.onGroupsListDrop();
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
    component.onGroupsListDrop();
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
    component.onGroupsListDrop();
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
    component.onGroupsListDrop();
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

  it('beginColumnDrag sets isDraggingMultiCols when col is in a multi-selection', async () => {
    const { component } = await setup();
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: [] },
      { id: 'col-2', label: 'B', cardIds: [] },
    ];
    component.dragSelectedColIds = new Set(['col-1', 'col-2']);
    component.beginColumnDrag(component.freeColumns[0]);
    expect(component.isDraggingMultiCols).toBeTrue();
  });

  it('beginColumnDrag builds multiDragColIds in freeColumns order', async () => {
    const { component } = await setup();
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: [] },
      { id: 'col-2', label: 'B', cardIds: [] },
      { id: 'col-3', label: 'C', cardIds: [] },
    ];
    component.dragSelectedColIds = new Set(['col-3', 'col-1']); // reversed insertion order
    component.beginColumnDrag(component.freeColumns[0]);
    // Should be in freeColumns order: col-1 before col-3
    expect(component.multiDragColIds).toEqual(['col-1', 'col-3']);
  });

  it('beginColumnDrag stays in single-col mode when col not in selection', async () => {
    const { component } = await setup();
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: [] },
      { id: 'col-2', label: 'B', cardIds: [] },
    ];
    component.dragSelectedColIds = new Set(['col-2', 'col-3']); // col-1 not selected
    component.beginColumnDrag(component.freeColumns[0]);
    expect(component.isDraggingMultiCols).toBeFalse();
    expect(component.multiDragColIds).toHaveSize(0);
  });

  it('beginColumnDrag stays in single-col mode when only one column is selected', async () => {
    const { component } = await setup();
    component.freeColumns = [{ id: 'col-1', label: 'A', cardIds: [] }];
    component.dragSelectedColIds = new Set(['col-1']); // size === 1
    component.beginColumnDrag(component.freeColumns[0]);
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
    component.onGroupsListDrop();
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
    component.onGroupsListDrop();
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
    component.onGroupsListDrop();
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
    component.onGroupsListDrop();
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
    component.onGroupsListDrop();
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

  it('removes a chosen cover from the window: the save sends exactly {"coverUri":null}', async () => {
    const { component, fixture, store } = await setup();
    store.setState({
      ...INITIAL_STATE,
      deck: { ...INITIAL_STATE.deck, activeDeck: { ...makeDeck(), coverUri: 'art.jpg' } },
    });
    component.openDetailCoverPicker(makeDeck());
    fixture.detectChanges();

    (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.cp-remove')!.click();

    const sent = (store.dispatch as jasmine.Spy).calls
      .allArgs()
      .map(([action]) => action)
      .filter((action) => action.type === DeckActions.updateDeckMeta.type);
    expect(sent.length).toBe(1);
    const { type, id, ...patch } = sent[0];
    expect([type, id]).toEqual([DeckActions.updateDeckMeta.type, 'deck-1']);
    expect(JSON.stringify(patch)).toBe('{"coverUri":null}');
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
        publishing: [],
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
        publishing: [],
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
        publishing: [],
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
        publishing: [],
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
        publishing: [],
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

    expect(el.querySelector('.deck-status-btn')).not.toBeNull();
    expect(el.querySelector('.deck-status-btn')!.textContent!).toContain('Commander');
  }, 10000); // extend Jasmine timeout to allow the 2-second wait
});

// ── eligibleCommanders ────────────────────────────────────────────────────────

describe('DeckDetailComponent — eligibleCommanders', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('says the card stayed when the second commander was refused after the add', async () => {
    const { component, store } = await setup();
    component.currentDeck = { ...makeDeck(), commanderOracleId: 'first', format: 'commander' };
    const row = makeDeckCard({ id: 'new', oracleId: 'partner' });
    (TestBed.inject(DeckApiService).addCard as jasmine.Spy).and.returnValue(of(row));
    const toast = spyOn(TestBed.inject(ToastService), 'error');
    component.choosePartner(makeCard({ oracleId: 'partner', name: 'Zed' }));
    answerSave(store.dispatch as jasmine.Spy, 'Server broke');
    expect(toast).toHaveBeenCalledOnceWith(
      'Zed was added to the deck, but not made second commander: Server broke',
    );
  });

  it('accepts a marked Vehicle drop and explains a refused planeswalker drop', async () => {
    const fixture = await configure([provideStore({ deck: deckReducer, forum: forumReducer })]);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    const store = TestBed.inject(Store);
    const ship = makeDeckCard({
      id: 'ship',
      oracleId: 'ship',
      cardDetails: {
        ...makeCard({ cardTypes: [CardType.Artifact] }),
        commanderFormats: ['commander'],
      },
    });
    const walker = makeDeckCard({
      id: 'walker',
      oracleId: 'walker',
      cardDetails: {
        ...makeCard({ supertypes: ['Legendary'], cardTypes: [CardType.Planeswalker] }),
        commanderFormats: ['brawl'],
      },
    });
    const deck = makeDeck([ship, walker], 'commander');
    store.dispatch(DeckActions.loadDeckSuccess({ deck }));
    fixture.detectChanges();
    let message = '';
    TestBed.inject(ToastService).toasts$.subscribe(
      (list) => (message = list.at(-1)?.message ?? ''),
    );
    for (const id of ['walker', 'ship']) {
      page.dragCardId = id;
      const over = new DragEvent('dragover', { cancelable: true });
      page.onCpSlotDragOver(over, deck);
      expect(over.defaultPrevented).toBeTrue();
      expect(page.cpSlotDragOver).toBe(id === 'ship');
      page.onCpSlotDrop(deck, new DragEvent('drop'));
      expect(page.currentDeck?.commanderOracleId).toBe(id === 'ship' ? 'ship' : null);
    }
    expect(message).toBe('This card can’t be a commander in this format.');
    expect(page.eligibleCommanders({ ...deck, format: 'brawl' })).toEqual([walker]);
  });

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

  it('keeps a chosen size on the device and on the account', async () => {
    const { component } = await setup();
    const save = TestBed.inject(PreferencesApiService).save as jasmine.Spy;
    save.calls.reset();
    component.setZoom(1.3);
    expect(component.zoomLevel).toBe(1.3);
    expect(localStorage.getItem('deck-zoom')).toBe('1.3');
    expect(save).toHaveBeenCalledOnceWith({ deckZoom: 1.3 });
  });

  it('keeps the size between half and double', async () => {
    const { component } = await setup();
    component.setZoom(3);
    expect(component.zoomLevel).toBe(2);
    component.setZoom(0.1);
    expect(component.zoomLevel).toBe(0.5);
  });

  it('saves nothing when the size does not change', async () => {
    const { component } = await setup();
    const save = TestBed.inject(PreferencesApiService).save as jasmine.Spy;
    component.setZoom(2);
    save.calls.reset();
    component.setZoom(2.5);
    expect(save).not.toHaveBeenCalled();
  });
});

// ── The View panel (MtgEngine#847) ────────────────────────────────────────────

describe('DeckDetailComponent — View panel', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  const creature = (id: string, name: string, manaValue: number, usd: number | null = 1) =>
    makeDeckCard({
      id,
      oracleId: id,
      cardDetails: makeCard({
        name,
        manaValue,
        cardTypes: [CardType.Creature],
        prices: { usd } as ReturnType<typeof makeCard>['prices'],
      }),
    });
  // Names and mana values run opposite ways, so each sort gives its own order.
  const CARDS = [creature('a', 'Ant', 3), creature('b', 'Bat', 2), creature('c', 'Cat', 1, null)];

  /** The page with `cards` on the board, under the account's `saved` choices. */
  async function page(saved: UserPreferences = {}, cards = CARDS) {
    const prefs = jasmine.createSpyObj<PreferencesApiService>('prefs', ['load', 'save']);
    prefs.load.and.returnValue(of(saved));
    const made = await setup([{ provide: PreferencesApiService, useValue: prefs }]);
    const deck = makeDeck(cards);
    made.store.setState({ ...INITIAL_STATE, deck: { ...INITIAL_STATE.deck, activeDeck: deck } });
    made.fixture.detectChanges();
    const el: HTMLElement = made.fixture.nativeElement;
    const names = () => component.getGroups(deck)[0].cards.map((c) => c.cardDetails!.name);
    const component = made.component;
    return { ...made, component, deck, el, names, save: prefs.save };
  }

  const trigger = (el: HTMLElement) =>
    el.querySelector('app-collection-view .view-trigger')!.getAttribute('aria-label')!;

  it('sizes stacks from the open board before filtering and follows regrouping', async () => {
    const { component, fixture, deck, el } = await page({ deckLayout: 'stacks', deckGroup: 'cmc' });
    component.filters.query = 'Ant';
    component.onFiltersChanged();
    fixture.detectChanges();
    const count = () =>
      el.querySelector<HTMLElement>('.groups-list')!.style.getPropertyValue('--group-count');
    expect(el.querySelectorAll('.cmc-group').length).toBe(1);
    expect(count()).toBe('3');
    component.setSortMode('type', deck);
    fixture.detectChanges();
    expect(count()).toBe('1');
  });

  it('replaces the old View controls with the four layouts', async () => {
    const { el } = await page();
    const layouts = el.querySelectorAll('app-collection-view [aria-label="Layout"] [role="radio"]');
    expect(Array.from(layouts, (b) => b.textContent!.trim())).toEqual([
      'List',
      'Grid',
      'Stacks',
      'Free arrange',
    ]);
    expect(el.querySelector('.view-toggle, .cgf-view-btn, .density-picker')).toBeNull();
  });

  for (const [saved, shown] of [
    ['list', 'list'],
    ['grid', 'grid'],
    ['stacks', 'stacks'],
    // The older word: groups in columns on a wide screen.
    ['visual', 'stacks'],
  ] as const) {
    it(`opens a deck saved as ${saved} in ${shown}`, async () => {
      const { component } = await page({ deckLayout: saved });
      expect(component.layout).toBe(shown);
    });
  }

  it('saves the chosen layout by its own name', async () => {
    const { component, deck, save } = await page({ deckLayout: 'list' });
    component.setLayout('grid', deck);
    expect(component.viewMode).toBe('visual');
    expect(component.groupDir).toBe('v');
    expect(save).toHaveBeenCalledWith({ deckLayout: 'grid', deckDisplay: 'half' });
    component.setLayout('stacks', deck);
    expect(save).toHaveBeenCalledWith({ deckLayout: 'stacks', deckDisplay: 'half' });
  });

  it('keeps Free arrange to this deck and this browser', async () => {
    const { component, deck, save } = await page();
    component.setLayout('free', deck);
    expect(component.layout).toBe('free');
    expect(localStorage.getItem('deck-layout-free-deck-1')).toBe('1');
    expect(save).not.toHaveBeenCalled();
  });

  it('opens with the account grouping, sort, Show, size and Build', async () => {
    const { component, names } = await page({
      deckLayout: 'grid',
      deckGroup: 'type',
      deckSort: 'name',
      deckSortDir: 'desc',
      deckDisplay: 'full',
      deckZoom: 1.5,
      deckSwapMode: false,
    });
    expect(component.sortMode).toBe('type');
    expect(names()).toEqual(['Cat', 'Bat', 'Ant']);
    expect(component.stackDensity).toBe('full');
    expect(component.zoomLevel).toBe(1.5);
  });

  it('sorts inside each group, both ways', async () => {
    const { component, names, save } = await page({ deckGroup: 'type' });
    expect(names()).toEqual(['Cat', 'Bat', 'Ant']);
    component.setDeckSort('name');
    expect(names()).toEqual(['Ant', 'Bat', 'Cat']);
    component.reverseSort();
    expect(names()).toEqual(['Cat', 'Bat', 'Ant']);
    expect(save).toHaveBeenCalledWith({ deckSort: 'name' });
    expect(save).toHaveBeenCalledWith({ deckSortDir: 'desc' });
  });

  it('draws a stack in the sort order', async () => {
    const { component, deck } = await page({ deckGroup: 'type' });
    const [group] = component.getGroups(deck);
    const stack = component.getStackCards(group.key, group.cards);
    expect(stack.map((c) => c.cardDetails!.name)).toEqual(['Cat', 'Bat', 'Ant']);
  });

  it('draws a dragged stack in the new sort once the reader replaces the order', async () => {
    const { component, deck } = await page({ deckGroup: 'type' });
    const stack = () => {
      const [group] = component.getGroups(deck);
      return component.getStackCards(group.key, group.cards).map((c) => c.cardDetails!.name);
    };
    component['stackOrders'].set(component.getGroups(deck)[0].key, ['b', 'a', 'c']);
    expect(stack()).toEqual(['Bat', 'Ant', 'Cat']);
    component.setDeckSort('name');
    component.confirmReorder();
    expect(stack()).toEqual(['Ant', 'Bat', 'Cat']);
  });

  it('asks before a new sort replaces a dragged order', async () => {
    const { component, fixture, el, names } = await page({ deckGroup: 'type' });
    component['listOrders'].set('type-creature', ['b', 'a', 'c']);
    component.setDeckSort('name');
    fixture.detectChanges();
    expect(document.body.textContent + el.textContent!).toContain('Replace your order?');
    expect(names()).toEqual(['Cat', 'Bat', 'Ant']);

    component.cancelReorder();
    expect(component.deckSort).toBe('cmc');
    expect(component['listOrders'].size).toBe(1);

    component.setDeckSort('name');
    component.confirmReorder();
    expect(names()).toEqual(['Ant', 'Bat', 'Cat']);
    expect(component['listOrders'].size).toBe(0);
  });

  it('keeps a dragged order through another layout and grouping', async () => {
    const { component, deck } = await page();
    component['stackOrders'].set('cmc-1', ['c']);
    component.setLayout('list', deck);
    component.setSortMode('type', deck);
    expect(component['stackOrders'].get('cmc-1')).toEqual(['c']);
  });

  it('puts the Free arrange tools above the columns, only there', async () => {
    const { component, fixture, deck, el } = await page();
    expect(el.querySelector('.free-bar')).toBeNull();
    component.setLayout('free', deck);
    fixture.detectChanges();
    const tools = el.querySelectorAll('.free-bar button');
    expect(Array.from(tools, (b) => b.textContent!.trim())).toEqual([
      'Column',
      'Start again',
      'Save',
    ]);
    expect(el.querySelector<HTMLButtonElement>('app-collection-view .direction')!.disabled).toBe(
      true,
    );
    expect(trigger(el)).toBe('View: Free arrange');
  });

  it('keeps group prices off until requested, without hiding the deck total', async () => {
    const { el, fixture } = await page({ deckGroup: 'type' });
    const toggle = el.querySelector<HTMLButtonElement>('app-collection-view [role=switch]')!;
    expect(el.querySelector('.group-price')).toBeNull();
    expect(el.querySelector('app-deck-price')!.textContent).toContain('$2.00');
    expect(toggle.textContent!.trim()).toBe('Show prices');
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    toggle.click();
    fixture.detectChanges();
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(localStorage.getItem('deck-show-prices')).toBe('true');
    const header = el.querySelector('.group-header')!.textContent!.replace(/\s+/g, ' ');
    expect(el.querySelector('.group-count')!.textContent).toBe('3');
    expect(el.querySelector('.group-price')!.textContent).toBe('$2.00+');
    expect(header).toContain('$2.00+');
    expect(el.querySelector<HTMLElement>('.group-line')!.title).toBe('1 without price');
    expect(el.querySelector('.group-line .sr-only')!.textContent!.trim()).toBe('1 without price');
    expect(header).toContain('Creatures');
    toggle.click();
    fixture.detectChanges();
    expect(localStorage.getItem('deck-show-prices')).toBe('false');
    expect(el.querySelector('.group-price')).toBeNull();
  });

  it('restores the device price choice on Free arrange and clears it on Reset view', async () => {
    localStorage.setItem('deck-show-prices', 'true');
    const { el, fixture, component, deck } = await page();
    component.setLayout('free', deck);
    fixture.detectChanges();
    expect(el.querySelector('.free-col-header .group-price')).not.toBeNull();
    component.resetView(deck);
    fixture.detectChanges();
    expect(el.querySelector('.group-price')).toBeNull();
    expect(localStorage.getItem('deck-show-prices')).toBe('false');
  });

  it('calls mana value by its name in the button, Group by and the headings', async () => {
    const { el } = await page({ deckGroup: 'cmc' });
    expect(el.querySelector('.group-label')!.textContent).toMatch(/^Mana value \d/);
    expect(trigger(el)).toMatch(/by Mana value$/);
  });

  it('never shows an unknown price as $0', async () => {
    localStorage.setItem('deck-show-prices', 'true');
    const { el } = await page({ deckGroup: 'type' }, [creature('c', 'Cat', 1, null)]);
    const header = el.querySelector('.group-header')!.textContent!;
    expect(el.querySelector('.group-price')!.textContent).toBe('No price');
    expect(header).not.toContain('$');
    // Said once: the count of unpriced copies would only repeat it.
    expect(el.querySelector('.group-line .sr-only')).toBeNull();
    expect(el.querySelector('.group-line')!.getAttribute('title')).toBeNull();
  });

  it('shows no price text on a column without cards', async () => {
    localStorage.setItem('deck-show-prices', 'true');
    const { el, fixture, component, deck } = await page();
    component.setLayout('free', deck);
    component.addFreeColumn();
    fixture.detectChanges();
    const columns = el.querySelectorAll('.free-col-header');
    const empty = columns[columns.length - 1];
    expect(empty.querySelector('.group-count')!.textContent).toBe('0');
    expect(empty.querySelector('.group-line')).toBeNull();
    expect(columns[0].querySelector('.group-price')).not.toBeNull();
  });

  it('resets the view and nothing else', async () => {
    const { component, deck, save } = await page({
      deckLayout: 'list',
      deckGroup: 'type',
      deckSort: 'name',
      deckSortDir: 'desc',
      deckDisplay: 'text',
      deckZoom: 1.5,
    });
    component.filters.query = 'a';
    component.resetView(deck);
    expect(component.layout).toBe('stacks');
    expect(component.sortMode).toBe('cmc');
    expect(component.deckSort).toBe('cmc');
    expect(component.sortDir).toBe('asc');
    expect(component.textStyle).toBeFalse();
    expect(component.stackDensity).toBe('half');
    expect(component.zoomLevel).toBe(1);
    expect(component.filters.query).toBe('a');
    expect(save).toHaveBeenCalledWith({
      deckGroup: 'cmc',
      deckSort: 'cmc',
      deckSortDir: 'asc',
      deckDisplay: 'half',
    });
  });

  it('remembers Build on the account', async () => {
    const { component, save } = await page();
    component.toggleSwapMode();
    expect(save).toHaveBeenCalledWith({ deckSwapMode: true });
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

  it('bumps Main for a suggestion even when Side is the active board', async () => {
    const { component, fixture } = await setup();
    component.activeBoard = 'side';
    fixture.detectChanges();
    component.addSuggestedCard(drop);
    expect(bumped(fixture, '.board-tab')).toEqual(['Mainboard']);
  });

  it('gives Add cards the deck and the board its predictions are for', async () => {
    const { component, fixture } = await setup();
    component.activeBoard = 'maybe';
    fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
    fixture.detectChanges();

    const panel = fixture.debugElement.query(By.directive(CardSearchPanelComponent))
      .componentInstance as CardSearchPanelComponent;

    expect(panel.ruleBoard).toBe('maybe');
    expect(panel.ruleDeck).toEqual(jasmine.objectContaining({ cards: jasmine.any(Array) }));
  });

  it('adds the selected foil-only printing to the active board', async () => {
    const { component, store, fixture } = await setup();
    const dispatch = store.dispatch;
    component.activeBoard = 'side';
    const event = { ...drop, foil: true };
    component.onPanelCardAdd(event);
    expect(dispatch).toHaveBeenCalledWith(
      DeckActions.addCard({
        deckId: 'deck-1',
        request: { ...drop, quantity: 0, quantityFoil: 1, board: 'side' },
      }),
    );
    fixture.destroy();
  });

  it('bumps the active board tab in the board view', async () => {
    const { component, fixture } = await setup();
    component.activeBoard = 'side';
    fixture.detectChanges();

    component.onPanelCardAdd(drop);

    expect(bumped(fixture, '.board-tab')).toEqual(['Sideboard']);
    fixture.destroy();
  });

  for (const [names, label, front] of [
    [['Front // Back'], 'Front // Back', 'Front'],
    [['One // Other', 'Two // Reverse'], 'One // Other + Two // Reverse', 'One + Two'],
    [['A/B', 'Second'], 'A/B + Second', ''],
  ] as const) {
    it('shows ' + label + ' and announces the complete commander names', async () => {
      const { fixture } = await setup();
      const cards = names.map((name, i) =>
        makeDeckCard({ id: String(i), oracleId: String(i), cardDetails: makeCard({ name }) }),
      );
      const activeDeck = {
        ...makeDeck(cards, 'commander'),
        commanderOracleId: '0',
        secondaryCommanderOracleId: cards[1]?.oracleId ?? null,
      };
      TestBed.inject(MockStore).setState({
        ...INITIAL_STATE,
        deck: { ...INITIAL_STATE.deck, activeDeck },
      });
      fixture.detectChanges();
      const button = fixture.nativeElement.querySelector('.tool-btn--cmdr');
      expect(button.querySelector('.deck-cmdr-name:not([hidden])').textContent.trim()).toBe(label);
      expect(button.querySelector('.deck-cmdr-name[hidden]').textContent.trim()).toBe(front);
      expect(button.getAttribute('aria-label')).toBe('Commander: ' + names.join(' + '));
      fixture.destroy();
    });
  }

  it('bumps the header Commander button when the commander portrait is not on screen', async () => {
    const { component, fixture } = await setup();
    TestBed.inject(MockStore).setState({
      ...INITIAL_STATE,
      deck: { ...INITIAL_STATE.deck, activeDeck: makeDeck([], 'commander') },
    });
    component.commanderSearchMode = true;
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.cp-portrait-wrap')).toBeNull();

    // The add is still out when this is read.
    (TestBed.inject(DeckApiService).addCard as jasmine.Spy).and.returnValue(new Subject());
    component.onPanelCardAdd({ ...drop, isCommanderEligible: true });

    expect(component.commanderBumped).toBeTrue();
    expect(bumped(fixture, '.tool-btn--cmdr')).toEqual(['Choose']);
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

// ── gameChangerClass (is-game-changer) ────────────────────────────────────────

describe('DeckDetailComponent — gameChangerClass', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('adds is-game-changer class for a commander game changer card', async () => {
    const { component } = await setup();
    const card = makeDeckCard({
      id: 'gc1',
      cardDetails: makeCard({ gameChanger: true, legalities: { commander: 'legal' } }),
    });
    const deck = { ...makeDeck([card]), format: 'commander' };
    expect(component.gameChangerClass(card, deck)).toBe('is-game-changer');
  });

  it('does not add is-game-changer for non-commander format', async () => {
    const { component } = await setup();
    const card = makeDeckCard({ id: 'gc1', cardDetails: makeCard({ gameChanger: true }) });
    const deck = { ...makeDeck([card]), format: 'standard' };
    expect(component.gameChangerClass(card, deck)).toBe('');
  });

  it('adds no frame or tint for a banned Game Changer, only the Game Changer mark', async () => {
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
    expect(component.gameChangerClass(card, deck)).toBe('is-game-changer');
  });

  it('returns empty string for a clean card in a non-commander deck', async () => {
    const { component } = await setup();
    const card = makeDeckCard({ cardDetails: makeCard({ gameChanger: false }) });
    const deck = { ...makeDeck([card]), format: 'standard' };
    expect(component.gameChangerClass(card, deck)).toBe('');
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

describe('DeckDetailComponent — removing a suggested card', () => {
  afterEach(() => TestBed.resetTestingModule());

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
});

describe('DeckDetailComponent — tagHistory', () => {
  // Tests run in random order: what another one left behind is not this group's history.
  beforeEach(() => localStorage.removeItem('mtg-tag-history'));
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

  it('adding and removing a tag dispatch only the new tag list', async () => {
    const { component, store } = await setup();
    const deck = { ...makeDeck(), tags: ['combo'] };
    component.tagDraft = 'Ramp';
    component.commitTagInput(deck);
    expect(store.dispatch).toHaveBeenCalledWith(
      jasmine.objectContaining(
        DeckActions.updateDeckMeta({ id: 'deck-1', tags: ['combo', 'ramp'] }),
      ),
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

  it('adding a tag saves it to localStorage and prepends to tagHistory', async () => {
    const { component } = await setup();
    component.tagDraft = 'ramp';
    component.commitTagInput(makeDeck());
    expect(component.tagHistory[0]).toBe('ramp');
    expect(JSON.parse(localStorage.getItem('mtg-tag-history') || '[]')[0]).toBe('ramp');
  });

  it('tagHistory deduplicates: re-adding a tag moves it to front', async () => {
    localStorage.setItem('mtg-tag-history', JSON.stringify(['ramp', 'aggro']));
    const { component } = await setup();
    component.tagDraft = 'aggro';
    component.commitTagInput(makeDeck());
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

  const partner = makeDeckCard({
    id: 'c-partner',
    oracleId: 'o-partner',
    cardDetails: makeCard({ name: 'Raised by Giants', subtypes: ['Background'] }),
  });
  const pair = {
    ...makeDeck([CMDR, partner], 'commander'),
    commanderOracleId: CMDR.oracleId,
    secondaryCommanderOracleId: partner.oracleId,
  };

  it('opens the corresponding card from each picture in the shared component', async () => {
    const { fixture, component } = await setup();
    openCommanderPanel(fixture, pair);
    const rows = fixture.debugElement.queryAll(By.css('app-chosen-commander'));
    expect(rows.length).toBe(2);
    expect(rows[0].componentInstance.constructor).toBe(rows[1].componentInstance.constructor);
    for (const [index, card] of pair.cards.entries()) {
      const picture = rows[index].query(By.css('button:has(app-tile-art)')).nativeElement;
      expect(picture.getAttribute('aria-label')).toBe('View details of ' + card.cardDetails!.name);
      picture.click();
      expect(component.selectedCard).toBe(card);
    }
  });

  it('says on each commander the rule the server found it breaks', async () => {
    const { fixture } = await setup();
    openCommanderPanel(fixture, {
      ...pair,
      legality: {
        isLegal: false,
        cardCount: 2,
        issues: [],
        cards: pair.cards.map((c) => ({
          oracleId: c.oracleId,
          name: c.cardDetails!.name,
          copies: 1,
          issues: ['Banned'],
          outsideColors: [],
        })),
      },
    });
    const root: HTMLElement = fixture.nativeElement;

    const words = Array.from(root.querySelectorAll('app-chosen-commander'), (row) =>
      row.querySelector('.rule-reason')?.textContent?.trim(),
    );

    expect(words).toEqual(['Banned', 'Banned']);
  });

  it('changes the partner in place and the primary through Find Commander', async () => {
    const { fixture, component } = await setup();
    openCommanderPanel(fixture, pair);
    const root: HTMLElement = fixture.nativeElement;
    TestBed.inject(HttpTestingController)
      .expectOne((r) => r.url.endsWith('/partners'))
      .flush({ canPair: true, total: 0, cards: [] });
    const change = root.querySelectorAll<HTMLButtonElement>('app-chosen-commander .change');
    expect(change.length).toBe(2);
    change[1].click();
    fixture.detectChanges();
    TestBed.inject(ApplicationRef).tick();
    expect(root.querySelector('app-secondary-commander input')).toBe(document.activeElement);
    expect(component.commanderSearchMode).toBeFalse();
    change[0].click();
    expect(component.commanderSearchMode).toBeTrue();
  });

  it('clears only the second designation and asks before clearing the primary', async () => {
    const { fixture, store, component } = await setup();
    openCommanderPanel(fixture, pair);
    const root: HTMLElement = fixture.nativeElement;
    const remove = root.querySelectorAll<HTMLButtonElement>('app-chosen-commander .remove');
    expect(remove.length).toBe(2);
    (store.dispatch as jasmine.Spy).calls.reset();
    remove[1].click();
    fixture.detectChanges();
    expect(store.dispatch).not.toHaveBeenCalled();
    document.querySelector<HTMLButtonElement>('app-confirm-dialog .confirm-ok')!.click();
    expect(store.dispatch).toHaveBeenCalledOnceWith(
      DeckActions.updateDeckMeta({ id: 'deck-1', secondaryCommanderOracleId: null }),
    );
    expect(component.removeCommanderTarget).toBeNull();
    remove[0].click();
    expect(component.removeCommanderTarget).toBe(CMDR);
    expect(store.dispatch).toHaveBeenCalledTimes(1);
  });

  it('focuses primary Change when the chosen row arrives after the designation', async () => {
    const { fixture, component, store } = await setup();
    const deck = { ...makeDeck([CMDR], 'commander'), commanderOracleId: CMDR.oracleId };
    const show = (activeDeck: DeckDetailDto) => {
      store.setState({ ...INITIAL_STATE, deck: { ...INITIAL_STATE.deck, activeDeck } });
      fixture.detectChanges();
    };
    show(deck);
    // The add is still out when this is read.
    (TestBed.inject(DeckApiService).addCard as jasmine.Spy).and.returnValue(new Subject());
    component.commanderSearchMode = true;
    component.showSearchPanel = true;
    component.onPanelCardAdd({
      oracleId: partner.oracleId,
      scryfallId: partner.scryfallId!,
      isCommanderEligible: true,
    });
    const picked = { ...deck, commanderOracleId: partner.oracleId };
    show(picked);
    show({ ...picked, cards: pair.cards });
    TestBed.inject(ApplicationRef).tick();
    expect(component.sidePanelOpen).toBeTrue();
    expect(document.activeElement).toBe(
      fixture.nativeElement.querySelector('.cp-portrait-wrap .change'),
    );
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
      el.querySelector<HTMLButtonElement>('.cp-portrait-wrap .remove')!.click();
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
      .toContain('Choose a commander');
    expect(el.querySelector('.cp-empty-actions'))
      .withContext('nothing to remove when nothing is there')
      .toBeNull();
    expect(el.querySelector('.cp-clear-stale-btn')).toBeNull();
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

function openPublication(fixture: ComponentFixture<DeckDetailComponent>) {
  const opener = fixture.nativeElement.querySelector('.deck-more-btn') as HTMLButtonElement;
  opener.focus();
  opener.click();
  fixture.detectChanges();
  Array.from(document.querySelectorAll<HTMLElement>('#deck-more-menu .menu-item'))
    .find((i) => i.textContent!.trim() === 'Publish')!
    .click();
  fixture.detectChanges();
  return opener;
}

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

  it('Publish opens a labelled dialog at the description; Escape closes it back to More', async () => {
    const { el, fixture, component } = await page();
    const opener = openPublication(fixture);

    const dialog = el.querySelector<HTMLElement>('.publish-modal')!;
    expect(dialog.getAttribute('role')).toBe('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(
      el.querySelector('#' + dialog.getAttribute('aria-labelledby'))!.textContent!.trim(),
    ).toBe('Publish to forum');
    const description = dialog.querySelector('textarea')!;
    expect(description.labels[0]?.textContent?.trim()).toBe('Description (optional)');
    expect(document.activeElement).toBe(description);

    press(description, 'Escape');
    fixture.detectChanges();
    expect(component.showPublishModal).toBeFalse();
    expect(document.activeElement).toBe(opener);
  });

  it('keeps a refused publication open with its draft and clears the error on retry', async () => {
    const deck = makeDeck([], 'commander');
    const fixture = await configure([
      provideStore({ deck: deckReducer, forum: forumReducer }),
      breakpoints(signal(false)),
    ]);
    fixture.detectChanges();
    const store = TestBed.inject(Store);
    store.dispatch(DeckActions.loadDeckSuccess({ deck }));
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const shown = TestBed.inject(PublishWindow);
    openPublication(fixture);
    fixture.detectChanges();
    expect(shown.deckId).withContext('the window says its own refusal').toBe(deck.id);
    root.querySelector<HTMLButtonElement>('.publish-modal-cancel')!.click();
    fixture.detectChanges();
    expect(shown.deckId).withContext('closed, so the toast says it').toBeNull();
    openPublication(fixture);
    fixture.detectChanges();
    const field = root.querySelector<HTMLTextAreaElement>('.publish-modal textarea')!;
    field.value = '  Keep these notes  ';
    field.dispatchEvent(new Event('input'));
    const submit = root.querySelector<HTMLButtonElement>('.publish-modal-submit')!;
    const dispatch = spyOn(store, 'dispatch').and.callThrough();
    submit.click();
    fixture.detectChanges();
    submit.click();
    expect(dispatch).toHaveBeenCalledOnceWith(
      ForumActions.publishDeck({ deckId: deck.id, description: 'Keep these notes' }),
    );
    expect(root.contains(submit)).toBeTrue();
    expect(field.readOnly).toBeTrue();
    expect(submit.textContent!.trim()).toBe('Publishing…');
    const said = () => root.querySelector('.publish-modal p[role=status]')!.textContent!.trim();
    expect(said()).withContext('a screen reader hears it is being sent').toBe('Publishing…');
    store.dispatch(ForumActions.publishDeckFailure({ error: 'Deck not found', deckId: deck.id }));
    fixture.detectChanges();
    expect(root.querySelector('.publish-modal [role=alert]')?.textContent?.trim()).toBe(
      'Deck not found',
    );
    expect(field.readOnly).toBeFalse();
    expect(field.value).toBe('  Keep these notes  ');
    expect(said()).toBe('');
    submit.click();
    fixture.detectChanges();
    expect(root.querySelector('.publish-modal [role=alert]')).toBeNull();
    expect(field.readOnly).toBeTrue();
    store.dispatch(
      ForumActions.publishDeckSuccess({
        post: {
          id: 'post',
          deckId: deck.id,
        } as import('../../models/forum.models').ForumPostSummary,
      }),
    );
    fixture.detectChanges();
    expect(root.querySelector('.publish-modal')).toBeNull();
    expect(shown.deckId).toBeNull();
    openPublication(fixture);
    fixture.destroy();
    expect(shown.deckId).withContext('the page left with its window open').toBeNull();
  });

  /** The deck page with the real forum reducer, and its Publish button. */
  async function publishPage() {
    const deck = makeDeck([], 'commander');
    const fixture = await configure([
      provideStore({ deck: deckReducer, forum: forumReducer }),
      breakpoints(signal(false)),
    ]);
    fixture.detectChanges();
    const store = TestBed.inject(Store);
    store.dispatch(DeckActions.loadDeckSuccess({ deck }));
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const press = (selector: string) => {
      root.querySelector<HTMLButtonElement>(selector)!.click();
      fixture.detectChanges();
    };
    return { deck, fixture, store, root, press };
  }

  it("leaves another deck's publication out of this window", async () => {
    const { fixture, store, root } = await publishPage();
    store.dispatch(ForumActions.publishDeck({ deckId: 'the-first-deck', description: null }));
    openPublication(fixture);
    const field = root.querySelector<HTMLTextAreaElement>('.publish-modal textarea')!;
    expect(field.readOnly).toBeFalse();
    expect(root.querySelector('.publish-modal-submit')!.textContent!.trim()).toBe('Publish');

    store.dispatch(
      ForumActions.publishDeckFailure({ error: 'Deck not found', deckId: 'the-first-deck' }),
    );
    fixture.detectChanges();
    expect(root.querySelector('.publish-modal')).not.toBeNull();
    expect(root.querySelector('.publish-modal [role=alert]')).toBeNull();
  });

  it('opens without the refusal of the last attempt', async () => {
    const { deck, fixture, store, root, press } = await publishPage();
    openPublication(fixture);
    press('.publish-modal-submit');
    store.dispatch(ForumActions.publishDeckFailure({ error: 'Deck not found', deckId: deck.id }));
    fixture.detectChanges();
    expect(root.querySelector('.publish-modal [role=alert]')).not.toBeNull();
    press('.publish-modal-cancel');
    openPublication(fixture);
    expect(root.querySelector('.publish-modal [role=alert]')).toBeNull();
  });

  it('the format picker is a menu: focus goes in, arrows move, Escape closes it back to its button', async () => {
    const { el, fixture, component } = await page();
    el.querySelector<HTMLButtonElement>('.deck-status-btn')!.click();
    fixture.detectChanges();
    const trigger = el.querySelector<HTMLButtonElement>('.format-btn')!;
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu');
    // Starts with the label it shows, so voice control can say "CMDR" (WCAG 2.5.3).
    expect(trigger.textContent!.trim()).toBe('Commander');
    expect(trigger.getAttribute('aria-label')).toBe('Commander format');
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
    const { el, fixture } = await page(makeDeck([], null));
    const status = el.querySelector<HTMLButtonElement>('.deck-status-btn')!;
    expect(status.textContent!.trim()).toBe('No format');
    status.click();
    fixture.detectChanges();
    const button = el.querySelector('.format-btn')!;
    expect(button.textContent!.trim()).toBe('No format');
    expect(button.getAttribute('aria-label')).toBe('No format: none chosen');
  });

  it('choosing a format closes the menu, sends that format, and leaves focus on the button', async () => {
    const { el, fixture, component, store } = await page();
    el.querySelector<HTMLButtonElement>('.deck-status-btn')!.click();
    fixture.detectChanges();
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
    const { el, fixture } = await page({ ...makeDeck([], 'commander'), tags: ['tokens'] });
    el.querySelector<HTMLButtonElement>('.deck-tag-summary')!.click();
    fixture.detectChanges();
    expect(el.querySelector('.rename-btn')!.getAttribute('aria-label')).toBe('Rename deck');
    expect(el.querySelector('.deck-tag-remove')!.getAttribute('aria-label')).toBe(
      'Remove tag tokens',
    );
    const cover = el.querySelector<HTMLElement>('.deck-cover')!;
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
    ).toBe('Reset layout?');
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

  const viewButton = () => fixture.nativeElement.querySelector('.view-trigger') as HTMLElement;

  it('returns focus to View, where Build was opened', () => {
    enter();
    TestBed.inject(ApplicationRef).tick();
    expect(document.activeElement).toBe(
      fixture.nativeElement.querySelector('app-deck-build .tools input'),
    );
    exit().focus();
    leave();

    expect(component.swapMode).toBeFalse();
    expect(toggles().length).toBe(1);
    expect(document.activeElement).toBe(viewButton());
  });

  it('leaves Build quietly when View is not on the page', () => {
    const errors = spyOn(TestBed.inject(ErrorHandler), 'handleError');
    enter();
    // The deck has gone (deleted elsewhere), taking the bar's View panel with it.
    store.overrideSelector(selectActiveDeck, null);
    store.refreshState();
    fixture.detectChanges();
    viewButton()?.remove();

    component.toggleSwapMode();
    fixture.detectChanges();
    TestBed.inject(ApplicationRef).tick();

    expect(component.swapMode).toBeFalse();
    expect(toggles().length).toBe(0);
    expect(errors).not.toHaveBeenCalled();
  });
});

// ── one voice for the deck check (MtgEngine#1024) ────────────────────────────────────────

describe('DeckDetailComponent — who says the deck check', () => {
  afterEach(() => TestBed.resetTestingModule());

  for (const phone of [true, false]) {
    const who = phone ? 'leaves it to Build, a dialog over the page' : 'says it beside Build';
    it(`${who} (${phone ? 'phone' : 'wide'})`, async () => {
      localStorage.removeItem('deck-swap-mode');
      const { fixture } = await setup([breakpoints(signal(false), signal(phone), signal(phone))]);
      const voices = () =>
        Array.from(
          (fixture.nativeElement as HTMLElement).querySelectorAll('app-deck-check-announcer'),
        ).filter((el) => !el.closest('app-deck-build')).length;
      expect(voices()).toBe(1);
      fixture.componentInstance.swapMode = true;
      fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
      fixture.detectChanges();
      expect(voices()).toBe(phone ? 0 : 1);
      localStorage.removeItem('deck-swap-mode');
    });
  }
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
      Array.from(el.querySelectorAll<HTMLElement>(`${scope} .board-tab`)).map((b) => b.title);
    return { fixture, el, isShortLandscape, tools };
  }

  const ALL = ['View main deck cards', 'View sideboard cards', 'View maybeboard cards'];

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
    const switcher = el.querySelector('.detail-header')!.lastElementChild!;
    expect(switcher.tagName).toBe('APP-BOARD-SWITCH');
    expect(switcher.previousElementSibling!.classList).toContain('deck-line');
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
    el.querySelector<HTMLElement>(
      '.detail-header .board-tab[title="View maybeboard cards"]',
    )!.focus();
    await frame();
    turn(fixture, isShortLandscape, false);
    expect(document.activeElement).toBe(
      el.querySelector('.board-row .board-tab[title="View maybeboard cards"]'),
    );
  });

  it('does not pull focus back to a button the user had left', async () => {
    const { fixture, el, isShortLandscape } = await render(false);
    const stats = el.querySelector<HTMLElement>(
      '.board-row .board-tab[title="View sideboard cards"]',
    )!;
    stats.focus();
    stats.blur();
    await frame();
    turn(fixture, isShortLandscape, true);
    expect(document.activeElement).toBe(document.body);
  });

  it('leaves focus where the page put it while the buttons moved', async () => {
    const { fixture, el, isShortLandscape } = await render(false);
    el.querySelector<HTMLElement>('.board-row .board-tab[title="View sideboard cards"]')!.focus();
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
    el.querySelector<HTMLElement>(
      '.detail-header .board-tab[title="View sideboard cards"]',
    )!.focus();
    fixture.componentInstance.swapMode = true;
    fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
    fixture.detectChanges();
    TestBed.inject(ApplicationRef).tick();
    expect(el.querySelector('.detail-header .board-tab')).toBeNull();
    expect(errors).not.toHaveBeenCalled();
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
    /** Back, Insights, Add Cards and Format, in the order Tab meets them. */
    const order = () =>
      Array.from(
        el.querySelectorAll<HTMLElement>(
          '.detail-header :is(.back-btn, .deck-insights-btn, .header-add-btn, .deck-status-btn)',
        ),
      ).map((b) =>
        ['back-btn', 'deck-insights-btn', 'header-add-btn', 'deck-status-btn'].find((c) =>
          b.classList.contains(c),
        ),
      );
    return { fixture, el, isPhone, order };
  }

  it('on a phone, Format leads and Insights and Add Cards take the last line', async () => {
    const { el, order } = await render(true);
    expect(order()).toEqual(['back-btn', 'deck-status-btn', 'deck-insights-btn', 'header-add-btn']);
    expect(el.querySelector('.header-add-btn')!.textContent!.trim()).toBe('Add cards');
  });

  it('on a wider screen Format precedes the actions in the shared row', async () => {
    const { el, order } = await render(false);
    expect(order()).toEqual(['back-btn', 'deck-status-btn', 'deck-insights-btn', 'header-add-btn']);
    expect(el.querySelector('.deck-line--actions')).toBeNull();
  });

  it('a Commander deck has the same Add Cards button', async () => {
    const { el } = await render(true, 'commander');
    expect(el.querySelectorAll('.header-add-btn').length).toBe(1);
  });

  for (const control of ['.deck-status-btn', '.header-add-btn']) {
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
    TestBed.inject(MockStore).setState({
      ...INITIAL_STATE,
      deck: { ...INITIAL_STATE.deck, activeDeck: makeDeck([], 'commander') },
    });
    fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.nativeElement.remove();
    TestBed.resetTestingModule();
  });

  const OPENERS = [
    { drawer: 'stats', opener: '.deck-insights-btn' },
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
    opener('.deck-insights-btn').click();
    fixture.detectChanges();
    const elsewhere = opener('.deck-status-btn');
    elsewhere.focus();
    fixture.componentInstance.closeDrawer('stats');
    fixture.detectChanges();
    expect(document.activeElement).toBe(elsewhere);
  });

  it('falls back to another drawer button when the opener cannot take focus', () => {
    openFocused('.deck-insights-btn');
    (opener('.deck-insights-btn') as HTMLButtonElement).disabled = true;
    close().click();
    fixture.detectChanges();
    expect(document.activeElement).toBe(opener('.deck-more-btn'));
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
    stats: '.deck-insights-btn',
    commander: '.tool-btn--cmdr',
    mana: '.deck-insights-btn',
    suggest: '.deck-more-btn',
    refine: '.deck-more-btn',
  } as const;

  for (const drawer of ['stats', 'commander', 'mana', 'suggest', 'refine'] as const) {
    it(`closeDrawer(${drawer}) closes only that drawer and hands focus from inside it to its opener`, () => {
      const component = fixture.componentInstance as unknown as Record<string, boolean>;
      // The side drawer drawn open, so it is not inert; the three panels are only flagged, never
      // drawn, since each is a component with services of its own.
      opener(OPENER_OF.stats).click();
      if (drawer === 'mana') fixture.componentInstance.showInsights('mana');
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
    openFocused('.deck-insights-btn');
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
    openFocused('.deck-insights-btn');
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

  beforeEach(async () => {
    ({ fixture, component } = await setup());
    // On the page, so focus and layout are real.
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
  });

  afterEach(() => {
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
  const menuButton = () => fixture.nativeElement.querySelector('.view-trigger') as HTMLElement;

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
    it(`gives focus to View after "${dialog}" is ${output} with no opener on screen`, () => {
      // The control that asked sits in the View panel, which has closed by now.
      ask();
      fixture.debugElement.query(By.directive(ConfirmDialogComponent)).triggerEventHandler(output);
      settle();
      expect(document.activeElement).toBe(menuButton());
    });
  }

  it('closes quietly when View is not on the page', () => {
    const errors = spyOn(TestBed.inject(ErrorHandler), 'handleError');
    askUnsaved();
    menuButton().remove();
    cancelFromDialog();
    expect(component.showUnsavedLayoutModal).toBeFalse();
    expect(errors).not.toHaveBeenCalled();
  });

  it('leaves focus on the opener when it is still on screen', () => {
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

  for (const [index, action, order, position] of [
    [0, 'right', ['R', 'L', 'E'], 2],
    [2, 'left', ['L', 'E', 'R'], 2],
  ] as const) {
    it('moves ' + action + ', announces the place and restores focus', async () => {
      const { root, fixture, c } = await open();
      const button = root.querySelectorAll<HTMLButtonElement>('.col-options')[index];
      expect(button).toBeDefined();
      button.click();
      fixture.detectChanges();
      const items = document.querySelectorAll<HTMLButtonElement>('#column-menu [role=menuitem]');
      expect(Array.from(items, (b) => b.textContent!.trim())).toEqual([
        'Rename',
        'Move left',
        'Move right',
        'Remove column',
      ]);
      const off = items[index === 0 ? 1 : 2];
      expect(off.getAttribute('aria-disabled')).toBe('true');
      off.click();
      fixture.detectChanges();
      expect(c.freeColumns).toEqual(layout);
      items[action === 'left' ? 1 : 2].click();
      fixture.detectChanges();
      TestBed.inject(ApplicationRef).tick();
      expect(c.freeColumns.map((col) => col.id)).toEqual([...order]);
      expect(c.freeLayoutDirty).toBeTrue();
      expect(root.querySelector('.free-bar [role=status]')?.textContent?.trim()).toBe(
        layout[index].label + ' moved to column ' + position + ' of 3.',
      );
      expect(document.activeElement).toBe(button);
      expect(document.querySelector('#column-menu')).toBeNull();
    });
  }

  describe('a column heading dragged by pointer', () => {
    /** The board at 0..300 by 0..400 with three columns side by side, 100px each. */
    async function board() {
      const ctx = await open('');
      const { root, fixture } = ctx;
      document.body.appendChild(root);
      const box = (el: Element, x: number, width: number) =>
        spyOn(el, 'getBoundingClientRect').and.returnValue(new DOMRect(x, 0, width, 400));
      box(root.querySelector('.groups-list')!, 0, 300);
      root.querySelectorAll('.free-col').forEach((col, i) => box(col, i * 100, 100));
      const heading = root.querySelector<HTMLElement>('.free-col-header')!;
      spyOn(heading, 'setPointerCapture');
      const send = (type: string, x = 50, init: PointerEventInit = {}, target?: EventTarget) => {
        (target ?? heading).dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            clientX: x,
            clientY: 10,
            pointerId: 1,
            pointerType: 'mouse',
            isPrimary: true,
            button: 0,
            ...init,
          }),
        );
        fixture.detectChanges();
      };
      const order = () => ctx.c.freeColumns.map((col) => col.id).join('');
      const lifted = () => root.querySelectorAll('.is-dragging-col').length;
      return { ...ctx, heading, send, order, lifted };
    }
    afterEach(() => {
      window.dispatchEvent(new Event('blur'));
      document.querySelectorAll('.drag-ghost').forEach((g) => g.remove());
      document.querySelectorAll('app-deck-detail, .detail-shell').forEach((el) => el.remove());
    });

    it('lifts after 6px and drops where the pointer is, keeping the click to itself', async () => {
      const { send, order, lifted, c } = await board();
      send('pointerdown');
      send('pointermove', 55);
      expect(lifted()).toBe(0);
      send('pointermove', 170);
      expect(lifted()).toBe(1);
      send('pointerup', 170, { pointerId: 2 });
      expect(lifted()).toBe(1);
      send('pointerup', 170);
      expect(order()).toBe('RLE');
      expect(c.freeLayoutDirty).toBeTrue();
      expect(lifted()).toBe(0);
      expect(document.querySelector('.drag-ghost')).toBeNull();
      c.selectFreeCol('R');
      expect(c.selectedFreeColId).toBeNull();
    });

    it('moves nothing when released outside the board', async () => {
      const { send, order, lifted } = await board();
      send('pointerdown');
      send('pointermove', 170);
      expect(lifted()).toBe(1);
      send('pointermove', 400);
      send('pointerup', 400);
      expect(order()).toBe('LRE');
      expect(lifted()).toBe(0);
    });

    for (const type of ['pointerdown', 'pointercancel', 'lostpointercapture', 'keydown', 'blur']) {
      it('gives the drag up on ' + type, async () => {
        const { send, order, lifted, fixture } = await board();
        send('pointerdown');
        send('pointermove', 170);
        expect(lifted()).toBe(1);
        if (type === 'blur') window.dispatchEvent(new Event('blur'));
        else if (type === 'keydown')
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        else send(type, 170, { pointerId: 2, isPrimary: false }, document.body);
        fixture.detectChanges();
        expect(lifted()).toBe(0);
        send('pointerup', 170);
        expect(order()).toBe('LRE');
      });
    }

    it('starts a touch drag only after a still hold', async () => {
      const { send, order, lifted, fixture } = await board();
      const touch: PointerEventInit = { pointerType: 'touch' };
      jasmine.clock().install();
      try {
        // A swipe: the finger moves before the hold ends, so the board keeps it.
        send('pointerdown', 50, touch);
        send('pointermove', 90, touch);
        jasmine.clock().tick(500);
        fixture.detectChanges();
        expect(lifted()).toBe(0);
        send('pointerup', 90, touch);
        send('pointerdown', 50, touch);
        jasmine.clock().tick(399);
        fixture.detectChanges();
        expect(lifted()).toBe(0);
        jasmine.clock().tick(1);
        fixture.detectChanges();
        expect(lifted()).toBe(1);
        send('pointermove', 290, touch);
        send('pointerup', 290, touch);
      } finally {
        jasmine.clock().uninstall();
      }
      expect(order()).toBe('REL');
    });

    it('selects nothing when a held finger lifts without moving', async () => {
      const { send, order, lifted, fixture, c } = await board();
      const touch: PointerEventInit = { pointerType: 'touch' };
      jasmine.clock().install();
      try {
        send('pointerdown', 50, touch);
        jasmine.clock().tick(400);
        fixture.detectChanges();
        expect(lifted()).toBe(1);
        send('pointerup', 50, touch);
        c.selectFreeCol('L');
        expect(c.selectedFreeColId).toBeNull();
        // The next press is an ordinary one, though no timer has run.
        send('pointerdown', 50, touch, document.body);
        c.selectFreeCol('L');
        expect(c.selectedFreeColId).toBe('L');
      } finally {
        jasmine.clock().uninstall();
      }
      expect(order()).toBe('LRE');
    });

    it('forgets an Escape release that never came once the next press lands', async () => {
      const { send, lifted, c } = await board();
      send('pointerdown');
      send('pointermove', 170);
      expect(lifted()).toBe(1);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      // The release is lost (another window); the next press and release must still count.
      send('pointerdown', 50, {}, document.body);
      send('pointerup', 50, {}, document.body);
      c.selectFreeCol('L');
      expect(c.selectedFreeColId).toBe('L');
    });

    it('draws a readable badge that follows the text size and stays on the screen', async () => {
      const { send, c, heading } = await board();
      const label = heading.querySelector<HTMLElement>('.free-col-label')!;
      label.textContent = 'Answersforopponentsandlategamecutsonly and more';
      const root = document.documentElement;
      root.style.setProperty('--text-scale', '2');
      try {
        send('pointerdown');
        send('pointermove', 170);
        send('pointermove', window.innerWidth - 2);
        const ghost = document.querySelector<HTMLElement>('body > .drag-ghost')!;
        const style = getComputedStyle(ghost);
        const light = (color: string) => {
          const [r, g, b] = color
            .match(/[\d.]+/g)!
            .map(Number)
            .map((v) =>
              v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4,
            );
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const [hi, lo] = [light(style.color), light(style.backgroundColor)].sort((a, b) => b - a);
        expect((hi + 0.05) / (lo + 0.05)).toBeGreaterThanOrEqual(4.5);
        expect(style.fontSize).toBe('26px');
        expect(ghost.scrollWidth).toBeLessThanOrEqual(ghost.clientWidth);
        expect(ghost.scrollHeight).toBeLessThanOrEqual(ghost.clientHeight);
        const box = ghost.getBoundingClientRect();
        expect(box.right).toBeLessThanOrEqual(root.clientWidth);
        expect(box.left).toBeGreaterThanOrEqual(0);
      } finally {
        root.style.removeProperty('--text-scale');
      }
      expect(c.dragColId).toBe('L');
    });

    it('opens its menu offline without asking for a connection', async () => {
      const { root, fixture } = await board();
      TestBed.inject(ToastService).setStatus('You’re offline.');
      try {
        root.querySelector<HTMLButtonElement>('.col-options')!.click();
        fixture.detectChanges();
        expect(document.querySelector('.tile-menu [data-id="rename"]')).not.toBeNull();
        expect(document.querySelector('.tile-menu .menu-note')).toBeNull();
      } finally {
        TestBed.inject(ToastService).setStatus(null);
        document.querySelectorAll('body > .tile-menu').forEach((m) => m.remove());
      }
    });

    it('ignores another button, a second finger and a press on the options button', async () => {
      const { send, lifted, root } = await board();
      send('pointerdown', 50, { button: 2 });
      send('pointermove', 170);
      send('pointerdown', 50, { pointerType: 'touch', isPrimary: false });
      send('pointermove', 170, { pointerType: 'touch' });
      send('pointerdown', 50, {}, root.querySelector('.col-options')!);
      send('pointermove', 170);
      expect(lifted()).toBe(0);
    });
  });

  it('moves the column that opened the menu after a deck update replaced its object', async () => {
    const { root, fixture, c } = await open();
    root.querySelectorAll<HTMLButtonElement>('.col-options')[0].click();
    fixture.detectChanges();
    // A deck emission copies a column it adds cards to, while its menu stays open.
    c.freeColumns = c.freeColumns.map((col) => ({ ...col }));
    document.querySelector<HTMLButtonElement>('#column-menu [data-id=right]')!.click();
    expect(c.freeColumns.map((col) => col.id)).toEqual(['R', 'L', 'E']);
  });

  it('shows Saved until the next edit', async () => {
    const { c, fixture, root } = await open();
    const save = root.querySelector<HTMLButtonElement>('.free-save-btn')!;
    fakeAsync(() => {
      save.click();
      tick(2500);
      fixture.detectChanges();
      expect(save.textContent?.trim()).toBe('Saved');
      c.addFreeColumn();
      fixture.detectChanges();
      expect(save.textContent?.trim()).toBe('Save');
    })();
  });

  it('keeps the whole price inside a column saved at minimum width, even at double text', async () => {
    const { c, fixture, root } = await open();
    c.showPrices = true;
    spyOn(c, 'columnPrice').and.returnValue({ price: '$1,234.56+', note: '' });
    c.freeColumns = c.freeColumns.map((col) => ({ ...col, width: 120 }));
    c.onFiltersChanged();
    fixture.detectChanges();
    const frame = await styledFrame(320, 568);
    try {
      const html = frame.doc.documentElement;
      html.style.setProperty('--font-body', 'DejaVu Sans');
      html.style.setProperty('--font-display', 'DejaVu Sans');
      const host = mountStyled(frame, 'app-deck-detail', root.innerHTML);
      for (const scale of [1, 2]) {
        html.style.setProperty('--text-scale', String(scale));
        html.toggleAttribute('data-large-text', scale === 2);
        const head = host.querySelector('.free-col-header')!;
        const box = head.getBoundingClientRect();
        const price = head.querySelector('.group-price')!.getBoundingClientRect();
        expect(price.left).toBeGreaterThanOrEqual(box.left - 0.5);
        expect(price.right).toBeCloseTo(box.right, 0);
        expect(price.top).toBeGreaterThanOrEqual(
          head.querySelector('.col-options')!.getBoundingClientRect().bottom - 0.5,
        );
      }
    } finally {
      frame.frame.remove();
    }
  });

  it('leaves only Rename available for the final column and ignores held Enter', async () => {
    const { c, root, fixture } = await open();
    c.removeColumn('E');
    c.removeColumn('R', true);
    fixture.detectChanges();
    const button = root.querySelector<HTMLButtonElement>('.col-options')!;
    expect(button).not.toBeNull();
    expect(
      button.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          repeat: true,
          bubbles: true,
          cancelable: true,
        }),
      ),
    ).toBeFalse();
    expect(
      button.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      ),
    ).toBeTrue();
    button.click();
    fixture.detectChanges();
    const items = document.querySelectorAll<HTMLButtonElement>('#column-menu [role=menuitem]');
    expect(Array.from(items, (b) => b.getAttribute('aria-disabled'))).toEqual([
      null,
      'true',
      'true',
    ]);
  });

  for (const [index, next] of [
    [0, 'Right'],
    [1, 'Spare'],
    [2, 'Right'],
  ] as const) {
    it('focuses ' + next + ' after removing column ' + index, async () => {
      const { c, root, fixture } = await open();
      c.removeColumn(layout[index].id, true);
      fixture.detectChanges();
      TestBed.inject(ApplicationRef).tick();
      const button = root.querySelector('[aria-label="Column options, ' + next + '"]');
      expect(button).not.toBeNull();
      expect(document.activeElement).toBe(button);
    });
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
      'Click "Add cards" to search and add cards to your deck.',
      'Switch to the Sideboard tab in the search panel to add cards here.',
      'Switch to the Maybeboard tab in the search panel to add cards here.',
    ];
    hints.forEach((hint, i) => {
      root.querySelectorAll<HTMLButtonElement>('.board-tab')[i].click();
      fixture.detectChanges();
      expect(root.querySelector('.empty-title')?.textContent).toBe('No cards yet');
      expect(root.querySelector('.empty-sub')?.textContent?.trim()).toBe(hint);
      expect(root.querySelector('.empty-state + .groups-list.is-free')).not.toBeNull();
      expect(root.querySelector('.free-bar .add-col-btn')).not.toBeNull();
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
          // Column is in the Free arrange bar, above the board and its empty state.
          expect(column.bottom).toBeLessThanOrEqual(add!.getBoundingClientRect().top);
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
          expect(button.textContent?.trim()).toBe('Save');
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
    const menu = root.querySelector<HTMLElement>('.view-trigger')!;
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
    ['beside', 3, ['stale', 'a', 's', 'b', 'a', 'x']],
    ['between', 3, ['stale', 'a', 's', 'b', 'a', 'x']],
    ['after', 4, ['stale', 'a', 's', 'a', 'b', 'x']],
  ] as const) {
    it('pointer drop ' + where + ' matching cards uses the full column boundary', async () => {
      const { c, tiles, ids, root } = await open();
      const source = tiles().find((e) => e.dataset['cardId'] === 'b')!;
      const col = root.querySelector<HTMLElement>('.free-col')!;
      const wide = where === 'beside';
      if (wide) col.classList.add('has-fixed-width', 'is-wrapped');
      // Give the pointer deterministic browser geometry, independent of Karma's viewport.
      spyOn(col, 'getBoundingClientRect').and.returnValue(new DOMRect(10, 10, 100, 500));
      tiles()
        .filter((t) => t.dataset['cardId'] === 'a')
        .forEach((t, i) =>
          spyOn(t, 'getBoundingClientRect').and.returnValue(
            wide
              ? new DOMRect(10 + 50 * i, 100, 50, 100)
              : new DOMRect(10, 100 + 100 * i, 100, 100),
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
          clientY: wide || where === 'before' ? 149 : where === 'between' ? 150 : 250,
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
        const remove = root.querySelectorAll<HTMLButtonElement>('.col-options')[1];
        remove.focus();
        c.selectedCardSlots.set('L/1', 'a');
        remove.click();
        fixture.detectChanges();
        document.querySelector<HTMLButtonElement>('#column-menu [data-id=remove]')!.click();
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
        document.querySelector<HTMLButtonElement>('#column-menu [data-id=remove]')!.click();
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
        expect(document.activeElement).toBe(root.querySelectorAll('.col-options')[1]);
      },
    );
  }

  it('removing a visible column clears the selection before another drag', async () => {
    const { c, ids, root, fixture } = await open('');
    c.freeColumns[2].cardIds = ['b'];
    c.freeColumns[1].cardIds = ['m', 'leader'];
    c.selectedCardSlots.set('E/0', 'b');
    c.dragSelectedColIds.add('E');
    c.selectedFreeColId = 'E';
    root.querySelectorAll<HTMLButtonElement>('.col-options')[2].click();
    fixture.detectChanges();
    document.querySelector<HTMLButtonElement>('#column-menu [data-id=remove]')!.click();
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
      ['Mana value 2', 'a', 'a', 'b', 'm'],
      ['Mana value 4', 's'],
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
      ['Mana value 2', 'a', 'a', 'b', 'm', 's'],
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

  it('keeps the board, query, View and the arrange tools reachable at both text sizes', async () => {
    // Keep the tools in the board row even when Karma's own window is short.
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
        for (const scale of [1, 2]) {
          const where = width + ' x' + scale;
          doc.documentElement.style.setProperty('--text-scale', String(scale));
          doc.documentElement.toggleAttribute('data-large-text', scale === 2);
          for (const animation of doc.getAnimations()) animation.cancel();
          // The cloned markup has no appHeightVar observer. Keep the sticky filter
          // offset equal to the real board row at each text scale, as the directive does.
          const row = host.querySelector('.board-row')!;
          area.style.setProperty('--deck-head-h', row.getBoundingClientRect().height + 'px');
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
          const buttons = host.querySelectorAll('.view-trigger, .free-bar button');
          expect(buttons.length).withContext(where).toBe(4);
          buttons.forEach(reachable);
          expect(area.scrollWidth).withContext(where).toBe(area.clientWidth);
        }
      } finally {
        frame.frame.remove();
      }
    }
  });
});

describe('DeckDetailComponent — header, status and More (MtgEngine#848)', () => {
  afterEach(() => TestBed.resetTestingModule());

  const priced = (usd: number | null) =>
    makeDeckCard({
      id: usd === null ? 'unpriced' : 'priced',
      oracleId: usd === null ? 'o-unpriced' : 'o-priced',
      quantity: 2,
      cardDetails: makeCard({
        name: usd === null ? 'Lost Card' : 'Swan Song',
        prices: { usd } as CardPricesDto,
      }),
    });

  function legalDeck(over: Partial<DeckDetailDto> = {}): DeckDetailDto {
    return {
      ...makeDeck([priced(3)], 'commander'),
      legality: {
        isLegal: true,
        cardCount: 100,
        issues: [],
        cards: [],
        minCards: 100,
        maxCards: 100,
      },
      ...over,
    };
  }

  const broken = () =>
    legalDeck({
      legality: {
        isLegal: false,
        cardCount: 2,
        issues: ['DeckSize'],
        cards: [
          {
            oracleId: 'o-priced',
            name: 'Swan Song',
            copies: 2,
            issues: ['TooManyCopies'],
            outsideColors: [],
          },
        ],
        minCards: 100,
        maxCards: 100,
      },
    });

  async function page(deck: DeckDetailDto, phone = false) {
    const ctx = await setup([breakpoints(signal(false), signal(phone))]);
    ctx.store.setState({ ...INITIAL_STATE, deck: { ...INITIAL_STATE.deck, activeDeck: deck } });
    ctx.fixture.detectChanges();
    const el = ctx.fixture.nativeElement as HTMLElement;
    const text = (selector: string) =>
      el.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
    const click = (selector: string) => {
      el.querySelector<HTMLElement>(selector)!.click();
      ctx.fixture.detectChanges();
    };
    return { ...ctx, el, text, click };
  }

  const menuRows = () =>
    Array.from(document.querySelectorAll('.tile-menu .menu-item')).map((i) =>
      i.textContent!.replace(/\s+/g, ' ').trim(),
    );

  it('warns before publishing a broken deck and leaves Publish enabled', async () => {
    const { fixture, text, el } = await page(broken());
    openPublication(fixture);
    expect(text('#publish-modal-hint')).toContain('2 rules to fix. You can still publish.');
    expect(el.querySelector<HTMLButtonElement>('.publish-modal-submit')!.disabled).toBeFalse();
  });
  it('draws no validation strip or tool row; the status button says Legal', async () => {
    const { el, text } = await page(legalDeck());
    expect(el.querySelector('.validation-bar')).toBeNull();
    expect(el.querySelector('.tool-row')).toBeNull();
    expect(text('.deck-status-btn')).toBe('Commander · Legal');
  });

  it('the status button counts the server verdict and its panel lists checks and cards', async () => {
    const { text, click, el } = await page(broken());
    expect(text('.deck-status-btn')).toBe('Commander · 2 to fix');
    expect(el.querySelector('.detail-header .format-btn')).toBeNull();
    click('.deck-status-btn');
    expect(el.querySelector('.side-panel')!.classList).toContain('is-open');
    expect(el.querySelector('.side-panel .format-btn')!.textContent!.trim()).toBe('Commander');
    expect(text('app-deck-status-panel')).toContain('2 copies. The limit is 1.');
    expect(text('app-deck-status-panel')).toContain('2 cards. Commander needs exactly 100.');
    expect(el.querySelectorAll('.status-check.is-bad').length).toBe(2);
    expect(el.querySelectorAll('.status-check:not(.is-bad)').length).toBe(3);
  });

  it('Keep 1 lowers the row to one copy', async () => {
    const { click, store } = await page(overLimit());
    click('.deck-status-btn');
    click('.status-fix[data-fix="keep"]');
    expect(store.dispatch).toHaveBeenCalledWith(
      DeckActions.updateCard({
        deckId: 'deck-1',
        cardId: 'priced',
        request: { quantity: 1, quantityFoil: 0, quantityEtched: 0 },
      }),
    );
  });

  /** A deck whose one broken rule is a card with too many copies, the server's limit 1. */
  const overLimit = () => {
    const deck = broken();
    deck.legality = {
      ...deck.legality!,
      issues: [],
      cards: [{ ...deck.legality!.cards[0], limit: 1 }],
    };
    return deck;
  };

  async function fixPage() {
    const ctx = await page(overLimit());
    const api = TestBed.inject(DeckApiService) as jasmine.SpyObj<DeckApiService>;
    const reply = new Subject<CollectionCardDto>();
    api.updateCard.and.returnValue(reply);
    const toast = spyOn(TestBed.inject(ToastService), 'error');
    ctx.click('.deck-status-btn');
    (ctx.store.dispatch as jasmine.Spy).calls.reset();
    return { ...ctx, api, reply, toast };
  }

  it('To Maybe moves the card once and reads the deck again in place', async () => {
    const { click, store, api, reply } = await fixPage();
    click('.status-fix[data-fix="maybe"]');
    click('.status-fix[data-fix="maybe"]');
    reply.next(priced(3));
    reply.complete();
    click('.status-fix[data-fix="maybe"]');
    expect(api.updateCard.calls.allArgs().map((args) => args[2].board)).toEqual(['maybe']);
    expect((store.dispatch as jasmine.Spy).calls.allArgs()).toEqual([
      [DeckActions.refreshDeck({ id: 'deck-1' })],
    ]);
  });

  it('a refused To Maybe says so once, and can be tried again', async () => {
    const { click, api, reply, toast } = await fixPage();
    click('.status-fix[data-fix="maybe"]');
    click('.status-fix[data-fix="maybe"]');
    reply.error(new Error('refused'));
    expect(toast).toHaveBeenCalledTimes(1);
    click('.status-fix[data-fix="maybe"]');
    expect(api.updateCard).toHaveBeenCalledTimes(2);
  });

  it('leaving during To Maybe does not drop the deck write waiting behind it', async () => {
    const { click, fixture, reply } = await fixPage();
    click('.status-fix[data-fix="maybe"]');
    let saved = 0;
    TestBed.inject(CountWrites)
      .add('deck-1', () => of(priced(3)), { oracleId: 'o', scryfallId: 'p', quantity: 1 })
      .subscribe(() => saved++);
    fixture.destroy();
    reply.next(priced(3));
    reply.complete();
    expect(saved).toBe(1);
  });

  for (const fix of ['keep', 'remove']) {
    it(`a second press of ${fix} sends nothing until the server judges again`, async () => {
      const { click, store } = await fixPage();
      click(`.status-fix[data-fix="${fix}"]`);
      click(`.status-fix[data-fix="${fix}"]`);
      expect(store.dispatch).toHaveBeenCalledTimes(1);
    });
  }

  it("names only the colours outside both partners' identity (CR 702.124c)", async () => {
    const { click, text } = await page(
      legalDeck({
        commanderOracleId: 'thrasios',
        secondaryCommanderOracleId: 'tymna',
        legality: {
          isLegal: false,
          cardCount: 100,
          issues: [],
          cards: [
            {
              oracleId: 'o-priced',
              name: 'Rakdos Charm',
              copies: 1,
              issues: ['ColorIdentity'],
              outsideColors: [ManaColor.Red],
            },
          ],
        },
      }),
    );
    click('.deck-status-btn');
    expect(text('.status-note')).toBe("Outside your commander's colors: R.");
  });

  it('a Brawl deck without a commander is offered the same choice as Commander', async () => {
    const deck = legalDeck({ format: 'brawl' });
    deck.legality = { ...deck.legality!, isLegal: false, issues: ['NoCommander'] };
    const { el, click, text, fixture } = await page(deck);
    click('.deck-status-btn');
    expect(text('.status-checks')).toContain('Commander: broken');
    // The same words as the header's button.
    expect(text('.status-fix[data-fix="commander"]')).toBe('Choose commander');
    click('.status-fix[data-fix="commander"]');
    // The fix changes the active tab in the same turn.
    fixture.detectChanges();
    expect(
      el.querySelector('.side-panel.is-open [aria-label="Choose a commander"]'),
    ).not.toBeNull();
    expect(el.querySelector('.tool-btn--cmdr')).not.toBeNull();
  });

  it('Add cards in the rules panel reaches the search in Build', async () => {
    const { component, fixture } = await page(broken());
    const find = jasmine.createSpy('find');
    component.swapMode = true;
    component.showSearchPanel = true;
    component.showSidePanel = true;
    component.build = { find } as unknown as DeckBuildComponent;
    component.applyFix({ fix: 'add', problem: component.status(broken())!.problems[0] }, broken());
    fixture.detectChanges();
    expect(component.showSidePanel).toBeFalse();
    expect(find).toHaveBeenCalled();
  });

  it('opens all tags from the summary and returns keyboard focus to it', async () => {
    const { el, click } = await page(legalDeck({ tags: ['Budget', 'New'] }));
    const summary = el.querySelector<HTMLButtonElement>('.deck-tag-summary')!;
    summary.focus();
    click('.deck-tag-summary');
    expect(summary.getAttribute('aria-expanded')).toBe('true');
    expect(el.querySelectorAll('.side-panel .deck-tag').length).toBe(2);
    expect(document.activeElement).toBe(el.querySelector('.side-panel-close'));
    click('.side-panel-close');
    expect(document.activeElement).toBe(summary);
  });

  it('More holds Notes, Suggest, Refine, Export and the cover', async () => {
    const { click } = await page(legalDeck());
    click('.deck-more-btn');
    expect(menuRows()).toEqual([
      'Publish',
      'Notes',
      'Suggest cards',
      'Refine with AI',
      'Export',
      'Deck cover',
    ]);
  });

  it('a tablet keeps the commander and primary actions and moves the rest into More', async () => {
    const tablet = signal(true);
    const { fixture, store } = await setup([breakpoints(signal(false), signal(false), tablet)]);
    store.setState({ ...INITIAL_STATE, deck: { ...INITIAL_STATE.deck, activeDeck: legalDeck() } });
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const more = el.querySelector<HTMLElement>('.deck-more-btn')!;
    expect(el.querySelector('.deck-line--facts .tool-btn--cmdr')).not.toBeNull();
    expect(el.querySelector('.deck-insights-btn')).not.toBeNull();
    expect(el.querySelector('.header-add-btn')).not.toBeNull();
    expect(el.querySelector('.publish-btn')).toBeNull();
    more.click();
    fixture.detectChanges();
    expect(menuRows().slice(0, 3)).toEqual(['Publish', 'Rename', 'Tags']);
    expect(menuRows()).not.toContain('Commander');
    tablet.set(false);
    fixture.detectChanges();
    expect(el.querySelector('.publish-btn')).toBeNull();
    expect(menuRows()[0]).toBe('Publish');
  });

  it('a phone keeps Commander as an icon beside the status and moves Publish into More', async () => {
    const { el, click } = await page(legalDeck(), true);
    const commander = el.querySelector('.deck-line--facts .deck-status-btn ~ .tool-btn--cmdr')!;
    expect(commander.classList).toContain('is-icon');
    expect(commander.getAttribute('aria-label')).toMatch(/^Commander: \S/);
    expect(el.querySelector('.publish-btn')).toBeNull();
    click('.deck-more-btn');
    expect(menuRows().slice(0, 2)).toEqual(['Publish', 'Rename']);
    expect(menuRows()).not.toContain('Commander');
  });

  it('a removed tag hands the keyboard to the next, the one before, then the field', async () => {
    const { el, click, fixture, store } = await page(legalDeck({ tags: ['a', 'b', 'c'] }));
    // The store's answer: the deck without the tag.
    const dispatch = store.dispatch as jasmine.Spy;
    dispatch.and.callFake((action: { tags: string[] }) => {
      store.setState({
        ...INITIAL_STATE,
        deck: { ...INITIAL_STATE.deck, activeDeck: legalDeck({ tags: action.tags }) },
      });
    });
    dispatch.calls.reset();
    click('.deck-tag-summary');
    fixture.detectChanges();
    const remove = (tag: string) =>
      el.querySelector<HTMLElement>(`[aria-label="Remove tag ${tag}"]`)!;
    const focused = () => document.activeElement!.getAttribute('aria-label');
    const keyboard = (tag: string) => {
      remove(tag).focus();
      remove(tag).dispatchEvent(new MouseEvent('click', { detail: 0, bubbles: true }));
    };
    keyboard('b');
    expect(focused()).toBe('Remove tag c');
    keyboard('c');
    expect(focused()).toBe('Remove tag a');
    keyboard('a');
    expect(focused()).toBe('Add a tag');
    expect(dispatch).toHaveBeenCalledTimes(3);
  });

  it('More opens the notes of a Commander deck on their own', async () => {
    const { click, el, fixture } = await page(legalDeck());
    click('.deck-more-btn');
    Array.from(document.querySelectorAll<HTMLElement>('.tile-menu .menu-item'))
      .find((i) => i.textContent!.includes('Notes'))!
      .click();
    fixture.detectChanges();
    expect(el.querySelector('.side-panel #deck-notes')).not.toBeNull();
    expect(el.querySelector('.side-panel .cp-portrait-wrap')).toBeNull();
  });

  it('Insights opens Stats, and its Mana tab opens the mana advice', async () => {
    const { click, component } = await page(legalDeck());
    click('.deck-insights-btn');
    expect(component.showSidePanel).toBeTrue();
    click('.side-panel .insights-tab[data-tab="mana"]');
    expect(component.showManaSuggestPanel).toBeTrue();
    expect(component.sidePanelOpen).toBeTrue();
  });

  for (const phone of [false, true]) {
    it(`${phone ? 'a phone keeps the tags in More, and the drawer edits them' : 'a wide screen keeps the tags on the second line'}`, async () => {
      const { el, click, store, fixture } = await page(
        legalDeck({ tags: ['graveyard', 'sacrifice'] }),
        phone,
      );
      expect(el.querySelectorAll('.detail-header .deck-tag-summary').length).toBe(phone ? 0 : 1);
      click('.deck-more-btn');
      const rows = Array.from(document.querySelectorAll<HTMLElement>('.tile-menu .menu-item'));
      const tags = rows.find((r) => r.textContent!.includes('Tags'));
      if (!phone) {
        expect(tags).toBeUndefined();
        return;
      }
      expect(tags!.textContent!.replace(/\s+/g, '')).toBe('Tags2');
      tags!.click();
      fixture.detectChanges();
      const drawer = el.querySelector<HTMLElement>('.side-panel.is-open')!;
      expect(drawer.querySelector('#side-panel-title')!.textContent!.trim()).toBe('Tags');
      expect(drawer.querySelector('[aria-label="Add a tag"]')).not.toBeNull();
      (store.dispatch as jasmine.Spy).calls.reset();
      drawer.querySelector<HTMLButtonElement>('[aria-label="Remove tag graveyard"]')!.click();
      expect(store.dispatch).toHaveBeenCalled();
    });
  }

  for (const [max, over] of [
    [1, true],
    [2, false],
    [100, false],
  ] as const) {
    it(`turns the count of 2 cards red only past the most allowed (${max})`, async () => {
      const { el } = await page(
        legalDeck({
          legality: {
            isLegal: false,
            cardCount: 2,
            issues: over ? ['DeckSize'] : [],
            cards: [],
            minCards: 1,
            maxCards: max,
          },
        }),
      );
      expect(el.querySelector('.deck-count')!.classList.contains('is-over')).toBe(over);
    });
  }

  /** Two cards over the limit: the one a fix is pressed on, and a neighbour it must leave. */
  function twoOverLimit(format = 'commander'): DeckDetailDto {
    const card = (id: string, name: string, board: 'main' | 'side' = 'main') =>
      makeDeckCard({
        id,
        oracleId: `o-${id.split('-')[0]}`,
        board,
        quantity: 2,
        quantityFoil: 1,
        cardDetails: makeCard({ name }),
      });
    const problem = (oracleId: string, name: string) => ({
      oracleId,
      name,
      copies: 3,
      issues: ['TooManyCopies' as const],
      outsideColors: [],
      limit: 1,
    });
    const deck = legalDeck({
      format,
      cards: [card('first', 'Swan Song'), card('second', 'Sol Ring')],
    });
    deck.legality = {
      ...deck.legality!,
      isLegal: false,
      cards: [problem('o-first', 'Swan Song'), problem('o-second', 'Sol Ring')],
    };
    return deck;
  }

  async function pressOnSecond(fix: 'keep' | 'maybe' | 'remove') {
    const ctx = await page(twoOverLimit());
    const api = TestBed.inject(DeckApiService) as jasmine.SpyObj<DeckApiService>;
    api.updateCard.and.returnValue(new Subject<CollectionCardDto>());
    ctx.click('.deck-status-btn');
    (ctx.store.dispatch as jasmine.Spy).calls.reset();
    ctx.click(`[aria-label$="Sol Ring"][data-fix="${fix}"]`);
    return { api, sent: (ctx.store.dispatch as jasmine.Spy).calls.allArgs() };
  }

  it('Keep lowers only the card it is pressed on', async () => {
    const { sent } = await pressOnSecond('keep');
    expect(sent).toEqual([
      [
        DeckActions.updateCard({
          deckId: 'deck-1',
          cardId: 'second',
          request: { quantity: 0, quantityFoil: 1, quantityEtched: 0 },
        }),
      ],
    ]);
  });

  it('Remove takes every copy of only the card it is pressed on', async () => {
    const { sent } = await pressOnSecond('remove');
    expect(sent).toEqual([
      [DeckActions.removeCard({ deckId: 'deck-1', cardId: 'second', name: 'Sol Ring' })],
    ]);
  });

  it('To Maybe moves only the card pressed, with all its copy counts', async () => {
    const { api } = await pressOnSecond('maybe');
    const counts = { quantity: 2, quantityFoil: 1, quantityEtched: 0 };
    expect(api.updateCard.calls.allArgs()).toEqual([
      ['deck-1', 'second', { ...counts, board: 'maybe', seen: { board: 'main', ...counts } }],
    ]);
  });

  it('a restricted card in Vintage offers Keep 1, which leaves one copy', async () => {
    const deck = twoOverLimit('vintage');
    deck.cards = [deck.cards[0]];
    deck.legality = {
      ...deck.legality!,
      cards: [{ ...deck.legality!.cards[0], issues: ['Restricted'], limit: undefined }],
    };
    const { click, text, store } = await page(deck);
    click('.deck-status-btn');
    expect(text('.status-fix[data-fix="keep"]')).toBe('Keep 1');
    (store.dispatch as jasmine.Spy).calls.reset();
    click('.status-fix[data-fix="keep"]');
    expect((store.dispatch as jasmine.Spy).calls.allArgs()).toEqual([
      [
        DeckActions.updateCard({
          deckId: 'deck-1',
          cardId: 'first',
          request: { quantity: 0, quantityFoil: 1, quantityEtched: 0 },
        }),
      ],
    ]);
  });

  it('the header names the chosen commander', async () => {
    const { el, text } = await page(legalDeck({ commanderOracleId: 'o-priced' }));
    expect(text('.deck-cmdr-name')).toBe('Swan Song');
    expect(el.querySelector('.tool-btn--cmdr')!.getAttribute('aria-label')).toBe(
      'Commander: Swan Song',
    );
  });

  for (const [row, phone, opens] of [
    ['Refine with AI', false, 'app-deck-refine-panel'],
    ['Deck cover', false, 'app-cover-picker-modal'],
    ['Publish', true, '#publish-modal-title'],
  ] as const) {
    it(`${row} in More opens what it names`, async () => {
      const { el, click, fixture } = await page(legalDeck(), phone);
      expect(el.querySelector(opens)).toBeNull();
      click('.deck-more-btn');
      Array.from(document.querySelectorAll<HTMLElement>('.tile-menu .menu-item'))
        .find((i) => i.textContent!.trim() === row)!
        .click();
      fixture.detectChanges();
      expect(el.querySelector(opens)).not.toBeNull();
    });
  }

  it('the header price counts the main board alone', async () => {
    const at = (id: string, board: 'main' | 'side' | 'maybe', usd: number) => ({
      ...priced(usd),
      id,
      oracleId: `o-${id}`,
      board,
    });
    const { text } = await page(
      legalDeck({ cards: [at('m', 'main', 3), at('s', 'side', 5), at('y', 'maybe', 7)] }),
    );
    expect(text('.deck-price')).toBe('$6.00');
  });

  it('shows the count against the format size and the price of the main board', async () => {
    const { text } = await page(legalDeck());
    expect(text('.deck-count')).toBe('2/100 cards');
    expect(text('.deck-price')).toBe('$6.00');
  });

  it('a phone drops the word "cards" from a sized count, and the cents from a high price', async () => {
    const dear = legalDeck({ cards: [priced(6000)] });
    const phone = await page(dear, true);
    // Still read out, only not drawn; so is the count of a deck with no set size.
    expect(phone.text('.deck-count')).toBe('2/100 cards');
    expect(phone.el.querySelector('.deck-count .sr-only')!.textContent!.trim()).toBe('cards');
    expect(phone.text('.deck-price')).toBe('$12,000');
    TestBed.resetTestingModule();
    const wide = await page(dear);
    expect(wide.el.querySelector('.deck-count .sr-only')).toBeNull();
    expect(wide.text('.deck-price')).toBe('$12,000.00');
    TestBed.resetTestingModule();
    const cheap = await page(legalDeck({ cards: [priced(4999.995)] }), true);
    expect(cheap.text('.deck-price')).toBe('$9,999.99');
  });

  it('draws the list row of a deck on its way in the header, unseen controls and all', async () => {
    const ctx = await setup();
    ctx.store.setState({
      ...INITIAL_STATE,
      deck: {
        ...INITIAL_STATE.deck,
        activeDeck: null,
        loading: true,
        decks: [
          {
            id: 'deck-1',
            name: 'Known Deck',
            coverUri: null,
            format: 'commander',
            commanderOracleId: 'x',
            commanderName: 'Kenrith',
            cardCount: 98,
            priceUsd: 12,
            isPublished: false,
            createdAt: '',
            updatedAt: '',
          },
        ],
      },
    });
    ctx.fixture.detectChanges();
    const el = ctx.fixture.nativeElement as HTMLElement;
    const text = (selector: string) => el.querySelector(selector)!.textContent!.trim();

    expect(text('.detail-header .header-name')).toBe('Known Deck');
    expect(text('.deck-count').replace(/\s+/g, ' ')).toBe('98/100 cards');
    expect(text('.deck-price')).toBe('$12.00');
    expect(text('.deck-cmdr-name')).toBe('Kenrith');
    expect(el.querySelector('.detail-header')!.classList).toContain('is-awaited');
    // The name can take focus and be read (an inert box would refuse it); only a rename waits.
    const heading = el.querySelector<HTMLElement>('.header-name')!;
    expect(heading.closest('[inert]')).toBeNull();
    el.querySelector('.header-name-wrap')!.dispatchEvent(new MouseEvent('dblclick'));
    ctx.fixture.detectChanges();
    expect(el.querySelector('.rename-input')).toBeNull();
    expect(el.querySelector('app-deck-check-announcer')).toBeNull();
    expect(text('.detail-body .loading-state')).toBe('Loading deck…');

    // The arrived deck keeps the same heading, so the focus on it stays.
    ctx.store.setState({
      ...INITIAL_STATE,
      deck: {
        ...INITIAL_STATE.deck,
        activeDeck: { ...makeDeck([], 'commander'), id: 'deck-1', name: 'Known Deck' },
      },
    });
    ctx.fixture.detectChanges();
    expect(el.querySelector<HTMLElement>('.header-name')).toBe(heading);
  });

  it('marks a partly unpriced deck and shows no price when nothing has one', async () => {
    const some = await page(legalDeck({ cards: [priced(3), priced(null)] }));
    expect(some.text('.deck-price')).toBe('$6.00+');
    TestBed.resetTestingModule();
    const none = await page(legalDeck({ cards: [priced(null)] }));
    expect(none.el.querySelector('.deck-price')).toBeNull();
  });
});

// A board that scrolls sideways pans its end column out from under a held pointer (MtgEngine#1086).
describe('DeckDetailComponent — a Free arrange drag held past an end column', () => {
  let remove: (() => void)[] = [];

  afterEach(() => {
    remove.forEach((r) => r());
    remove = [];
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  const pointer = (type: string, x: number, y: number) =>
    window.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y }));

  function box(parent: HTMLElement, name: string, css: string): HTMLElement {
    const el = parent.appendChild(document.createElement('div'));
    el.className = name;
    el.style.cssText = css;
    return el;
  }

  /**
   * A drag of the first card of col-1 on a board from x 20 to 220 and y 50 to 150, so its pan
   * zones end at x 100 and 140. `columns` are the screen x of each 40 px column.
   */
  async function drag(columns: [number, number] = [40, 160], scrolls = true) {
    const { component, fixture } = await setup();
    const drop = spyOn(component as any, 'dropCards');
    // The pan itself would move the columns under the assertions.
    spyOn(component as any, 'updateEdgeScroll');
    component.freeColumns = [
      { id: 'col-1', label: 'A', cardIds: ['c1'] },
      { id: 'col-2', label: 'B', cardIds: [] },
    ];
    const area = box(
      fixture.nativeElement,
      'groups-area',
      'position:fixed;left:0;top:0;width:400px;height:300px;z-index:99999;background:#000',
    );
    remove.push(() => area.remove());
    const board = box(
      area,
      'groups-list is-free',
      'position:absolute;left:20px;top:50px;width:200px;height:100px;overflow:hidden',
    );
    const [first] = columns.map((x, i) => {
      const col = box(
        board,
        'free-col',
        `position:absolute;left:${x - 20}px;top:0;width:40px;height:80px`,
      );
      col.dataset['colId'] = `col-${i + 1}`;
      return col;
    });
    if (scrolls) box(board, '', 'position:absolute;left:600px;width:1px;height:1px');
    const card = box(first, '', 'width:30px;height:30px');
    const x = columns[0] + 5;
    component.onFreeCardPointerDown(makeDeckCard({ id: 'c1' }), 'col-1', 0, {
      target: card,
      currentTarget: card,
      clientX: x,
      clientY: 60,
      preventDefault: () => {},
    } as unknown as PointerEvent);
    pointer('pointermove', x, 70);
    remove.push(() => pointer('pointercancel', 0, 0));
    return { component, drop, area };
  }

  const over = async (x: number, y: number, columns?: [number, number], scrolls?: boolean) => {
    const { component } = await drag(columns, scrolls);
    pointer('pointermove', x, y);
    return component.dragOverColId;
  };

  it('takes the last column past it in the right pan zone', async () => {
    expect(await over(210, 90)).toBe('col-2');
  });

  it('takes the first column before it in the left pan zone', async () => {
    expect(await over(25, 90)).toBe('col-1');
  });

  it('takes no column on a board that does not scroll sideways', async () => {
    expect(await over(210, 90, [40, 160], false)).toBeNull();
  });

  it('takes no column above the board', async () => {
    expect(await over(210, 30)).toBeNull();
  });

  it('takes no column below the board', async () => {
    expect(await over(210, 200)).toBeNull();
  });

  it('takes no column past the last one short of the right pan zone', async () => {
    expect(await over(120, 90, [40, 60])).toBeNull();
  });

  it('takes no column before the first one short of the left pan zone', async () => {
    expect(await over(130, 90, [160, 180])).toBeNull();
  });

  it('takes no column when something outside the board area covers the point', async () => {
    const { component, area } = await drag();
    const drawer = box(
      area.parentElement!,
      'drawer',
      'position:fixed;left:200px;top:0;width:100px;height:300px;z-index:100000',
    );
    remove.push(() => drawer.remove());
    pointer('pointermove', 210, 90);
    expect(component.dragOverColId).toBeNull();
  });

  it('gives the drag up on Escape, so the release moves nothing', async () => {
    const { component, drop } = await drag();
    pointer('pointermove', 210, 90);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    pointer('pointerup', 210, 90);
    // Longer than the ghost takes to fall, which is when a drop is made.
    await new Promise((done) => setTimeout(done, 250));
    expect(drop).not.toHaveBeenCalled();
    expect(component.dragCardId).toBeNull();
  });

  it('opens no card with the click of the release after Escape', async () => {
    const { component } = await drag();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await new Promise((done) => setTimeout(done));
    pointer('pointerup', 45, 70);
    component.onTileClick(makeDeckCard({ id: 'c1' }), 'col-1/0', new MouseEvent('click'), 'col-1');
    expect(component.tileInfoKey).toBeNull();
  });
});

describe('DeckDetailComponent — designating commanders', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    // Build is remembered on the device, so a later spec would start in it.
    localStorage.removeItem('deck-swap-mode');
  });

  const legend = (id: string) =>
    makeDeckCard({
      id,
      oracleId: id,
      cardDetails: makeCard({
        name: id,
        cardTypes: [CardType.Creature],
        supertypes: ['Legendary'],
      }),
    });

  async function deckOf(extra: Partial<DeckDetailDto>) {
    const ctx = await setup();
    const deck = { ...makeDeck([legend('old')], 'commander'), ...extra };
    ctx.component.currentDeck = deck;
    const added = new Subject<CollectionCardDto>();
    (TestBed.inject(DeckApiService).addCard as jasmine.Spy).and.returnValue(added);
    const toast = spyOn(TestBed.inject(ToastService), 'error');
    const metas = () =>
      (ctx.store.dispatch as jasmine.Spy).calls
        .allArgs()
        .map(([a]) => a)
        .filter((a) => a.type === DeckActions.updateDeckMeta.type)
        .map(({ type: _t, ticket: _k, id: _i, ...patch }) => patch);
    const pick = (oracleId: string) => {
      ctx.component.commanderSearchMode = true;
      ctx.component.onPanelCardAdd({ oracleId, scryfallId: 's', isCommanderEligible: true });
    };
    return { ...ctx, deck, added, toast, metas, pick };
  }

  it('designates a new first commander only after its card was added', async () => {
    const { added, metas, pick } = await deckOf({ commanderOracleId: 'old' });
    pick('new');
    expect(metas()).toEqual([]);
    added.next(legend('new'));
    expect(metas()).toEqual([{ commanderOracleId: 'new' }]);
  });

  it('keeps the old commander when the add is refused', async () => {
    const { added, metas, pick } = await deckOf({ commanderOracleId: 'old' });
    pick('new');
    added.error(new Error('no'));
    expect(metas()).toEqual([]);
  });

  it('says the card stayed when the designation is refused', async () => {
    const { added, toast, store, pick } = await deckOf({ commanderOracleId: 'old' });
    pick('new');
    added.next(legend('new'));
    answerSave(store.dispatch as jasmine.Spy, 'Server broke');
    expect(toast).toHaveBeenCalledOnceWith(
      'new was added to the deck, but not made commander: Server broke',
    );
  });

  it('swaps the two in one write when the second is chosen as first', async () => {
    const { component, metas } = await deckOf({
      commanderOracleId: 'old',
      secondaryCommanderOracleId: 'two',
      cards: [legend('old'), legend('two')],
    });
    component.commanderSearchMode = true;
    component.onPanelCardAdd({ oracleId: 'two', scryfallId: 's', isCommanderEligible: true });
    expect(metas()).toEqual([{ commanderOracleId: 'two', secondaryCommanderOracleId: 'old' }]);
  });

  it('does not designate a partner when the first commander changed during its add', async () => {
    const { component, deck, added, metas } = await deckOf({ commanderOracleId: 'old' });
    component.choosePartner(makeCard({ oracleId: 'pal', name: 'Pal' }));
    component.currentDeck = { ...deck, commanderOracleId: 'other' };
    added.next(legend('pal'));
    expect(metas()).toEqual([]);
  });

  it('shows the add as running and takes no second pick or press', async () => {
    const { component, fixture, deck, added, pick } = await deckOf({ commanderOracleId: 'old' });
    TestBed.inject(MockStore).setState({
      ...INITIAL_STATE,
      deck: { ...INITIAL_STATE.deck, activeDeck: deck },
    });
    const addCard = TestBed.inject(DeckApiService).addCard as jasmine.Spy;
    const slot = () => fixture.nativeElement.querySelector('.cp-portrait-wrap') as HTMLElement;
    const status = () => slot().querySelector('[role=status]')?.textContent?.trim();
    pick('new');
    fixture.detectChanges();
    expect(status()).toBe('Saving…');
    for (const button of ['.change', '.remove']) {
      const el = slot().querySelector<HTMLButtonElement>(button)!;
      expect(el.getAttribute('aria-disabled')).toBe('true');
      el.click();
    }
    expect(component.removeCommanderTarget).toBeNull();
    expect(component.commanderSearchMode).toBeFalse();
    pick('other');
    expect(addCard).toHaveBeenCalledTimes(1);
    added.next(legend('new'));
    fixture.detectChanges();
    expect(status()).toBeUndefined();
    fixture.destroy();
  });

  for (const [what, change] of [
    ['commander', { commanderOracleId: 'other' }],
    ['format', { format: 'brawl' }],
  ] as const) {
    it('says the card stayed when the ' + what + ' changed during its add', async () => {
      const { component, deck, added, metas, toast, pick } = await deckOf({
        commanderOracleId: 'old',
      });
      pick('new');
      component.currentDeck = { ...deck, ...change };
      added.next(legend('new'));
      expect(metas()).toEqual([]);
      expect(toast).toHaveBeenCalledOnceWith('new was added to the deck, but not made commander.');
    });
  }

  it('takes another pick after a refused add', async () => {
    const { added, pick } = await deckOf({ commanderOracleId: 'old' });
    pick('new');
    added.error(new Error('no'));
    pick('other');
    expect(TestBed.inject(DeckApiService).addCard).toHaveBeenCalledTimes(2);
  });

  async function panelOf(extra: Partial<DeckDetailDto>) {
    const ctx = await deckOf(extra);
    TestBed.inject(MockStore).setState({
      ...INITIAL_STATE,
      deck: { ...INITIAL_STATE.deck, activeDeck: ctx.deck },
    });
    ctx.component.openSidePanel('commander');
    const off = (selector: string) =>
      ctx.fixture.nativeElement.querySelector(selector)?.getAttribute('aria-disabled');
    return { ...ctx, off, addCard: TestBed.inject(DeckApiService).addCard as jasmine.Spy };
  }

  it('takes no first commander while a partner add runs', async () => {
    const { component, fixture, pick, off, addCard } = await panelOf({ commanderOracleId: 'old' });
    component.choosePartner(makeCard({ oracleId: 'pal', name: 'Pal' }));
    fixture.detectChanges();
    expect(off('.cp-portrait-wrap .change')).toBe('true');
    pick('pal');
    expect(addCard).toHaveBeenCalledTimes(1);
    fixture.destroy();
  });

  it('holds the second slot while the first commander is added', async () => {
    const { fixture, pick, off } = await panelOf({
      commanderOracleId: 'old',
      secondaryCommanderOracleId: 'two',
      cards: [legend('old'), legend('two')],
    });
    pick('new');
    fixture.detectChanges();
    expect(off('app-secondary-commander .remove')).toBe('true');
    fixture.destroy();
  });

  for (const [count, calls] of [
    [1, 1],
    [2, 0],
  ] as const) {
    it('makes ' + calls + ' commander from ' + count + ' cards dragged onto the slot', async () => {
      const { component } = await deckOf({ commanderOracleId: null });
      component.selectedCardSlots = new Map(
        Array.from({ length: count }, (_, i) => ['col-1/' + i, 'c' + i]),
      );
      spyOn(component as never, 'overCommanderSlot' as never).and.returnValue(true as never);
      // The release lands at once: the glide is a timer of its own.
      spyOn(component as never, 'animateGhostDrop' as never).and.callFake(((...args: unknown[]) =>
        (args[5] as () => void)()) as never);
      const set = spyOn(component, 'setCommander');
      const el = document.createElement('div');
      component.onFreeCardPointerDown(legend('c0'), 'col-1', 0, {
        target: el,
        currentTarget: el,
        clientX: 0,
        clientY: 0,
        preventDefault: () => {},
      } as unknown as PointerEvent);
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: 40, clientY: 40 }));
      window.dispatchEvent(new PointerEvent('pointerup', { clientX: 40, clientY: 40 }));
      expect(set).toHaveBeenCalledTimes(calls);
    });
  }

  /** A drag held over the lit or unlit commander slot, its release glide kept to be run by hand. */
  async function slotDrag(view: 'stack' | 'free') {
    const ctx = await deckOf({ commanderOracleId: null });
    const internals = ctx.component as never;
    let land = () => {};
    spyOn(internals, 'overCommanderSlot' as never).and.returnValue(true as never);
    spyOn(internals, 'glideGhostTo' as never).and.callFake(
      ((...args: unknown[]) => (land = args[3] as () => void)) as never,
    );
    spyOn(internals, 'animateGhostDrop' as never).and.callFake(
      ((...args: unknown[]) => (land = args[5] as () => void)) as never,
    );
    const set = spyOn(ctx.component, 'setCommander');
    const el = document.createElement('div');
    const down = {
      target: el,
      currentTarget: el,
      clientX: 0,
      clientY: 0,
      preventDefault: () => {},
    } as unknown as PointerEvent;
    const pointer = (type: string) =>
      window.dispatchEvent(new PointerEvent(type, { clientX: 40, clientY: 40 }));
    ctx.component.addingPartner = true;
    if (view === 'stack') ctx.component.onStackPointerDown('g', 0, legend('c0'), down);
    else ctx.component.onFreeCardPointerDown(legend('c0'), 'col-1', 0, down);
    pointer('pointermove');
    return { ...ctx, set, release: () => pointer('pointerup'), land: () => land() };
  }

  it('keeps a stack drop refused when the add ends during the glide', async () => {
    const { component, set, release, land } = await slotDrag('stack');
    release();
    component.addingPartner = false;
    land();
    expect(set).not.toHaveBeenCalled();
  });

  for (const view of ['stack', 'free'] as const) {
    it('takes no ' + view + ' drop on a slot unlit since before its add ended', async () => {
      const { component, set, release, land } = await slotDrag(view);
      component.addingPartner = false;
      release();
      land();
      expect(set).not.toHaveBeenCalled();
    });
  }

  it('puts the lit commander slot out when an add starts', async () => {
    const { component, pick } = await deckOf({ commanderOracleId: 'old' });
    component.cpSlotDragOver = true;
    pick('new');
    expect(component.cpSlotDragOver).toBeFalse();
  });

  it('gives the entry back on Forward in a format without commanders', async () => {
    const { component, fixture } = await deckOf({ format: 'modern' });
    spyOnProperty(history, 'state').and.returnValue({ deckCommander: true });
    const back = spyOn(history, 'back');
    component.backFromCommander();
    expect(back).toHaveBeenCalledTimes(1);
    expect(component.showSidePanel).toBeFalse();
    dispatchEvent(new PopStateEvent('popstate'));
    fixture.destroy();
  });

  it('gives back the drawer entry when Build takes the drawer', async () => {
    const { component, fixture } = await deckOf({ commanderOracleId: 'old' });
    component.openSidePanel('commander');
    const back = spyOn(history, 'back');
    component.toggleSwapMode();
    expect(back).toHaveBeenCalledTimes(1);
    dispatchEvent(new PopStateEvent('popstate'));
    fixture.destroy();
  });

  it('gives the entry back when Build is left with Find commander open', async () => {
    const { component, fixture } = await deckOf({ commanderOracleId: 'old' });
    component.toggleSwapMode();
    component.openSidePanel('commander');
    component.openCommanderSearch();
    const back = spyOn(history, 'back');
    component.toggleSwapMode();
    expect(back).toHaveBeenCalledTimes(1);
    dispatchEvent(new PopStateEvent('popstate'));
    fixture.destroy();
  });

  for (const [saved, open] of [
    ['mana', { side: false, mana: true, tab: 'stats' }],
    ['rules', { side: true, mana: false, tab: 'rules' }],
    ['nonsense', null],
  ] as const) {
    it('reopens from a phone history entry that says ' + saved, async () => {
      const { component, fixture } = await deckOf({ commanderOracleId: 'old' });
      spyOnProperty(history, 'state').and.returnValue({
        deckCommander: true,
        deckPanelTab: saved,
      });
      const back = spyOn(history, 'back');
      component.backFromCommander();
      expect(component.sidePanelOpen).toBe(!!open);
      expect(back).toHaveBeenCalledTimes(open ? 0 : 1);
      if (open) {
        expect({
          side: component.showSidePanel,
          mana: component.showManaSuggestPanel,
          tab: component.sideTab,
        }).toEqual(open);
      }
      dispatchEvent(new PopStateEvent('popstate'));
      fixture.destroy();
    });
  }

  it('records Mana in the phone history entry, and Stats again', async () => {
    const ctx = await setup([breakpoints(signal(false), signal(true), signal(true))]);
    spyOnProperty(history, 'state').and.returnValue({ deckCommander: true });
    const replace = spyOn(history, 'replaceState');
    ctx.component.currentDeck = makeDeck([legend('old')], 'commander');
    ctx.component.openSidePanel('stats');
    ctx.component.showInsights('mana');
    ctx.component.showInsights('stats');
    expect(replace.calls.allArgs().map(([state]) => state.deckPanelTab)).toEqual([
      'stats',
      'mana',
      'stats',
    ]);
    ctx.fixture.destroy();
  });

  it('stops a drag target at the panel over the board, and at the board without one', async () => {
    const { component, fixture } = await setup();
    const body = document.createElement('div');
    body.className = 'detail-body';
    const card = body.appendChild(document.createElement('div'));
    const edge = (right: number) =>
      (component as unknown as { boardEdge(el: HTMLElement, right: number): number }).boardEdge(
        card,
        right,
      );
    expect(edge(innerWidth - 10)).toBe(innerWidth - 10);
    body.style.setProperty('--board-cover', '300px');
    expect(edge(innerWidth - 10)).toBe(innerWidth - 300);
    expect(edge(100)).toBe(100);
    fixture.destroy();
  });

  it('gives back the drawer history entry when a format change closes it', async () => {
    const { component, fixture } = await deckOf({ commanderOracleId: 'old' });
    component.openSidePanel('commander');
    const back = spyOn(history, 'back');
    component.setFormat('modern');
    expect(back).toHaveBeenCalled();
    dispatchEvent(new PopStateEvent('popstate'));
    fixture.destroy();
  });

  it('focuses Choose a commander once the first is removed', async () => {
    const { component, fixture, store } = await setup();
    const deck = { ...makeDeck([legend('old')], 'commander'), commanderOracleId: 'old' };
    const show = (activeDeck: DeckDetailDto) => {
      store.setState({ ...INITIAL_STATE, deck: { ...INITIAL_STATE.deck, activeDeck } });
      fixture.detectChanges();
    };
    show(deck);
    component.openSidePanel('commander');
    fixture.detectChanges();
    component.askRemoveCommander(deck.cards[0]);
    component.confirmRemoveCommander();
    show({ ...deck, commanderOracleId: null });
    TestBed.inject(ApplicationRef).tick();
    expect(document.activeElement).toBe(
      fixture.nativeElement.querySelector('.cp-portrait-wrap button.cp-portrait'),
    );
  });
});

// ── The calm header's controls (MtgEngine#1157) ──────────────────────────────

describe('DeckDetailComponent — column rename, tag removal and header menus', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  async function page(deck: DeckDetailDto = makeDeck([makeDeckCard()], 'commander')) {
    const ctx = await setup();
    const show = (activeDeck: DeckDetailDto) => {
      ctx.store.setState({ ...INITIAL_STATE, deck: { ...INITIAL_STATE.deck, activeDeck } });
      ctx.fixture.detectChanges();
    };
    show(deck);
    const el = ctx.fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    const find = <T extends HTMLElement = HTMLElement>(selector: string) =>
      el.querySelector<T>(selector)!;
    const press = (target: Element, key: string) =>
      target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    return { ...ctx, el, deck, show, find, press };
  }

  for (const key of ['Enter', 'Escape']) {
    it(`a column rename takes focus, and ${key} gives it back to the options button`, async () => {
      const { component, fixture, deck, find, press, el } = await page();
      component.setViewMode('free', deck);
      fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
      fixture.detectChanges();
      const name = component.freeColumns[0].label;
      find('.col-options').click();
      fixture.detectChanges();
      document.querySelector<HTMLButtonElement>('#column-menu [data-id=rename]')!.click();

      const field = find<HTMLInputElement>('.col-label-input');
      expect(document.activeElement).toBe(field);
      expect(field.getAttribute('aria-label')).toBe('Column name');
      expect([field.selectionStart, field.selectionEnd]).toEqual([0, name.length]);

      const passedOn = press(field, key);
      // Enter left to the browser would press the options button that just took focus, and reopen.
      expect(passedOn).toBe(key !== 'Enter');
      expect(el.querySelector('.col-label-input')).toBeNull();
      expect(document.activeElement).toBe(find('.col-options'));
      el.remove();
    });
  }

  it('a repeat of a held Enter does not close the rename field', async () => {
    const { component, fixture, deck, find, el } = await page();
    component.setViewMode('free', deck);
    fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
    fixture.detectChanges();
    find('.col-options').click();
    fixture.detectChanges();
    document.querySelector<HTMLButtonElement>('#column-menu [data-id=rename]')!.click();
    const repeat = new KeyboardEvent('keydown', {
      key: 'Enter',
      repeat: true,
      bubbles: true,
      cancelable: true,
    });
    const passedOn = find('.col-label-input').dispatchEvent(repeat);
    fixture.detectChanges();
    expect(passedOn).toBeFalse();
    expect(el.querySelector('.col-label-input')).not.toBeNull();
    el.remove();
  });

  /** The Tags drawer of a deck with three tags; `remove` presses a tag's X and draws the rest. */
  async function tags() {
    const ctx = await page({ ...makeDeck(), tags: ['one', 'two', 'three'] });
    ctx.component.openSidePanel('tags');
    ctx.fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
    ctx.fixture.detectChanges();
    const button = (tag: string) => ctx.find(`[aria-label="Remove tag ${tag}"]`);
    // The mock store does not reduce: draw the shorter list as the reducer would.
    (ctx.store.dispatch as jasmine.Spy).and.callFake((action: { tags?: string[] }) => {
      if (action.tags) ctx.show({ ...ctx.deck, tags: action.tags });
    });
    const remove = (tag: string, detail: number) => {
      button(tag).focus();
      button(tag).dispatchEvent(new MouseEvent('click', { bubbles: true, detail }));
    };
    return { ...ctx, button, remove };
  }

  it('leaves focus alone when a tag is removed with a pointer', async () => {
    const { button, remove, el } = await tags();
    remove('two', 1);
    expect(document.activeElement).not.toBe(button('three'));
    expect(document.activeElement).not.toBe(button('one'));
    el.remove();
  });

  it('offers a published deck its Published link, also offline, and no Publish', async () => {
    const { fixture, find, el } = await page({ ...makeDeck(), isPublished: true });
    TestBed.inject(ToastService).setStatus('You’re offline.');
    fixture.detectChanges();
    find('.deck-more-btn').click();
    fixture.detectChanges();
    const item = document.querySelector('.tile-menu [data-id="published"]')!;
    expect(item.textContent!.trim()).toBe('Published');
    expect(item.getAttribute('aria-disabled')).toBeNull();
    expect(document.querySelector('.tile-menu [data-id="publish"]')).toBeNull();
    el.remove();
  });

  it('closes an open format menu when another drawer opens', async () => {
    const { component, fixture, find, el } = await page();
    const draw = () => {
      fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
      fixture.detectChanges();
    };
    find('.deck-status-btn').click();
    draw();
    find('.format-btn').click();
    draw();
    expect(el.querySelector('.format-menu')).not.toBeNull();
    component.openSidePanel('commander');
    draw();
    component.openSidePanel('rules');
    draw();
    expect(el.querySelector('.format-btn')).not.toBeNull();
    expect(el.querySelector('.format-menu')).toBeNull();
    el.remove();
  });
});

// MtgEngine#1159: the Insights drawer's Wide / Narrow.
describe('DeckDetailComponent — wide drawer', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
    document.documentElement.classList.remove('reduce-motion');
  });

  const collapsed = signal(false);

  async function open(cards: CollectionCardDto[] = [makeDeckCard()]) {
    collapsed.set(false);
    // Without motion the width changes at once; PanelWidth's own spec covers the slide.
    document.documentElement.classList.add('reduce-motion');
    const deck = makeDeck(cards);
    const fixture = await configure([
      provideMockStore({
        initialState: { ...INITIAL_STATE, deck: { ...INITIAL_STATE.deck, activeDeck: deck } },
      }),
      breakpoints(signal(false), signal(false), collapsed),
    ]);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    const draw = () => {
      fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
      fixture.detectChanges();
    };
    component.openSidePanel('stats');
    draw();
    const q = (selector: string) =>
      fixture.nativeElement.querySelector(selector) as HTMLElement | null;
    const button = () => q('.side-panel app-panel-width-button button') as HTMLButtonElement | null;
    const press = () => {
      button()!.click();
      draw();
    };
    const escape = () => {
      button()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      draw();
    };
    const wide = () => q('.side-panel')!.classList.contains('is-wide');
    return { component, fixture, draw, button, press, escape, wide };
  }

  it('widens and narrows, and the button says which it will do', async () => {
    const { button, press, wide } = await open();
    // The name says the action, so the button carries no second state.
    const state = () => [
      button()!.textContent!.trim().replace(/\s+/g, ' '),
      button()!.getAttribute('aria-expanded'),
      wide(),
    ];
    expect(state()).toEqual(['Wide panel', null, false]);
    press();
    expect(state()).toEqual(['Narrow panel', null, true]);
    press();
    expect(state()).toEqual(['Wide panel', null, false]);
  });

  it('moves focus to Close when the window takes the focused button away', async () => {
    const { button, fixture, draw, press } = await open();
    press();
    button()!.focus();
    collapsed.set(true);
    TestBed.flushEffects();
    draw();
    expect(document.activeElement).toBe(fixture.nativeElement.querySelector('.side-panel-close'));
  });

  it('leaves focus alone when the window narrows with focus elsewhere in the drawer', async () => {
    const { fixture, draw, press } = await open();
    press();
    const tab = fixture.nativeElement.querySelector('.insights-tab') as HTMLElement;
    tab.focus();
    collapsed.set(true);
    TestBed.flushEffects();
    draw();
    expect(document.activeElement).toBe(tab);
  });

  it('goes back to narrow when the main board empties, with focus on Close', async () => {
    const { button, fixture, draw, press, wide } = await open();
    press();
    button()!.focus();
    TestBed.inject(MockStore).setState({
      ...INITIAL_STATE,
      deck: { ...INITIAL_STATE.deck, activeDeck: makeDeck([]) },
    });
    draw();
    await fixture.whenStable();
    expect(wide()).toBeFalse();
    expect(document.activeElement).toBe(fixture.nativeElement.querySelector('.side-panel-close'));
  });

  it('forgets the wide drawer when the page is left', async () => {
    const { component, fixture, press } = await open();
    press();
    fixture.destroy();
    expect([component.panelWidth.expanded, component.panelWidth.wide]).toEqual([false, false]);
  });

  it('narrows on the first Escape, keeping focus on the button, and closes on the second', async () => {
    const { component, button, press, escape, wide } = await open();
    press();
    escape();
    expect([wide(), component.showSidePanel]).toEqual([false, true]);
    expect(document.activeElement).toBe(button());
    escape();
    expect(component.showSidePanel).toBeFalse();
  });

  it('starts narrow on the next opening and on another tab', async () => {
    const { component, press, draw, wide, button } = await open();
    press();
    component.closeDrawer('stats');
    component.openSidePanel('stats');
    draw();
    expect(wide()).toBeFalse();
    press();
    component.openSidePanel('rules');
    draw();
    expect([wide(), button()]).toEqual([false, null]);
  });

  it('stays wide on the Mana tab', async () => {
    const { component, press, draw, wide, button } = await open();
    press();
    component.showInsights('mana');
    draw();
    expect([wide(), button()!.textContent!.trim()]).toEqual([true, 'Narrow panel']);
  });

  it('goes narrow, without the button, when the window has no room, and stays so', async () => {
    const { press, draw, wide, button } = await open();
    press();
    collapsed.set(true);
    TestBed.flushEffects();
    draw();
    expect([wide(), button()]).toEqual([false, null]);
    collapsed.set(false);
    TestBed.flushEffects();
    draw();
    expect([wide(), button()!.textContent!.trim()]).toEqual([false, 'Wide panel']);
  });

  it('offers no Wide for a deck with no cards', async () => {
    const { button } = await open([]);
    expect(button()).toBeNull();
  });
});
