import { saveAuth, clearAuth } from '../../services/auth-storage';
import { CollectionUndoService } from '../../services/collection-undo.service';
import { AuthActions } from '../auth/auth.actions';
import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { getEffectsMetadata } from '@ngrx/effects';
import { provideMockActions } from '@ngrx/effects/testing';
import { provideMockStore } from '@ngrx/store/testing';
import { HttpClient, HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { CountWrites } from '../../services/count-writes.service';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideStore, Store } from '@ngrx/store';
import { deckReducer, DeckState, withBuildSteps } from './deck.reducer';
import { makeCard } from '../../testing/test-factories';
import { Subject, Subscription, merge, of, throwError } from 'rxjs';
import { DeckEffects } from './deck.effects';
import { DeckActions } from './deck.actions';
import { DeckApiService, DeckDetailDto, DeckLegalityDto } from '../../services/deck-api.service';
import { CollectionCardDto } from '../../models/card.models';
import { ToastService } from '../../services/toast.service';
import { OfflineNoticeService } from '../../shared/offline-notice.service';

describe('DeckEffects Build queue', () => {
  const row: CollectionCardDto = {
    id: 'r',
    oracleId: 'o',
    scryfallId: 'p',
    language: 'fr',
    quantity: 1,
    quantityFoil: 0,
    quantityEtched: 0,
    addedAt: '',
    notes: null,
    cardDetails: makeCard({ name: 'Island', cardId: 'o', oracleId: 'o' }),
  };
  const deck = { id: 'd', cards: [row] } as DeckDetailDto;
  const url = '/api/decks/d';
  const cards = url + '/cards';
  let http: HttpTestingController;
  let store: Store<{ deck: DeckState }>;
  let state: DeckState;
  let messages: string[];
  let effects: Subscription;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideStore({ deck: deckReducer }),
        DeckEffects,
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    store = TestBed.inject(Store);
    const queue = TestBed.inject(DeckEffects);
    effects = merge(
      queue.build$,
      queue.loadDeck$,
      queue.refreshDeck$,
      queue.resyncAfterCardFailure$,
      queue.updateCard$,
      queue.removeCard$,
    ).subscribe((action) => store.dispatch(action));
    effects.add(queue.buildFailure$.subscribe());
    effects.add(queue.notifyFailure$.subscribe());
    store.select('deck').subscribe((s) => (state = s));
    TestBed.inject(ToastService).toasts$.subscribe(
      (items) => (messages = items.map((t) => t.message)),
    );
    store.dispatch(DeckActions.loadDeckSuccess({ deck }));
  });
  afterEach(() => {
    effects.unsubscribe();
    http.verify();
  });
  function step(delta: 1 | -1, target = row) {
    store.dispatch(DeckActions.buildStep({ deckId: 'd', row: target, delta }));
  }

  for (const finish of ['foil', 'etched'] as const) {
    it('queues a ' + finish + ' step against the same finish on screen and on the wire', () => {
      const extra = finish === 'foil' ? { quantityFoil: 1 } : { quantityEtched: 1 };
      const add = { deckId: 'd', row, delta: 1 as const, finish };
      store.dispatch(DeckActions.buildStep(add));
      expect(withBuildSteps(state)!.cards).toEqual([{ ...row, ...extra }]);
      const post = http.expectOne({ method: 'POST', url: cards });
      expect(post.request.body).toEqual({
        oracleId: 'o',
        scryfallId: 'p',
        language: 'fr',
        board: 'main',
        quantity: 0,
        ...extra,
      });
      store.dispatch(DeckActions.buildStep({ ...add, delta: -1 }));
      post.flush({ ...row, ...extra });
      const put = http.expectOne({ method: 'PUT', url: cards + '/r' });
      expect(put.request.body).toEqual({
        quantity: 1,
        quantityFoil: 0,
        quantityEtched: 0,
        seen: { board: 'main', quantity: 1, quantityFoil: 0, quantityEtched: 0, ...extra },
      });
      put.flush(row);
      expect(withBuildSteps(state)!.cards).toEqual([row]);
    });
  }

  it('keeps a queued foil addition foil if the previous write removed the row', () => {
    const foil = { ...row, quantity: 0, quantityFoil: 1 };
    store.dispatch(DeckActions.loadDeckSuccess({ deck: { ...deck, cards: [foil] } }));
    const target = { deckId: 'd', row: foil, finish: 'foil' as const };
    store.dispatch(DeckActions.buildStep({ ...target, delta: -1 }));
    store.dispatch(DeckActions.buildStep({ ...target, delta: 1 }));
    expect(withBuildSteps(state)!.cards).toEqual([foil]);
    http.expectOne((r) => r.method === 'DELETE').flush(null);
    http.expectOne({ method: 'POST', url: cards }).flush(foil);
  });

  const shown = () => withBuildSteps(state)!.cards.map((c) => c.quantity);
  const conflict = { status: 409, statusText: 'Conflict' };
  const changed = { detail: 'This card changed. Reload and try again.' };
  /** A counter press or Remove on the board, from the row the reader sees. */
  function press(delta: 1 | -1 | 'all') {
    const shownRow = withBuildSteps(state)!.cards[0];
    store.dispatch(
      delta === 'all'
        ? DeckActions.removeCard({ deckId: 'd', cardId: shownRow.id })
        : DeckActions.updateCard({
            deckId: 'd',
            cardId: shownRow.id,
            request: { quantity: shownRow.quantity + delta, quantityFoil: 0 },
          }),
    );
  }
  const seen = (quantity: number) => ({
    board: 'main',
    quantity,
    quantityFoil: 0,
    quantityEtched: 0,
  });

  for (const waiting of [1, 3])
    for (const delta of [1, -1] as const)
      it(`counts ${waiting} waiting Build adds once for a board press of ${delta}`, () => {
        for (let i = 0; i < waiting; i++) step(1);
        press(delta);
        const want = 1 + waiting + delta;
        expect(shown()).toEqual([want]);
        for (let i = 0; i < waiting; i++)
          http.expectOne({ method: 'POST', url: cards }).flush({ ...row, quantity: 2 + i });
        const put = http.expectOne(cards + '/r');
        expect(put.request.body).toEqual({
          quantity: want,
          quantityFoil: 0,
          seen: seen(1 + waiting),
        });
        put.flush({ ...row, quantity: want });
        expect(shown()).toEqual([want]);
        expect(messages).toEqual([]);
      });

  const pending = { ...row, id: 'pending-main-p' };
  for (const delta of [1, 'all'] as const)
    it(`writes a board press on a card still being added under its real id (${delta})`, () => {
      store.dispatch(DeckActions.loadDeckSuccess({ deck: { ...deck, cards: [] } }));
      step(1, pending);
      step(1, pending);
      press(delta);
      http.expectOne({ method: 'POST', url: cards }).flush(row);
      http.expectOne({ method: 'POST', url: cards }).flush({ ...row, quantity: 2 });
      const write = http.expectOne((r) => r.url === cards + '/r');
      if (delta === 'all') {
        expect(write.request.method).toBe('DELETE');
        expect(write.request.params.get('seen.quantity')).toBe('2');
        write.flush(null);
        expect(shown()).toEqual([]);
      } else {
        expect(write.request.body).toEqual({ quantity: 3, quantityFoil: 0, seen: seen(2) });
        write.flush({ ...row, quantity: 3 });
        expect(shown()).toEqual([3]);
      }
      expect(state.pendingCardUpdates).toEqual({});
    });

  it('finds the id of a pending card after the reader has opened another deck', () => {
    store.dispatch(DeckActions.loadDeckSuccess({ deck: { ...deck, cards: [] } }));
    step(1, pending);
    press(1);
    store.dispatch(DeckActions.loadDeckSuccess({ deck: { ...deck, id: 'other', cards: [] } }));
    http.expectOne({ method: 'POST', url: cards }).flush(row);
    http.expectOne({ method: 'GET', url }).flush(deck);
    const put = http.expectOne(cards + '/r');
    expect(put.request.body).toEqual({ quantity: 2, quantityFoil: 0, seen: seen(1) });
    put.flush({ ...row, quantity: 2 });
    expect(state.activeDeck?.id).toBe('other');
  });

  it('drops a board press on a card whose add failed', () => {
    store.dispatch(DeckActions.loadDeckSuccess({ deck: { ...deck, cards: [] } }));
    step(1, pending);
    press(1);
    http.expectOne(cards).flush(null, { status: 503, statusText: 'Unavailable' });
    // One read recovers the failed add, one answers the press that had nothing to change.
    for (const read of http.match(url)) if (!read.cancelled) read.flush({ ...deck, cards: [] });
    expect(shown()).toEqual([]);
    expect(state.pendingCardUpdates).toEqual({});
  });

  it('settles a Build press on a row the board removal ahead of it retired', () => {
    store.dispatch(
      DeckActions.loadDeckSuccess({ deck: { ...deck, cards: [{ ...row, quantity: 2 }] } }),
    );
    press(-1);
    step(-1);
    http.expectOne(cards + '/r').flush(changed, conflict);
    http.expectOne(url).flush({ ...deck, cards: [row] });
    http.expectOne((r) => r.method === 'DELETE').flush(null);
    expect(state.buildSteps).toEqual([]);
    store.dispatch(DeckActions.refreshDeck({ id: 'd' }));
    http.expectOne(url).flush({ ...deck, cards: [] });
    expect(state.loading).toBeFalse();
  });

  it('keeps a Build minus that waits while the board removes the last copy of its card', () => {
    const other = { ...row, id: 'y', oracleId: 'oy', scryfallId: 'py', quantity: 2 };
    store.dispatch(DeckActions.loadDeckSuccess({ deck: { ...deck, cards: [row, other] } }));
    step(1);
    step(-1, other);
    store.dispatch(DeckActions.removeCard({ deckId: 'd', cardId: 'y' }));
    http.expectOne({ method: 'POST', url: cards }).flush({ ...row, quantity: 2 });
    // The board has taken y off the screen, so the minus reads the deck for it.
    http.expectOne(url).flush({ ...deck, cards: [{ ...row, quantity: 2 }, other] });
    const minus = http.expectOne({ method: 'PUT', url: cards + '/y' });
    expect(minus.request.body).toEqual({
      quantity: 1,
      quantityFoil: 0,
      quantityEtched: 0,
      seen: seen(2),
    });
    minus.flush({ ...other, quantity: 1 });
    const removal = http.expectOne((r) => r.method === 'DELETE' && r.url === cards + '/y');
    expect(removal.request.params.get('seen.quantity')).toBe('1');
    removal.flush(null);
    expect(state.activeDeck?.cards).toEqual([{ ...row, quantity: 2 }]);
    expect(state.buildSteps).toEqual([]);
    expect(messages).toEqual([]);
  });

  for (const between of [true, false])
    it(`keeps a waiting minus pressed under a temporary id (other card between: ${between})`, () => {
      const other = { ...row, id: 'y', oracleId: 'oy', scryfallId: 'py' };
      const temp = { ...other, id: 'pending-main-py' };
      step(1, temp);
      step(1, temp);
      if (between) step(1);
      step(-1, temp);
      http.expectOne({ method: 'POST', url: cards }).flush(other);
      if (between) http.expectOne({ method: 'POST', url: cards }).flush({ ...other, quantity: 2 });
      store.dispatch(DeckActions.removeCard({ deckId: 'd', cardId: 'y' }));
      http
        .expectOne({ method: 'POST', url: cards })
        .flush(between ? { ...row, quantity: 2 } : { ...other, quantity: 2 });
      const left = between ? { ...row, quantity: 2 } : row;
      // With another card between, y is off the screen when the minus runs: it reads the deck.
      // Without one, the add answering first has put y back.
      if (between) http.expectOne(url).flush({ ...deck, cards: [left, { ...other, quantity: 2 }] });
      const minus = http.expectOne({ method: 'PUT', url: cards + '/y' });
      expect(minus.request.body.quantity).toBe(1);
      minus.flush({ ...other, quantity: 1 });
      const removal = http.expectOne((r) => r.method === 'DELETE' && r.url === cards + '/y');
      expect(removal.request.params.get('seen.quantity')).toBe('1');
      removal.flush(null);
      expect(state.activeDeck?.cards).toEqual([left]);
      expect(messages).toEqual([]);
    });

  it('puts the row back when a removal is kept as a minus', () => {
    press('all');
    http.expectOne((r) => r.method === 'DELETE').flush(changed, conflict);
    http.expectOne(url).flush({ ...deck, cards: [{ ...row, quantity: 4 }] });
    const put = http.expectOne(cards + '/r');
    expect(put.request.body.quantity).toBe(3);
    put.flush({ ...row, quantity: 3 });
    expect(shown()).toEqual([3]);
  });

  it('reads the deck only after a board press still waiting has been saved', () => {
    press(1);
    store.dispatch(DeckActions.refreshDeck({ id: 'd' }));
    http.expectNone(url);
    http.expectOne(cards + '/r').flush({ ...row, quantity: 2 });
    http.expectOne(url).flush({ ...deck, cards: [{ ...row, quantity: 2 }] });
    expect(shown()).toEqual([2]);
  });

  // Like the API, each token restores the previous snapshot only if the
  // server still has that edit's after-image.
  function server(initial: number) {
    saveAuth('token', 'Owner');
    let quantity = initial;
    const snapshot = () => ({ ...deck, cards: [{ ...row, quantity }] });
    store.dispatch(DeckActions.loadDeckSuccess({ deck: snapshot() }));
    const undo = TestBed.inject(CollectionUndoService);
    const edits = new Map<string, { before: number; after: number }>();
    return {
      minus() {
        const request = http.expectOne({ method: 'PUT', url: cards + '/r' });
        const before = quantity;
        const body = request.request.body;
        if (body.seen && body.seen.quantity !== quantity) {
          request.flush(
            { detail: 'This card changed. Reload and try again.' },
            { status: 409, statusText: 'Conflict' },
          );
          return;
        }
        quantity = body.quantity;
        const token = '00000000-0000-0000-0000-00000000000' + edits.size;
        edits.set(token, { before, after: quantity });
        request.flush(snapshot().cards[0], {
          headers: {
            'X-Compleat-Undo': token,
            'X-Compleat-Undo-Expires': new Date(Date.now() + 60000).toISOString(),
            'X-Compleat-Undo-Collections': 'd',
            'X-Compleat-Undo-Kind': 'edit',
          },
        });
      },
      undo: () => undo.undo(undo.offer()!),
      restore() {
        const request = http.expectOne(
          (r) => r.method === 'POST' && r.url.startsWith('/api/collections/undo/'),
        );
        const token = request.request.url.split('/').at(-1)!;
        const edit = edits.get(token)!;
        if (edit.after !== quantity)
          return request.flush(null, { status: 409, statusText: 'Conflict' });
        quantity = edit.before;
        edits.delete(token);
        request.flush(null, { status: 204, statusText: 'No Content' });
        http.expectOne('/api/collections/owned').flush([]);
      },
      read: () => http.expectOne(url).flush(snapshot()),
      quantity: () => quantity,
    };
  }

  describe('Undo during Build', () => {
    afterEach(() => clearAuth());

    for (const failed of [false, true]) {
      it(
        (failed ? 'says the deck could not be reloaded' : 'shows the restored count, silently,') +
          ' after an Undo with no Build presses waiting',
        () => {
          saveAuth('token', 'Owner');
          const service = TestBed.inject(CollectionUndoService);
          const token = '00000000-0000-4000-8000-000000000042';
          const offer = {
            token,
            owner: 'Owner',
            deckRowId: row.id,
            kind: 'remove',
            collections: [deck.id],
            expires: Date.now() + 60000,
          };
          service.show(offer);
          service.undo(offer);
          const restore = http.expectOne({ method: 'POST', url: '/api/collections/undo/' + token });
          expect(restore.request.body).toEqual({});
          restore.flush(null, { status: 204, statusText: 'No Content' });
          http.expectOne({ method: 'GET', url: '/api/collections/owned' }).flush([]);
          const read = http.expectOne({ method: 'GET', url });
          if (failed) read.error(new ProgressEvent('error'));
          else read.flush({ ...deck, cards: [{ ...row, quantity: 2 }] });
          expect(messages).toEqual(failed ? ['Could not reload the deck.'] : []);
          expect(state.activeDeck?.cards).toEqual(failed ? [row] : [{ ...row, quantity: 2 }]);
          expect(service.busy()).toBeFalse();
        },
      );
    }

    it('uses Card in every Undo label for a row without details', () => {
      saveAuth('token', 'Owner');
      const undo = TestBed.inject(CollectionUndoService);
      const unknown = { ...row, cardDetails: null };
      const headers = {
        'X-Compleat-Undo': '00000000-0000-4000-8000-000000000044',
        'X-Compleat-Undo-Expires': new Date(Date.now() + 5000).toISOString(),
        'X-Compleat-Undo-Collections': 'd',
        'X-Compleat-Undo-Kind': 'add',
      };
      step(1);
      const add = http.expectOne({ method: 'POST', url: cards });
      expect(add.request.body).toEqual({
        oracleId: 'o',
        scryfallId: 'p',
        board: 'main',
        language: 'fr',
        quantity: 1,
      });
      add.flush({ ...unknown, quantity: 2 }, { headers });
      expect(undo.offer()?.label).toBe('Card added');
      step(-1, unknown);
      const update = http.expectOne({ method: 'PUT', url: cards + '/r' });
      expect(update.request.body).toEqual({ ...counts(1), seen: { board: 'main', ...counts(2) } });
      update.flush(unknown, {
        headers: {
          ...headers,
          'X-Compleat-Undo': '00000000-0000-4000-8000-000000000045',
          'X-Compleat-Undo-Kind': 'edit',
        },
      });
      expect(undo.offer()?.label).toBe('Card: 1 copy');
      step(-1, unknown);
      const removal = cards + '/r?seen.board=main&seen.quantity=1&seen.quantityFoil=0';
      http.expectOne({ method: 'DELETE', url: removal + '&seen.quantityEtched=0' }).flush(null, {
        status: 204,
        statusText: 'No Content',
        headers: {
          ...headers,
          'X-Compleat-Undo': '00000000-0000-4000-8000-000000000046',
          'X-Compleat-Undo-Kind': 'remove',
        },
      });
      expect(undo.offer()?.label).toBe('Card removed');
      expect(state.activeDeck?.cards).toEqual([]);
    });

    it('names the completed add and removal even when another press is queued', () => {
      saveAuth('token', 'Owner');
      const undo = TestBed.inject(CollectionUndoService);
      const headers = {
        'X-Compleat-Undo': '00000000-0000-4000-8000-000000000042',
        'X-Compleat-Undo-Expires': new Date(Date.now() + 5000).toISOString(),
        'X-Compleat-Undo-Collections': 'd',
        'X-Compleat-Undo-Kind': 'add',
      };
      const swamp = {
        ...row,
        id: 's',
        oracleId: 'swamp',
        scryfallId: 'print',
        cardDetails: makeCard({ name: 'Swamp', oracleId: 'swamp', cardId: 'swamp' }),
      };
      step(1, swamp);
      step(-1);
      const add = http.expectOne({ method: 'POST', url: cards });
      expect(add.request.body).toEqual({
        oracleId: 'swamp',
        scryfallId: 'print',
        language: 'fr',
        board: 'main',
        quantity: 1,
      });
      add.flush(swamp, { status: 201, statusText: 'Created', headers });
      expect(undo.offer()?.label).toBe('Swamp added');
      http
        .expectOne({
          method: 'DELETE',
          url:
            cards + '/r?seen.board=main&seen.quantity=1&seen.quantityFoil=0&seen.quantityEtched=0',
        })
        .flush(null, {
          headers: {
            ...headers,
            'X-Compleat-Undo': '00000000-0000-4000-8000-000000000043',
            'X-Compleat-Undo-Kind': 'remove',
          },
        });
      expect(undo.offer()?.label).toBe('Island removed');
    });

    it('names the card in the Undo of a removal from the deck board', () => {
      saveAuth('token', 'Owner');
      const undo = TestBed.inject(CollectionUndoService);
      store.dispatch(DeckActions.removeCard({ deckId: 'd', cardId: 'r', name: 'Sol Ring' }));
      http
        .expectOne({
          method: 'DELETE',
          url:
            cards + '/r?seen.board=main&seen.quantity=1&seen.quantityFoil=0&seen.quantityEtched=0',
        })
        .flush(null, {
          headers: {
            'X-Compleat-Undo': '00000000-0000-4000-8000-000000000044',
            'X-Compleat-Undo-Kind': 'remove',
            'X-Compleat-Undo-Collections': 'd',
            'X-Compleat-Undo-Expires': '2099-01-01T00:00:00Z',
          },
        });
      expect(undo.offer()?.label).toBe('Sol Ring removed');
    });

    it('announces the saved count across finishes and uses the singular at one', () => {
      const api = server(2);
      const undo = TestBed.inject(CollectionUndoService);
      step(-1);
      api.minus();
      expect(undo.offer()?.label).toBe('Island: 1 copy');
      const mixed = { ...row, quantity: 2, quantityFoil: 1, quantityEtched: 1 };
      store.dispatch(DeckActions.loadDeckSuccess({ deck: { ...deck, cards: [mixed] } }));
      step(-1);
      const edit = http.expectOne({ method: 'PUT', url: cards + '/r' });
      expect(edit.request.body).toEqual({
        quantity: 1,
        quantityFoil: 1,
        quantityEtched: 1,
        seen: { board: 'main', quantity: 2, quantityFoil: 1, quantityEtched: 1 },
      });
      edit.flush(
        { ...mixed, quantity: 1 },
        {
          headers: {
            'X-Compleat-Undo': '00000000-0000-4000-8000-000000000044',
            'X-Compleat-Undo-Expires': new Date(Date.now() + 5000).toISOString(),
            'X-Compleat-Undo-Collections': 'd',
            'X-Compleat-Undo-Kind': 'edit',
          },
        },
      );
      expect(undo.offer()?.label).toBe('Island: 3 copies');
    });

    it('sends the second waiting press its own read as soon as the reload fails', () => {
      const api = server(3);
      step(-1);
      api.minus();
      api.undo();
      api.restore();
      press(1);
      press(1);
      for (const read of http.match(url))
        read.flush(null, { status: 503, statusText: 'Unavailable' });
      api.read();
      const put = http.expectOne(cards + '/r');
      expect(put.request.body.seen).toEqual(seen(3));
      put.flush({ ...row, quantity: put.request.body.quantity });
      http.match(url).forEach((r) => r.flush(deck));
    });

    it('says a press behind a move that folded its row away was not saved', () => {
      const move = cards + '/r/move-to-maybe';
      TestBed.inject(CountWrites)
        .move(
          'd',
          'r',
          'Island',
          () => TestBed.inject(HttpClient).post<CollectionCardDto>(move, {}),
          (reply) => reply,
        )
        .subscribe();
      press(1);
      http.expectOne(move).flush({ ...row, id: 'm', board: 'maybe' });
      expect(messages).toEqual(['Card is no longer here. Change not saved.']);
      http.match(url).forEach((r) => r.flush(deck));
    });

    it('rebases a board plus on a read of its own after Undo', () => {
      const api = server(3);
      step(-1);
      api.minus();
      api.undo();
      api.restore();
      press(1);
      http.expectNone(cards + '/r');
      const reads = http.match(url);
      expect(reads.length).toBe(2);
      reads.forEach((r) => r.flush({ ...deck, cards: [{ ...row, quantity: api.quantity() }] }));
      const put = http.expectOne(cards + '/r');
      expect(put.request.body).toEqual({ quantity: 4, quantityFoil: 0, seen: seen(3) });
      put.flush({ ...row, quantity: 4 });
      expect(shown()).toEqual([4]);
      expect(messages).toEqual([]);
    });

    it('reloads the deck after twenty seconds without repeating the board write', fakeAsync(() => {
      press(1);
      const put = http.expectOne(cards + '/r');
      tick(19999);
      expect(put.cancelled).toBeFalse();
      tick(1);
      expect(put.cancelled).toBeTrue();
      expect(messages).toEqual(['Island may have changed. The server did not reply.']);
      http.expectOne(url).flush(deck);
      expect(shown()).toEqual([1]);
      tick(5000);
    }));

    it('holds minus behind the restore read and leaves one of two copies', () => {
      const api = server(2);
      step(-1);
      api.minus();
      api.undo();
      api.restore();
      step(-1);
      http.expectNone(cards + '/r');
      api.read();
      api.minus();
      expect(api.quantity()).toBe(1);
      expect(state.activeDeck?.cards).toEqual([row]);
      expect(messages).toEqual([]);
    });

    it('finishes the second minus before Undo and leaves two of three copies', () => {
      const api = server(3);
      step(-1);
      api.minus();
      step(-1);
      api.undo();
      http.expectNone((r) => r.url.startsWith('/api/collections/undo/'));
      api.minus();
      api.restore();
      api.read();
      expect(api.quantity()).toBe(2);
      expect(state.activeDeck?.cards).toEqual([{ ...row, quantity: 2 }]);
      expect(messages).toEqual([]);
    });

    it('frees Undo when signing out drops a restore that was still waiting', () => {
      const api = server(3);
      step(-1);
      api.minus();
      step(-1);
      api.undo();
      store.dispatch(AuthActions.logout());
      expect(http.expectOne(cards + '/r').cancelled).toBeTrue();
      expect(TestBed.inject(CollectionUndoService).busy()).toBeFalse();
    });

    function undoThenFailTheReload(pressAgain: boolean) {
      const api = server(2);
      step(-1);
      api.minus();
      api.undo();
      api.restore();
      if (pressAgain) step(-1);
      http.expectOne(url).flush(null, { status: 503, statusText: 'Unavailable' });
    }

    it('does not say a change was lost when only the reload after Undo fails', () => {
      undoThenFailTheReload(false);
      expect(messages).toEqual(['Could not reload the deck.']);
    });

    it('says a press waiting behind Undo was not saved when the reload fails', () => {
      undoThenFailTheReload(true);
      expect(messages).toEqual(['Change not saved. Could not reload the deck.']);
    });
  });

  it('retries a deck board plus against fresh counts and preserves all finishes', () => {
    const plus = (quantity: number) =>
      store.dispatch(
        DeckActions.updateCard({
          deckId: 'd',
          cardId: 'r',
          request: { quantity, quantityFoil: 0 },
        }),
      );
    plus(2);
    plus(3);
    const first = http.expectOne(cards + '/r');
    expect(first.request.body).toEqual({
      quantity: 2,
      quantityFoil: 0,
      seen: { board: 'main', ...counts(1) },
    });
    first.flush(
      { detail: 'This card changed. Reload and try again.' },
      { status: 409, statusText: 'Conflict' },
    );
    const fresh = { ...row, ...counts(4, 1, 2) };
    http.expectOne(url).flush({ ...deck, cards: [fresh] });
    for (const quantity of [5, 6]) {
      const put = http.expectOne(cards + '/r');
      expect(put.request.body).toEqual({
        quantity,
        quantityFoil: 1,
        seen: { board: 'main', ...counts(quantity - 1, 1, 2) },
      });
      put.flush({ ...fresh, quantity });
    }
    expect(state.activeDeck?.cards).toEqual([{ ...fresh, quantity: 6 }]);
    expect(messages).toEqual(['Count changed on another device.']);
  });
  function counts(quantity: number, quantityFoil = 0, quantityEtched = 0) {
    return { quantity, quantityFoil, quantityEtched };
  }

  it('reports a stale sideboard PUT and uses the fresh count for the next press', () => {
    const side = { ...row, board: 'side', ...counts(2, 3, 4) };
    store.dispatch(DeckActions.loadDeckSuccess({ deck: { ...deck, cards: [side] } }));
    step(-1, side);
    const put = http.expectOne({ method: 'PUT', url: cards + '/r' });
    expect(put.request.body).toEqual({
      ...counts(1, 3, 4),
      seen: { board: 'side', ...counts(2, 3, 4) },
    });
    put.flush(
      { detail: 'This card changed. Reload and try again.' },
      { status: 409, statusText: 'Conflict' },
    );
    step(-1, side);
    http.expectNone(cards + '/r');
    http.expectOne(url).flush({ ...deck, cards: [{ ...side, quantity: 5 }] });
    const next = http.expectOne({ method: 'PUT', url: cards + '/r' });
    expect(next.request.body).toEqual({
      ...counts(4, 3, 4),
      seen: { board: 'side', ...counts(5, 3, 4) },
    });
    next.flush({ ...side, quantity: 4 });
    expect(messages).toEqual(['Count changed on another device.']);
    const queued = http.expectOne(cards + '/r');
    expect(queued.request.body).toEqual({
      ...counts(3, 3, 4),
      seen: { board: 'side', ...counts(4, 3, 4) },
    });
    queued.flush({ ...side, quantity: 3 });
    expect(state.activeDeck?.cards).toEqual([{ ...side, quantity: 3 }]);
  });

  it('never dispatches the toast effect back into the write queue', () => {
    expect(getEffectsMetadata(TestBed.inject(DeckEffects)).buildFailure$?.dispatch).toBeFalse();
  });

  it('reconciles a lost add response before removing only one of two copies', () => {
    step(1);
    http.expectOne(cards).error(new ProgressEvent('error'));
    http.expectOne(url).flush({ ...deck, cards: [{ ...row, quantity: 2 }] });
    step(-1);
    const put = http.expectOne({ method: 'PUT', url: cards + '/r' });
    expect(put.request.body).toEqual({ ...counts(1), seen: { board: 'main', ...counts(2) } });
    put.flush(row);
    expect(state.activeDeck?.cards).toEqual([row]);
  });

  for (const which of ['recovery', 'reread'] as const)
    it(`keeps the memory of a lost write when the ${which} read is a saved copy (#1110)`, () => {
      const two = { ...row, ...counts(2) };
      store.dispatch(DeckActions.loadDeckSuccess({ deck: { ...deck, cards: [two] } }));
      step(-1, two);
      http.expectOne(cards + '/r').error(new ProgressEvent('error'));
      const notice = TestBed.inject(OfflineNoticeService);
      const saved = { ...deck, cards: [{ ...two, ...counts(5) }] };
      if (which === 'recovery') {
        notice.showingSaved(1);
        http.expectOne(url).flush(saved);
      } else {
        http.expectOne(url).flush({ ...deck, cards: [two] });
        notice.showingSaved(1);
        store.dispatch(DeckActions.refreshDeck({ id: 'd' }));
        http.expectOne(url).flush(saved);
      }

      step(-1, { ...two, ...counts(5) });

      // Still unsure of the row: it reads before it writes.
      http.expectNone(cards + '/r');
      http.expectOne(url).flush(saved);
      http.expectOne(cards + '/r').flush({ ...two, ...counts(4) });
    });

  function loseAdd() {
    step(1);
    http.expectOne({ method: 'POST', url: cards }).error(new ProgressEvent('error'));
    return http.expectOne({ method: 'GET', url });
  }

  function expectMinus(quantity: number) {
    const put = http.expectOne({ method: 'PUT', url: cards + '/r' });
    expect(put.request.body).toEqual({
      ...counts(quantity),
      seen: { board: 'main', ...counts(quantity + 1) },
    });
    put.flush({ ...row, quantity });
  }

  it('refreshes from the server after recovery and uses that newer count for the next minus', () => {
    loseAdd().flush({ ...deck, cards: [{ ...row, quantity: 2 }] });
    store.dispatch(DeckActions.refreshDeck({ id: 'd' }));
    http.expectOne({ method: 'GET', url }).flush({ ...deck, cards: [{ ...row, quantity: 4 }] });
    step(-1);
    expectMinus(3);
    expect(state.activeDeck?.cards).toEqual([{ ...row, quantity: 3 }]);
  });

  it('discards a recovered count when the only waiting press belongs to another deck', () => {
    const read = loseAdd();
    store.dispatch(DeckActions.loadDeck({ id: 'other' }));
    http.expectOne('/api/decks/other').flush({ ...deck, id: 'other' });
    store.dispatch(DeckActions.buildStep({ deckId: 'other', row, delta: 1 }));
    const add = http.expectOne({ method: 'POST', url: '/api/decks/other/cards' });
    read.flush({ ...deck, cards: [{ ...row, quantity: 2 }] });
    add.flush({ ...row, quantity: 2 });
    store.dispatch(DeckActions.loadDeck({ id: 'd' }));
    http.expectOne({ method: 'GET', url }).flush({ ...deck, cards: [{ ...row, quantity: 4 }] });
    step(-1);
    expectMinus(3);
    expect(state.activeDeck?.cards).toEqual([{ ...row, quantity: 3 }]);
  });

  it('cancels a recovery request on sign-out', () => {
    const read = loseAdd();
    store.dispatch(AuthActions.logout());
    expect(read.cancelled).toBeTrue();
  });

  it('uses the recovered count for a waiting minus even while another deck is saving', () => {
    const read = loseAdd();
    step(-1);
    store.dispatch(DeckActions.loadDeck({ id: 'other' }));
    http.expectOne('/api/decks/other').flush({ ...deck, id: 'other' });
    store.dispatch(DeckActions.buildStep({ deckId: 'other', row, delta: 1 }));
    const add = http.expectOne({ method: 'POST', url: '/api/decks/other/cards' });
    read.flush({ ...deck, cards: [{ ...row, quantity: 3 }] });
    expectMinus(2);
    expect(state.buildSteps?.map((s) => s.deckId)).toEqual(['other']);
    add.flush({ ...row, quantity: 2 });
    expect(state.activeDeck?.id).toBe('other');
    expect(state.activeDeck?.cards).toEqual([{ ...row, quantity: 2 }]);
  });

  it('leaves a different deck loading when recovery finishes before it opens', () => {
    const read = loseAdd();
    store.dispatch(DeckActions.loadDeck({ id: 'other' }));
    read.flush(deck);
    expect(state.activeDeck).toBeNull();
    expect(state.loading).toBeTrue();
    http.expectOne('/api/decks/other').flush({ ...deck, id: 'other' });
    expect(state.activeDeck?.id).toBe('other');
    expect(messages).toEqual(['Could not change Island. Cannot reach the server']);
  });

  it('holds minus until a lost add is confirmed, then leaves one copy', () => {
    const read = loseAdd();
    step(-1);
    http.expectNone(cards + '/r');
    read.flush({ ...deck, cards: [{ ...row, quantity: 2 }] });
    expect(withBuildSteps(state)?.cards).toEqual([row]);
    expectMinus(1);
    expect(state.buildSteps).toEqual([]);
  });

  it('replays two waiting presses from the recovered count and each reply in order', () => {
    const read = loseAdd();
    step(-1);
    step(-1);
    http.expectNone(cards + '/r');
    read.flush({ ...deck, cards: [{ ...row, quantity: 3 }] });
    expectMinus(2);
    expectMinus(1);
    expect(state.activeDeck?.cards).toEqual([row]);
  });

  it('drops all waiting changes on read failure and retries before the next press', () => {
    const read = loseAdd();
    step(1);
    step(-1);
    http.expectNone(cards);
    read.error(new ProgressEvent('error'));
    expect(messages.at(-1)).toBe('Change not saved. Could not reload the deck.');
    expect(state.buildSteps).toEqual([]);
    expect(withBuildSteps(state)?.cards).toEqual([row]);
    step(-1);
    http.expectNone(cards + '/r');
    http.expectOne(url).flush({ ...deck, cards: [{ ...row, quantity: 2 }] });
    expectMinus(1);
    expect(state.buildSteps).toEqual([]);
  });

  it('lets another deck open and save while the original deck recovers', () => {
    const read = loseAdd();
    step(-1);
    store.dispatch(DeckActions.loadDeck({ id: 'other' }));
    const other = { ...deck, id: 'other' };
    http.expectOne('/api/decks/other').flush(other);
    store.dispatch(DeckActions.buildStep({ deckId: 'other', row, delta: 1 }));
    http.expectOne('/api/decks/other/cards').flush({ ...row, quantity: 2 });
    read.flush({ ...deck, cards: [{ ...row, quantity: 4 }] });
    expectMinus(3);
    expect(state.activeDeck).toEqual({ ...other, cards: [{ ...row, quantity: 2 }] });
    expect(state.buildSteps).toEqual([]);
  });

  it('reads a missing row before adding a different card already queued', () => {
    step(-1);
    const other = { ...row, oracleId: 'another', id: 'another', scryfallId: 'other' };
    step(1, other);
    http
      .expectOne({
        method: 'DELETE',
        url: cards + '/r?seen.board=main&seen.quantity=1&seen.quantityFoil=0&seen.quantityEtched=0',
      })
      .flush(null, { status: 404, statusText: 'Not found' });
    http.expectNone(cards);
    http.expectOne(url).flush({ ...deck, cards: [] });
    http.expectOne(cards).flush(other);
    expect(state.activeDeck?.cards).toEqual([other]);
  });

  it('replaces an unspecified printing when the server adopts its row id', () => {
    store.dispatch(
      DeckActions.loadDeckSuccess({ deck: { ...deck, cards: [{ ...row, scryfallId: null }] } }),
    );
    step(1, { ...row, id: 'pending-main-p' });
    const saved = { ...row, quantity: 2 };
    http.expectOne(cards).flush(saved);
    expect(state.activeDeck?.cards).toEqual([saved]);
  });

  it('takes a minus from the open deck without reading it again', () => {
    step(-1);
    http.expectNone(url);
    http
      .expectOne({
        method: 'DELETE',
        url: cards + '/r?seen.board=main&seen.quantity=1&seen.quantityFoil=0&seen.quantityEtched=0',
      })
      .flush(null);
    expect(state.activeDeck?.cards).toEqual([]);
  });

  it('writes while no deck is shown: an add at once, a minus after reading its deck', () => {
    store.dispatch(DeckActions.loadDeck({ id: 'other' }));
    http.expectOne('/api/decks/other');
    step(1);
    http.expectOne({ method: 'POST', url: cards }).flush(row);
    step(-1);
    http.expectOne({ method: 'GET', url }).flush(deck);
    http
      .expectOne({
        method: 'DELETE',
        url: cards + '/r?seen.board=main&seen.quantity=1&seen.quantityFoil=0&seen.quantityEtched=0',
      })
      .flush(null);
    expect(messages).toEqual([]);
  });

  it('names a card it has no details for just as a card', () => {
    step(1, { ...row, cardDetails: null });
    http.expectOne(cards).flush(null, { status: 404, statusText: 'Not Found' });
    http.expectOne(url).flush(deck);
    expect(messages).toEqual(['Could not change card. Not found']);
  });

  it('orders quick presses, drops a failed middle add and bases minus on the confirmed count', () => {
    step(1);
    step(1);
    step(-1);
    expect(withBuildSteps(state)?.cards[0].quantity).toBe(2);
    const first = http.expectOne({ method: 'POST', url: cards });
    expect(first.request.body).toEqual({
      oracleId: 'o',
      scryfallId: 'p',
      board: 'main',
      language: 'fr',
      quantity: 1,
    });
    http.expectNone(cards + '/r');
    first.flush({ ...row, quantity: 2 });
    expect(messages).toEqual([]);
    http.expectOne(cards).flush(null, { status: 409, statusText: 'Conflict' });
    expect(messages).toEqual(['Could not change Island. That cannot be done right now']);
    expect(withBuildSteps(state)?.cards[0].quantity).toBe(1);
    http.expectNone(cards + '/r');
    http.expectOne(url).flush({ ...deck, cards: [{ ...row, quantity: 2 }] });
    const minus = http.expectOne({ method: 'PUT', url: cards + '/r' });
    expect(minus.request.body).toEqual({ ...counts(1), seen: { board: 'main', ...counts(2) } });
    minus.flush(row);
    http.expectNone(url);
    expect(state.buildSteps).toEqual([]);
    expect(state.activeDeck?.cards).toEqual([row]);
  });

  it('uses foil then etched counts, deleting only the final copy', () => {
    store.dispatch(
      DeckActions.loadDeckSuccess({
        deck: { ...deck, cards: [{ ...row, quantity: 0, quantityFoil: 1, quantityEtched: 2 }] },
      }),
    );
    step(-1);
    step(-1);
    step(-1);
    for (const quantityEtched of [2, 1]) {
      const put = http.expectOne({ method: 'PUT', url: cards + '/r' });
      expect(put.request.body).toEqual({
        ...counts(0, 0, quantityEtched),
        seen: { board: 'main', ...counts(0, quantityEtched === 2 ? 1 : 0, 2) },
      });
      put.flush({ ...row, quantity: 0, quantityEtched });
    }
    http
      .expectOne({
        method: 'DELETE',
        url: cards + '/r?seen.board=main&seen.quantity=0&seen.quantityFoil=0&seen.quantityEtched=1',
      })
      .flush(null);
    expect(state.activeDeck?.cards).toEqual([]);
    expect(messages).toEqual([]);
  });

  it('finishes a queued minus on its own deck after another deck opens', () => {
    const pending = { ...row, id: 'pending-side-p', board: 'side' };
    step(1, pending);
    step(-1, pending);
    const post = http.expectOne(cards);
    expect(post.request.body.board).toBe('side');
    store.dispatch(DeckActions.loadDeck({ id: 'other' }));
    const other = { id: 'other', cards: [pending] };
    http.expectOne('/api/decks/other').flush(other);
    const saved = { ...pending, id: 'saved' };
    post.flush(saved);
    expect(messages).toEqual([]);
    http.expectOne({ method: 'GET', url }).flush({ ...deck, cards: [row, saved] });
    http
      .expectOne({
        method: 'DELETE',
        url:
          cards +
          '/saved?seen.board=side&seen.quantity=1&seen.quantityFoil=0&seen.quantityEtched=0',
      })
      .flush(null);
    expect(state.activeDeck?.id).toBe('other');
    expect(state.activeDeck?.cards).toEqual([pending]);
    expect(state.buildSteps).toEqual([]);
  });

  it('settles a failed lookup and continues with the next write without another read', () => {
    store.dispatch(DeckActions.loadDeckSuccess({ deck: { ...deck, id: 'other' } }));
    step(-1);
    step(1);
    http.expectOne(url).flush(null, { status: 404, statusText: 'Not Found' });
    expect(messages).toEqual(['Could not change Island. Not found']);
    http.expectOne(cards).flush(row);
    expect(state.buildSteps).toEqual([]);
  });

  it('reports an absent printing without deleting another row', () => {
    step(-1, { ...row, id: 'gone', scryfallId: 'gone' });
    // One read looks for the row on the server, one recovers after the failure.
    http.expectOne(url).flush(deck);
    http.expectOne(url).flush(deck);
    expect(messages).toEqual(['Card no longer available.']);
    expect(state.activeDeck?.cards).toEqual([row]);
    expect(state.buildSteps).toEqual([]);
  });

  it('cancels a refresh on a press and retries only once after all queued writes settle', () => {
    store.dispatch(DeckActions.refreshDeck({ id: 'd' }));
    const stale = http.expectOne(url);
    step(1);
    expect(stale.cancelled).toBeTrue();
    step(1);
    http.expectOne(cards).flush({ ...row, quantity: 2 });
    http.expectNone(url);
    http.expectOne(cards).flush({ ...row, quantity: 3 });
    http.expectOne(url).flush({ ...deck, name: 'Fresh', cards: [{ ...row, quantity: 3 }] });
    expect(state.activeDeck?.name).toBe('Fresh');
    step(-1);
    const put = http.expectOne(cards + '/r');
    expect(put.request.body.quantity).toBe(2);
    put.flush({ ...row, quantity: 2 });
    http.expectNone(url);
  });

  // A reread on reconnect must not put the old name back over a save still out (#1110).
  it('reads the deck again only after a save of its name or notes is answered', () => {
    store.dispatch(DeckActions.loadDeckSuccess({ deck }));
    store.dispatch(DeckActions.updateDeckMeta({ id: 'd', notes: 'mine' }));
    store.dispatch(DeckActions.refreshDeck({ id: 'd' }));
    http.expectNone(url);

    store.dispatch(DeckActions.updateDeckMetaSuccess({ deck: { ...deck, notes: 'mine' } }));

    http.expectOne(url).flush({ ...deck, notes: 'mine' });
    expect(state.activeDeck?.notes).toBe('mine');
  });

  for (const read of [DeckActions.loadDeck, DeckActions.refreshDeck]) {
    it(read.type + ' waits for an outstanding write even when it fails', () => {
      step(1);
      store.dispatch(read({ id: 'd' }));
      http.expectNone(url);
      http.expectOne(cards).flush(null, { status: 403, statusText: 'Forbidden' });
      http.expectOne(url).flush({ ...deck, name: 'Reopened' });
      expect(state.activeDeck?.name).toBe('Reopened');
      expect(state.loading).toBeFalse();
    });
  }
});

