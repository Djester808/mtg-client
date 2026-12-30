import { CountWrites } from '../../services/count-writes.service';
import { CollectionPageRequest, CollectionQueryState } from '../../services/collection-query-state';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { Actions, getEffectsMetadata } from '@ngrx/effects';
import { Action, ScannedActionsSubject, Store } from '@ngrx/store';
import {
  BehaviorSubject,
  distinctUntilChanged,
  Subject,
  Subscription,
  map,
  merge,
  of,
  throwError,
} from 'rxjs';
import { CollectionEffects } from './collection.effects';
import { CollectionState, collectionReducer } from './collection.reducer';
import { AuthActions } from '../auth/auth.actions';
import { CollectionActions } from './collection.actions';
import { CollectionDto, CollectionSummary } from '../../models/card.models';
import { CollectionApiService } from '../../services/collection-api.service';
import { CollectionUndoService } from '../../services/collection-undo.service';
import { CollectionOwnershipService } from '../../services/collection-ownership.service';
import { CollectionBulkToolsComponent } from '../../components/collection-bulk-tools/collection-bulk-tools.component';
import { CollectionImportComponent } from '../../components/collection-import/collection-import.component';
import { CollectionMetadataComponent } from '../../components/collection-metadata/collection-metadata.component';
import { CollectionMetadataApiService } from '../../services/collection-metadata-api.service';
import { StorageLocationsService } from '../../services/storage-locations.service';
import { clearAuth, saveAuth } from '../../services/auth-storage';
import { resetOnSessionChange } from '..';

// Load failures carry the HTTP status, not a sentence: the page decides what to say (a 404
// is "not found", anything else is "didn't load"), and a failed background refresh must
// not be mistaken for a failed first load.
interface StoreShape {
  collection: { activeCollection: unknown; collections: CollectionDto[] };
}

