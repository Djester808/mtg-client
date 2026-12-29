import { CountWrites } from '../../services/count-writes.service';
import { restartOnSessionChange } from '../session-boundary';
import { Injectable } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Router } from '@angular/router';
import { Store } from '@ngrx/store';
import { Actions, createEffect, ofType } from '@ngrx/effects';
import {
  asapScheduler,
  catchError,
  concatMap,
  defer,
  defaultIfEmpty,
  distinctUntilChanged,
  EMPTY,
  filter,
  map,
  mergeMap,
  of,
  subscribeOn,
  switchMap,
  take,
  takeUntil,
  takeWhile,
  timer,
  tap,
  withLatestFrom,
} from 'rxjs';
import { AppState } from '..';
import { ALL_COLLECTIONS, CollectionActions } from './collection.actions';
import { collectionWriteClock, writesFor } from './collection-write';
import {
  selectActiveCollection,
  selectCollectionError,
  selectCollections,
} from './collection.selectors';
import { CollectionApiService, STALE_TOAST } from '../../services/collection-api.service';
import { CollectionSummary } from '../../models/card.models';
import { ToastService } from '../../services/toast.service';
import { describeHttpError, loadFailure } from '../../utils/http-error.utils';
import { moveFailure } from '../../utils/seen-cards';
import { deletedLabel } from '../../components/confirm-dialog/describe-deletion';

const WRITE_WAIT_MS = 15_000;

/** The HTTP status of a failed load; 0 when the request never got a response. */
const statusOf = (err: unknown): number => (err instanceof HttpErrorResponse ? err.status : 0);

function failureOf(err: unknown) {
  const status = statusOf(err);
  const { message } = loadFailure(err);
  return message ? { status, message } : { status };
}

/** What each query field is called on screen, for a 400 that names the field. */
const FIELD_NAMES: Record<string, string> = {
  Query: 'The search',
  Language: 'The language code',
  Tag: 'The tag',
};

/**
 * Why the server refused a collection query — a 400 past a request limit or a 429 — in a
 * sentence for the filter bar; null for any other failure.
 *
 * Only a ProblemDetails object is read, and a non-JSON body (a proxy's HTML page, plain
 * text) is never shown. A `detail` comes from the API's own handler, which writes it for
 * people ("Too many searches. Wait 3 seconds and try again."), so it is shown as sent. A
 * 400 from model validation has no detail, and its field messages are written for
 * developers ("The field Query must be a string with a maximum length of 200."), so a length
 * limit is reworded from the field and the number, and anything else gets a fixed sentence.
 */
const queryNoticeOf = (err: unknown): string | null => {
  if (!(err instanceof HttpErrorResponse)) return null;
  if (err.status === 429) return describeHttpError(err);
  if (err.status !== 400) return null;
  const body = (err.error ?? {}) as { detail?: unknown; errors?: Record<string, unknown> };
  if (typeof body.detail === 'string' && body.detail) return body.detail;
  for (const [field, messages] of Object.entries(body.errors ?? {})) {
    const limit = /maximum length of (\d+)/.exec(
      String(Array.isArray(messages) ? messages[0] : ''),
    );
    if (limit) return `${FIELD_NAMES[field] ?? 'A filter'} can be at most ${limit[1]} characters.`;
  }
  return 'The server could not run this search. Check the filters and try again.';
};

/** The collection totals an action carries, if its answer had them. */
const summaryOf = (action: object): CollectionSummary | null | undefined =>
  'summary' in action
    ? (action.summary as CollectionSummary | null)
    : 'result' in action
      ? (action.result as { summary?: CollectionSummary | null }).summary
      : undefined;

@Injectable()
export class CollectionEffects {
  loadCollections$ = createEffect(() =>
    this.actions$.pipe(
      ofType(CollectionActions.loadCollections),
      switchMap(() =>
        this.api.getCollections().pipe(
          map((collections) => CollectionActions.loadCollectionsSuccess({ collections })),
          catchError((err) => of(CollectionActions.loadCollectionsFailure(failureOf(err)))),
        ),
      ),
      restartOnSessionChange(this.actions$),
    ),
  );

