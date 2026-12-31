import { CardDto, CardType, CollectionCardDto } from '../models/card.models';
import { DeckDetailDto } from '../services/deck-api.service';

/** Shared selection identity for every deck view; eligibility is validated by the API. */
export class DeckCommanders {
  /** Only an older answer without a verdict falls back to the old picker. */
  static eligible(card: CardDto | null | undefined, format: string | null): boolean {
    if (!card) return false;
    if (card.commanderFormats != null) return card.commanderFormats.includes(format ?? 'commander');
    return (
      !!card.supertypes?.includes('Legendary') &&
      !!(
        card.cardTypes?.includes(CardType.Creature) ||
        card.cardTypes?.includes(CardType.Planeswalker)
      )
    );
  }

  /** Null means a named commander is not known. An empty identity still excludes coloured cards. */
  static identity(
    deck: Pick<
      DeckDetailDto,
      'cards' | 'format' | 'commanderOracleId' | 'secondaryCommanderOracleId'
    >,
  ) {
    if (
      !deck.commanderOracleId ||
      !['commander', 'brawl'].includes(deck.format?.toLowerCase() ?? '')
    )
      return null;
    const leader = (id: string | null | undefined) =>
      deck.cards.find((c) => c.oracleId === id && c.board !== 'side' && c.board !== 'maybe')
        ?.cardDetails;
    const first = leader(deck.commanderOracleId);
    const second = leader(deck.secondaryCommanderOracleId);
    if (!first || (deck.secondaryCommanderOracleId && !second)) return null;
    return [...new Set([...(first.colorIdentity ?? []), ...(second?.colorIdentity ?? [])])];
  }

  static isSelected(deck: DeckDetailDto, card: CollectionCardDto): boolean {
    return (
      card.oracleId === deck.commanderOracleId || card.oracleId === deck.secondaryCommanderOracleId
    );
  }

  static cards(deck: DeckDetailDto): CollectionCardDto[] {
    return deck.cards.filter(
      (card) => (card.board ?? 'main') === 'main' && this.isSelected(deck, card),
    );
  }

  static candidates(deck: DeckDetailDto): CollectionCardDto[] {
    const seen = new Set<string>();
    return deck.cards.filter((card) => {
      if (
        (card.board ?? 'main') !== 'main' ||
        card.oracleId === deck.commanderOracleId ||
        seen.has(card.oracleId) ||
        !card.cardDetails?.supertypes?.includes('Legendary')
      )
        return false;
      seen.add(card.oracleId);
      return true;
    });
  }
}