describe('CollectionEffects — load failures', () => {
  let actions: Subject<Action>;
  let api: jasmine.SpyObj<{
    getCollections: () => unknown;
    getCollection: () => unknown;
    saysFailedRefresh: (failure: { id: string; queryNotice: string | null }) => boolean;
  }>;
  let toast: { error: jasmine.Spy; show: jasmine.Spy };
  let state: BehaviorSubject<StoreShape>;
  let effects: CollectionEffects;
  let sub: Subscription | undefined;
  let router: { url: string };

  const col = (id: string): CollectionDto => ({
    id,
    name: id,
    description: null,
    coverUri: null,
    cardCount: 0,
    createdAt: '',
    updatedAt: '',
  });

  beforeEach(() => {
    actions = new Subject<Action>();
    api = jasmine.createSpyObj('api', ['getCollections', 'getCollection', 'saysFailedRefresh']);
    toast = { error: jasmine.createSpy('error'), show: jasmine.createSpy('show') };
    state = new BehaviorSubject<StoreShape>({
      collection: { activeCollection: col('col-1'), collections: [] },
    });
    router = { url: '/collection' };
    const store = { select: (selector: (s: unknown) => unknown) => state.pipe(map(selector)) };
    effects = new CollectionEffects(
      new Actions(actions),
      api as never,
      toast as never,
      store as never,
      router as never,
      new CountWrites(),
      { cutOff: () => false } as never,
    );
  });

  afterEach(() => sub?.unsubscribe());

  it('leaves out the toast for a failed refresh the page says', () => {
    sub = effects.notifyLoadFailure$.subscribe();
    api.saysFailedRefresh.and.callFake(({ id }) => id === 'col-1');
    actions.next(
      CollectionActions.refreshCollectionFailure({ id: 'col-1', status: 500, queryNotice: null }),
    );
    expect(toast.error).not.toHaveBeenCalled();
    actions.next(
      CollectionActions.refreshCollectionFailure({ id: 'col-9', status: 500, queryNotice: null }),
    );
    expect(toast.error).toHaveBeenCalledTimes(1);
    // A 429 with no filter bar to word it is toasted too.
    actions.next(
      CollectionActions.refreshCollectionFailure({
        id: 'col-9',
        status: 429,
        queryNotice: 'Wait 3 seconds.',
      }),
    );
    expect(toast.error).toHaveBeenCalledTimes(2);
  });

  it('stops watching collection state when the refresh effect is torn down', () => {
    sub = effects.refreshCollection$.subscribe();
    expect(state.observed).toBeTrue();
    sub.unsubscribe();
    expect(state.observed).toBeFalse();
  });

  const collect = (stream: { subscribe: (fn: (a: Action) => void) => Subscription }) => {
    const out: Action[] = [];
    sub = stream.subscribe((a) => out.push(a));
    return out;
  };

  it('reports the HTTP status of a failed list load', () => {
    api.getCollections.and.returnValue(throwError(() => new HttpErrorResponse({ status: 503 })));
    const out = collect(effects.loadCollections$);
    actions.next(CollectionActions.loadCollections());
    expect(out).toEqual([
      CollectionActions.loadCollectionsFailure({
        status: 503,
        message: 'The server is unavailable. Try again in a moment.',
      }),
    ]);
  });

  it('reports status 0 when the failure is not an HTTP response', () => {
    api.getCollections.and.returnValue(throwError(() => new Error('offline')));
    const out = collect(effects.loadCollections$);
    actions.next(CollectionActions.loadCollections());
    expect(out).toEqual([CollectionActions.loadCollectionsFailure({ status: 0 })]);
  });

  it('reports the id and status of a failed detail load', () => {
    api.getCollection.and.returnValue(throwError(() => new HttpErrorResponse({ status: 404 })));
    const out = collect(effects.loadCollection$);
    actions.next(CollectionActions.loadCollection({ id: 'col-1' }));
    expect(out).toEqual([CollectionActions.loadCollectionFailure({ id: 'col-1', status: 404 })]);
  });

  it('reports a failed refresh as a refresh failure, not as a failed first load', () => {
    api.getCollection.and.returnValue(throwError(() => new HttpErrorResponse({ status: 500 })));
    const out = collect(effects.refreshCollection$);
    actions.next(CollectionActions.refreshCollection({ id: 'col-1' }));
    expect(out).toEqual([
      CollectionActions.refreshCollectionFailure({
        id: 'col-1',
        status: 500,
        message: 'The server had a fault. Try again in a moment.',
        queryNotice: null,
      }),
    ]);
  });

  const refused = (status: number, error: unknown) => {
    api.getCollection.and.returnValue(throwError(() => new HttpErrorResponse({ status, error })));
    const out = collect(effects.refreshCollection$);
    actions.next(CollectionActions.refreshCollection({ id: 'col-1' }));
    return (out[0] as ReturnType<typeof CollectionActions.refreshCollectionFailure>).queryNotice;
  };

  const validation = (field: string, message: string) => ({
    title: 'One or more validation errors occurred.',
    errors: { [field]: [message] },
  });

  it("rewords a 400's length limit in plain words, naming the field the user typed in", () => {
    expect(
      refused(
        400,
        validation('Query', 'The field Query must be a string with a maximum length of 200.'),
      ),
    ).toBe('The search can be at most 200 characters.');
    expect(
      refused(
        400,
        validation('Language', 'The field Language must be a string with a maximum length of 32.'),
      ),
    ).toBe('The language code can be at most 32 characters.');
    expect(
      refused(
        400,
        validation('Tag', 'The field Tag must be a string with a maximum length of 64.'),
      ),
    ).toBe('The tag can be at most 64 characters.');
  });

  it('calls a field it has no name for "A filter"', () => {
    expect(
      refused(
        400,
        validation('SetCode', 'The field SetCode must be a string with a maximum length of 8.'),
      ),
    ).toBe('A filter can be at most 8 characters.');
  });

  it("never shows a 400's developer wording for any other rule", () => {
    expect(refused(400, validation('Page', 'The field Page must be between 1 and 10000.'))).toBe(
      'The server could not run this search. Check the filters and try again.',
    );
  });

  it("shows a 400's detail, which the API's own handler writes for people", () => {
    expect(refused(400, { title: 'Bad Request', detail: 'Pick at most 5 colours.' })).toBe(
      'Pick at most 5 colours.',
    );
  });

  it('never shows a body that is not ProblemDetails JSON', () => {
    expect(refused(400, '<html><body>Bad Request</body></html>')).toBe(
      'The server could not run this search. Check the filters and try again.',
    );
    expect(refused(429, 'Rate limit exceeded by upstream proxy')).toBe(
      'Too many requests. Try again in a minute.',
    );
  });

  it("carries a 429's detail", () => {
    expect(refused(429, { title: 'Too Many Requests', detail: 'Wait 3 seconds.' })).toBe(
      'Wait 3 seconds.',
    );
  });

  it('says too many requests for a bare 429', () => {
    expect(refused(429, null)).toBe('Too many requests. Try again in a minute.');
  });

  it('says the search could not run for a bare 400', () => {
    expect(refused(400, null)).toBe(
      'The server could not run this search. Check the filters and try again.',
    );
  });

  it('carries no notice for a failure that is not a refused query', () => {
    expect(refused(503, { detail: 'Service unavailable' })).toBeNull();
  });

  it('does not toast a refused query — the filter bar says why', () => {
    sub = effects.notifyLoadFailure$.subscribe();
    actions.next(
      CollectionActions.refreshCollectionFailure({
        id: 'col-1',
        status: 429,
        queryNotice: 'Wait 3 seconds.',
      }),
    );
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('toasts a failed refresh, because the collection is still on screen', () => {
    sub = effects.notifyLoadFailure$.subscribe();
    actions.next(
      CollectionActions.refreshCollectionFailure({ id: 'col-1', status: 500, queryNotice: null }),
    );
    expect(toast.error).toHaveBeenCalledOnceWith(
      "This collection couldn't refresh. Showing what was last loaded.",
    );
  });

  it('toasts a failed list load only when collections are already on screen', () => {
    sub = effects.notifyLoadFailure$.subscribe();
    actions.next(CollectionActions.loadCollectionsFailure({ status: 0 }));
    expect(toast.error).not.toHaveBeenCalled();

    state.next({ collection: { activeCollection: null, collections: [col('a')] } });
    actions.next(CollectionActions.loadCollectionsFailure({ status: 0 }));
    expect(toast.error).toHaveBeenCalledOnceWith(
      "Collections couldn't refresh. Showing what was last loaded.",
    );
  });

  it('keeps "Showing what was last loaded." in front of the wait after a 429', () => {
    sub = effects.notifyLoadFailure$.subscribe();
    state.next({ collection: { activeCollection: null, collections: [col('a')] } });
    actions.next(
      CollectionActions.loadCollectionsFailure({
        status: 429,
        message: 'Too many requests. Try again in 37 seconds.',
      }),
    );
    expect(toast.error).toHaveBeenCalledOnceWith(
      'Showing what was last loaded. Too many requests. Try again in 37 seconds.',
    );
  });

  it("does not toast the list's failed refresh on a collection's page, over its own panel", () => {
    // The detail page loads the list too, for its pickers.
    sub = effects.notifyLoadFailure$.subscribe();
    state.next({ collection: { activeCollection: null, collections: [col('a')] } });
    router.url = '/collection/col-1';
    actions.next(CollectionActions.loadCollectionsFailure({ status: 0 }));
    expect(toast.error).not.toHaveBeenCalled();

    router.url = '/collection?view=grid';
    actions.next(CollectionActions.loadCollectionsFailure({ status: 0 }));
    expect(toast.error).toHaveBeenCalledOnceWith(
      "Collections couldn't refresh. Showing what was last loaded.",
    );
  });

  // The stream emits [action, collections] tuples; if NgRx dispatched them, every load
  // failure would throw "Actions must have a type property" in the store.
  it('only toasts — dispatches nothing back to the store', () => {
    expect(getEffectsMetadata(effects).notifyLoadFailure$?.dispatch).toBeFalse();
  });

  it('does not toast a failed first detail load — the page says it', () => {
    sub = effects.notifyLoadFailure$.subscribe();
    actions.next(CollectionActions.loadCollectionFailure({ id: 'col-1', status: 0 }));
    expect(toast.error).not.toHaveBeenCalled();
  });
});

// MtgEngine#218: a collection created over the "didn't load" panel is not added to a list
// that never loaded. The page reloads the list instead, and says the create worked.
describe('CollectionEffects — create after a failed list load', () => {
  let actions: Subject<Action>;
  let listError: BehaviorSubject<{ status: number } | null>;
  let toast: { show: jasmine.Spy };
  let out: Action[];
  let sub: Subscription;

  beforeEach(() => {
    actions = new Subject<Action>();
    listError = new BehaviorSubject<{ status: number } | null>(null);
    toast = { show: jasmine.createSpy('show') };
    const store = {
      select: (selector: (s: unknown) => unknown) =>
        listError.pipe(map((e) => selector({ collection: { listError: e } }))),
    };
    const effects = new CollectionEffects(
      new Actions(actions),
      {} as never,
      toast as never,
      store as never,
      { url: '/collection' } as never,
      new CountWrites(),
      { cutOff: () => false } as never,
    );
    out = [];
    sub = effects.reloadListAfterCreate$.subscribe((a) => out.push(a));
  });

  afterEach(() => sub.unsubscribe());

  const created = CollectionActions.createCollectionSuccess({
    collection: {
      id: 'd',
      name: 'Delta',
      description: null,
      coverUri: null,
      createdAt: '',
      updatedAt: '',
      cards: [],
    },
  });

  it('reloads the list and confirms the create in a toast when the list had failed', () => {
    listError.next({ status: 0 });
    actions.next(created);
    expect(out).toEqual([CollectionActions.loadCollections()]);
    expect(toast.show).toHaveBeenCalledOnceWith('Created “Delta”.', 'success');
  });

  it('does neither when the list had loaded: the new tile is the confirmation', () => {
    actions.next(created);
    expect(out).toEqual([]);
    expect(toast.show).not.toHaveBeenCalled();
  });
});

// The reducer moves the list's card counts after a single move only on the open source page
// (MtgEngine#115). With no page open it had nothing to move, so the list is read again.
describe('CollectionEffects — list counts after a single move', () => {
  it('re-reads the list when no collection page is open', () => {
    const actions = new Subject<Action>();
    const store = {
      select: (selector: (s: unknown) => unknown) =>
        of(selector({ collection: { activeCollection: null, collections: [{ id: 'col-2' }] } })),
    };
    const effects = new CollectionEffects(
      new Actions(actions),
      {} as never,
      {} as never,
      store as never,
      { url: '/collection' } as never,
      new CountWrites(),
      { cutOff: () => false } as never,
    );
    const out: Action[] = [];
    const sub = effects.refreshListAfterTransfer$.subscribe((a) => out.push(a));
    actions.next(
      CollectionActions.moveCardSuccess({
        collectionId: 'col-1',
        cardId: 'a',
        result: { target: { id: 'b' } as never, sourceRemainder: null },
        targetCollectionId: 'col-2',
        targetName: 'Other',
      }),
    );
    sub.unsubscribe();
    expect(out).toEqual([CollectionActions.loadCollections()]);
  });
});

// The label is what the undo banner announces; the id on the failure is what lets the reducer
// take the tile out of its pending state (MtgEngine#27).
describe('CollectionEffects — delete', () => {
  it('asks for an undo offer named after the collection, and reports which one failed', () => {
    const actions = new Subject<Action>();
    const api = jasmine.createSpyObj('api', ['deleteCollection']);
    api.deleteCollection.and.returnValues(
      of(void 0),
      throwError(() => new HttpErrorResponse({ status: 500 })),
    );
    const effects = new CollectionEffects(
      new Actions(actions),
      api as never,
      {} as never,
      { select: () => of(null) } as never,
      { url: '/collection' } as never,
      new CountWrites(),
      { cutOff: () => false } as never,
    );
    const out: Action[] = [];
    const sub = effects.deleteCollection$.subscribe((a) => out.push(a));

    actions.next(CollectionActions.deleteCollection({ id: 'col-1', name: 'Trade binder' }));
    actions.next(CollectionActions.deleteCollection({ id: 'col-2', name: 'Bulk' }));

    expect(api.deleteCollection.calls.allArgs()).toEqual([
      ['col-1', 'Deleted “Trade binder”.'],
      ['col-2', 'Deleted “Bulk”.'],
    ]);
    expect(out[0]).toEqual(CollectionActions.deleteCollectionSuccess({ id: 'col-1' }));
    expect(out[1].type).toBe(CollectionActions.deleteCollectionFailure.type);
    expect(out[1]).toEqual(jasmine.objectContaining({ id: 'col-2' }));
    sub.unsubscribe();
  });
});

// MtgEngine#115: each card change answers with the collection's totals, so a change is one
// request. The page is refetched (POST .../query) only after a merge or a rename, which answer
// without totals, or when an older API leaves the totals out.
describe('CollectionEffects — one request per card change', () => {
  const summary: CollectionSummary = {
    totalRows: 3,
    valuation: { value: 1, priced: 1, copies: 3 },
    insights: [],
    setOptions: [],
  };
  const row = {
    id: 'a',
    oracleId: 'o',
    scryfallId: null,
    quantity: 1,
    quantityFoil: 0,
    notes: null,
    addedAt: '',
    cardDetails: null,
  };
  const seen = { board: 'main', quantity: 1, quantityFoil: 0, quantityEtched: 0 };
  const checked = '?seen.board=main&seen.quantity=1&seen.quantityFoil=0&seen.quantityEtched=0';
  let actions: Subject<Action>;
  let http: HttpTestingController;
  let out: Action[];
  let sub: Subscription;
  let state: BehaviorSubject<unknown>;
  let current: CollectionState | undefined;
  let toast: { error: jasmine.Spy; show: jasmine.Spy };

  beforeEach(() => {
    const store = {
      select: (selector: (s: unknown) => unknown) =>
        state.pipe(map(selector), distinctUntilChanged()),
      dispatch: (action: Action) => actions.next(action),
    };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Store, useValue: store },
        { provide: ScannedActionsSubject, useFactory: () => actions },
        {
          provide: CollectionOwnershipService,
          useValue: {
            invalidate: () => undefined,
            remember: () => undefined,
            applyChanges: () => undefined,
            relocate: () => undefined,
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    actions = new Subject<Action>();
    state = new BehaviorSubject<unknown>({
      collection: {
        activeCollection: { id: 'col-1', cards: [{ id: 'b' }], pageData: { page: 1, total: 1 } },
        collections: [{ id: 'col-1' }, { id: 'col-2' }],
        pendingCardUpdates: {},
      },
    });
    toast = { error: jasmine.createSpy('error'), show: jasmine.createSpy('show') };
    const effects = new CollectionEffects(
      new Actions(actions),
      TestBed.inject(CollectionApiService),
      toast as never,
      store as never,
      { url: '/collection/col-1' } as never,
      new CountWrites(),
      { cutOff: () => false } as never,
    );
    out = [];
    // In the race cases, publish the reduced state before effects see each action.
    current = undefined;
    const reduce = resetOnSessionChange((prior, action) => ({
      ...prior!,
      collection: collectionReducer(prior?.collection, action),
    }));
    sub = actions.subscribe((action) => {
      if (!current) return;
      current = reduce({ collection: current } as never, action).collection;
      state.next({ collection: current, auth: { username: 'Owner' } });
    });
    // Every action an effect emits goes back into the stream, as the store would send it.
    sub.add(
      merge(
        effects.addCard$,
        effects.updateCard$,
        effects.removeCard$,
        effects.moveCard$,
        effects.moveCards$,
        effects.mergeCollections$,
        effects.updateCollectionMeta$,
        effects.resyncAfterCardFailure$,
        effects.refreshPageAfterMutation$,
        effects.loadCollection$,
        effects.refreshCollection$,
        effects.refreshInsights$,
        effects.refreshListAfterTransfer$,
        effects.loadCollections$,
      ).subscribe((a) => {
        out.push(a);
        actions.next(a);
      }),
    );
    // A dispatch:false effect hands back what it heard, so it must not feed the stream.
    sub.add(effects.notifyTransferSuccess$.subscribe());
  });
  afterEach(() => sub.unsubscribe());

  const pageQueries = () => http.match((r) => r.url.endsWith('/query'));

  describe('refresh during optimistic edits', () => {
    const id = 'col-1';
    const base = { page: 1, pageSize: 100 };
    const filtered = { ...base, colors: ['U'] };
    const page = (a = 1, b = 1, number = 1) => ({
      id,
      cards: [a && { ...row, quantity: a }, b && { ...row, id: 'b', quantity: b }].filter(Boolean),
      pageData: { ...summary, total: 101, page: number, matchingCopies: a + b },
    });
    const load = (collection: object) =>
      actions.next(CollectionActions.loadCollectionSuccess({ collection: collection as never }));
    const active = () => current!.activeCollection!;
    const refresh = (query: CollectionPageRequest = base) => {
      TestBed.inject(CollectionQueryState).set(id, query);
      actions.next(CollectionActions.refreshCollection({ id }));
    };
    const plus = (cardId = 'a') => {
      const card = active().cards.find((c) => c.id === cardId)!;
      actions.next(
        CollectionActions.updateCard({
          row: card,
          collectionId: id,
          cardId,
          request: { quantity: card.quantity + 1, quantityFoil: card.quantityFoil },
        }),
      );
    };
    const remove = (cardId: string) =>
      actions.next(
        CollectionActions.removeCard({
          row: active().cards.find((r) => r.id === cardId)!,
          collectionId: id,
          cardId,
        }),
      );
    const write = (cardId = 'a') =>
      http.expectOne((r) => r.url === '/api/collections/col-1/cards/' + cardId);
    const saved = (quantity: number, cardId = 'a') =>
      write(cardId).flush({ ...row, id: cardId, quantity, summary });
    const read = () => http.expectOne('/api/collections/col-1/query');
    const fail = { status: 500, statusText: 'Failed' };
    beforeEach(() => {
      current = collectionReducer(undefined, { type: 'init' });
      load(page());
    });
    afterEach(() => http.verify());

    const add = (collectionId = id) =>
      actions.next(CollectionActions.addCard({ collectionId, request: { oracleId: 'new' } }));
    const added = { ...row, id: 'c', quantity: 4, summary };
    const cards = '/api/collections/col-1/cards';
    const rows = () => active().cards.map((c) => [c.id, c.quantity]);
    const stale = (old: ReturnType<typeof read>) => {
      expect(old.cancelled).toBeTrue();
      if (!old.cancelled) old.flush(page(9));
    };

    const source = {
      ...row,
      quantity: 2,
      quantityEtched: 1,
      cardDetails: { prices: { usd: 1.25, usdEtched: 3 } },
    };
    const target = {
      ...row,
      id: 'b',
      scryfallId: 'p',
      quantityFoil: 1,
      cardDetails: { prices: { usd: 0.1, usdFoil: 2, usdEtched: null } },
    };
    const beforeFold = {
      id,
      cards: [source, target],
      pageData: {
        ...summary,
        ...base,
        total: 2,
        totalRows: 2,
        matchingCopies: 5,
        valuation: { copies: 5, priced: 5, value: 7.6 },
      },
    };
    const folded = { ...target, quantity: 4, quantityEtched: 1 };
    const fold = () => write().flush({ ...folded, removedIds: ['a'] });

    const insights = (open: boolean) =>
      actions.next(CollectionActions.insightsVisibilityChanged({ id, open }));
    const fresh = {
      insights: [{ title: 'Sets', points: [{ label: 'NEO', value: 6 }] }],
      setOptions: [{ value: 'neo', label: 'NEO' }],
      valuation: { copies: 6, priced: 6, value: 12 },
      totalRows: 198,
    };
    const answer = { ...page(99), pageData: { ...page().pageData, ...fresh } };
    const repin = () => {
      const request = { quantity: 3, quantityFoil: 0, scryfallId: 'p' };
      actions.next(
        CollectionActions.updateCard({
          row: active().cards.find((r) => r.id === 'a')!,
          collectionId: id,
          cardId: 'a',
          request,
        }),
      );
    };

    const foldOnSecondPage = (total = 200) => {
      load({
        ...beforeFold,
        pageData: { ...beforeFold.pageData, page: 2, total, totalRows: total },
      });
      repin();
      fold();
    };

    it('counts zero-priced foils and keeps unrelated rows, collections and surviving sets', () => {
      const set = { value: 'neo', label: 'NEO' };
      const foil = {
        ...source,
        quantity: 0,
        quantityEtched: 0,
        quantityFoil: 1,
        cardDetails: null,
      };
      const printing = {
        ...target,
        quantityFoil: 0,
        cardDetails: { setCode: 'NEO', prices: { usd: 0.29, usdFoil: 0 } },
      };
      const other = { ...row, id: 'c', oracleId: 'other', cardDetails: null };
      load({
        ...beforeFold,
        cards: [foil, other, printing],
        pageData: {
          ...beforeFold.pageData,
          total: 3,
          totalRows: 3,
          matchingCopies: 3,
          valuation: { copies: 3, priced: 1, value: 0.29 },
          setOptions: [set],
        },
      });
      const untouched = { id: 'other', cardCount: 8 };
      actions.next(CollectionActions.loadCollectionsSuccess({ collections: [untouched as never] }));
      const request = { quantity: 0, quantityFoil: 2, scryfallId: 'p' };
      actions.next(
        CollectionActions.updateCard({
          row: active().cards.find((r) => r.id === 'a')!,
          collectionId: id,
          cardId: 'a',
          request,
        }),
      );
      const put = write();
      expect(put.request.method).toBe('PUT');
      expect(put.request.body).toEqual({
        ...request,
        seen: { ...seen, quantity: 0, quantityFoil: 1 },
      });
      const result = { ...printing, quantityFoil: 2 };
      put.flush({ ...result, removedIds: ['a'] });
      expect(active().cards).toEqual([other as never, result as never]);
      expect(active().pageData!.setOptions).toEqual([set]);
      expect(active().pageData!.valuation).toEqual({ copies: 4, priced: 3, value: 0.29 });
      expect(current!.collections.map((c) => [c.id, c.cardCount])).toEqual([['other', 8]]);
    });

    it('keeps the fold local on an older page without set options', () => {
      const pageData = { ...beforeFold.pageData, setOptions: undefined };
      load({ ...beforeFold, pageData });
      repin();
      fold();
      expect(active().pageData!.totalRows).toBe(1);
      expect(active().pageData!.setOptions).toBeUndefined();
    });

    describe('folds across collection and session changes', () => {
      it('ignores an Insights open event for a different collection', () => {
        foldOnSecondPage();
        actions.next(CollectionActions.insightsVisibilityChanged({ id: 'other', open: true }));
        expect(pageQueries()).toHaveSize(0);
      });

      for (const leave of [CollectionActions.leaveCollection({ id }), AuthActions.logout()]) {
        it('forgets the open Insights panel after ' + leave.type + ' even on the same id', () => {
          foldOnSecondPage();
          insights(true);
          const pending = read();
          actions.next(leave);
          expect(pending.cancelled).toBeTrue();
          foldOnSecondPage();
          expect(pageQueries()).toHaveSize(0);
        });
      }

      // Defensive cases: neither response is a usable summary for this query.
      for (const [reason, response] of [
        ['another collection', { ...answer, id: 'other' }],
        ['a detail without page data', { id, cards: [] }],
      ] as const) {
        it('keeps Insights stale when the read returns ' + reason, () => {
          foldOnSecondPage();
          const request = { ...base, page: 2 };
          TestBed.inject(CollectionQueryState).set(id, request);
          const previous = active();
          insights(true);
          const query = read();
          expect(query.request.method).toBe('POST');
          expect(query.request.body).toEqual(request);
          query.flush(response);
          expect(
            out.filter((a) => a.type === CollectionActions.refreshInsightsSuccess.type),
          ).toEqual([]);
          expect(active()).toBe(previous);
        });
      }

      for (const next of ['changing collections', 'leaving the page']) {
        it('finishes a queued edit without a reload when a fold arrives after ' + next, () => {
          load(beforeFold);
          repin();
          plus('b');
          if (next === 'changing collections') load({ ...page(), id: 'other' });
          else actions.next(CollectionActions.leaveCollection({ id }));
          fold();
          const queued = write('b');
          expect(queued.request.method).toBe('PUT');
          expect(queued.request.body).toEqual({
            quantity: 5,
            quantityFoil: 1,
            seen: { ...seen, quantity: 4, quantityFoil: 1, quantityEtched: 1 },
          });
          queued.flush({ ...folded, quantity: 5, summary });
          expect(current!.pendingWrites).toEqual({});
          expect(pageQueries()).toHaveSize(0);
        });
      }

      it('does not retire a write in another binder just because this binder absorbed its id', () => {
        load(beforeFold);
        repin();
        const request = { quantity: 1, quantityFoil: 0 };
        actions.next(
          CollectionActions.updateCard({ row, collectionId: 'other', cardId: 'a', request }),
        );
        fold();
        const queued = http.expectOne({ method: 'PUT', url: '/api/collections/other/cards/a' });
        expect(queued.request.body).toEqual({ ...request, seen });
        queued.flush(null, { status: 404, statusText: 'Not Found' });
        expect(current!.pendingWrites).toEqual({});
        expect(rows()).toEqual([['b', 4]]);
      });
    });

    it('reloads once to fill the gap when just one row follows the page before a fold', () => {
      insights(true);
      foldOnSecondPage(201);
      const filled = page(0, 4, 2);
      read().flush(filled);
      expect(active()).toEqual(filled as never);
    });

    it('refreshes only the summary once on a full last page with Insights open', () => {
      insights(true);
      foldOnSecondPage();
      const { cards, pageData } = active();
      const query = read();
      expect(current!.detailLoading).toBeFalse();
      expect(active().pageData).toBe(pageData);
      expect(active().cards).toBe(cards);
      query.flush(answer);
      expect(active().pageData).toEqual({ ...pageData!, ...fresh });
      expect(active().cards).toBe(cards);
      insights(false);
      insights(true);
      expect(pageQueries()).toHaveSize(0);
    });

    it('keeps a local fold stale without a request until Insights opens', () => {
      foldOnSecondPage();
      const { cards, pageData } = active();
      expect(active().fold?.stale).toBeTrue();
      expect(pageQueries()).toHaveSize(0);
      insights(true);
      read().flush(answer);
      expect(active().fold?.stale).toBeFalse();
      expect(active().pageData).toEqual({ ...pageData!, ...fresh });
      expect(active().cards).toBe(cards);
    });

    it('keeps the previous charts on failure and retries only when reopened', () => {
      foldOnSecondPage();
      insights(true);
      const previous = active().pageData;
      read().flush(null, fail);
      expect(active().pageData).toBe(previous);
      expect(pageQueries()).toHaveSize(0);
      insights(false);
      expect(pageQueries()).toHaveSize(0);
      insights(true);
      read().flush(answer);
      expect(active().pageData!.insights).toEqual(fresh.insights);
    });

    it('drops an Insights read when a newer edit supplies the summary', () => {
      insights(true);
      foldOnSecondPage();
      const old = read();
      plus('b');
      saved(5, 'b');
      stale(old);
      expect(active().pageData!.valuation).toEqual(summary.valuation);
      expect(rows()).toEqual([['b', 5]]);
      insights(false);
      insights(true);
      expect(pageQueries()).toHaveSize(0);
    });

    it('waits for writes and retries a superseded read only while still stale', () => {
      actions.next(CollectionActions.writeStarted({ ids: [id] }));
      foldOnSecondPage();
      insights(true);
      expect(pageQueries()).toHaveSize(0);
      actions.next(CollectionActions.writeFinished({ ids: [id] }));
      const old = read();
      actions.next(CollectionActions.writeStarted({ ids: ['other'] }));
      expect(old.cancelled).toBeFalse();
      actions.next(CollectionActions.writeStarted({ ids: [id] }));
      stale(old);
      expect(pageQueries()).toHaveSize(0);
      actions.next(CollectionActions.writeFinished({ ids: [id] }));
      read().flush(answer);
      expect(active().pageData!.insights).toEqual(fresh.insights);
    });

    it('keeps the newer page when a load overtakes the Insights read', () => {
      foldOnSecondPage();
      insights(true);
      const old = read();
      const newer = page(7);
      load(newer);
      stale(old);
      expect(active()).toBe(newer as never);
      expect(pageQueries()).toHaveSize(0);
    });

    it('folds into the other printing without a page request, using confirmed counts for the delta', () => {
      load(beforeFold);
      actions.next(
        CollectionActions.loadCollectionsSuccess({ collections: [{ id, cardCount: 5 } as never] }),
      );
      plus();
      fold();
      expect(pageQueries().length).toBe(0);
      expect(active().cards).toEqual([folded as never]);
      expect(active().pageData).toEqual({
        ...beforeFold.pageData,
        total: 1,
        totalRows: 1,
        matchingCopies: 6,
        valuation: { copies: 6, priced: 5, value: 2.4 },
      } as never);
      expect(current!.collections[0].cardCount).toBe(6);
      expect(current!.pendingCardUpdates).toEqual({});
      expect(current!.confirmedCounts).toEqual({});
    });

    it('deducts every absorbed row when the edited id survives and Undo restores the original page', async () => {
      saveAuth('token', 'Owner');
      const undo = TestBed.inject(CollectionUndoService);
      sub.add(undo.completed.subscribe(() => refresh()));
      const third = { ...row, id: 'c', cardDetails: { setCode: 'old' } };
      const allSets = { value: '__all', label: 'All Sets' };
      const initial = {
        id,
        cards: [source, target, third],
        pageData: {
          ...summary,
          ...base,
          total: 3,
          setOptions: [allSets, { value: 'old', label: 'OLD' }],
          valuation: { copies: 6, priced: 5, value: 7.6 },
        },
      };
      try {
        load(initial);
        TestBed.inject(CollectionQueryState).set(id, { ...base, group: 'none', sort: 'name' });
        plus('b');
        write('b').flush(
          { ...folded, quantity: 5, removedIds: ['a', 'c'] },
          {
            headers: {
              'X-Compleat-Undo': 'fold',
              'X-Compleat-Undo-Expires': new Date(Date.now() + 60000).toISOString(),
              'X-Compleat-Undo-Collections': id,
            },
          },
        );
        expect(rows()).toEqual([['b', 5]]);
        expect(active().pageData!.total).toBe(1);
        expect(active().pageData!.totalRows).toBe(1);
        expect(active().pageData!.matchingCopies).toBe(7);
        expect(active().pageData!.setOptions).toEqual([allSets]);
        expect(current!.pendingCardUpdates).toEqual({});
        expect(pageQueries()).toHaveSize(0);
        undo.undo(undo.offer()!);
        http.expectOne('/api/collections/undo/fold').flush(null);
        await Promise.resolve();
        read().flush(initial);
        expect(active()).toEqual(initial as never);
        plus();
        saved(3);
        expect(rows()).toEqual([
          ['a', 3],
          ['b', 1],
          ['c', 1],
        ]);
      } finally {
        clearAuth();
        undo.hide();
      }
    });

    it('retires queued edits for a folded row without losing the next edit to the survivor', () => {
      load(beforeFold);
      plus();
      plus();
      fold();
      expect(rows()).toEqual([['b', 4]]);
      expect(current!.pendingWrites).toEqual({});
      expect(current!.pendingCardUpdates).toEqual({});
      plus('b');
      write('b').flush({ ...folded, quantity: 5, summary });
      expect(rows()).toEqual([['b', 5]]);
      expect(pageQueries().length).toBe(0);
    });

    it('keeps a pending survivor edit and rolls a refusal back to the folded counts', async () => {
      load(beforeFold);
      plus();
      plus('b');
      fold();
      expect(rows()).toEqual([['b', 2]]);
      expect(current!.pendingCardUpdates).toEqual({ b: 1 });
      expect(active().pageData!.valuation.copies).toBe(6);
      write('b').flush(null, fail);
      expect(rows()).toEqual([['b', 4]]);
      await Promise.resolve();
      read().flush({ ...beforeFold, cards: [folded] });
    });

    for (const query of [
      filtered,
      { ...base, sort: 'price' },
      { ...base, group: 'set' },
      { ...base, groupSameCard: true },
    ]) {
      it('drops the folded row but refreshes the server order for ' + JSON.stringify(query), () => {
        load(beforeFold);
        TestBed.inject(CollectionQueryState).set(id, query);
        plus();
        fold();
        expect(rows()).toEqual([['b', 4]]);
        const next = read();
        expect(next.request.body).toEqual(query);
        next.flush(page(0, 4));
      });
    }

    it('refreshes if any removed id is missing instead of subtracting a partial delta', () => {
      load(beforeFold);
      plus();
      write().flush({ ...folded, removedIds: ['a', 'off-page'] });
      expect(rows()).toEqual([['b', 4]]);
      expect(active().pageData!.valuation).toEqual(beforeFold.pageData.valuation);
      read().flush(page(0, 4));
    });

    it('refreshes when the survivor was on another page without inventing its old quantity', () => {
      load(page(2, 0));
      plus();
      fold();
      expect(rows()).toEqual([]);
      expect(active().pageData!.valuation).toEqual(summary.valuation);
      read().flush(page(0, 4));
    });

    for (const before of [true, false]) {
      it(
        'discards a read arriving ' + (before ? 'before' : 'after') + ' the add answer',
        async () => {
          refresh();
          const old = read();
          add();
          if (before) stale(old);
          http.expectOne(cards).flush(added);
          if (!before) stale(old);
          expect(rows()).toEqual([
            ['a', 1],
            ['b', 1],
            ['c', 4],
          ]);
          expect(active().pageData!.total).toBe(102);
          await Promise.resolve();
          read().flush(page(1, 4));
          expect(active().pageData!.matchingCopies).toBe(5);
        },
      );
    }

    it('waits for the last of a quantity edit and an add and resyncs once on failure', async () => {
      plus();
      add();
      refresh();
      saved(2);
      await Promise.resolve();
      expect(pageQueries()).toHaveSize(0);
      http.expectOne(cards).flush(null, fail);
      await Promise.resolve();
      read().flush(page(2));
      expect(rows()).toEqual([
        ['a', 2],
        ['b', 1],
      ]);
    });

    it('keeps the older removal counted across reopening without blocking another binder', async () => {
      remove('a');
      actions.next(CollectionActions.leaveCollection({ id }));
      load({ ...page(), id: 'other' });
      actions.next(CollectionActions.refreshCollection({ id: 'other' }));
      http.expectOne('/api/collections/other/query').flush({ ...page(), id: 'other' });
      load(page());
      remove('b');
      refresh();
      write().flush({ removedIds: ['a'], rows: [], summary });
      await Promise.resolve();
      expect(pageQueries()).toHaveSize(0);
      write('b').flush({ removedIds: ['b'], rows: [], summary });
      await Promise.resolve();
      read().flush(page(0, 0));
      expect(rows()).toEqual([]);
    });

    it('reads at 15 seconds even with a stuck write and applies the late answer', fakeAsync(() => {
      plus();
      refresh();
      tick(14999);
      expect(pageQueries()).toHaveSize(0);
      tick(1);
      read().flush(page());
      saved(3);
      expect(rows()).toEqual([
        ['a', 3],
        ['b', 1],
      ]);
      expect(active().pageData!.totalRows).toBe(3);
    }));

    it('keeps the original deadline across filter changes and reads immediately once overdue', fakeAsync(() => {
      plus();
      refresh();
      tick(10000);
      refresh(filtered);
      tick(4999);
      expect(pageQueries()).toHaveSize(0);
      tick(1);
      const latest = read();
      expect(latest.request.body.colors).toEqual(['U']);
      latest.flush(page(2));
      tick(1000);
      refresh();
      read().flush(page(3));
      saved(4);
      expect(rows()).toEqual([
        ['a', 4],
        ['b', 1],
      ]);
    }));

    for (const later of ['add', 'location deletion']) {
      it(`gives a later ${later} its own 15 seconds while the first write is stuck`, fakeAsync(() => {
        plus();
        refresh();
        // The later fallback must fire before the first write times out at 20 seconds.
        tick(4000);
        const finish = startWrite(later);
        tick(14999);
        expect(pageQueries()).toHaveSize(0);
        tick(1);
        read().flush(page(3));
        expect(active().pageData!.matchingCopies).toBe(4);
        saved(2);
        finish();
      }));
    }

    it('cancels an in-flight refresh on leave and ignores refreshes until reopened', fakeAsync(() => {
      refresh();
      const old = read();
      actions.next(CollectionActions.leaveCollection({ id }));
      stale(old);
      refresh();
      tick();
      expect(pageQueries()).toHaveSize(0);
      expect(out).toEqual([]);
      load(page());
      refresh();
      read().flush(page(3));
      expect(active().cards[0].quantity).toBe(3);
    }));

    it('never resumes a waiting refresh after leaving and reopening the same collection', fakeAsync(() => {
      actions.next(CollectionActions.writeStarted({ ids: [id] }));
      refresh();
      actions.next(CollectionActions.leaveCollection({ id }));
      load(page());
      tick(15000);
      actions.next(CollectionActions.writeFinished({ ids: [id] }));
      tick();
      expect(pageQueries()).toHaveSize(0);
      expect(out).toEqual([]);
    }));

    it('replaces the fallback read when one of two overdue writes finishes', fakeAsync(() => {
      const ids = [id];
      actions.next(CollectionActions.writeStarted({ ids }));
      actions.next(CollectionActions.writeStarted({ ids }));
      refresh();
      tick(15000);
      const old = read();
      actions.next(CollectionActions.writeFinished({ ids }));
      stale(old);
      read().flush(page(4));
      expect(active().cards[0].quantity).toBe(4);
      actions.next(CollectionActions.writeFinished({ ids }));
    }));

    it('cancels a timeout read if another write begins while the first is stuck', fakeAsync(() => {
      plus();
      refresh();
      tick(15000);
      const old = read();
      add();
      stale(old);
      http.expectNone(cards);
      saved(2);
      http.expectOne(cards).flush(added);
      expect(active().cards.map((c) => c.id)).toEqual(['a', 'b', 'c']);
      tick();
      read().flush(page(2));
      expect(active().pageData!.matchingCopies).toBe(3);
    }));

    it('does not hold an unrelated page, but holds the destination when opened mid-add', async () => {
      add('other');
      refresh();
      read().flush(page(2));
      expect(rows()).toEqual([
        ['a', 2],
        ['b', 1],
      ]);
      load({ ...page(), id: 'other' });
      actions.next(CollectionActions.refreshCollection({ id: 'other' }));
      expect(pageQueries()).toHaveSize(0);
      http.expectOne('/api/collections/other/cards').flush(added);
      await Promise.resolve();
      http.expectOne('/api/collections/other/query').flush({ ...page(3), id: 'other' });
      expect(active().pageData!.matchingCopies).toBe(4);
    });

    for (const kind of ['move', 'move many', 'merge']) {
      for (const target of [false, true]) {
        const collectionId = target ? 'other' : id;
        const targetCollectionId = target ? id : 'other';
        const transfer = () => {
          const targetName = 'Destination';
          const path = '/api/collections/' + collectionId + '/cards/';
          if (kind === 'merge') {
            actions.next(
              CollectionActions.mergeCollections({
                sourceCollectionId: collectionId,
                targetCollectionId,
                targetName,
                deleteSource: false,
              }),
            );
            return http.expectOne('/api/collections/' + targetCollectionId + '/merge');
          }
          if (kind === 'move') {
            actions.next(
              CollectionActions.moveCard({
                collectionId,
                cardId: 'a',
                cardName: 'Bolt',
                targetName,
                request: { targetCollectionId },
              }),
            );
            return http.expectOne(path + 'a/move');
          }
          actions.next(
            CollectionActions.moveCards({
              collectionId,
              cardIds: ['a'],
              targetName,
              targetCollectionId,
            }),
          );
          return http.expectOne(path + 'move');
        };
        const side = target ? 'target' : 'source';
        it(kind + ' cancels an older ' + side + ' read and resumes once', async () => {
          refresh();
          const old = read();
          const request = transfer();
          expect(old.cancelled).toBeTrue();
          request.flush(
            kind === 'merge'
              ? {
                  target: { id: targetCollectionId },
                  sourceDeleted: false,
                  cardsMoved: 1,
                  cardsFolded: 0,
                  copiesTransferred: 1,
                }
              : {
                  target: row,
                  sourceRemainder: null,
                  removedCardIds: ['a'],
                  copiesTransferred: 1,
                  summary,
                },
          );
          if (!old.cancelled) old.flush(page(9));
          if (!target && kind !== 'merge') {
            expect(rows()).toEqual([['b', 1]]);
            expect(active().pageData!.total).toBe(100);
          }
          listReads().forEach((r) => r.flush([]));
          await Promise.resolve();
          read().flush(page(target ? 2 : 0));
          expect(active().pageData!.matchingCopies).toBe(target ? 3 : 1);
        });
        it(kind + ' holds a ' + side + ' refresh until failure', async () => {
          const request = transfer();
          refresh();
          expect(pageQueries()).toHaveSize(0);
          request.flush(null, fail);
          await Promise.resolve();
          read().flush(page(3));
          expect(rows()).toEqual([
            ['a', 3],
            ['b', 1],
          ]);
        });
      }
    }

    for (const action of ['remove', 'tag', 'untag', 'location', 'condition'] as const) {
      it('keeps the bulk ' + action + ' result over an older answer', async () => {
        const tools = TestBed.createComponent(CollectionBulkToolsComponent).componentInstance;
        tools.collectionId = id;
        tools.selectedIds = new Set(['a']);
        tools.changed.subscribe((result) =>
          actions.next(CollectionActions.bulkEditSuccess({ collectionId: id, result: result! })),
        );
        refresh();
        const old = read();
        if (action === 'remove') tools.confirmRemove();
        else {
          tools.action = action;
          tools.tag = 'Trade';
          tools.selectedTags = ['Trade'];
          tools.locationId = 'shelf';
          tools.apply();
        }
        const changed = {
          ...row,
          tags: action === 'untag' ? [] : ['Trade'],
          storageLocationId: 'shelf',
          condition: 'NM',
        };
        const removed = action === 'remove';
        http.expectOne(cards + '/bulk').flush({
          affected: 1,
          changes: { rows: removed ? [] : [changed], removedIds: removed ? ['a'] : [], summary },
        });
        stale(old);
        expect(active().cards[0]).toEqual(
          jasmine.objectContaining(removed ? { id: 'b' } : changed),
        );
        expect(active().pageData!.total).toBe(removed ? 100 : 101);
        await Promise.resolve();
        read().flush({ ...page(), cards: removed ? [] : [changed] });
        expect(active().cards.map((c) => c.id)).toEqual(removed ? [] : ['a']);
      });
    }

    it('coalesces the bulk success refresh with a waiting refresh', async () => {
      const tools = TestBed.createComponent(CollectionBulkToolsComponent).componentInstance;
      tools.collectionId = id;
      tools.selectedIds = new Set(['a']);
      tools.changed.subscribe(() => refresh());
      tools.confirmRemove();
      refresh();
      expect(pageQueries()).toHaveSize(0);
      http.expectOne(cards + '/bulk').flush({ affected: 1 });
      await Promise.resolve();
      read().flush(page(0));
      expect(rows()).toEqual([['b', 1]]);
    });

    it('waits for the details Save before reading the new tag and location', async () => {
      const details = TestBed.createComponent(CollectionMetadataComponent).componentInstance;
      details.collectionId = id;
      details.rowId = 'a';
      details.loaded.set(true);
      details.tags = ['Trade'];
      details.canFile = true;
      details.locationDraft = 'shelf';
      details.save();
      refresh();
      expect(pageQueries()).toHaveSize(0);
      http.expectOne(cards + '/a/metadata').flush(null);
      await Promise.resolve();
      read().flush({ ...page(), cards: [{ ...row, tags: ['Trade'], storageLocationId: 'shelf' }] });
      expect(active().cards[0].tags).toEqual(['Trade']);
      expect(active().cards[0].storageLocationId).toBe('shelf');
    });

    const startImport = () => {
      const sheet = TestBed.createComponent(CollectionImportComponent).componentInstance;
      sheet.collectionId = id;
      sheet.preview.set({
        rows: [
          {
            status: 'matched',
            match: {
              scryfallId: 's',
              setCode: 'clb',
              name: 'Bolt',
              oracleId: 'o',
              collectorNumber: '1',
            },
            quantity: 3,
            finish: 'nonfoil',
            language: 'en',
          },
        ],
      } as never);
      sheet.commit();
    };

    const open = () => {
      actions.next(CollectionActions.loadCollection({ id }));
      return read();
    };
    const refreshes = () => out.filter((a) => a.type === CollectionActions.refreshCollection.type);
    const original = {
      ...page(),
      cards: [{ ...row, storageLocationId: 'shelf' }],
      pageData: { ...page().pageData, total: 1, totalRows: 1, matchingCopies: 1 },
    };
    const expectOriginal = () => {
      expect(current!.detailLoading).toBeFalse();
      expect(active().id).toBe(id);
      expect(rows()).toEqual([['a', 1]]);
      expect(active().pageData!.total).toBe(1);
      expect(active().pageData!.matchingCopies).toBe(1);
    };
    const startWrite = (kind: string) => {
      if (kind === 'move') {
        actions.next(
          CollectionActions.moveCard({
            collectionId: 'other',
            cardId: 'c',
            cardName: 'Bolt',
            targetName: 'Destination',
            request: { targetCollectionId: id },
          }),
        );
        const move = http.expectOne('/api/collections/other/cards/c/move');
        return () => {
          move.flush({ target: added, sourceRemainder: null, summary });
          listReads().forEach((r) => r.flush([]));
        };
      }
      if (kind === 'import') {
        startImport();
        return () =>
          http.expectOne('/api/collections/col-1/import').flush({
            created: 1,
            updated: 0,
            unchanged: 0,
            copies: 3,
          });
      }
      if (kind === 'location deletion') {
        TestBed.inject(StorageLocationsService).remove('shelf').subscribe();
        return () => http.expectOne('/api/storage-locations/shelf').flush(null);
      }
      add();
      return () => http.expectOne(cards).flush(added);
    };

    describe('opening a collection during a write', () => {
      for (const kind of ['move', 'add', 'import', 'location deletion']) {
        for (const startsFirst of [true, false]) {
          for (const endsFirst of [true, false]) {
            const order = (first: boolean) => (first ? 'before' : 'after');
            it(`opens immediately and refreshes once when ${kind} starts ${order(startsFirst)} load and ends ${order(endsFirst)} its answer`, async () => {
              const pending = startsFirst ? startWrite(kind) : null;
              actions.next(CollectionActions.leaveCollection({ id }));
              const first = open();
              const finish = pending ?? startWrite(kind);
              if (endsFirst) finish();
              first.flush(original);
              expectOriginal();
              expect(refreshes()).toEqual([CollectionActions.refreshCollection({ id })]);
              if (!endsFirst) {
                expect(pageQueries()).toHaveSize(0);
                finish();
              }
              await Promise.resolve();
              const fresh = read();
              if (kind === 'location deletion') {
                fresh.flush({ ...original, cards: [{ ...row, storageLocationId: null }] });
                expectOriginal();
                expect(active().cards[0].storageLocationId).toBeNull();
              } else {
                const quantity = kind === 'import' ? 3 : 4;
                fresh.flush({
                  ...original,
                  cards: [row, { ...row, id: 'c', quantity }],
                  pageData: {
                    ...original.pageData,
                    total: 2,
                    totalRows: 2,
                    matchingCopies: quantity + 1,
                  },
                });
                expect(rows()).toEqual([
                  ['a', 1],
                  ['c', quantity],
                ]);
                expect(active().pageData!.total).toBe(2);
                expect(active().pageData!.totalRows).toBe(2);
                expect(active().pageData!.matchingCopies).toBe(quantity + 1);
              }
              // A move that lands in the open page asks again. The ask replaces the waiting one,
              // so read() above still found a single request.
              expect(refreshes()).toHaveSize(kind === 'move' && !endsFirst ? 2 : 1);
            });
          }
        }
      }

      it('only reads once with no writes, past writes, or writes on another collection', async () => {
        open().flush(original);
        expectOriginal();
        add();
        http.expectOne(cards).flush(added);
        add('other');
        const first = open();
        http.expectOne('/api/collections/other/cards').flush(added);
        add('other');
        first.flush(original);
        http.expectOne('/api/collections/other/cards').flush(added);
        await Promise.resolve();
        expectOriginal();
        expect(refreshes()).toEqual([]);
      });

      it('detects a second completed write within a load and forgets both at logout', () => {
        add();
        http.expectOne(cards).flush(added);
        const first = open();
        add();
        http.expectOne(cards).flush({ ...added, quantity: 5 });
        first.flush(original);
        expectOriginal();
        expect(current).toEqual(jasmine.objectContaining({ writeNumbers: { [id]: 2 } }));
        read().flush(page(5));
        expect(rows()).toEqual([
          ['a', 5],
          ['b', 1],
        ]);
        expect(active().pageData!.matchingCopies).toBe(6);
        actions.next(AuthActions.logout());
        expect(current).toEqual(collectionReducer(undefined, { type: 'init' }));
      });
    });

    it('reads immediately on the first refresh exactly at the deadline', fakeAsync(() => {
      plus();
      tick(15000);
      refresh();
      read().flush(page(3));
      expect(active().pageData!.matchingCopies).toBe(4);
      saved(2);
    }));

    it('waits for the import sheet to commit its rows', async () => {
      startImport();
      refresh();
      expect(pageQueries()).toHaveSize(0);
      http
        .expectOne('/api/collections/col-1/import')
        .flush({ created: 0, updated: 1, unchanged: 0, copies: 3 });
      await Promise.resolve();
      read().flush(page(3));
      expect(rows()).toEqual([
        ['a', 3],
        ['b', 1],
      ]);
    });

    it('holds every collection for a storage location deletion, including a newly opened one', async () => {
      TestBed.inject(StorageLocationsService).remove('shelf').subscribe();
      load({ ...page(), id: 'other' });
      actions.next(CollectionActions.refreshCollection({ id: 'other' }));
      expect(pageQueries()).toHaveSize(0);
      http.expectOne('/api/storage-locations/shelf').flush(null);
      await Promise.resolve();
      http
        .expectOne('/api/collections/other/query')
        .flush({ ...page(), id: 'other', cards: [{ ...row, storageLocationId: null }] });
      expect(active().cards[0].storageLocationId).toBeNull();
    });

    for (const collections of [
      [id, 'other'],
      ['other', id],
    ]) {
      it(
        'coalesces Undo completion with a waiting read of the ' +
          (collections[0] === id ? 'source' : 'target'),
        async () => {
          saveAuth('token', 'Owner');
          const undo = TestBed.inject(CollectionUndoService);
          sub.add(undo.completed.subscribe(() => refresh()));
          try {
            undo.undo({
              token: 'undo',
              owner: 'Owner',
              collections,
              expires: Date.now() + 60000,
              kind: 'move',
            });
            refresh();
            expect(pageQueries()).toHaveSize(0);
            http.expectOne('/api/collections/undo/undo').flush(null);
            await Promise.resolve();
            read().flush(page(2));
            expect(rows()).toEqual([
              ['a', 2],
              ['b', 1],
            ]);
          } finally {
            clearAuth();
            undo.hide();
          }
        },
      );
    }

    const bulk = () =>
      TestBed.inject(CollectionMetadataApiService).bulk(id, ['a'], 'remove', null, null, null);
    for (const failed of [true, false]) {
      it(
        'holds only a subscribed bulk request through ' + (failed ? 'error' : 'unsubscribe'),
        async () => {
          const request = bulk();
          refresh();
          const old = read();
          const pending = request.subscribe({ error: () => undefined });
          stale(old);
          const post = http.expectOne(cards + '/bulk');
          if (failed) post.flush(null, fail);
          else pending.unsubscribe();
          await Promise.resolve();
          read().flush(page(4));
          expect(active().pageData!.matchingCopies).toBe(5);
        },
      );
    }

    it('lets an in-flight Undo finish after logout and clears busy', () => {
      saveAuth('token', 'Owner');
      const undo = TestBed.inject(CollectionUndoService);
      try {
        undo.undo({
          token: 'undo',
          owner: 'Owner',
          collections: [id, 'other'],
          expires: Date.now() + 60000,
          kind: 'move',
        });
        const request = http.expectOne('/api/collections/undo/undo');
        clearAuth();
        actions.next(AuthActions.logout());
        expect(undo.busy()).toBeTrue();
        expect(request.cancelled).toBeFalse();
        if (!request.cancelled) request.flush(null);
        expect(undo.busy()).toBeFalse();
      } finally {
        clearAuth();
        undo.hide();
      }
    });

    it("logout prevents a late completion releasing the new session's hold", async () => {
      bulk().subscribe();
      const previous = http.expectOne(cards + '/bulk');
      refresh();
      expect(pageQueries()).toHaveSize(0);
      actions.next(AuthActions.logout());
      load(page());
      refresh();
      read().flush(page(2));
      actions.next(CollectionActions.writeFinished({ ids: [id] }));
      expect(current!.pendingWrites).toBeUndefined();
      add();
      expect(previous.cancelled).toBeFalse();
      previous.flush({ affected: 1 });
      refresh();
      expect(pageQueries()).toHaveSize(0);
      http.expectOne(cards).flush(added);
      await Promise.resolve();
      read().flush(page(4));
      expect(rows()).toEqual([
        ['a', 4],
        ['b', 1],
      ]);
    });

    for (const [name, query] of [
      ['Clear', base],
      ['Next', { ...base, page: 2 }],
      ['sort', { ...base, sort: 'price' }],
    ] as const) {
      it(name + ' then + still loads the requested rows once after the write', async () => {
        load(page(1, 0));
        TestBed.inject(CollectionQueryState).set(id, filtered);
        refresh(query);
        const old = read();
        plus();
        expect(old.cancelled).toBeTrue();
        saved(2);
        await Promise.resolve();
        const fresh = read();
        expect(fresh.request.body).toEqual(query);
        fresh.flush(page(2, 1, query.page));
        expect(active().cards.map((c) => c.id)).toEqual(['a', 'b']);
        expect(active().pageData!.page).toBe(query.page);
        plus();
        saved(3);
        await Promise.resolve();
        expect(pageQueries()).toHaveSize(0);
      });
    }

    it('waits for + before loading the latest filter exactly once', async () => {
      plus();
      refresh();
      refresh(filtered);
      const early = pageQueries();
      expect(early).toHaveSize(0);
      for (const r of early) if (!r.cancelled) r.flush(page());
      expect(active().cards[0].quantity).toBe(2);
      expect(current!.pendingCardUpdates).toEqual({ a: 1 });
      saved(2);
      await Promise.resolve();
      const fresh = read();
      expect(fresh.request.body).toEqual(filtered);
      fresh.flush(page(2, 0));
      expect(active().pageData!.matchingCopies).toBe(2);
      expect(active().cards.map((c) => c.id)).toEqual(['a']);
    });

    it('keeps B pending when A fails and resyncs once after B', async () => {
      plus();
      plus('b');
      write().flush(null, fail);
      const early = pageQueries();
      expect(early).toHaveSize(0);
      for (const r of early) if (!r.cancelled) r.flush(page());
      expect(active().cards.map((c) => c.quantity)).toEqual([1, 2]);
      expect(current!.pendingCardUpdates).toEqual({ b: 1 });
      saved(2, 'b');
      await Promise.resolve();
      read().flush(page(1, 2));
      expect(current!.pendingCardUpdates).toEqual({});
    });

    for (const failure of [false, true]) {
      it(
        'waits for both removals, including a final ' + (failure ? 'failure' : 'success'),
        async () => {
          refresh();
          const old = read();
          remove('a');
          remove('b');
          expect(old.cancelled).toBeTrue();
          refresh();
          expect(pageQueries()).toHaveSize(0);
          write().flush({ removedIds: ['a'], rows: [], summary });
          await Promise.resolve();
          expect(pageQueries()).toHaveSize(0);
          if (failure) write('b').flush(null, fail);
          else write('b').flush({ removedIds: ['b'], rows: [], summary });
          await Promise.resolve();
          read().flush(page(0, failure ? 1 : 0));
          expect(active().cards.map((c) => c.id)).toEqual(failure ? ['b'] : []);
        },
      );
    }

    it('restarts a removal refetch interrupted by + and reports one failed read', async () => {
      remove('b');
      write('b').flush({ removedIds: ['b'], rows: [] });
      const old = read();
      plus();
      expect(old.cancelled).toBeTrue();
      saved(2);
      await Promise.resolve();
      read().flush(null, fail);
      plus();
      saved(3);
      await Promise.resolve();
      expect(out.filter((a) => a.type === CollectionActions.refreshCollectionFailure.type)).toEqual(
        [
          CollectionActions.refreshCollectionFailure({
            id,
            status: 500,
            message: 'The server had a fault. Try again in a moment.',
            queryNotice: null,
          }),
        ],
      );
    });

    for (const scenario of ['filtered', 'unfiltered', 'failed edit']) {
      it('keeps the next + accurate across an older refresh: ' + scenario, async () => {
        if (scenario !== 'unfiltered') TestBed.inject(CollectionQueryState).set(id, filtered);
        plus();
        saved(2);
        if (scenario === 'unfiltered') refresh();
        const old = read();
        plus();
        expect(old.cancelled).toBeTrue();
        if (!old.cancelled) old.flush(page(2));
        expect(current!.pendingCardUpdates).toEqual({ a: 1 });
        if (scenario === 'failed edit') {
          write().flush(null, fail);
          await Promise.resolve();
          read().flush(page(2, 0));
          expect(active().cards[0].quantity).toBe(2);
          expect(active().pageData!.matchingCopies).toBe(2);
        } else {
          plus();
          saved(3);
          await Promise.resolve();
          expect(pageQueries()).toHaveSize(0);
          const third = write();
          expect(third.request.body.quantity).toBe(row.quantity + 3);
          third.flush({ ...row, quantity: 4, summary });
          await Promise.resolve();
          read().flush(page(4));
          expect(active().cards[0].quantity).toBe(4);
        }
        expect(current!.pendingCardUpdates).toEqual({});
      });
    }

    it('ignores a late failure from another collection during a read', () => {
      refresh();
      const pending = read();
      actions.next(CollectionActions.removeCardFailure({ collectionId: 'col-2', error: 'failed' }));
      expect(pending.cancelled).toBeFalse();
      if (!pending.cancelled) pending.flush(page(3));
      expect(active().cards[0].quantity).toBe(3);
    });

    for (const leave of [
      CollectionActions.leaveCollection({ id }),
      CollectionActions.loadCollection({ id: 'col-2' }),
      AuthActions.logout(),
    ]) {
      it('drops the wait on ' + leave.type + ' and lets the next collection read', async () => {
        remove('a');
        refresh();
        expect(pageQueries()).toHaveSize(0);
        actions.next(leave);
        if (leave.type === CollectionActions.loadCollection.type) {
          http.expectOne('/api/collections/col-2/query').flush({ ...page(), id: 'col-2' });
        }
        const old = write();
        if (!old.cancelled) old.flush({ removedIds: ['a'], rows: [], summary });
        await Promise.resolve();
        expect(pageQueries()).toHaveSize(0);
        load({ ...page(), id: 'col-2' });
        actions.next(CollectionActions.refreshCollection({ id: 'col-2' }));
        http.expectOne('/api/collections/col-2/query').flush({ ...page(), id: 'col-2' });
        expect(active().id).toBe('col-2');
      });
    }
  });

  for (const [name, action, filter] of [
    [
      'add',
      CollectionActions.addCardSuccess({ collectionId: 'col-1', card: row as never, summary }),
      { colors: ['U'] },
    ],
    [
      'remove',
      CollectionActions.removeCardSuccess({ collectionId: 'col-1', cardId: 'a', summary }),
      { colors: ['U'] },
    ],
    [
      'finish change',
      CollectionActions.updateCardSuccess({
        collectionId: 'col-1',
        card: { ...row, quantityFoil: 1 } as never,
        summary,
      }),
      { finish: 'foil' },
    ],
  ] as const) {
    it('requests fresh matching copies after ' + name, () => {
      const query = { page: 1, pageSize: 100, ...filter };
      TestBed.inject(CollectionQueryState).set('col-1', query as never);
      actions.next(action);
      expect(pageQueries().map((q) => q.request.body)).toEqual([query]);
    });
  }
  for (const filter of [
    { types: ['Creature'] },
    { rarities: ['rare'] },
    { cmc: '0' },
    { set: 'neo' },
    { query: 'Mox' },
    { location: 'Shelf' },
    { tag: 'trade' },
    { language: 'en' },
    { condition: 'NM' },
    { duplicatesOnly: true },
  ]) {
    it(
      'keeps the active ' + Object.keys(filter)[0] + ' constraint when updating matching copies',
      () => {
        const query = { page: 1, pageSize: 100, ...filter };
        TestBed.inject(CollectionQueryState).set('col-1', query);
        actions.next(
          CollectionActions.removeCardSuccess({ collectionId: 'col-1', cardId: 'a', summary }),
        );
        expect(pageQueries().map((q) => q.request.body)).toEqual([query]);
      },
    );
  }
  const changes: [string, Action, string, string, Record<string, unknown>][] = [
    [
      'an add',
      CollectionActions.addCard({ collectionId: 'col-1', request: { oracleId: 'o' } }),
      'POST',
      '/api/collections/col-1/cards',
      { ...row, summary },
    ],
    [
      'a quantity or notes edit',
      CollectionActions.updateCard({
        row,
        collectionId: 'col-1',
        cardId: 'a',
        request: { quantity: 2, quantityFoil: 0 },
      }),
      'PUT',
      '/api/collections/col-1/cards/a',
      { ...row, quantity: 2, summary },
    ],
    [
      'a remove',
      CollectionActions.removeCard({ row, collectionId: 'col-1', cardId: 'a' }),
      'DELETE',
      '/api/collections/col-1/cards/a' + checked,
      { rows: [], removedIds: ['a'], summary },
    ],
    [
      'a move',
      CollectionActions.moveCard({
        collectionId: 'col-1',
        cardId: 'a',
        request: { targetCollectionId: 'col-2' },
        targetName: 'Other',
        cardName: 'Lightning Bolt',
      }),
      'POST',
      '/api/collections/col-1/cards/a/move',
      { target: row, sourceRemainder: null, summary },
    ],
    [
      'a multi-select move',
      CollectionActions.moveCards({
        collectionId: 'col-1',
        cardIds: ['a'],
        targetCollectionId: 'col-2',
        targetName: 'Other',
      }),
      'POST',
      '/api/collections/col-1/cards/move',
      { cardsMoved: 1, cardsFolded: 0, copiesTransferred: 1, removedCardIds: ['a'], summary },
    ],
  ];

  for (const [name, action, method, url, body] of changes) {
    it(`sends ${name} as one request and does not refetch the page`, () => {
      actions.next(action);
      const write = http.expectOne(url);
      expect(write.request.method).toBe(method);
      write.flush(body);
      expect(pageQueries().length).toBe(0);
    });

    it(`refetches the page once after ${name} when the answer has no totals`, () => {
      actions.next(action);
      const legacy = { ...body };
      delete legacy['summary'];
      http.expectOne(url).flush(legacy);
      expect(pageQueries().length).toBe(1);
    });
  }

  it('ends on the newest row when two quick adds of one card are answered newest first', () => {
    const url = '/api/collections/col-1/cards';
    const add = CollectionActions.addCard({ collectionId: 'col-1', request: { oracleId: 'o' } });
    actions.next(add);
    actions.next(add);
    // The server holds one copy and each add it receives makes one more. Whatever is in
    // flight, the newest request is answered first.
    let held = 1;
    const arrived = () => http.match(url).map((request) => ({ request, quantity: ++held }));
    let open = arrived();
    while (open.length) {
      const { request, quantity } = open.pop()!;
      request.flush({
        ...row,
        quantity,
        summary: { ...summary, valuation: { ...summary.valuation, copies: quantity } },
      });
      open = open.concat(arrived());
    }
    const applied = out.filter(
      (a) => a.type === CollectionActions.addCardSuccess.type,
    ) as ReturnType<typeof CollectionActions.addCardSuccess>[];
    expect(applied.map((a) => a.card.quantity)).toEqual([2, 3]);
    expect(applied[applied.length - 1].summary?.valuation.copies).toBe(3);
  });

  const listReads = () => http.match((r) => r.method === 'GET' && r.url === '/api/collections');
  const move = (targetCollectionId: string) => {
    actions.next(
      CollectionActions.moveCard({
        collectionId: 'col-1',
        cardId: 'a',
        request: { targetCollectionId },
        targetName: 'Other',
        cardName: 'Lightning Bolt',
      }),
    );
    http
      .expectOne('/api/collections/col-1/cards/a/move')
      .flush({ target: row, sourceRemainder: null, summary });
  };

  // MtgEngine#441: a move says what moved where once, in the undo banner, and never also in
  // a toast that covers the header's way back to Collections.
  it('names the card and destination of a single move in its undo banner, with no toast', () => {
    const accept = spyOn(TestBed.inject(CollectionUndoService), 'accept');
    move('col-2');
    expect(accept.calls.mostRecent().args[2]).toBe('Moved Lightning Bolt to Other');
    expect(out.some((a) => a.type === CollectionActions.moveCardSuccess.type)).toBeTrue();
    expect(toast.show).not.toHaveBeenCalled();
  });

  it('shows no toast beside the undo banner after a bulk move', () => {
    moveMany('col-2');
    expect(out.some((a) => a.type === CollectionActions.moveCardsSuccess.type)).toBeTrue();
    expect(toast.show).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('still confirms a merge in a toast', () => {
    actions.next(
      CollectionActions.mergeCollectionsSuccess({
        sourceCollectionId: 'col-1',
        targetName: 'Other',
        result: { cardsMoved: 1, cardsFolded: 1, copiesTransferred: 3 } as never,
      }),
    );
    expect(toast.show).toHaveBeenCalledOnceWith('Merged 3 copies (2 cards) into Other', 'success');
    actions.next(
      CollectionActions.mergeCollectionsSuccess({
        sourceCollectionId: 'col-1',
        targetName: 'Other',
        result: { cardsMoved: 1, cardsFolded: 0, copiesTransferred: 1 } as never,
      }),
    );
    expect(toast.show.calls.mostRecent().args).toEqual([
      'Merged 1 copy (1 card) into Other',
      'success',
    ]);
  });

  it('does not re-read the collection list after a move into a collection it lists', () => {
    move('col-2');
    expect(listReads().length).toBe(0);
  });

  it('reads the list once after a move into a collection it does not list yet', () => {
    move('made-in-the-dialog');
    expect(listReads().length).toBe(1);
  });

  it('reads the list after a move answers for a collection that is no longer open', () => {
    state.next({
      collection: {
        activeCollection: { id: 'col-2', cards: [], pageData: { page: 1, total: 0 } },
        collections: [{ id: 'col-1' }, { id: 'col-2' }],
        pendingCardUpdates: {},
      },
    });
    move('col-2');
    expect(listReads().length).toBe(1);
  });

  // MtgEngine#339: a bulk move follows the single-move rule, so it is one request too.
  const moveMany = (targetCollectionId: string, cardIds = ['a', 'b']) => {
    actions.next(
      CollectionActions.moveCards({
        collectionId: 'col-1',
        cardIds,
        targetCollectionId,
        targetName: 'Other',
      }),
    );
    const move = http.expectOne('/api/collections/col-1/cards/move');
    expect(move.request.body).toEqual({ targetCollectionId, cardIds });
    move.flush({
      cardsMoved: cardIds.length,
      cardsFolded: 0,
      copiesTransferred: cardIds.length,
      removedCardIds: cardIds,
      summary,
    });
  };

  it('sends one request for a bulk move into a collection it lists', () => {
    const accept = spyOn(TestBed.inject(CollectionUndoService), 'accept');
    moveMany('col-2');
    expect(accept.calls.mostRecent().args[2]).toBe('Moved 2 cards to Other');
    expect(listReads().length).toBe(0);
    expect(pageQueries().length).toBe(0);
    http.verify();
  });

  it('identifies the affected binder and provides a readable reason on move failure', () => {
    actions.next(
      CollectionActions.moveCards({
        collectionId: 'col-1',
        cardIds: ['a'],
        targetCollectionId: 'col-2',
        targetName: 'Other',
      }),
    );
    http
      .expectOne('/api/collections/col-1/cards/move')
      .flush({ detail: 'Choose another destination.' }, { status: 409, statusText: 'Conflict' });
    expect(out).toContain(
      CollectionActions.moveCardsFailure({
        collectionId: 'col-1',
        targetCollectionId: 'col-2',
        error: 'Choose another destination.',
      }),
    );
  });
  const movedWithSeen = () => {
    const seen = [{ board: 'main', quantity: 2, quantityFoil: 0, quantityEtched: 0 }];
    actions.next(
      CollectionActions.moveCards({
        collectionId: 'col-1',
        cardIds: ['a'],
        targetCollectionId: 'col-2',
        targetName: 'Other',
        ...({ seen } as object),
      }),
    );
    const move = http.expectOne('/api/collections/col-1/cards/move');
    expect(move.request.body).toEqual({ targetCollectionId: 'col-2', cardIds: ['a'], seen });
    return move;
  };
  for (const [status, detail] of [
    [409, 'Some cards changed. Reload and try again.'],
    [404, 'One or more selected cards are no longer in this collection.'],
  ] as const) {
    it(`leaves the page as it was after a ${status} bulk move, for Reload to read (#997)`, () => {
      movedWithSeen().flush({ detail }, { status, statusText: 'Refused' });
      expect(out).toContain(
        jasmine.objectContaining({ error: detail, stale: true }) as unknown as Action,
      );
      expect(out.map((a) => a.type)).not.toContain(CollectionActions.refreshCollection.type);
    });
  }
  it('still reads the collection again after another bulk move failure (#997)', () => {
    movedWithSeen().flush({}, { status: 500, statusText: 'Down' });
    expect(out.map((a) => a.type)).toContain(CollectionActions.refreshCollection.type);
  });

  it('uses a singular Undo label for one selected row', () => {
    const accept = spyOn(TestBed.inject(CollectionUndoService), 'accept');
    moveMany('col-2', ['a']);
    expect(accept.calls.mostRecent().args[2]).toBe('Moved 1 card to Other');
  });
  it('names the target of a bulk move on its success, for the list counts', () => {
    moveMany('col-2');
    const done = out.find((a) => a.type === CollectionActions.moveCardsSuccess.type);
    expect(done).toEqual(jasmine.objectContaining({ targetCollectionId: 'col-2' }));
  });

  it('reads the list once after a bulk move into a collection it does not list yet', () => {
    moveMany('made-in-the-dialog');
    expect(listReads().length).toBe(1);
  });

  it('still reads the list after a merge', () => {
    actions.next(
      CollectionActions.mergeCollectionsSuccess({
        sourceCollectionId: 'col-2',
        result: {
          cardsMoved: 1,
          cardsFolded: 0,
          copiesTransferred: 1,
          sourceDeleted: false,
          target: { id: 'col-1', cards: [] },
        } as never,
        targetName: 'Other',
      }),
    );
    expect(listReads().length).toBe(1);
  });

  // The last row on page 2 went: the server clamps the page index and fills the page.
  it('refetches once when a change empties the page while rows still match', () => {
    state.next({
      collection: {
        activeCollection: { id: 'col-1', cards: [], pageData: { page: 2, total: 20 } },
        pendingCardUpdates: {},
      },
    });
    actions.next(CollectionActions.removeCard({ row, collectionId: 'col-1', cardId: 'a' }));
    http
      .expectOne('/api/collections/col-1/cards/a' + checked)
      .flush({ rows: [], removedIds: ['a'], summary });
    expect(pageQueries().length).toBe(1);
  });

  it('does not refetch an empty page when nothing matches any more', () => {
    state.next({
      collection: {
        activeCollection: { id: 'col-1', cards: [], pageData: { page: 1, total: 0 } },
        pendingCardUpdates: {},
      },
    });
    actions.next(CollectionActions.removeCard({ row, collectionId: 'col-1', cardId: 'a' }));
    http
      .expectOne('/api/collections/col-1/cards/a' + checked)
      .flush({ rows: [], removedIds: ['a'], summary });
    expect(pageQueries().length).toBe(0);
  });

  it('passes the totals of a remove to the store, from the DELETE answer', () => {
    actions.next(CollectionActions.removeCard({ row, collectionId: 'col-1', cardId: 'a' }));
    http
      .expectOne('/api/collections/col-1/cards/a' + checked)
      .flush({ rows: [], removedIds: ['a'], summary });
    expect(out).toContain(
      CollectionActions.removeCardSuccess({ collectionId: 'col-1', cardId: 'a', summary }),
    );
  });

  // An API from before MtgEngine#115 answers a remove with 204 and no body.
  it('treats a remove answered with no body as done and refetches the page', () => {
    actions.next(CollectionActions.removeCard({ row, collectionId: 'col-1', cardId: 'a' }));
    http
      .expectOne('/api/collections/col-1/cards/a' + checked)
      .flush(null, { status: 204, statusText: '' });
    expect(out.map((a) => a.type)).not.toContain(CollectionActions.removeCardFailure.type);
    expect(out).toContain(
      CollectionActions.removeCardSuccess({ collectionId: 'col-1', cardId: 'a', summary: null }),
    );
    expect(pageQueries().length).toBe(1);
  });

  // The page closed (or never had page data) before the answer came: nothing to refetch, and
  // the effect must keep running for the next change.
  for (const [name, active] of [
    ['no collection is open', null],
    ['the open collection has no page data', { id: 'col-1', cards: [] }],
  ] as const) {
    it(`does not refetch when ${name}, and keeps handling later changes`, () => {
      state.next({ collection: { activeCollection: active, pendingCardUpdates: {} } });
      for (const cardId of ['a', 'b']) {
        actions.next(
          CollectionActions.removeCard({
            row: { ...row, id: cardId },
            collectionId: 'col-1',
            cardId,
          }),
        );
        http
          .expectOne(`/api/collections/col-1/cards/${cardId}` + checked)
          .flush({ rows: [], removedIds: [cardId], summary });
      }
      expect(pageQueries().length).toBe(0);
      expect(out.filter((a) => a.type === CollectionActions.removeCardSuccess.type).length).toBe(2);
    });
  }

  it('keeps the totals off the row it stores for an add or an edit', () => {
    actions.next(CollectionActions.addCard({ collectionId: 'col-1', request: { oracleId: 'o' } }));
    http.expectOne('/api/collections/col-1/cards').flush({ ...row, summary });
    actions.next(
      CollectionActions.updateCard({
        row,
        collectionId: 'col-1',
        cardId: 'a',
        request: { quantity: 2, quantityFoil: 0 },
      }),
    );
    http.expectOne('/api/collections/col-1/cards/a').flush({ ...row, quantity: 2, summary });
    expect(out).toContain(
      CollectionActions.addCardSuccess({ collectionId: 'col-1', card: row as never, summary }),
    );
    expect(out).toContain(
      CollectionActions.updateCardSuccess({
        collectionId: 'col-1',
        card: { ...row, quantity: 2 } as never,
        summary,
      }),
    );
  });

  it('still refetches the page after a merge, which answers without totals', () => {
    actions.next(
      CollectionActions.mergeCollections({
        targetCollectionId: 'col-1',
        sourceCollectionId: 'col-2',
        deleteSource: false,
        targetName: 'Mine',
      }),
    );
    http.expectOne('/api/collections/col-1/merge').flush({
      cardsMoved: 1,
      cardsFolded: 0,
      copiesTransferred: 1,
      sourceDeleted: false,
      target: { id: 'col-1', cards: [] },
    });
    expect(pageQueries().length).toBe(1);
  });

  it('still refetches the page after a rename, which answers without totals', () => {
    actions.next(
      CollectionActions.updateCollectionMeta({
        id: 'col-1',
        name: 'Renamed',
        description: null,
        coverUri: null,
      }),
    );
    http.expectOne('/api/collections/col-1').flush({ id: 'col-1', name: 'Renamed', cards: [] });
    expect(pageQueries().length).toBe(1);
  });
});