  loadCollection$ = createEffect(() =>
    this.actions$.pipe(
      ofType(CollectionActions.loadCollection),
      withLatestFrom(this.store.select((state) => state.collection)),
      switchMap(([{ id }, state]) => {
        const before = writesFor(state, id);
        return this.api.getCollection(id).pipe(
          withLatestFrom(this.store.select((latest) => latest.collection)),
          concatMap(([collection, latest]) => {
            const success = CollectionActions.loadCollectionSuccess({ collection });
            const after = writesFor(latest, id);
            // A write pending now was pending at the start or has been numbered since; one
            // that started and ended inside the read shows only in the number.
            return before.pending > 0 || after.started > before.started
              ? of(success, CollectionActions.refreshCollection({ id }))
              : of(success);
          }),
          catchError((err) =>
            of(CollectionActions.loadCollectionFailure({ id, ...failureOf(err) })),
          ),
        );
      }),
      restartOnSessionChange(this.actions$),
    ),
  );

  private readonly writeClock$ = collectionWriteClock(this.store);

  // Same fetch as loadCollection, but the reducer never blanks the current view.
  // Guarded so a resync for collection A that resolves after the user opened collection
  // B does not overwrite B with A's cards.
  refreshCollection$ = createEffect(() =>
    this.actions$.pipe(
      ofType(CollectionActions.refreshCollection),
      withLatestFrom(this.writeClock$),
      filter(([{ id }, clock]) => clock.collection.activeCollection?.id === id),
      switchMap(([{ id }]) =>
        this.writeClock$.pipe(
          map(({ collection, startedAt }) => {
            if (collection.activeCollection?.id !== id) return null;
            const latest = Math.max(startedAt[id] ?? 0, startedAt[ALL_COLLECTIONS] ?? 0);
            return { pending: writesFor(collection, id).pending, latest };
          }),
          // Each start or finish changes the count, even when two starts share a timestamp.
          distinctUntilChanged(Object.is, (busy) => busy?.pending),
          // Pass the final null through so leaving also cancels a read already in flight.
          takeWhile((busy) => busy !== null, true),
          switchMap((busy, index) => {
            if (!busy) return EMPTY;
            // A write's success or failure may itself dispatch a refresh. Let that action
            // replace the waiting refresh before resuming, so only one request goes out.
            const read = defer(() => this.api.getCollection(id));
            // A filter change inherits the latest write's deadline. A count change
            // cancels even a fallback read that has already started.
            if (busy.pending) {
              const remaining = busy.latest + WRITE_WAIT_MS - Date.now();
              return remaining > 0 ? timer(remaining).pipe(switchMap(() => read)) : read;
            }
            return index ? read.pipe(subscribeOn(asapScheduler)) : read;
          }),
          take(1),
          filter((collection) => collection.id === id),
          map((collection) => CollectionActions.loadCollectionSuccess({ collection })),
          catchError((err) =>
            of(
              CollectionActions.refreshCollectionFailure({
                id,
                ...failureOf(err),
                queryNotice: queryNoticeOf(err),
              }),
            ),
          ),
        ),
      ),
      restartOnSessionChange(this.actions$),
    ),
  );

  // Watch the stale page only while Insights is open. A write or a different page
  // cancels the HTTP read before it can update even the ownership cache.
  refreshInsights$ = createEffect(() =>
    this.actions$.pipe(
      ofType(CollectionActions.insightsVisibilityChanged),
      switchMap(({ id, open }) => {
        if (!open) return EMPTY;
        return this.writeClock$.pipe(
          map(({ collection }) => {
            const active = collection.activeCollection;
            return active?.id === id && active.fold?.stale && !writesFor(collection, id).pending
              ? active.pageData
              : null;
          }),
          distinctUntilChanged(),
          switchMap((page) => {
            if (!page) return EMPTY;
            return this.api.getCollection(id).pipe(
              filter((result) => result.id === id && !!result.pageData),
              map(({ pageData }) =>
                CollectionActions.refreshInsightsSuccess({ id, summary: pageData! }),
              ),
              // Reopening retries even if the stale page hasn't changed.
              catchError(() => EMPTY),
            );
          }),
          takeUntil(this.actions$.pipe(ofType(CollectionActions.leaveCollection))),
        );
      }),
      restartOnSessionChange(this.actions$),
    ),
  );

  createCollection$ = createEffect(() =>
    this.actions$.pipe(
      ofType(CollectionActions.createCollection),
      concatMap(({ request }) =>
        this.api.createCollection(request).pipe(
          map((collection) => CollectionActions.createCollectionSuccess({ collection })),
          catchError((err) =>
            of(CollectionActions.createCollectionFailure({ error: describeHttpError(err) })),
          ),
        ),
      ),
      restartOnSessionChange(this.actions$),
    ),
  );

