import { CollectionCardDto } from './collection.models';

/** Value at the current printing's USD price. A missing price still counts as a copy. */
export function collectionValuation(cards: CollectionCardDto[]) {
  const summary = { value: 0, priced: 0, copies: 0 };
  for (const card of cards) {
    for (const [quantity, price] of [
      [card.quantity, card.cardDetails?.prices?.usd],
      [card.quantityFoil, card.cardDetails?.prices?.usdFoil],
      [card.quantityEtched ?? 0, card.cardDetails?.prices?.usdEtched],
    ]) {
      summary.copies += quantity ?? 0;
      if (price != null) {
        summary.value += (quantity ?? 0) * price;
        summary.priced += quantity ?? 0;
      }
    }
  }
  return summary;
}
