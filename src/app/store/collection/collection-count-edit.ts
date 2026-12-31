import { catchError, defaultIfEmpty, map, of } from 'rxjs';
import { CollectionApiService } from '../../services/collection-api.service';
import { CountWrites } from '../../services/count-writes.service';
import { ToastService } from '../../services/toast.service';
import { describeHttpError } from '../../utils/http-error.utils';
import { CollectionActions } from './collection.actions';

/** One counter press or removal of a binder row, queued in CountWrites, as the action it ends in. */
export function editCollectionCard(
  writes: CountWrites,
  api: CollectionApiService,
  toast: ToastService,
  action: ReturnType<typeof CollectionActions.updateCard | typeof CollectionActions.removeCard>,
) {
  const { collectionId, cardId, row } = action;
  const request = 'request' in action ? action.request : undefined;
  return writes
    .edit(
      collectionId,
      row,
      request,
      {
        read: () =>
          api
            .lookupRows(collectionId, [row.oracleId])
            .pipe(map((rows) => rows.find((r) => r.id === cardId))),
        put: (req) => api.updateCard(collectionId, cardId, req),
        remove: (seen) =>
          api
            .removeCard(collectionId, cardId, seen)
            .pipe(map((changes) => ({ card: null, summary: changes?.summary ?? null }))),
      },
      toast,
    )
    .pipe(
      map((result) => {
        const summary = result.summary ?? null;
        return result.card
          ? CollectionActions.updateCardSuccess({
              ...result,
              card: result.card,
              collectionId,
              summary,
              ...(!request && { restore: true }),
            })
          : CollectionActions.removeCardSuccess({ collectionId, cardId, summary });
      }),
      // A queued edit for a row absorbed by an earlier printing change has no target.
      defaultIfEmpty(CollectionActions.writeFinished({ ids: [collectionId] })),
      catchError((err) => {
        const error = describeHttpError(err);
        return of(
          request
            ? CollectionActions.updateCardFailure({ collectionId, cardId, error })
            : CollectionActions.removeCardFailure({ collectionId, error }),
        );
      }),
    );
}
