import { inject } from '@angular/core';
import { ScannedActionsSubject, Store } from '@ngrx/store';
import { defer, finalize, MonoTypeOperatorFunction, NEVER, scan, shareReplay } from 'rxjs';
import type { AppState } from '..';
import type { CollectionSummary } from '../../models/card.models';
import { sessionChanges } from '../session-boundary';
import { ALL_COLLECTIONS, CollectionActions } from './collection.actions';
import type { CollectionState } from './collection.reducer';

export function writesFor(state: CollectionState, id: string) {
  const total = (counts?: Record<string, number>) =>
    (counts?.[id] ?? 0) + (counts?.[ALL_COLLECTIONS] ?? 0);
  return { pending: total(state.pendingWrites), started: total(state.writeNumbers) };
}

/** The collection totals an action carries, if its answer had them. */
export const summaryOf = (action: object): CollectionSummary | null | undefined =>
  'summary' in action
    ? (action.summary as CollectionSummary | null)
    : 'result' in action
      ? (action.result as { summary?: CollectionSummary | null }).summary
      : undefined;

interface WriteClock {
  collection: CollectionState;
  startedAt: Record<string, number>;
}

// Observe starts even before the first refresh. Only busy collections need a clock.
function trackWrites(previous: WriteClock | undefined, collection: CollectionState): WriteClock {
  const startedAt: Record<string, number> = {};
  for (const id of Object.keys(collection.pendingWrites ?? {})) {
    startedAt[id] =
      // The reducer numbers every pending write at its start.
      previous && previous.collection.writeNumbers?.[id] === collection.writeNumbers![id]
        ? previous.startedAt[id]
        : Date.now();
  }
  return { collection, startedAt };
}

export function collectionWriteClock(store: Store<AppState>) {
  return store
    .select((state) => state.collection)
    .pipe(
      scan<CollectionState, WriteClock, undefined>(trackWrites, undefined),
      shareReplay({ bufferSize: 1, refCount: true }),
    );
}

/** Count a direct HTTP write only while subscribed. The success handler can request
 * a refresh before finalize releases the hold, including on error or cancellation. */
export function injectCollectionWrite() {
  // The API services can also run standalone, without a store or refresh effect.
  const store = inject(Store, { optional: true });
  const actions = inject(ScannedActionsSubject, { optional: true });
  // A reset clears the hold, but callers still need the HTTP result.
  const reset = actions ? sessionChanges(actions) : NEVER;
  return <T>(...ids: string[]): MonoTypeOperatorFunction<T> =>
    (request) =>
      defer(() => {
        let sessionChanged = false;
        const watcher = reset.subscribe(() => {
          sessionChanged = true;
        });
        store?.dispatch(CollectionActions.writeStarted({ ids }));
        return request.pipe(
          finalize(() => {
            watcher.unsubscribe();
            if (!sessionChanged) store?.dispatch(CollectionActions.writeFinished({ ids }));
          }),
        );
      });
}
