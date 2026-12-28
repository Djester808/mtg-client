import { restartOnSessionChange } from '../session-boundary';
import { Injectable } from '@angular/core';
import { Store } from '@ngrx/store';
import { Actions, createEffect, ofType } from '@ngrx/effects';
import {
  EMPTY,
  catchError,
  concatMap,
  filter,
  map,
  mergeMap,
  of,
  race,
  switchMap,
  take,
  tap,
  withLatestFrom,
} from 'rxjs';
import { AppState } from '..';
import { DeckActions } from './deck.actions';
import { selectActiveDeck } from './deck.selectors';
import { DeckApiService } from '../../services/deck-api.service';
import { ToastService } from '../../services/toast.service';
import { describeHttpError } from '../../utils/http-error.utils';
import { deletedLabel } from '../../components/confirm-dialog/describe-deletion';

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
              of(DeckActions.loadDecksFailure({ error: describeHttpError(err) })),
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

  loadDeck$ = createEffect(() =>
    this.actions$.pipe(
      ofType(DeckActions.loadDeck),
      switchMap(({ id }) =>
        this.api.getDeck(id).pipe(
          map((deck) => DeckActions.loadDeckSuccess({ deck })),
          catchError((err) =>
            of(
              DeckActions.loadDeckFailure({
                id,
                status: err?.status ?? 0,
                error: describeHttpError(err),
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
        this.api.getDeck(id).pipe(
          withLatestFrom(this.store.select(selectActiveDeck)),
          filter(([deck, active]) => active?.id === deck.id),
          map(([deck]) => DeckActions.loadDeckSuccess({ deck })),
          catchError((err) =>
            of(
              DeckActions.loadDeckFailure({
                id,
                status: err?.status ?? 0,
                error: describeHttpError(err),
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
      concatMap(({ type: _type, ...request }) =>
        this.api.createDeck(request).pipe(
          map((deck) => DeckActions.createDeckSuccess({ deck })),
          catchError((err) => of(DeckActions.createDeckFailure({ error: describeHttpError(err) }))),
        ),
      ),
      restartOnSessionChange(this.actions$),
    ),
  );

  updateDeckMeta$ = createEffect(() =>
    this.actions$.pipe(
      ofType(DeckActions.updateDeckMeta),
      // Only the fields the caller set travel: the server keeps anything left out.
      concatMap(({ id, type: _type, ...patch }) =>
        this.api.updateDeck(id, patch).pipe(
          map((deck) => DeckActions.updateDeckMetaSuccess({ deck })),
          catchError((err) =>
            of(DeckActions.updateDeckMetaFailure({ error: describeHttpError(err) })),
          ),
        ),
      ),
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
      mergeMap(({ deckId, request }) =>
        this.api.addCard(deckId, request).pipe(
          map((card) => DeckActions.addCardSuccess({ deckId, card })),
          catchError((err) =>
            of(DeckActions.addCardFailure({ deckId, error: describeHttpError(err) })),
          ),
        ),
      ),
      restartOnSessionChange(this.actions$),
    ),
  );

  // concatMap, not mergeMap: quantity updates are absolute writes, so they must
  // reach the server in dispatch order or rapid +/- clicks race last-write-wins.
  updateCard$ = createEffect(() =>
    this.actions$.pipe(
      ofType(DeckActions.updateCard),
      concatMap(({ deckId, cardId, request }) =>
        this.api.updateCard(deckId, cardId, request).pipe(
          map((card) => DeckActions.updateCardSuccess({ deckId, card })),
          catchError((err) =>
            of(DeckActions.updateCardFailure({ deckId, error: describeHttpError(err) })),
          ),
        ),
      ),
      restartOnSessionChange(this.actions$),
    ),
  );

  removeCard$ = createEffect(() =>
    this.actions$.pipe(
      ofType(DeckActions.removeCard),
      concatMap(({ deckId, cardId }) =>
        this.api.removeCard(deckId, cardId).pipe(
          map(() => DeckActions.removeCardSuccess({ deckId, cardId })),
          catchError((err) =>
            of(DeckActions.removeCardFailure({ deckId, error: describeHttpError(err) })),
          ),
        ),
      ),
      restartOnSessionChange(this.actions$),
    ),
  );

  // Legality is the server's (one rule source), so a card edit that landed asks for the new
  // verdict. switchMap: only the latest answer matters while edits are still arriving.
  refreshLegality$ = createEffect(() =>
    this.actions$.pipe(
      ofType(
        DeckActions.addCardSuccess,
        DeckActions.updateCardSuccess,
        DeckActions.removeCardSuccess,
      ),
      switchMap(({ deckId }) =>
        this.api.getDeckLegality(deckId).pipe(
          map((legality) => DeckActions.refreshLegalitySuccess({ deckId, legality })),
          // The verdict on screen stays until the next edit lands; a failed recheck is not
          // worth a toast.
          catchError(() => EMPTY),
        ),
      ),
      restartOnSessionChange(this.actions$),
    ),
  );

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
        tap(({ error }) => this.toast.error(error)),
      ),
    { dispatch: false },
  );

  constructor(
    private actions$: Actions,
    private api: DeckApiService,
    private toast: ToastService,
    private store: Store<AppState>,
  ) {}
}
