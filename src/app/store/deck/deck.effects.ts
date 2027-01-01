import { CountWrites } from '../../services/count-writes.service';
import { CollectionCardDto, UpdateCollectionCardRequest } from '../../models/card.models';
import { finishQuantity } from '../../models/card-finishes';
import { buildTarget, changeCopy, DeckState, isPending, oneCopy } from './deck.reducer';
import { restartOnSessionChange } from '../session-boundary';
import { Injectable } from '@angular/core';
import { Store } from '@ngrx/store';
import { Actions, createEffect, ofType } from '@ngrx/effects';
import {
  Observable,
  catchError,
  concat,
  concatMap,
  defaultIfEmpty,
  groupBy,
  shareReplay,
  filter,
  finalize,
  map,
  merge,
  mergeMap,
  of,
  race,
  switchMap,
  take,
  takeUntil,
  tap,
  throwError,
  timeout,
  withLatestFrom,
} from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';
import { AppState } from '..';
import { DeckActions } from './deck.actions';
import { pendingVerdict, readWhenIdle, verdictEdits } from './deck-check';
import { selectActiveDeck } from './deck.selectors';
import { DeckApiService, DeckDetailDto } from '../../services/deck-api.service';
import { ToastService } from '../../services/toast.service';
import { OfflineNoticeService } from '../../shared/offline-notice.service';
import { describeHttpError, loadFailure, signInOnly } from '../../utils/http-error.utils';
import { deletedLabel } from '../../components/confirm-dialog/describe-deletion';

/** How long a deck check may take before it is said to have failed. */
const CHECK_WAIT_MS = 20_000;

type BuildUndo = { deckId: string; restore: Observable<void>; rowId?: string };
type BuildStep = ReturnType<typeof DeckActions.buildStep>;

@Injectable()
export class DeckEffects {
  loadDecks$ = createEffect(() =>
    this.actions$.pipe(
      ofType(DeckActions.loadDecks),
      switchMap(() =>
        // Only a write that finishes during this GET can make its answer stale.
        // Restart through loadDecks so a later write can supersede the replacement too.
        race(
          this.api.getDecks().pipe(
            map((decks) => DeckActions.loadDecksSuccess({ decks })),
            catchError((err) =>
              of(
                DeckActions.loadDecksFailure({
                  error: loadFailure(err).message || describeHttpError(err),
                  status: err?.status,
                  kind: loadFailure(err).kind,
                }),
              ),
            ),
          ),
          this.actions$.pipe(
            ofType(
              DeckActions.createDeckSuccess,
              DeckActions.updateDeckMetaSuccess,
              DeckActions.deleteDeckSuccess,
            ),
            take(1),
            map(() => DeckActions.loadDecks()),
          ),
        ),
      ),
      restartOnSessionChange(this.actions$),
    ),
  );

  // A reopen or refresh already waiting on the failed write can share its recovery.
  private readonly recoveries = new Map<string, Observable<DeckDetailDto>>();

  private readDeck(id: string) {
    const read = () => this.recoveries.get(id) ?? this.api.getDeck(id);
    return readWhenIdle(this.store, this.writes.busy(id), id, read).pipe(
      tap((deck) => this.settle(id, deck)),
    );
  }

  // Only rows from the server settle a lost count write: a saved copy says nothing of it (#1110).
  private settle(id: string, deck: DeckDetailDto) {
    if (!this.notice.cutOff()) this.writes.reloaded(id, deck.cards);
  }

  build$ = createEffect(() =>
    merge(this.actions$.pipe(ofType(DeckActions.buildStep)), this.api.cardUndos).pipe(
      groupBy((step) => step.deckId),
      mergeMap((steps) => this.buildQueue(steps.key, steps)),
      restartOnSessionChange(this.actions$),
    ),
  );

