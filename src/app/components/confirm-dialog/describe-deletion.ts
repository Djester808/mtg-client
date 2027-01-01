import { formatCount } from '../../utils/format-count';
/**
 * The sentence a delete confirmation shows for something that holds cards: what goes, how
 * much of it, anything else that goes with it, and how long it can be taken back. One wording
 * for collections and decks, so the two confirmations read the same.
 *
 * `alsoDeleted` names what is removed alongside it ("its forum post and all of its comments").
 * The server keeps a deleted collection or deck hidden and answers with a short undo offer
 * (MtgEngine#27), which the undo banner shows; after that it is gone for the user.
 */
export function describeDeletion(
  noun: 'collection' | 'deck',
  cardCount: number,
  alsoDeleted?: string,
): string {
  const cards = `${formatCount(cardCount)} card${cardCount === 1 ? '' : 's'}`;
  const what = cardCount > 0 ? `This ${noun} and its ${cards}` : `This empty ${noun}`;
  const along = alsoDeleted ? `, along with ${alsoDeleted}` : '';
  return `${what} will be deleted${along}. You can undo it for a few seconds afterwards.`;
}

/** What the undo banner says once a collection or deck is deleted: the role="status" announcement. */
export function deletedLabel(name: string): string {
  return `Deleted “${name}”.`;
}
