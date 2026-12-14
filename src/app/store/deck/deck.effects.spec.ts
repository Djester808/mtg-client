import { TestBed } from '@angular/core/testing';
import { provideMockActions } from '@ngrx/effects/testing';
import { provideMockStore } from '@ngrx/store/testing';
import { Subject, of } from 'rxjs';
import { DeckEffects } from './deck.effects';
import { DeckActions } from './deck.actions';
import { DeckApiService, DeckDetailDto } from '../../services/deck-api.service';
import { ToastService } from '../../services/toast.service';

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