  private buildQueue(deckId: string, steps: Observable<BuildStep | BuildUndo>) {
    let retry = false;
    let recovered: DeckDetailDto | undefined;

    // Recovery belongs to the ordered queue. A later press cannot cancel this GET.
    const recover = (restore?: Observable<void>) => {
      const read = (restore ?? of(undefined)).pipe(
        switchMap(() => this.api.getDeck(deckId).pipe(timeout(CHECK_WAIT_MS))),
        finalize(() => this.recoveries.delete(deckId)),
        shareReplay({ bufferSize: 1, refCount: true }),
      );
      this.recoveries.set(deckId, read);
      return read.pipe(
        withLatestFrom(this.store.select((s) => s.deck)),
        tap(([deck, state]) => {
          retry = false;
          this.settle(deckId, deck);
          if (state.buildSteps?.some((step) => step.deckId === deckId)) recovered = deck;
        }),
        filter(([, state]) => state.activeDeck?.id === deckId),
        map(([deck]) => DeckActions.loadDeckSuccess({ deck })),
        catchError(() => {
          retry = true;
          // After an Undo nothing was lost unless a press is still waiting behind it.
          return this.store
            .select((s) => s.deck)
            .pipe(
              take(1),
              map((state) =>
                DeckActions.buildRecoveryFailed({
                  deckId,
                  error:
                    restore && !state.buildSteps?.some((step) => step.deckId === deckId)
                      ? 'Could not reload the deck.'
                      : 'Change not saved. Could not reload the deck.',
                }),
              ),
            );
        }),
      );
    };

    return steps.pipe(
      concatMap((step) => {
        if ('restore' in step)
          return recover(this.writes.undo(deckId, () => step.restore, step.rowId));
        const pending = this.store
          .select((s) => s.deck)
          .pipe(
            take(1),
            // A failed recovery removed these presses from the optimistic queue too.
            filter((state) => !!state.buildSteps?.includes(step)),
          );
        const failure = (err: unknown) =>
          DeckActions.buildSettled({
            deckId,
            card: null,
            error:
              'Could not change ' +
              (step.row.cardDetails?.name ?? 'card') +
              '. ' +
              describeHttpError(err),
          });
        const run = pending.pipe(
          switchMap(({ activeDeck }) => {
            const deck = recovered ?? activeDeck;
            recovered = undefined;
            // A minus needs its row. The open deck can be another one, or lack it: the press was
            // made under a temporary id, or a waiting board Remove has taken it off the screen.
            return step.delta === -1 && (deck?.id !== deckId || !buildTarget(deck.cards, step.row))
              ? this.api.getDeck(deckId).pipe(timeout(CHECK_WAIT_MS))
              : of(deck);
          }),
          switchMap((deck) =>
            this.writeStep(step, deck).pipe(
              catchError((err) => of(failure(err))),
              concatMap((result) => (result.error ? concat(of(result), recover()) : of(result))),
            ),
          ),
          // An inactive deck lookup failed before any write was attempted.
          catchError((err) => of(failure(err))),
        );
        return retry ? pending.pipe(switchMap(() => concat(recover(), run))) : run;
      }),
    );
  }

  private writeStep(
    { deckId, row, delta, finish }: BuildStep,
    deck: DeckDetailDto | null,
  ): Observable<ReturnType<typeof DeckActions.buildSettled>> {
    const current = deck?.id === deckId ? buildTarget(deck.cards, row) : undefined;
    let write: Observable<CollectionCardDto | null>;
    if (delta === 1) {
      const { oracleId, scryfallId, board, language } = row;
      const request = {
        oracleId,
        scryfallId,
        board: board ?? 'main',
        language,
        ...oneCopy(finish),
      };
      write = this.writes.add(deckId, () => this.api.addCard(deckId, request), request, [row]);
    } else if (current && (!finish || finishQuantity(current, finish))) {
      const { quantity, quantityFoil, quantityEtched } = changeCopy(current, -1, finish);
      write = this.change(deckId, current, { quantity, quantityFoil, quantityEtched });
    } else
      return of(
        DeckActions.buildSettled({
          deckId,
          card: null,
          error: 'Card no longer available.',
        }),
      );
    return write.pipe(map((card) => DeckActions.buildSettled({ deckId, card })));
  }

