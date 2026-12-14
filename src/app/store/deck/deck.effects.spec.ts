import { TestBed } from '@angular/core/testing';
import { provideMockActions } from '@ngrx/effects/testing';
import { provideMockStore } from '@ngrx/store/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { Subject, of, throwError } from 'rxjs';
import { DeckEffects } from './deck.effects';
import { DeckActions } from './deck.actions';
import { DeckApiService, DeckDetailDto, DeckLegalityDto } from '../../services/deck-api.service';
import { CollectionCardDto } from '../../models/card.models';
import { ToastService } from '../../services/toast.service';

describe('DeckEffects refreshLegality$', () => {
  let actions$: Subject<unknown>;
  let api: jasmine.SpyObj<DeckApiService>;
  const legality: DeckLegalityDto = { isLegal: true, cardCount: 100, issues: [], cards: [] };

  beforeEach(() => {
    actions$ = new Subject();
    api = jasmine.createSpyObj<DeckApiService>('DeckApiService', ['getDeckLegality']);
    TestBed.configureTestingModule({
      providers: [
        DeckEffects,
        provideMockActions(() => actions$),
        provideMockStore(),
        { provide: DeckApiService, useValue: api },
        { provide: ToastService, useValue: {} },
      ],
    });
  });

  // Legality is the server's verdict (#129): every card edit that landed asks for it again.
  it('rechecks the deck after an add, an update and a remove land', () => {
    api.getDeckLegality.and.returnValue(of(legality));
    const received: unknown[] = [];
    const sub = TestBed.inject(DeckEffects).refreshLegality$.subscribe((a) => received.push(a));
    const card = { id: 'c' } as CollectionCardDto;

    actions$.next(DeckActions.addCardSuccess({ deckId: 'd', card }));
    actions$.next(DeckActions.updateCardSuccess({ deckId: 'd', card }));
    actions$.next(DeckActions.removeCardSuccess({ deckId: 'd', cardId: 'c' }));

    expect(api.getDeckLegality.calls.allArgs()).toEqual([['d'], ['d'], ['d']]);
    expect(received).toEqual(
      Array(3).fill(DeckActions.refreshLegalitySuccess({ deckId: 'd', legality })),
    );
    sub.unsubscribe();
  });

  it('does not recheck when an edit was only sent, and keeps quiet when a recheck fails', () => {
    api.getDeckLegality.and.returnValue(throwError(() => new Error('offline')));
    const received: unknown[] = [];
    const sub = TestBed.inject(DeckEffects).refreshLegality$.subscribe((a) => received.push(a));

    actions$.next(DeckActions.removeCard({ deckId: 'd', cardId: 'c' }));
    expect(api.getDeckLegality).not.toHaveBeenCalled();
    actions$.next(DeckActions.removeCardSuccess({ deckId: 'd', cardId: 'c' }));

    expect(api.getDeckLegality).toHaveBeenCalledOnceWith('d');
    expect(received).toEqual([]);
    sub.unsubscribe();
  });
});

describe('DeckEffects updateDeckMeta$', () => {
  let actions$: Subject<unknown>;
  let api: jasmine.SpyObj<DeckApiService>;

  beforeEach(() => {
    actions$ = new Subject();
    api = jasmine.createSpyObj<DeckApiService>('DeckApiService', ['updateDeck']);
    TestBed.configureTestingModule({
      providers: [
        DeckEffects,
        provideMockActions(() => actions$),
        provideMockStore(),
        { provide: DeckApiService, useValue: api },
        { provide: ToastService, useValue: {} },
      ],
    });
  });

  // The server applies the body as a merge patch, so anything the effect added (the
  // action's own type, a field the caller left out turned into null) would be a write.
  it('sends only the fields the caller set', () => {
    const deck = { id: 'deck-1' } as DeckDetailDto;
    api.updateDeck.and.returnValue(of(deck));
    const received: unknown[] = [];
    const sub = TestBed.inject(DeckEffects).updateDeckMeta$.subscribe((a) => received.push(a));

    actions$.next(DeckActions.updateDeckMeta({ id: 'deck-1', name: 'Renamed' }));

    expect(api.updateDeck).toHaveBeenCalledOnceWith('deck-1', { name: 'Renamed' });
    expect(received).toEqual([DeckActions.updateDeckMetaSuccess({ deck })]);
    sub.unsubscribe();
  });
});

describe('DeckEffects deleteDeck$', () => {
  let actions$: Subject<unknown>;
  let api: jasmine.SpyObj<DeckApiService>;

  beforeEach(() => {
    actions$ = new Subject();
    api = jasmine.createSpyObj<DeckApiService>('DeckApiService', ['deleteDeck']);
    TestBed.configureTestingModule({
      providers: [
        DeckEffects,
        provideMockActions(() => actions$),
        provideMockStore(),
        { provide: DeckApiService, useValue: api },
        { provide: ToastService, useValue: {} },
      ],
    });
  });

  // The label is what the undo banner announces; the id on the failure is what lets the
  // reducer take the tile out of its pending state (MtgEngine#27).
  it('asks for an undo offer named after the deck, and reports which deck failed', () => {
    api.deleteDeck.and.returnValues(
      of(void 0),
      throwError(() => new HttpErrorResponse({ status: 500 })),
    );
    const received: unknown[] = [];
    const sub = TestBed.inject(DeckEffects).deleteDeck$.subscribe((a) => received.push(a));

    actions$.next(DeckActions.deleteDeck({ id: 'deck-1', name: 'Elves' }));
    actions$.next(DeckActions.deleteDeck({ id: 'deck-2', name: 'Goblins' }));

    expect(api.deleteDeck.calls.allArgs()).toEqual([
      ['deck-1', 'Deleted “Elves”.'],
      ['deck-2', 'Deleted “Goblins”.'],
    ]);
    expect(received[0]).toEqual(DeckActions.deleteDeckSuccess({ id: 'deck-1' }));
    expect(received[1]).toEqual(jasmine.objectContaining({ id: 'deck-2' }));
    expect((received[1] as { type: string }).type).toBe(DeckActions.deleteDeckFailure.type);
    sub.unsubscribe();
  });
});
