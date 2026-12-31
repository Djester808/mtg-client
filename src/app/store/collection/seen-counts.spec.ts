import { makeCard } from '../../testing/test-factories';
import { CollectionMetadataApiService } from '../../services/collection-metadata-api.service';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  TestRequest,
} from '@angular/common/http/testing';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Store, provideStore } from '@ngrx/store';
import { merge, of, Subscription } from 'rxjs';
import { CountWrites } from '../../services/count-writes.service';
import { CollectionCopiesService } from '../../collection/collection-detail/collection-copies.service';
import { CollectionCardDto, CollectionDetailDto } from '../../models/card.models';
import { OfflineNoticeService } from '../../shared/offline-notice.service';
import { MoveCardResultDto } from '../../models/collection.models';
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
    board: 'main' as const,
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
      effects.moveCard$,
      effects.moveCards$,
      effects.refreshCollection$,
      effects.resyncAfterCardFailure$,
      effects.loadCollection$,
      effects.refreshPageAfterMutation$,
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
      'Card is no longer here. Change not saved.',
    ]);
    expect(shown()).toBeUndefined();
    tick(10000);
  }));
  it('moves a chosen split only after all three presses, using every confirmed finish', () => {
    press();
    press();
    press();
    store.dispatch(
      actions.moveCard({
        collectionId: 'c',
        cardId: 'r',
        cardName: 'Island',
        targetName: 'Trades',
        request: {
          targetCollectionId: 't',
          seen: seen(4),
          quantity: 1,
          quantityFoil: 0,
          quantityEtched: 0,
        },
      }),
    );
    http.expectNone(card + '/move');
    put(1, 2).flush(row(2, 1, 2));
    put(2, 3, 1, 2).flush(row(3, 1, 2));
    put(3, 4, 1, 2).flush(row(4, 1, 2));
    const move = http.expectOne({ method: 'POST', url: card + '/move' });
    expect(move.request.body).toEqual({
      targetCollectionId: 't',
      seen: seen(4, 1, 2),
      quantity: 1,
      quantityFoil: 0,
      quantityEtched: 0,
    });
    press();
    move.flush({ target: { ...row(1), id: 'target' }, sourceRemainder: row(3, 1, 2) });
    put(3, 4, 1, 2).flush(row(4, 1, 2));
    expect(shown()).toEqual(row(4, 1, 2));
  });

  for (const action of ['move', 'remove']) {
    it(
      'waits for a press before a checked bulk ' + action + ' without widening the selection',
      () => {
        press();
        const cardIds = ['r'];
        const snapshot = [seen(2)];
        const targetCollectionId = 't';
        if (action === 'move')
          store.dispatch(
            actions.moveCards({
              collectionId: 'c',
              cardIds,
              targetCollectionId,
              targetName: 'Trades',
              seen: snapshot,
            }),
          );
        else
          TestBed.inject(CollectionMetadataApiService)
            .bulk('c', cardIds, 'remove', null, null, null, snapshot)
            .subscribe((result) =>
              store.dispatch(
                actions.bulkEditSuccess({ collectionId: 'c', result: result.changes! }),
              ),
            );
        const endpoint = url + '/cards/' + (action === 'move' ? 'move' : 'bulk');
        http.expectNone(endpoint);
        put(1, 2).flush(row(2));
        const bulk = http.expectOne({ method: 'POST', url: endpoint });
        expect(bulk.request.body).toEqual(
          action === 'move'
            ? { cardIds, targetCollectionId, seen: snapshot }
            : { cardIds, action, tag: null, condition: null, locationId: null, seen: snapshot },
        );
        bulk.flush(
          action === 'move'
            ? { cardsMoved: 1, cardsFolded: 0, copiesTransferred: 2, removedCardIds: cardIds }
            : { affected: 1, changes: { rows: [], removedIds: cardIds } },
        );
        expect(shown()).toBeUndefined();
      },
    );
  }

  it('uses the restored count after Undo has drained but before the page returns', () => {
    saveAuth('token', 'Owner');
    const undo = TestBed.inject(CollectionUndoService);
    press();
    put(1, 2).flush(row(2), { headers: undoHeaders('one') });
    undo.undo(undo.offer()!);
    restored('one');
    owned();
    press();
    http.expectNone(card);
    read(row(1));
    put(1, 2).flush(row(2));
    owned();
    expect(shown().quantity).toBe(2);
    expect(messages).toEqual([]);
  });

  for (const count of [1, 2, 5]) {
    it(
      'compares a lost reply with the stored count of ' + count,
      fakeAsync(() => {
        press();
        press();
        put(1, 2).error(new ProgressEvent('error'));
        http.expectNone(card);
        read(row(count));
        put(count, count + 1).flush(row(count + 1));
        tick();
        http.expectOne(url + '/query').flush(page(row(count + 1)));
        expect(shown().quantity).toBe(count + 1);
        expect(messages).toEqual([
          'Cannot reach the server',
          ...(count === 5 ? ['Count changed on another device.'] : []),
        ]);
        tick(10000);
      }),
    );
  }

  it('ends a stuck write at 20 seconds, lets a different row through and rebases only the waiting press', fakeAsync(() => {
    const other = { ...row(3), id: 's', oracleId: 'os' };
    load({ ...row(1), cardDetails: makeCard({ name: 'Island' }) }, other);
    press();
    const first = put(1, 2);
    tick(19000);
    press(1, other);
    press();
    tick(999);
    expect(first.cancelled).toBeFalse();
    http.expectNone(url + '/cards/s');
    tick(1);
    expect(first.cancelled).toBeTrue();
    expect(messages).toEqual(['Island may have changed. The server did not reply.']);
    const second = http.expectOne(url + '/cards/s');
    expect(second.request.body).toEqual({ quantity: 4, quantityFoil: 0, seen: seen(3) });
    second.flush({ ...other, quantity: 4 });
    read(row(2));
    put(2, 3).flush(row(3));
    tick();
    http.expectOne(url + '/query').flush(page(row(3), { ...other, quantity: 4 }));
    expect(state.activeCollection!.cards.map((c) => c.quantity)).toEqual([3, 4]);
    expect(state.pendingCardUpdates).toEqual({});
    tick(5000);
  }));

  it('does not blame another reader when a lost add landed before a waiting plus', fakeAsync(() => {
    load({ ...row(1), cardDetails: makeCard({ name: 'Island' }) });
    const request = { oracleId: 'o', scryfallId: 'p', quantity: 1 };
    store.dispatch(actions.addCard({ collectionId: 'c', request }));
    press();
    const add = http.expectOne(url + '/cards');
    expect(add.request.body).toEqual(request);
    tick(20000);
    expect(add.cancelled).toBeTrue();
    http.expectNone(url + '/query');
    expect(messages).toEqual(['Island may have changed. The server did not reply.']);
    read(row(2));
    put(2, 3).flush(row(3));
    tick();
    http.expectOne(url + '/query').flush(page(row(3)));
    expect(shown().quantity).toBe(3);
    expect(messages.length).toBe(1);
    tick(5000);
  }));

  it('checks the remainder after losing a move reply before changing that row', fakeAsync(() => {
    load(row(3));
    const request = {
      targetCollectionId: 't',
      seen: seen(3),
      quantity: 1,
      quantityFoil: 0,
      quantityEtched: 0,
    };
    store.dispatch(
      actions.moveCard({
        collectionId: 'c',
        cardId: 'r',
        cardName: 'Island',
        targetName: 'Trades',
        request,
      }),
    );
    press();
    const move = http.expectOne(card + '/move');
    expect(move.request.body).toEqual(request);
    move.error(new ProgressEvent('error'));
    read(row(2));
    put(2, 3).flush(row(3));
    tick();
    http.expectOne(url + '/query').flush(page(row(3)));
    expect(shown().quantity).toBe(3);
    expect(messages).toEqual(['Cannot reach the server']);
    tick(5000);
  }));

  it('does not attribute a change of board alone to someone changing the count', () => {
    press();
    conflict(put(1, 2));
    const side = { ...row(1), board: 'side' };
    read(side);
    const retry = http.expectOne(card);
    expect(retry.request.body).toEqual({
      quantity: 2,
      quantityFoil: 0,
      seen: { ...seen(1), board: 'side' },
    });
    retry.flush({ ...side, quantity: 2 });
    expect(shown().quantity).toBe(2);
    expect(messages).toEqual([]);
  });

  it('names the card when Undo times out and releases the next press', fakeAsync(() => {
    saveAuth('token', 'Owner');
    const undo = TestBed.inject(CollectionUndoService);
    const island = { ...row(2), cardDetails: makeCard({ name: 'Island' }) };
    press();
    put(1, 2).flush(island, { headers: undoHeaders('one') });
    owned();
    undo.undo(undo.offer()!);
    const restore = http.expectOne('/api/collections/undo/one');
    press();
    tick(20000);
    expect(restore.cancelled).toBeTrue();
    expect(undo.busy()).toBeFalse();
    expect(undo.error()).toBe('Island may have changed. The server did not reply.');
    read(row(1));
    put(1, 2).flush(island);
    owned();
    expect(shown().quantity).toBe(2);
    expect(messages).toEqual([]);
  }));

  const refreshFails = () => {
    tick();
    http.expectOne(url + '/query').flush(null, { status: 503, statusText: 'Unavailable' });
  };
  const losePress = () => {
    press();
    put(1, 2).error(new ProgressEvent('error'));
    refreshFails();
  };

  it('says nothing was saved when the read before a write times out, and keeps what was lost', fakeAsync(() => {
    load({ ...row(1), cardDetails: makeCard({ name: 'Island' }) });
    losePress();
    press();
    const check = http.expectOne(url + '/rows');
    tick(20000);
    expect(check.cancelled).toBeTrue();
    expect(messages).toEqual(['The change to Island was not saved. The server did not reply.']);
    refreshFails();
    press();
    read(row(5));
    put(5, 6).flush(row(6));
    expect(messages).toContain('Count changed on another device.');
    tick(20000);
  }));

  it('gives each request of a slow but answering server its own twenty seconds', fakeAsync(() => {
    press();
    const first = put(1, 2);
    tick(15000);
    conflict(first);
    const check = http.expectOne(url + '/rows');
    tick(15000);
    expect(check.cancelled).toBeFalse();
    check.flush([row(4)]);
    const again = put(4, 5);
    tick(15000);
    expect(again.cancelled).toBeFalse();
    again.flush(row(5));
    expect(shown().quantity).toBe(5);
    tick(20000);
  }));

  it('does not blame another device when a lost write lands after the page was read again', fakeAsync(() => {
    press();
    put(1, 2).error(new ProgressEvent('error'));
    tick();
    http.expectOne(url + '/query').flush(page(row(1)));
    press();
    read(row(2));
    put(2, 3).flush(row(3));
    expect(messages).toEqual(['Cannot reach the server']);
    tick(20000);
  }));

  it('forgets a lost write once a later add is answered', fakeAsync(() => {
    losePress();
    store.dispatch(
      actions.addCard({
        collectionId: 'c',
        request: { oracleId: 'o', scryfallId: 'p', quantity: 1 },
      }),
    );
    http.expectOne(url + '/cards').flush(row(5));
    const before = shown().quantity;
    press();
    put(before, before + 1).flush(row(before + 1));
    tick(20000);
  }));

  it('forgets a lost write once the binder is opened again with other counts', fakeAsync(() => {
    losePress();
    store.dispatch(actions.loadCollection({ id: 'c' }));
    http.expectOne(url + '/query').flush(page(row(7)));
    press();
    put(7, 8).flush(row(8));
    tick(20000);
  }));

  for (const which of ['loadCollection', 'refreshCollection'] as const)
    it(`keeps the memory of a lost write when the ${which} read is a saved copy (#1110)`, fakeAsync(() => {
      losePress();
      // The server is away, so the read below is answered from the saved copy.
      spyOn(TestBed.inject(OfflineNoticeService), 'cutOff').and.returnValue(true);
      store.dispatch(actions[which]({ id: 'c' }));
      tick();
      http.expectOne(url + '/query').flush(page(row(5)));

      press();

      // Still unsure of the row: it reads before it writes.
      http.expectNone(card);
      read(row(5));
      put(5, 6).flush(row(6));
      tick(20000);
    }));

  it('says a press behind a whole move was not saved, without naming another device', () => {
    store.dispatch(
      actions.moveCard({
        collectionId: 'c',
        cardId: 'r',
        cardName: 'Island',
        targetName: 'Trades',
        request: { targetCollectionId: 't', seen: seen(1) },
      }),
    );
    press();
    http
      .expectOne(card + '/move')
      .flush({ target: { ...row(1), id: 'target' }, sourceRemainder: null });
    expect(messages).toEqual(['Card is no longer here. Change not saved.']);
    http.expectOne(url + '/query').flush(page());
  });

  it('sends no move for a card whose last copy the press ahead of it removed', () => {
    load(row(1));
    press(-1);
    store.dispatch(
      actions.moveCard({
        collectionId: 'c',
        cardId: 'r',
        cardName: 'Island',
        targetName: 'Trades',
        request: { targetCollectionId: 't', seen: seen(1) },
      }),
    );
    http.expectNone(card + '/move');
    remove().flush({ removedIds: ['r'], rows: [] });
    http.expectNone(card + '/move');
    expect(messages).toEqual(['Island is no longer here. Nothing moved.']);
    http.expectOne(url + '/query').flush(page());
  });

  const lostWrites = {
    'its own removal': () => {
      press(-1);
      press(1, row(1));
      remove().error(new ProgressEvent('error'));
    },
    'its own whole move': () => {
      store.dispatch(
        actions.moveCard({
          collectionId: 'c',
          cardId: 'r',
          cardName: 'Island',
          targetName: 'Trades',
          request: { targetCollectionId: 't', seen: seen(1) },
        }),
      );
      press();
      http.expectOne(card + '/move').error(new ProgressEvent('error'));
    },
  };
  for (const [what, lose] of Object.entries(lostWrites))
    it(
      'does not name another device for a press behind ' + what + ' that lost its reply',
      fakeAsync(() => {
        lose();
        read();
        tick();
        http.expectOne(url + '/query').flush(page());
        expect(messages).toEqual([
          'Cannot reach the server',
          'Card is no longer here. Change not saved.',
        ]);
        tick(20000);
      }),
    );

  it('does not name another device for a press behind the Undo of an add', () => {
    TestBed.inject(CountWrites)
      .undo('c', () => of(undefined), 'r')
      .subscribe();
    press();
    read();
    http.expectOne(url + '/query').flush(page());
    expect(messages).toEqual(['Card is no longer here. Change not saved.']);
  });

  it('forgets a lost write once a split move of that row is answered', fakeAsync(() => {
    losePress();
    store.dispatch(
      actions.moveCard({
        collectionId: 'c',
        cardId: 'r',
        cardName: 'Island',
        targetName: 'Trades',
        request: { targetCollectionId: 't', seen: seen(1) },
      }),
    );
    http
      .expectOne(card + '/move')
      .flush({ target: { ...row(1), id: 'target' }, sourceRemainder: row(1) });
    const before = shown().quantity;
    press();
    put(before, before + 1).flush(row(before + 1));
    tick(20000);
  }));

  it('forgets a lost write when the session changes', fakeAsync(() => {
    TestBed.inject(CollectionUndoService);
    losePress();
    store.dispatch(AuthActions.logout());
    press();
    put(1, 2).flush(row(2));
    tick(20000);
  }));

  it('keeps a lost write when the page is read while another write is queued', fakeAsync(() => {
    const other = { ...row(3), id: 's', oracleId: 'os' };
    load(row(1), other);
    losePress();
    press(1, other);
    store.dispatch(actions.loadCollection({ id: 'c' }));
    http.expectOne(url + '/query').flush(page(row(7), other));
    http.expectOne(url + '/cards/s').flush({ ...other, quantity: 4 });
    press();
    read(row(7));
    put(7, 8).flush(row(8));
    // A page opened during a write is read once more when the writes are done.
    tick();
    http
      .match(url + '/query')
      .filter((r) => !r.cancelled)
      .forEach((r) => r.flush(page(row(8), { ...other, quantity: 4 })));
    tick(20000);
  }));

  it('keeps a lost add of one language away from the row of another', fakeAsync(() => {
    const french = { ...row(1), id: 'f', language: 'fr' };
    load({ ...row(1), language: 'en' }, french);
    store.dispatch(
      actions.addCard({
        collectionId: 'c',
        request: { oracleId: 'o', scryfallId: 'p', quantity: 1, language: 'fr' },
      }),
    );
    http.expectOne(url + '/cards').error(new ProgressEvent('error'));
    refreshFails();
    press(1, french);
    read({ ...row(1), language: 'en' }, french);
    http.expectOne(url + '/cards/f').flush({ ...french, quantity: 2 });
    tick(20000);
  }));

  it('reads an open target page again when a move lands there late', () => {
    store.dispatch(
      actions.loadCollectionSuccess({
        collection: {
          id: 't',
          cards: [],
          pageData: { total: 0, totalRows: 0, page: 1, pageSize: 50 },
        } as unknown as CollectionDetailDto,
      }),
    );
    store.dispatch(
      actions.moveCardSuccess({
        collectionId: 'c',
        cardId: 'r',
        targetCollectionId: 't',
        targetName: 'Trades',
        // The totals are the source binder's, so only the target's page asks for a read.
        result: {
          target: { ...row(1), id: 'target' },
          sourceRemainder: null,
          summary: { totalRows: 0 },
        } as unknown as MoveCardResultDto,
      }),
    );
    http.expectOne('/api/collections/t/query').flush({ id: 't', cards: [] });
  });

  it('gives up on an unanswered bulk removal without repeating it', fakeAsync(() => {
    let status = 0;
    TestBed.inject(CollectionMetadataApiService)
      .bulk('c', ['r'], 'remove', null, null, null, [seen(1)])
      .subscribe({ error: (e) => (status = e.status) });
    const removal = http.expectOne(url + '/cards/bulk');
    tick(20000);
    expect(removal.cancelled).toBeTrue();
    expect(status).toBe(504);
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