  buildFailure$ = createEffect(
    () =>
      this.actions$.pipe(
        ofType(DeckActions.buildSettled, DeckActions.buildRecoveryFailed),
        tap(({ error }) => {
          if (error) this.toast.error(error);
        }),
      ),
    { dispatch: false },
  );

  loadDeck$ = createEffect(() =>
    this.actions$.pipe(
      ofType(DeckActions.loadDeck),
      switchMap(({ id }) =>
        this.readDeck(id).pipe(
          map((deck) => DeckActions.loadDeckSuccess({ deck })),
          catchError((err) =>
            of(
              DeckActions.loadDeckFailure({
                id,
                status: err?.status ?? 0,
                error: loadFailure(err).message || describeHttpError(err),
                kind: loadFailure(err).kind,
              }),
            ),
          ),
        ),
      ),
      restartOnSessionChange(this.actions$),
    ),
  );

  // Same fetch as loadDeck, but the reducer never blanks the current deck — the
  // stale view stays up until the fresh one lands. Guarded so a resync for deck A that
  // resolves after the user navigated to deck B does not overwrite B with A's cards.
  refreshDeck$ = createEffect(() =>
    this.actions$.pipe(
      ofType(DeckActions.refreshDeck),
      switchMap(({ id }) =>
        this.readDeck(id).pipe(
          takeUntil(verdictEdits(this.actions$, id)),
          withLatestFrom(this.store.select(selectActiveDeck)),
          filter(([deck, active]) => active?.id === deck.id),
          map(([deck]) => DeckActions.loadDeckSuccess({ deck })),
          catchError((err) =>
            of(
              DeckActions.loadDeckFailure({
                id,
                status: err?.status ?? 0,
                error: loadFailure(err).message || describeHttpError(err),
                kind: loadFailure(err).kind,
              }),
            ),
          ),
        ),
      ),
      restartOnSessionChange(this.actions$),
    ),
  );

  createDeck$ = createEffect(() =>
    this.actions$.pipe(
      ofType(DeckActions.createDeck),
      concatMap(({ type: _type, ticket, ...request }) =>
        this.api.createDeck(request).pipe(
          map((deck) => DeckActions.createDeckSuccess({ deck, answers: ticket })),
          catchError((err) =>
            of(DeckActions.createDeckFailure({ error: describeHttpError(err), answers: ticket })),
          ),
        ),
      ),
      restartOnSessionChange(this.actions$),
    ),
  );

  updateDeckMeta$ = createEffect(() =>
    this.actions$.pipe(
      ofType(DeckActions.updateDeckMeta),
      // Only the fields the caller set travel: the server keeps anything left out.
      concatMap(({ id, type: _type, ticket, ...patch }) => {
        // Only a write somebody waits for names its answer.
        const waited = ticket ? { answers: ticket } : {};
        return this.api.updateDeck(id, patch).pipe(
          map((deck) => DeckActions.updateDeckMetaSuccess({ deck, ...waited })),
          catchError((err) =>
            of(DeckActions.updateDeckMetaFailure({ error: describeHttpError(err), ...waited })),
          ),
        );
      }),
      restartOnSessionChange(this.actions$),
    ),
  );

  deleteDeck$ = createEffect(() =>
    this.actions$.pipe(
      ofType(DeckActions.deleteDeck),
      mergeMap(({ id, name }) =>
        this.api.deleteDeck(id, deletedLabel(name)).pipe(
          map(() => DeckActions.deleteDeckSuccess({ id })),
          catchError((err) =>
            of(DeckActions.deleteDeckFailure({ id, error: describeHttpError(err) })),
          ),
        ),
      ),
      restartOnSessionChange(this.actions$),
    ),
  );

