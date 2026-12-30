import { Actions, ofType } from '@ngrx/effects';
import { Store } from '@ngrx/store';
import {
  EMPTY,
  Observable,
  combineLatest,
  distinctUntilChanged,
  filter,
  map,
  switchMap,
  take,
} from 'rxjs';
import { DeckActions } from './deck.actions';
import type { DeckState } from './deck.reducer';
import { DeckDetailDto } from '../../services/deck-api.service';

/**
 * What a deck shows while nobody has its verdict (MtgEngine#1024): no problem, no tick and no
 * count. Only the format's size bounds stay, which a card or commander edit cannot move.
 */
export function unjudged(
  deck: DeckDetailDto,
  check: 'pending' | 'failed' = 'pending',
  error?: string,
): Pick<DeckDetailDto, 'legality' | 'legalityCheck' | 'legalityError'> {
  return {
    legality: deck.legality && {
      ...deck.legality,
      isLegal: true,
      isComplete: false,
      issues: [],
      cards: [],
    },
    legalityCheck: check,
    legalityError: error,
  };
}

/** A saved edit of one of these changes what the server's verdict is about. */
export function changesVerdict(edit: {
  format?: string | null;
  commanderOracleId?: string | null;
  secondaryCommanderOracleId?: string | null;
}): boolean {
  return (
    edit.format !== undefined ||
    edit.commanderOracleId !== undefined ||
    edit.secondaryCommanderOracleId !== undefined
  );
}

/** A pending format or commander save supersedes both full-deck and verdict reads. */
export function pendingVerdict(queue: DeckState['pendingMeta'], id: string) {
  return !!queue?.some(({ edit }) => edit.id === id && changesVerdict(edit));
}

export function readBlocked(state: DeckState | undefined, id: string) {
  return (
    !!state?.buildSteps?.some((step) => step.deckId === id) ||
    pendingVerdict(state?.pendingMeta, id)
  );
}

/**
 * Reads the deck once nothing is being written to it. A press during a refresh cancels the stale
 * read. Reopen and Undo also wait for the queue to drain, including writes started before leaving
 * the page, and for a save of the name, notes or format, which an answer read before it would put
 * back (#1110).
 */
export function readWhenIdle(
  store: Store<{ deck?: DeckState }>,
  writing: Observable<boolean>,
  id: string,
  read: () => Observable<DeckDetailDto>,
) {
  return combineLatest([
    store.select((s) => readBlocked(s?.deck, id)),
    // Any waiting name or notes save too, not only one that changes the verdict.
    store.select((s) => !!s?.deck?.pendingMeta?.some((item) => item.edit.id === id)),
    writing,
  ]).pipe(
    map(([blocked, meta, busy]) => blocked || meta || busy),
    distinctUntilChanged(),
    switchMap((busy) => (busy ? EMPTY : read())),
    take(1),
  );
}

export function verdictEdits(actions: Actions, id?: string) {
  return actions.pipe(
    ofType(DeckActions.updateDeckMeta),
    filter((edit) => (id === undefined || edit.id === id) && changesVerdict(edit)),
  );
}