  // A collection created over the "didn't load" panel is not added to a list that never
  // loaded (MtgEngine#218): the grid would show it alone, as if it were all the user has.
  // Reload instead, and say the create worked, because the panel does not show it.
  reloadListAfterCreate$ = createEffect(() =>
    this.actions$.pipe(
      ofType(CollectionActions.createCollectionSuccess),
      withLatestFrom(this.store.select(selectCollectionError)),
      filter(([, listError]) => listError !== null),
      tap(([{ collection }]) => this.toast.show(`Created “${collection.name}”.`, 'success')),
      map(() => CollectionActions.loadCollections()),
    ),
  );

  updateCollectionMeta$ = createEffect(() =>
    this.actions$.pipe(
      ofType(CollectionActions.updateCollectionMeta),
      concatMap(({ id, name, description, coverUri }) =>
        this.api.updateCollection(id, { name, description, coverUri }).pipe(
          map((collection) => CollectionActions.updateCollectionMetaSuccess({ collection })),
          catchError((err) =>
            of(CollectionActions.updateCollectionMetaFailure({ error: describeHttpError(err) })),
          ),
        ),
      ),
      restartOnSessionChange(this.actions$),
    ),
  );

  deleteCollection$ = createEffect(() =>
    this.actions$.pipe(
      ofType(CollectionActions.deleteCollection),
      mergeMap(({ id, name }) =>
        this.api.deleteCollection(id, deletedLabel(name)).pipe(
          map(() => CollectionActions.deleteCollectionSuccess({ id })),
          catchError((err) =>
            of(CollectionActions.deleteCollectionFailure({ id, error: describeHttpError(err) })),
          ),
        ),
      ),
      restartOnSessionChange(this.actions$),
    ),
  );

  // CountWrites orders adds, edits and removals: each answer carries the row and the totals, and
  // the page and the owned counts apply the last one to land. Two adds of one card in flight
  // at once could answer newest first and leave the older row on screen. This effect is the
  // only caller of CollectionApiService.addCard, so the owned counts also see rows in order.
  addCard$ = createEffect(() =>
    this.actions$.pipe(
      ofType(CollectionActions.addCard),
      mergeMap(({ collectionId, request }) =>
        this.writes
          .add(collectionId, () => this.api.addCard(collectionId, request))
          .pipe(
            map(({ summary, ...card }) =>
              CollectionActions.addCardSuccess({ collectionId, card, summary: summary ?? null }),
            ),
            catchError((err) =>
              of(CollectionActions.addCardFailure({ collectionId, error: describeHttpError(err) })),
            ),
          ),
      ),
      restartOnSessionChange(this.actions$),
    ),
  );

  // Capture each press immediately. CountWrites orders updates and deletes together.
  updateCard$ = createEffect(() =>
    this.actions$.pipe(
      ofType(CollectionActions.updateCard),
      mergeMap((action) => this.edit(action)),
      restartOnSessionChange(this.actions$),
    ),
  );
  removeCard$ = createEffect(() =>
    this.actions$.pipe(
      ofType(CollectionActions.removeCard),
      mergeMap((action) => this.edit(action)),
      restartOnSessionChange(this.actions$),
    ),
  );

