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