  addCard$ = createEffect(() =>
    this.actions$.pipe(
      ofType(DeckActions.addCard),
      withLatestFrom(this.store.select((state) => state?.deck?.activeDeck)),
      mergeMap(([{ deckId, request }, active]) =>
        this.writes
          .add(
            deckId,
            () => this.api.addCard(deckId, request),
            request,
            active?.id === deckId ? active.cards : [],
          )
          .pipe(
            map((card) => DeckActions.addCardSuccess({ deckId, card })),
            catchError((err) =>
              of(DeckActions.addCardFailure({ deckId, error: describeHttpError(err) })),
            ),
          ),
      ),
      restartOnSessionChange(this.actions$),
    ),
  );

  private change(
    deckId: string,
    row: CollectionCardDto,
    request?: UpdateCollectionCardRequest,
    name?: string,
  ) {
    return this.writes
      .edit(
        deckId,
        row,
        request,
        {
          read: () =>
            this.api.getDeck(deckId).pipe(map((deck) => deck.cards.find((c) => c.id === row.id))),
          put: (req) => this.api.updateCard(deckId, row.id, req).pipe(map((card) => ({ card }))),
          remove: (seen) =>
            this.api
              .removeCard(deckId, row.id, name ?? row.cardDetails?.name, seen)
              .pipe(map(() => ({ card: null }))),
        },
        this.toast,
      )
      .pipe(
        map((result) => result.card),
        // A row an earlier write retired has no target. The press still has to end.
        defaultIfEmpty(null),
      );
  }
  updateCard$ = createEffect(() =>
    this.actions$.pipe(
      ofType(DeckActions.updateCard),
      withLatestFrom(this.store.select((s) => s.deck)),
      mergeMap(([{ deckId, cardId, request }, state]) => this.edit(deckId, cardId, state, request)),
      restartOnSessionChange(this.actions$),
    ),
  );
  removeCard$ = createEffect(() =>
    this.actions$.pipe(
      ofType(DeckActions.removeCard),
      withLatestFrom(this.store.select((s) => s.deck)),
      mergeMap(([{ deckId, cardId, name }, state]) =>
        this.edit(deckId, cardId, state, undefined, name),
      ),
      restartOnSessionChange(this.actions$),
    ),
  );
  private edit(
    deckId: string,
    cardId: string,
    { beforeEdit: row, buildSteps }: DeckState,
    request?: UpdateCollectionCardRequest,
    name?: string,
  ) {
    if (!row || row.id !== cardId) return of(DeckActions.refreshDeck({ id: deckId }));
    return this.afterBuild(deckId, row, buildSteps).pipe(
      mergeMap((target) => {
        if (!target) return of(DeckActions.refreshDeck({ id: deckId }));
        return this.change(deckId, target, request, name).pipe(
          map((card) =>
            card
              ? DeckActions.updateCardSuccess({ deckId, card, ...(!request && { restore: true }) })
              : DeckActions.removeCardSuccess({ deckId, cardId: target.id }),
          ),
        );
      }),
      catchError((err) =>
        of(
          request
            ? DeckActions.updateCardFailure({ deckId, error: describeHttpError(err) })
            : DeckActions.removeCardFailure({ deckId, error: describeHttpError(err) }),
        ),
      ),
    );
  }