  private edit(
    action: ReturnType<typeof CollectionActions.updateCard | typeof CollectionActions.removeCard>,
  ) {
    const { collectionId, cardId, row } = action;
    const request = 'request' in action ? action.request : undefined;
    return this.writes
      .edit(
        collectionId,
        row,
        request,
        {
          read: () =>
            this.api
              .lookupRows(collectionId, [row.oracleId])
              .pipe(map((rows) => rows.find((r) => r.id === cardId))),
          put: (req) => this.api.updateCard(collectionId, cardId, req),
          remove: (seen) =>
            this.api
              .removeCard(collectionId, cardId, seen)
              .pipe(map((changes) => ({ card: null, summary: changes?.summary ?? null }))),
        },
        this.toast,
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

  // concatMap for the same reason as updateCard: a move is relative arithmetic on both
  // collections, so two in flight at once could interleave and double-count.
  moveCard$ = createEffect(() =>
    this.actions$.pipe(
      ofType(CollectionActions.moveCard),
      concatMap(({ collectionId, cardId, request, targetName, cardName }) =>
        // The undo banner is the move's one confirmation, with Undo on it (MtgEngine#441).
        this.api.moveCard(collectionId, cardId, request, `Moved ${cardName} to ${targetName}`).pipe(
          map((result) =>
            CollectionActions.moveCardSuccess({
              collectionId,
              cardId,
              result,
              targetCollectionId: request.targetCollectionId,
              targetName,
            }),
          ),
          catchError((err) =>
            of(
              CollectionActions.moveCardFailure({
                collectionId,
                targetCollectionId: request.targetCollectionId,
                error: describeHttpError(err),
              }),
            ),
          ),
        ),
      ),
      restartOnSessionChange(this.actions$),
    ),
  );

  moveCards$ = createEffect(() =>
    this.actions$.pipe(
      ofType(CollectionActions.moveCards),
      concatMap(({ collectionId, cardIds, targetCollectionId, targetName, seen, what }) =>
        this.api
          .moveCards(
            collectionId,
            { targetCollectionId, cardIds, ...(seen && { seen }) },
            `Moved ${what ?? `${cardIds.length} ${cardIds.length === 1 ? 'card' : 'cards'}`} to ${targetName}`,
          )
          .pipe(
            map((result) =>
              CollectionActions.moveCardsSuccess({
                collectionId,
                result,
                targetCollectionId,
                targetName,
              }),
            ),
            catchError((err) =>
              of(
                CollectionActions.moveCardsFailure(
                  moveFailure(collectionId, targetCollectionId, err),
                ),
              ),
            ),
          ),
      ),
      restartOnSessionChange(this.actions$),
    ),
  );

  mergeCollections$ = createEffect(() =>
    this.actions$.pipe(
      ofType(CollectionActions.mergeCollections),
      concatMap(({ targetCollectionId, sourceCollectionId, deleteSource, targetName }) =>
        this.api.mergeCollections(targetCollectionId, { sourceCollectionId, deleteSource }).pipe(
          map((result) =>
            CollectionActions.mergeCollectionsSuccess({
              sourceCollectionId,
              result,
              targetName,
            }),
          ),
          catchError((err) =>
            of(
              CollectionActions.mergeCollectionsFailure({
                collectionId: targetCollectionId,
                sourceCollectionId,
                error: describeHttpError(err),
              }),
            ),
          ),
        ),
      ),
      restartOnSessionChange(this.actions$),
    ),
  );

  // A merge changes card counts on two collections at once, and the list only carries a
  // rolled-up cardCount — so it re-reads the list. A move does not (MtgEngine#115, #339):
  // the reducer moves the copies that left from one count to the other. It still re-reads
  // when the target is not listed yet (the move dialog just made it) or the source page is
  // no longer open, since then the reducer had nothing to move.
  refreshListAfterTransfer$ = createEffect(() =>
    this.actions$.pipe(
      ofType(
        CollectionActions.moveCardSuccess,
        CollectionActions.moveCardsSuccess,
        CollectionActions.mergeCollectionsSuccess,
      ),
      withLatestFrom(
        this.store.select(selectCollections),
        this.store.select(selectActiveCollection),
      ),
      filter(
        ([action, collections, active]) =>
          // mutation-gate equivalent `false`: a merge has no collectionId or targetCollectionId, so the next two tests are true for it anyway
          action.type === CollectionActions.mergeCollectionsSuccess.type ||
          active?.id !== action.collectionId ||
          !collections.some((c) => c.id === action.targetCollectionId),
      ),
      map(() => CollectionActions.loadCollections()),
    ),
  );

  // A failed card mutation leaves the state wrong: re-fetch. A stale refusal waits for Reload, so
  // a second try never sends counts read behind the dialog (MtgEngine#997).
  resyncAfterCardFailure$ = createEffect(() =>
    this.actions$.pipe(
      ofType(
        CollectionActions.addCardFailure,
        CollectionActions.updateCardFailure,
        CollectionActions.removeCardFailure,
        CollectionActions.moveCardFailure,
        CollectionActions.moveCardsFailure,
        CollectionActions.mergeCollectionsFailure,
      ),
      filter((action) => !('stale' in action && action.stale)),
      map(({ collectionId }) => CollectionActions.refreshCollection({ id: collectionId })),
    ),
  );

  // A card change answers with the collection's totals and the reducer applies them, so the
  // unfiltered page is not refetched (MtgEngine#115). Merge and rename answer without totals, and so
  // does an API that predates them; those still refetch the current page. So does a change
  // that emptied the page while rows still match (the last row on page 2 went): the server
  // clamps the page index and fills it.
  refreshPageAfterMutation$ = createEffect(() =>
    this.actions$.pipe(
      ofType(
        CollectionActions.addCardSuccess,
        CollectionActions.updateCardSuccess,
        CollectionActions.removeCardSuccess,
        CollectionActions.moveCardSuccess,
        CollectionActions.moveCardsSuccess,
        CollectionActions.bulkEditSuccess,
        CollectionActions.mergeCollectionsSuccess,
        CollectionActions.updateCollectionMetaSuccess,
      ),
      withLatestFrom(this.store.select(selectActiveCollection)),
      filter(([action, active]) => {
        // Only the reducer saw the page before the fold and knows whether it had every row.
        if (action.type === CollectionActions.updateCardSuccess.type && action.removedIds?.length)
          // mutation-gate equivalent `active.fold.local`: the reducer sets fold for this active id before effects see the success.
          return active?.id === action.collectionId && !active.fold?.local;
        // The mutation summary has no count for the active query.
        return (
          (action.type === CollectionActions.updateCardSuccess.type && action.restore) ||
          !summaryOf(action) ||
          (active?.pageData && this.api.hasActiveFilters(active.id)) ||
          (!active?.cards.length && (active?.pageData?.total ?? 0) > 0)
        );
      }),
      filter(([, active]) => !!active?.pageData),
      map(([, active]) => CollectionActions.refreshCollection({ id: active!.id })),
    ),
  );

  notifyFailure$ = createEffect(
    () =>
      this.actions$.pipe(
        ofType(
          CollectionActions.createCollectionFailure,
          CollectionActions.updateCollectionMetaFailure,
          CollectionActions.deleteCollectionFailure,
          CollectionActions.addCardFailure,
          CollectionActions.updateCardFailure,
          CollectionActions.removeCardFailure,
          CollectionActions.moveCardFailure,
          CollectionActions.mergeCollectionsFailure,
        ),
        tap(({ error }) => this.toast.error(error)),
      ),
    { dispatch: false },
  );

  // A failed load with data still on screen says so in a toast and leaves the data alone. A
  // failed first load with nothing on screen does not toast: the page's error panel says it.
  notifyLoadFailure$ = createEffect(
    () =>
      this.actions$.pipe(
        ofType(
          CollectionActions.refreshCollectionFailure,
          CollectionActions.loadCollectionsFailure,
        ),
        withLatestFrom(this.store.select(selectCollections)),
        tap(([action, collections]) => {
          if (action.type === CollectionActions.refreshCollectionFailure.type) {
            // The page may word it already: its filter bar a refused query, its selection bar others.
            if (!(this.api.saysFailedRefresh?.(action) ?? action.queryNotice))
              this.toast.error(STALE_TOAST);
            // The detail page loads the list too, for its pickers. A failure there is not the
            // page's own, and the toast would sit over the page's error panel.
          } else if (collections.length > 0 && this.onListPage()) {
            const kept = 'Showing what was last loaded.';
            const why = action.message;
            this.toast.error(why ? `${kept} ${why}` : `Collections couldn't refresh. ${kept}`);
          }
        }),
      ),
    { dispatch: false },
  );

  // A merge's result isn't visible on the page you are on (the copies land somewhere else),
  // so it confirms in words. A move says so in the undo banner instead, one message with
  // Undo on it rather than a toast beside it (MtgEngine#441).
  notifyTransferSuccess$ = createEffect(
    () =>
      this.actions$.pipe(
        ofType(CollectionActions.mergeCollectionsSuccess),
        tap(({ result, targetName }) => {
          const { cardsMoved, cardsFolded, copiesTransferred } = result;
          const rows = cardsMoved + cardsFolded;
          this.toast.show(
            `Merged ${copiesTransferred} ${copiesTransferred === 1 ? 'copy' : 'copies'} ` +
              `(${rows} ${rows === 1 ? 'card' : 'cards'}) into ${targetName}`,
            'success',
          );
        }),
      ),
    { dispatch: false },
  );

  constructor(
    private actions$: Actions,
    private api: CollectionApiService,
    private toast: ToastService,
    private store: Store<AppState>,
    private router: Router,
    private writes: CountWrites = new CountWrites(),
  ) {}

  private onListPage(): boolean {
    return this.router.url.split(/[?#]/)[0] === '/collection';
  }
}
