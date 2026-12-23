import { inject } from '@angular/core';
import { ScannedActionsSubject, Store } from '@ngrx/store';
import { defer, finalize, MonoTypeOperatorFunction, NEVER } from 'rxjs';
import { sessionChanges } from '../session-boundary';
import { CollectionActions } from './collection.actions';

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
