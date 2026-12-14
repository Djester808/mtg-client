/**
 * The sentence a delete confirmation shows for something that holds cards: what goes, how
 * much of it, anything else that goes with it, and that it cannot be taken back. One wording
 * for collections and decks, so the two confirmations read the same.
 *
 * `alsoDeleted` names what is removed alongside it ("its forum post and all of its comments").
 */
export function describeDeletion(
  noun: 'collection' | 'deck',
  cardCount: number,
  alsoDeleted?: string,
): string {
  const cards = `${cardCount} card${cardCount === 1 ? '' : 's'}`;
  const what = cardCount > 0 ? `This ${noun} and its ${cards}` : `This empty ${noun}`;
  const along = alsoDeleted ? `, along with ${alsoDeleted}` : '';
  return `${what} will be deleted${along}. This cannot be undone.`;
}
