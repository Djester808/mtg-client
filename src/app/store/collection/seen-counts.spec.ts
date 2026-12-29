import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  TestRequest,
} from '@angular/common/http/testing';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Store, provideStore } from '@ngrx/store';
import { merge, Subscription } from 'rxjs';
import { CollectionCopiesService } from '../../collection/collection-detail/collection-copies.service';
import { CollectionCardDto, CollectionDetailDto } from '../../models/card.models';
import { CollectionUndoService } from '../../services/collection-undo.service';
import { ToastService } from '../../services/toast.service';
import { saveAuth, clearAuth } from '../../services/auth-storage';
import { AuthActions } from '../auth/auth.actions';
import { CollectionActions as actions } from './collection.actions';
import { CollectionEffects } from './collection.effects';
import { CollectionState, collectionReducer } from './collection.reducer';

describe('Two readers editing copies', () => {
  const url = '/api/collections/c';
  const card = url + '/cards/r';
  const seen = (quantity: number, quantityFoil = 0, quantityEtched = 0) => ({
    board: 'main',
    quantity,
    quantityFoil,
    quantityEtched,
  });
  const row = (n: number, f = 0, e = 0): CollectionCardDto => ({
    id: 'r',
    oracleId: 'o',
    scryfallId: 'p',
    addedAt: '',
    notes: null,
    cardDetails: null,
    ...seen(n, f, e),
  });
  const page = (...cards: CollectionCardDto[]) => ({ id: 'c', cards }) as CollectionDetailDto;
  let store: Store<{ collection: CollectionState }>;
  let http: HttpTestingController;
  let sub: Subscription;
  let state: CollectionState;
  let messages: string[];
  const shown = () => state.activeCollection!.cards[0];
  const load = (...cards: CollectionCardDto[]) =>
    store.dispatch(actions.loadCollectionSuccess({ collection: page(...cards) }));
  const press = (delta = 1, entry = shown()) =>
    TestBed.inject(CollectionCopiesService).adjustCopies('c', entry, 'normal', delta);
  const put = (before: number, after: number, f = 0, e = 0) => {
    const req = http.expectOne({ method: 'PUT', url: card });
    expect(req.request.body).toEqual({
      quantity: after,
      quantityFoil: f,
      seen: seen(before, f, e),
    });
    return req;
  };
  const conflict = (req: TestRequest) =>
    req.flush(
      { detail: 'This card changed. Reload and try again.' },
      { status: 409, statusText: 'Conflict' },
    );
  const read = (...rows: CollectionCardDto[]) => {
    const req = http.expectOne({ method: 'POST', url: url + '/rows' });
    expect(req.request.body).toEqual(['o']);
    req.flush(rows);
  };
  const remove = () => {
    const req = http.expectOne((r) => r.method === 'DELETE' && r.url === card);
    expect(req.request.body).toBeNull();
    expect(req.request.params.toString()).toBe(
      'seen.board=main&seen.quantity=1&seen.quantityFoil=0&seen.quantityEtched=0',
    );
    return req;
  };
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideStore({ collection: collectionReducer }),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        CollectionEffects,
      ],
    });
    store = TestBed.inject(Store);
    http = TestBed.inject(HttpTestingController);
    const effects = TestBed.inject(CollectionEffects);
    sub = merge(
      effects.updateCard$,
      effects.removeCard$,
      effects.addCard$,
      effects.refreshCollection$,
      effects.resyncAfterCardFailure$,
      effects.loadCollection$,
    ).subscribe((a) => store.dispatch(a));
    sub.add(effects.notifyFailure$.subscribe());
    sub.add(store.select('collection').subscribe((s) => (state = s)));
    sub.add(
      TestBed.inject(ToastService).toasts$.subscribe((ts) => (messages = ts.map((t) => t.message))),
    );
    load(row(1));
  });
  afterEach(() => {
    sub.unsubscribe();
    clearAuth();
    http.verify();
  });

  it('keeps the later presses visible but writes from each confirmed reply', () => {
    press();
    press();
    const first = put(1, 2);
    http.expectNone(card);
    expect(shown().quantity).toBe(3);
    first.flush(row(2));
    press();
    expect(shown().quantity).toBe(4);
    put(2, 3).flush(row(3));
    expect(shown().quantity).toBe(4);
    put(3, 4).flush(row(4));
    expect(shown().quantity).toBe(4);
    expect(messages).toEqual([]);
  });
  it('uses the returned counts even when they differ from the optimistic edit', () => {
    press();
    press();
    put(1, 2).flush(row(5, 2, 3));
    put(5, 6, 2, 3).flush(row(6, 2, 3));
    expect(shown()).toEqual(row(6, 2, 3));
  });
  it('drops a failed press and applies only the later press', fakeAsync(() => {
    press();
    press();
    put(1, 2).flush(null, { status: 503, statusText: 'Unavailable' });
    put(1, 2).flush(row(2));
    tick();
    http.expectOne(url + '/query').flush(page(row(2)));
    press();
    put(2, 3).flush(row(3));
    expect(shown().quantity).toBe(3);
    tick(5000);
  }));
  it('waits for a write before refreshing and cancels a refresh on another press', fakeAsync(() => {
    press();
    store.dispatch(actions.refreshCollection({ id: 'c' }));
    press();
    http.expectNone(url + '/query');
    put(1, 2).flush(row(2));
    put(2, 3).flush(row(3));
    tick();
    const read = http.expectOne(url + '/query');
    press();
    expect(read.cancelled).toBeTrue();
    put(3, 4).flush(row(4));
    tick();
    http.expectOne(url + '/query').flush(page(row(4)));
    expect(shown().quantity).toBe(4);
  }));
  it('keeps queued changes across a page replacement', () => {
    press();
    press();
    load(row(1));
    put(1, 2).flush(row(2));
    put(2, 3).flush(row(3));
    expect(shown().quantity).toBe(3);
  });
  it('uses the right row and finish for a retry and the press behind it', () => {
    press();
    press();
    conflict(put(1, 2));
    read({ ...row(9), id: 'other' }, row(4, 2, 3));
    put(4, 5, 2, 3).flush(row(5, 2, 3));
    put(5, 6, 2, 3).flush(row(6, 2, 3));
    expect(shown()).toEqual(row(6, 2, 3));
    expect(messages).toEqual(['Count changed on another device.']);
  });
  it('queues a last-copy removal behind the previous minus', () => {
    load(row(2));
    press(-1);
    press(-1);
    http.expectNone((r) => r.method === 'DELETE');
    put(2, 1).flush(row(1));
    remove().flush({ removedIds: ['r'], rows: [] });
    expect(shown()).toBeUndefined();
  });
  it('turns a refused last-copy delete into one minus and restores the row', () => {
    press(-1);
    conflict(remove());
    read(row(4));
    put(4, 3).flush(row(3));
    expect(shown()).toEqual(row(3));
    expect(messages).toEqual(['Count changed on another device.']);
  });
  it('changes a minus to a checked delete when only one copy remains', () => {
    load(row(2));
    press(-1);
    conflict(put(2, 1));
    read(row(1));
    remove().flush({ removedIds: ['r'], rows: [] });
    expect(shown()).toBeUndefined();
    expect(state.pendingCardUpdates).toEqual({});
  });
  it('never subtracts a missing finish or removes another finish', () => {
    press(-1);
    conflict(remove());
    read(row(0, 1));
    expect(shown()).toEqual(row(0, 1));
    expect(messages).toEqual(['Count changed on another device. No copies left in this finish.']);
  });
  it('reloads after a second refusal without a third write', () => {
    press();
    conflict(put(1, 2));
    read(row(4));
    conflict(put(4, 5));
    http.expectOne(url + '/query').flush(page(row(7)));
    expect(shown()).toEqual(row(7));
    expect(messages).toEqual(['Count changed again on another device. Change not saved.']);
  });
  it('reports a missing row without writing to its replacement', () => {
    press();
    conflict(put(1, 2));
    read({ ...row(2), id: 'other' });
    http.expectOne(url + '/query').flush(page());
    expect(shown()).toBeUndefined();
    expect(messages).toEqual(['Card removed on another device.']);
  });
  it('sends none of the queued presses once the session ends', () => {
    press();
    press();
    press();
    const first = put(1, 2);
    store.dispatch(AuthActions.logout());
    expect(first.cancelled).toBeTrue();
    expect(http.match(card).length).toBe(0);
  });
  const undoHeaders = (token: string) => ({
    'X-Compleat-Undo': token,
    'X-Compleat-Undo-Expires': '2099-01-01T00:00:00Z',
    'X-Compleat-Undo-Collections': 'c',
  });
  const owned = () => http.match('/api/collections/owned').forEach((r) => r.flush([]));
  const restored = (token: string) =>
    http
      .expectOne('/api/collections/undo/' + token)
      .flush(null, { status: 204, statusText: 'No Content' });
  it('says so when a plus is queued behind a minus that became a removal', fakeAsync(() => {
    load(row(2));
    press(-1);
    press(1);
    conflict(put(2, 1));
    read(row(1));
    remove().flush({ removedIds: ['r'], rows: [] });
    tick();
    http.expectOne(url + '/query').flush(page());
    expect(messages).toEqual([
      'Count changed on another device.',
      'Card removed on another device. Change not saved.',
    ]);
    expect(shown()).toBeUndefined();
    tick(10000);
  }));
  it('reads the row again for a press queued behind an Undo', () => {
    saveAuth('token', 'Owner');
    const undo = TestBed.inject(CollectionUndoService);
    press();
    put(1, 2).flush(row(2), { headers: undoHeaders('one') });
    press();
    const second = put(2, 3);
    undo.undo(undo.offer()!);
    press();
    second.flush(row(3), { headers: undoHeaders('two') });
    restored('two');
    owned();
    read(row(2));
    put(2, 3).flush(row(3));
    owned();
    expect(shown().quantity).toBe(3);
  });
  it('undoes its own row even when another row was saved meanwhile', () => {
    saveAuth('token', 'Owner');
    const undo = TestBed.inject(CollectionUndoService);
    const other = { ...row(1), id: 'other', scryfallId: 'q' };
    load(row(1), other);
    press();
    put(1, 2).flush(row(2), { headers: undoHeaders('one') });
    const offer = undo.offer()!;
    press(1, other);
    undo.undo(offer);
    http
      .expectOne(url + '/cards/other')
      .flush({ ...other, quantity: 2 }, { headers: undoHeaders('two') });
    restored('one');
    owned();
  });
  it('says the card is gone when the server no longer has it', fakeAsync(() => {
    press();
    put(1, 2).flush(null, { status: 404, statusText: 'Not Found' });
    tick();
    http.expectOne(url + '/query').flush(page());
    expect(messages).toEqual(['Card removed on another device.']);
    tick(5000);
  }));
  it('sends a press behind an add from the row that add answered with', () => {
    store.dispatch(
      actions.addCard({
        collectionId: 'c',
        request: { oracleId: 'o', scryfallId: 'p', quantity: 1 },
      }),
    );
    press();
    http.expectOne({ method: 'POST', url: url + '/cards' }).flush(row(3));
    put(3, 4).flush(row(4));
    expect(shown().quantity).toBe(4);
  });
  it('orders Undo after a send and uses the latest token for that row', () => {
    saveAuth('token', 'Owner');
    const undo = TestBed.inject(CollectionUndoService);
    const headers = (token: string) => ({
      'X-Compleat-Undo': token,
      'X-Compleat-Undo-Expires': '2099-01-01T00:00:00Z',
      'X-Compleat-Undo-Collections': 'c',
    });
    press();
    put(1, 2).flush(row(2), { headers: headers('one') });
    http.expectOne('/api/collections/owned').flush([row(2)]);
    press();
    const second = put(2, 3);
    undo.undo(undo.offer()!);
    http.expectNone((r) => r.url.includes('/undo/'));
    second.flush(row(3), { headers: headers('two') });
    http.expectOne('/api/collections/owned').flush([row(3)]);
    http
      .expectOne('/api/collections/undo/two')
      .flush(null, { status: 204, statusText: 'No Content' });
    http.expectOne('/api/collections/owned').flush([]);
    expect(undo.busy()).toBeFalse();
  });
});