describe('DeckEffects load failures', () => {
  it('carries the response status on open and refresh, even with identical error text', () => {
    const actions = new Subject<unknown>();
    const api = jasmine.createSpyObj<DeckApiService>('DeckApiService', ['getDeck']);
    TestBed.configureTestingModule({
      providers: [
        DeckEffects,
        provideMockActions(() => actions),
        provideMockStore({ initialState: { deck: { activeDeck: null } } }),
        { provide: DeckApiService, useValue: api },
        { provide: ToastService, useValue: {} },
      ],
    });
    const effects = TestBed.inject(DeckEffects);
    const out: unknown[] = [];
    const sub = effects.loadDeck$.subscribe((a) => out.push(a));
    sub.add(effects.refreshDeck$.subscribe((a) => out.push(a)));
    for (const status of [404, 500, 0]) {
      api.getDeck.and.returnValue(throwError(() => new HttpErrorResponse({ status, error: 'x' })));
      actions.next(DeckActions.loadDeck({ id: 'a' }));
      actions.next(DeckActions.refreshDeck({ id: 'b' }));
      const error =
        status === 404
          ? 'x'
          : status
            ? 'The server had a fault. Try again in a moment.'
            : 'Cannot reach the server. Check your connection.';
      expect(out.splice(0)).toEqual(
        ['a', 'b'].map((id) => ({
          type: DeckActions.loadDeckFailure.type,
          id,
          status,
          error,
          kind: status ? ('server' as const) : ('offline' as const),
        })),
      );
    }
    sub.unsubscribe();
  });
});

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
        provideMockStore({ initialState: { deck: {} } }),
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

  it('does not recheck when an edit was only sent, and reports a recheck that fails', () => {
    api.getDeckLegality.and.returnValue(throwError(() => new Error('offline')));
    const received: unknown[] = [];
    const sub = TestBed.inject(DeckEffects).refreshLegality$.subscribe((a) => received.push(a));

    actions$.next(DeckActions.removeCard({ deckId: 'd', cardId: 'c' }));
    expect(api.getDeckLegality).not.toHaveBeenCalled();
    actions$.next(DeckActions.removeCardSuccess({ deckId: 'd', cardId: 'c' }));

    expect(api.getDeckLegality).toHaveBeenCalledOnceWith('d');
    expect(received).toEqual([
      DeckActions.refreshLegalityFailure({ deckId: 'd', error: 'Something went wrong' }),
    ]);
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

  it('keeps the ticket off the wire and names it on the answer (MtgEngine#1091)', () => {
    const deck = { id: 'deck-1' } as DeckDetailDto;
    api.updateDeck.and.returnValue(of(deck));
    const received: unknown[] = [];
    const sub = TestBed.inject(DeckEffects).updateDeckMeta$.subscribe((a) => received.push(a));

    actions$.next(DeckActions.updateDeckMeta({ id: 'deck-1', name: 'Renamed', ticket: 7 }));

    expect(api.updateDeck).toHaveBeenCalledOnceWith('deck-1', { name: 'Renamed' });
    expect(received).toEqual([DeckActions.updateDeckMetaSuccess({ deck, answers: 7 })]);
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
