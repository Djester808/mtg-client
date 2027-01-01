import { createSelector } from '@ngrx/store';
import { AppState } from '..';
import { DeckState, withBuildSteps } from './deck.reducer';

const selectDeckState = (state: AppState) => state.deck as DeckState;

export const selectDecks = createSelector(selectDeckState, (s) => s.decks);
export const selectActiveDeck = createSelector(selectDeckState, withBuildSteps);
export const selectDeckLoading = createSelector(selectDeckState, (s) => s.loading);
export const selectDeckError = createSelector(selectDeckState, (s) => s.error);
export const selectDeckListFailure = createSelector(selectDeckState, (s) => s.listFailure);
/** The deck list did not load and has nothing on screen (MtgEngine#447). */
export const selectDeckListLoadFailed = createSelector(selectDeckState, (s) => !!s.listLoadFailed);
/** The deck that did not load, or null. */
export const selectFailedDeck = createSelector(selectDeckState, (s) => s.failedDeck ?? null);
/** Decks whose delete is still in flight. */
export const selectDeletingDeckIds = createSelector(
  (state: AppState) => selectDeckState(state).deletingIds,
  (ids): ReadonlySet<string> => new Set(ids ?? []),
);