  /** The Build presses made before a board press are saved first: the row on screen counts
   * them, and only they learn the id of a card still being added. */
  private afterBuild(deckId: string, row: CollectionCardDto, steps: BuildStep[] = []) {
    const ahead = steps.filter((step) => step.deckId === deckId);
    return this.store
      .select((s) => s.deck)
      .pipe(
        filter((deck) => !deck.buildSteps?.some((step) => ahead.includes(step))),
        take(1),
        switchMap(({ activeDeck }) => {
          if (!isPending(row.id)) return of(row);
          const cards =
            activeDeck?.id === deckId
              ? of(activeDeck.cards)
              : this.api.getDeck(deckId).pipe(map((deck) => deck.cards));
          return cards.pipe(
            map((list) => {
              const id = buildTarget(list, row)?.id;
              return id ? { ...row, id } : undefined;
            }),
          );
        }),
      );
  }
  // Legality is the server's (one rule source), so a card edit that landed asks for the new
  // verdict, as does "Try again". switchMap: only the latest answer matters while edits are
  // still arriving. A save that leaves the deck without a verdict asks once it has ended.
  refreshLegality$ = createEffect(() =>
    merge(
      this.actions$.pipe(
        ofType(
          DeckActions.buildSettled,
          DeckActions.addCardSuccess,
          DeckActions.updateCardSuccess,
          DeckActions.removeCardSuccess,
          DeckActions.recheckLegality,
        ),
        map(({ deckId }) => deckId),
      ),
      this.actions$.pipe(
        ofType(DeckActions.updateDeckMetaSuccess, DeckActions.updateDeckMetaFailure),
        concatMap(() => this.store.select((s) => s.deck.activeDeck).pipe(take(1))),
        filter((deck) => deck?.legalityCheck === 'pending'),
        map((deck) => deck!.id),
      ),
    ).pipe(
      concatMap((deckId) =>
        this.store
          .select((s) => s.deck.pendingMeta)
          .pipe(
            take(1),
            // Not while a save that changes the verdict is still to be answered: the answer
            // would be about the format or commander before it. That save's answer asks.
            filter((queue) => !pendingVerdict(queue, deckId)),
            map(() => deckId),
          ),
      ),
      switchMap((deckId) =>
        this.api.getDeckLegality(deckId).pipe(
          // A server that never answers must not leave "Checking…" on the page for good.
          timeout({
            each: CHECK_WAIT_MS,
            with: () => throwError(() => new HttpErrorResponse({ status: 504 })),
          }),
          map((legality) => DeckActions.refreshLegalitySuccess({ deckId, legality })),
          // The deck says the check failed and offers it again, so no toast.
          catchError((err) =>
            of(
              DeckActions.refreshLegalityFailure({
                deckId,
                error: loadFailure(err).message || describeHttpError(err),
                ...signInOnly(loadFailure(err)),
              }),
            ),
          ),
          // An answer asked for before the deck was reopened, or before a save that changes
          // the verdict, is about something else.
          takeUntil(this.verdictReplaced$()),
        ),
      ),
      restartOnSessionChange(this.actions$),
    ),
  );

  private verdictReplaced$() {
    return merge(
      this.actions$.pipe(ofType(DeckActions.loadDeck, DeckActions.loadDeckSuccess)),
      verdictEdits(this.actions$),
    );
  }

  // A failed card mutation leaves the optimistic state wrong — re-fetch so the
  // view tells the truth again.
  resyncAfterCardFailure$ = createEffect(() =>
    this.actions$.pipe(
      ofType(
        DeckActions.addCardFailure,
        DeckActions.updateCardFailure,
        DeckActions.removeCardFailure,
      ),
      map(({ deckId }) => DeckActions.refreshDeck({ id: deckId })),
    ),
  );

  notifyFailure$ = createEffect(
    () =>
      this.actions$.pipe(
        ofType(
          DeckActions.createDeckFailure,
          DeckActions.updateDeckMetaFailure,
          DeckActions.deleteDeckFailure,
          DeckActions.addCardFailure,
          DeckActions.updateCardFailure,
          DeckActions.removeCardFailure,
        ),
        // Whoever waits for this write says the reason where the reader is (save-answer.ts).
        filter((failure) => !('answers' in failure && failure.answers)),
        tap(({ error }) => this.toast.error(error)),
      ),
    { dispatch: false },
  );

  constructor(
    private actions$: Actions,
    private api: DeckApiService,
    private toast: ToastService,
    private store: Store<AppState>,
    private writes: CountWrites,
    private notice: OfflineNoticeService,
  ) {}
}
