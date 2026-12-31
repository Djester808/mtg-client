import { ChangeDetectorRef, NO_ERRORS_SCHEMA, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { of, throwError } from 'rxjs';
import { DeckDetailComponent } from './deck-detail.component';
import { DeckActions } from '../../store/deck/deck.actions';
import { CollectionUndoService } from '../../services/collection-undo.service';
import { PrintingsService } from '../../services/printings.service';
import { CardApiService } from '../../services/card-api.service';
import { DeckApiService } from '../../services/deck-api.service';
import { PreferencesApiService } from '../../services/preferences-api.service';
import { CollectionApiService } from '../../services/collection-api.service';
import { BreakpointsService } from '../../shared/breakpoints.service';
import { CollectionCardDto } from '../../models/card.models';
import { makeCard } from '../../testing/test-factories';

/** The deck page's card window, pressed through its real buttons (MtgEngine#1156). */
describe('DeckDetailComponent — the card window', () => {
  let fixture: ComponentFixture<DeckDetailComponent>;
  let store: MockStore;
  let deckApi: jasmine.SpyObj<DeckApiService>;

  const card = makeCard({ oracleId: 'oracle-1', name: 'Signet' });
  const held: CollectionCardDto = {
    id: 'card-1',
    oracleId: 'oracle-1',
    scryfallId: 'scry-1',
    quantity: 2,
    quantityFoil: 0,
    notes: null,
    addedAt: '',
    board: 'main',
    cardDetails: card,
  } as CollectionCardDto;
  const state = {
    deck: {
      decks: [],
      activeDeck: {
        id: 'deck-1',
        name: 'Deck',
        coverUri: null,
        format: null,
        commanderOracleId: null,
        createdAt: '',
        updatedAt: '',
        tags: [],
        notes: null,
        isPublished: false,
        cards: [held],
      },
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
  };

  const press = (selector: string) => {
    const dispatch = store.dispatch as jasmine.Spy;
    dispatch.calls.reset();
    document.querySelector<HTMLButtonElement>('.card-modal app-card-actions ' + selector)!.click();
    return dispatch.calls.allArgs().map(([action]) => action);
  };
  const step = (delta: 1 | -1) =>
    DeckActions.buildStep({ deckId: 'deck-1', row: held, delta, finish: 'nonfoil' });

  beforeEach(async () => {
    const printings = jasmine.createSpyObj('PrintingsService', ['cached', 'has', 'get', 'failure']);
    printings.cached.and.returnValue(null);
    printings.get.and.returnValue(of([]));
    const cardApi = jasmine.createSpyObj<CardApiService>('CardApiService', [
      'searchCards',
      'getSets',
      'getCardRulings',
    ]);
    cardApi.searchCards.and.returnValue(of([]));
    cardApi.getSets.and.returnValue(of([]));
    cardApi.getCardRulings.and.returnValue(of([]));
    deckApi = jasmine.createSpyObj<DeckApiService>('DeckApiService', ['analyzeSynergy']);
    const preferences = jasmine.createSpyObj<PreferencesApiService>('PreferencesApiService', [
      'load',
      'save',
    ]);
    preferences.load.and.returnValue(of({ deckLayout: 'visual' }));
    const collections = jasmine.createSpyObj<CollectionApiService>('CollectionApiService', [
      'getOwnedOracleIds',
    ]);
    collections.getOwnedOracleIds.and.returnValue(of([]));

    await TestBed.configureTestingModule({
      imports: [DeckDetailComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        {
          provide: CollectionUndoService,
          useValue: { offer: signal(null), notice: signal(''), error: signal('') },
        },
        {
          provide: BreakpointsService,
          useValue: {
            isPhone: signal(false),
            isNavCollapsed: signal(false),
            isShortViewport: () => false,
            isTouch: () => false,
            isShortLandscape: signal(false),
          },
        },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideNoopAnimations(),
        provideMockStore({ initialState: state }),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'deck-1' } } } },
        { provide: PrintingsService, useValue: printings },
        { provide: CardApiService, useValue: cardApi },
        { provide: DeckApiService, useValue: deckApi },
        { provide: PreferencesApiService, useValue: preferences },
        { provide: CollectionApiService, useValue: collections },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(DeckDetailComponent);
    store = TestBed.inject(MockStore);
    spyOn(store, 'dispatch');
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.nativeElement.remove();
    TestBed.resetTestingModule();
  });

  function open(): void {
    fixture.componentInstance.openCard(held);
    fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
    fixture.detectChanges();
  }

  it('steps the row on view from its minus, plus and main button', () => {
    open();

    expect(press('.fc-dec')).toEqual([step(-1)]);
    expect(press('.fc-inc')).toEqual([step(1)]);
    expect(press('.fc-add')).toEqual([step(1)]);
  });

  it('hands a failed fit check on with its reason and no score', () => {
    deckApi.analyzeSynergy.and.returnValue(throwError(() => new Error('down')));
    const panel = jasmine.createSpyObj('panel', ['setSynergyScore']);
    fixture.componentInstance.searchPanel = panel;

    fixture.componentInstance.onFitRequested({
      card,
      commanderCard: makeCard({ oracleId: 'oracle-c', name: 'Chief' }),
    });

    expect(panel.setSynergyScore).toHaveBeenCalledOnceWith('oracle-1', {
      score: null,
      reason: jasmine.stringMatching(/synergy score/),
    });
  });
});
