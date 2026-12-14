import { HttpErrorResponse } from '@angular/common/http';
import { Actions, getEffectsMetadata } from '@ngrx/effects';
import { Action } from '@ngrx/store';
import { BehaviorSubject, Subject, Subscription, map, throwError } from 'rxjs';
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
    const store = { select: (selector: (s: unknown) => unknown) => state.pipe(map(selector)) };
    effects = new CollectionEffects(
      new Actions(actions),
      api as never,
      toast as never,
      store as never,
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

  it("carries a 400's first field error, which model validation sends in place of a detail", () => {
    const notice = refused(400, {
      title: 'One or more validation errors occurred.',
      errors: { Query: ['The field Query must be a string with a maximum length of 200.'] },
    });
    expect(notice).toBe('The field Query must be a string with a maximum length of 200.');
  });

  it("carries a 429's detail", () => {
    expect(refused(429, { title: 'Too Many Requests', detail: 'Wait 3 seconds.' })).toBe(
      'Wait 3 seconds.',
    );
  });

  it('says too many requests for a bare 429', () => {
    expect(refused(429, null)).toBe('Too many requests — please wait a moment');
  });

  it('says the search was refused for a bare 400', () => {
    expect(refused(400, null)).toBe('The server refused this search.');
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
