import { createSelector } from '@ngrx/store';
import { AppState } from '..';
import { CollectionState } from './collection.reducer';
import { CollectionReadFailure } from './collection.actions';

const selectCollectionState = (state: AppState) => state.collection as CollectionState;

export const selectCollections = createSelector(selectCollectionState, (s) => s.collections);

export const selectActiveCollection = createSelector(
  selectCollectionState,
  (s) => s.activeCollection,
);

/** Collections whose delete is still in flight. */
export const selectDeletingCollectionIds = createSelector(
  (state: AppState) => selectCollectionState(state).deletingIds,
  (ids): ReadonlySet<string> => new Set(ids ?? []),
);

export const selectCollectionsLoading = createSelector(selectCollectionState, (s) => s.listLoading);

/** Why the collection list failed to load, or null. */
export const selectCollectionError = createSelector(selectCollectionState, (s) => s.listError);

export const selectActiveCollectionLoading = createSelector(
  selectCollectionState,
  (s) => s.detailLoading,
);

export const selectActiveCollectionError = createSelector(
  selectCollectionState,
  (s) => s.detailError,
);

/**
 * Which one of the list page's states is showing. Collections already on screen win over
 * a refresh in flight and over an error: the grid stays put, and a failed refresh toasts.
 */
export type CollectionListView = 'failed' | 'loading' | 'empty' | 'ready';

export const selectCollectionListView = createSelector(
  selectCollections,
  selectCollectionsLoading,
  selectCollectionError,
  (collections, loading, error): CollectionListView =>
    error && !collections.length
      ? 'failed'
      : loading && !collections.length
        ? 'loading'
        : collections.length
          ? 'ready'
          : 'empty',
);

/** Why the server refused this collection's last query, or '' — never another collection's. */
export const selectCollectionQueryNotice = (id: string) =>
  createSelector(selectCollectionState, (s) =>
    s.queryNotice?.id === id ? s.queryNotice.message : '',
  );

/** The detail load as one collection's page sees it: a failure for another id is not ours. */
export interface CollectionDetailLoad {
  loading: boolean;
  failure: CollectionReadFailure | null;
}

export const selectCollectionDetailLoad = (id: string) =>
  createSelector(
    selectActiveCollectionLoading,
    selectActiveCollectionError,
    (loading, error): CollectionDetailLoad => ({
      loading,
      failure:
        error?.id === id
          ? {
              status: error.status,
              message: error.message,
              ...(error.kind && { kind: error.kind }),
            }
          : null,
    }),
  );
