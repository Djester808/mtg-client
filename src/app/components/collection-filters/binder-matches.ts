import { CardDto, CollectionCardDto } from '../../models/card.models';

/** Preserve the first printing for each name so its art, cost and set stay together. */
export function binderMatches(cards: readonly CollectionCardDto[], query: string): CardDto[] {
  const names = new Map<string, CardDto>();
  const prefix = query.trim().toLowerCase();
  for (const { cardDetails: card } of cards) {
    if (card?.name && !names.has(card.name) && card.name.toLowerCase().includes(prefix)) {
      names.set(card.name, card);
    }
  }
  return [...names.keys()]
    .sort()
    .slice(0, 8)
    .map((name) => names.get(name)!);
}
