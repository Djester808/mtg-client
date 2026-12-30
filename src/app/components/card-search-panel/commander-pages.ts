import { EMPTY, of, Observable, expand, map, takeLast } from 'rxjs';
import { DeckCommanders } from '../../deck/deck-commanders';
import { CardDto } from '../../models/card.models';

/** Page the filtered stream. A retry resumes at the failed raw offset, keeping
 * matches from earlier reads private until the whole visible page is ready. */
export function commanderPages(
  read: (offset: number) => Observable<CardDto[]>,
  format: string | null,
  size: number,
) {
  const seen = new Set<string>();
  const pending: CardDto[] = [];
  let offset = 0;

  let more = true;
  return () =>
    (more ? read(offset) : of([])).pipe(
      expand((cards) => {
        const before = seen.size;
        for (const card of cards) {
          if (seen.has(card.oracleId)) continue;
          seen.add(card.oracleId);
          if (DeckCommanders.eligible(card, format)) pending.push(card);
        }
        offset += cards.length;
        // A repeated page is not progress, even when the server returns a full batch.
        more = cards.length === size && seen.size > before;
        return more && pending.length < size ? read(offset) : EMPTY;
      }),
      takeLast(1),
      map(() => pending.splice(0, size)),
    );
}
