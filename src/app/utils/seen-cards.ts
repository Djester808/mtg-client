import { formatCount } from './format-count';
// What a bulk change tells the API the reader saw, so copies added in another tab are not
// taken with it (MtgEngine#962, #997). Mirrors MtgEngine.Api/Dtos SeenCollectionCard.

import { HttpErrorResponse } from '@angular/common/http';
import { CARD_FINISHES, FinishInfo, finishQuantity, finishTotal } from '../models/card-finishes';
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
const NO_FINISH = 'Some selected cards have no copy in that finish. Reload and try again.';

/**
 * One snapshot per selected id, in the order the ids are sent. `rows` are the stored rows the
 * grid draws from, not its grouped tiles: a tile's total spans rows the change does not touch.
 * An id with no row is sent as nothing seen, which the API refuses.
 */
export function seenCards(ids: readonly string[], rows: readonly CollectionCardDto[]): SeenCard[] {
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.map((id) => seenCard(byId.get(id)));
}

export function seenCard(row?: CollectionCardDto): SeenCard {
  return {
    board: row?.board === 'side' || row?.board === 'maybe' ? row.board : 'main',
    quantity: row?.quantity ?? 0,
    quantityFoil: row?.quantityFoil ?? 0,
    quantityEtched: row?.quantityEtched ?? 0,
  };
}

/** DELETE accepts the same snapshot as PUT, under the seen query prefix. */
export function seenParams(seen?: SeenCard) {
  return (
    seen && {
      'seen.board': seen.board,
      'seen.quantity': seen.quantity,
      'seen.quantityFoil': seen.quantityFoil,
      'seen.quantityEtched': seen.quantityEtched,
    }
  );
}

/** The most rows one bulk change takes (the API's `CardIds` limit). */
export const MAX_BULK_ROWS = 500;
export const TOO_MANY_ROWS = 'Too many to change at once. Select fewer cards.';

/**
 * How a window names what a bulk change will touch: "2 cards", or "3 copies of 1 card" when the
 * copies are not one a card. A card is a tile: a row, or with `merged` every row of one card.
 * `rows` are the stored rows, never the merged tiles (MtgEngine#1033).
 */
export function selectionWords(
  ids: ReadonlySet<string>,
  rows: readonly CollectionCardDto[],
  merged: boolean,
): string {
  const picked = rows.filter((row) => ids.has(row.id));
  // An id whose row is not loaded has no copies to count: name the selection by its ids.
  if (picked.length !== ids.size) return cardWords(ids.size);
  const cards = merged ? new Set(picked.map((row) => row.oracleId)).size : picked.length;
  const copies = picked.reduce((n, row) => n + finishTotal(row), 0);
  return copies === cards
    ? cardWords(cards)
    : `${formatCount(copies)} copies of ${cardWords(cards)}`;
}

/** The filters the API applies to each finish of a row; '' is off. */
export interface FinishFilters {
  finish: string;
  condition: string;
  tag: string;
}

/**
 * The finishes the selected rows hold that these filters leave out, "Regular and Foil", or ''
 * when there is none. A bulk change takes whole rows, so they go with it (MtgEngine#1046).
 * Mirrors the API's CollectionFilterIndex.MatchingCopies.
 */
export function leftOutFinishes(
  ids: ReadonlySet<string>,
  rows: readonly CollectionCardDto[],
  { finish, condition, tag }: FinishFilters,
): string {
  const same = (a: string | null | undefined, b: string) => a?.toLowerCase() === b.toLowerCase();
  const picked = rows.filter((row) => ids.has(row.id));
  const names = CARD_FINISHES.filter(({ value }) =>
    picked.some((row) => {
      const data = row.finishData?.[value] ?? row;
      const shown =
        (!finish || value === finish) &&
        (!condition || same(data.condition, condition)) &&
        (!tag || !!data.tags?.some((t) => same(t, tag)));
      return finishQuantity(row, value) > 0 && !shown;
    }),
  ).map((f) => f.label);
  return names.length > 2
    ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
    : names.join(' and ');
}

/**
 * What a remove of one finish takes from the selected rows, or null when it cannot: no Finish
 * filter, or a selected row that is not loaded or holds no copy of it (the API refuses that).
 */
export function finishTake(
  ids: ReadonlySet<string>,
  rows: readonly CollectionCardDto[],
  finish: string,
): { finish: FinishInfo; copies: number } | null {
  const info = CARD_FINISHES.find((f) => f.value === finish);
  const picked = rows.filter((row) => ids.has(row.id));
  if (!info || !picked.length || picked.length !== ids.size) return null;
  const counts = picked.map((row) => finishQuantity(row, info.value));
  if (counts.includes(0)) return null;
  return { finish: info, copies: counts.reduce((a, b) => a + b) };
}

function cardWords(n: number): string {
  return `${formatCount(n)} ${n === 1 ? 'card' : 'cards'}`;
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
  if (err.status === 409) return detail === CHANGED || detail === NO_FINISH;
  return err.status === 404 && detail === GONE;
}
