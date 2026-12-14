import { HttpErrorResponse } from '@angular/common/http';
import { Actions, getEffectsMetadata } from '@ngrx/effects';
import { Action } from '@ngrx/store';
import { BehaviorSubject, Subject, Subscription, map, of, throwError } from 'rxjs';
import { CollectionEffects } from './collection.effects';
import { CollectionActions } from './collection.actions';
import { CollectionDto } from '../../models/card.models';

// Load failures carry the HTTP status, not a sentence: the page decides what to say (a 404
// is "not found", anything else is "didn't load"), and a failed background refresh must
// not be mistaken for a failed first load.
interface StoreShape {
  collection: { activeCollection: unknown; collections: CollectionDto[] };
}

describe('CollectionEffects — load failures', () => {
  let actions: Subject<Action>;
  let api: jasmine.SpyObj<{ getCollections: () => unknown; getCollection: () => unknown }>;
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
    api = jasmine.createSpyObj('api', ['getCollections', 'getCollection']);
    toast = { error: jasmine.createSpy('error'), show: jasmine.createSpy('show') };
    state = new BehaviorSubject<StoreShape>({
      collection: { activeCollection: null, collections: [] },
    });
    router = { url: '/collection' };
    const store = { select: (selector: (s: unknown) => unknown) => state.pipe(map(selector)) };
    effects = new CollectionEffects(
      new Actions(actions),
      api as never,
      toast as never,
      store as never,
      router as never,
    );
  });

  afterEach(() => sub?.unsubscribe());

  const collect = (stream: { subscribe: (fn: (a: Action) => void) => Subscription }) => {
    const out: Action[] = [];
    sub = stream.subscribe((a) => out.push(a));
    return out;
  };

  it('reports the HTTP status of a failed list load', () => {
    api.getCollections.and.returnValue(throwError(() => new HttpErrorResponse({ status: 503 })));
    const out = collect(effects.loadCollections$);
    actions.next(CollectionActions.loadCollections());
    expect(out).toEqual([CollectionActions.loadCollectionsFailure({ status: 503 })]);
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
      CollectionActions.refreshCollectionFailure({ id: 'col-1', status: 500, queryNotice: null }),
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
      'Too many searches. Wait a moment and try again.',
    );
  });

  it("carries a 429's detail", () => {
    expect(refused(429, { title: 'Too Many Requests', detail: 'Wait 3 seconds.' })).toBe(
      'Wait 3 seconds.',
    );
  });

  it('says too many searches for a bare 429', () => {
    expect(refused(429, null)).toBe('Too many searches. Wait a moment and try again.');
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

// The label is what the undo banner announces; the id on the failure is what lets the reducer
// take the tile out of its pending state (MtgEngine#27).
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
