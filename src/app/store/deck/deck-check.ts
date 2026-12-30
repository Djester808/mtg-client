import { Actions, ofType } from '@ngrx/effects';
import { filter } from 'rxjs';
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

export function verdictEdits(actions: Actions, id?: string) {
  return actions.pipe(
    ofType(DeckActions.updateDeckMeta),
    filter((edit) => (id === undefined || edit.id === id) && changesVerdict(edit)),
  );
}
