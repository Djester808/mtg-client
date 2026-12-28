// What a bulk change tells the API the reader saw, so copies added in another tab are not
// taken with it (MtgEngine#962, #997). Mirrors MtgEngine.Api/Dtos SeenCollectionCard.

import { HttpErrorResponse } from '@angular/common/http';
import { CollectionCardDto } from '../models/collection.models';
import { describeHttpError } from './http-error.utils';

export interface SeenCard {
  board: 'main' | 'side' | 'maybe';
  quantity: number;
  quantityFoil: number;
  quantityEtched: number;
}

/** The API's words for a bulk change it refused because a row changed or left. */
const CHANGED = 'Some cards changed. Reload and try again.';
const GONE = 'One or more selected cards are no longer in this collection.';

/**
 * One snapshot per selected id, in the order the ids are sent. `rows` are the stored rows the
 * grid draws from, not its grouped tiles: a tile's total spans rows the change does not touch.
 * An id with no row is sent as nothing seen, which the API refuses.
 */
export function seenCards(ids: readonly string[], rows: readonly CollectionCardDto[]): SeenCard[] {
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.map((id) => {
    const row = byId.get(id);
    return {
      // Every board but side and maybe is shown, and compared, as main.
      board: row?.board === 'side' || row?.board === 'maybe' ? row.board : 'main',
      quantity: row?.quantity ?? 0,
      quantityFoil: row?.quantityFoil ?? 0,
      quantityEtched: row?.quantityEtched ?? 0,
    };
  });
}

/** What the store is told about a bulk move that failed. */
export function moveFailure(collectionId: string, targetCollectionId: string, err: unknown) {
  return {
    collectionId,
    targetCollectionId,
    error: describeHttpError(err),
    ...(isStaleSelection(err) && { stale: true }),
  };
}

/** Whether a bulk change failed because the page no longer shows what is stored. */
export function isStaleSelection(err: unknown): boolean {
  if (!(err instanceof HttpErrorResponse)) return false;
  const detail = err.error?.detail;
  return (err.status === 409 && detail === CHANGED) || (err.status === 404 && detail === GONE);
}
