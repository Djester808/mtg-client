import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// A real 100-card Commander deck for measuring a list's height (MtgEngine#685): the 64 non-land
// cards and 36 lands with the best EDHREC rank in Scryfall's bulk data, each with its real name,
// cost, type line and Scryfall's small image. Measuring a list on two fixture cards says nothing
// about how tall the deck a reader builds will be.

interface Deck100Card {
  id: string;
  name: string;
  manaCost: string;
  supertypes: string[];
  cardTypes: string[];
  subtypes: string[];
  small: string;
}

interface DeckCard {
  id: string;
  oracleId: string;
  scryfallId: string;
  quantity: number;
  board: string;
  cardDetails: Record<string, unknown>;
}

const read = <T>(file: string) =>
  JSON.parse(readFileSync(join(__dirname, '..', 'fixtures', file), 'utf8')) as T;

/** The fixture deck (deck-detail.json) holding the 100 cards, one of each, all in the main board. */
export function deck100() {
  const deck = read<{ id: string; cards: DeckCard[] }>('deck-detail.json');
  const cards = read<Deck100Card[]>('deck-100-cards.json').map((c, i) => {
    const card = structuredClone(deck.cards[0]);
    const n = String(i).padStart(3, '0');
    card.id = `f0000000-0000-4000-8000-000000100${n}`;
    card.oracleId = `0000bbbb-0000-4000-8000-000000100${n}`;
    card.scryfallId = c.id;
    card.board = 'main';
    card.quantity = 1;
    card.cardDetails = {
      ...card.cardDetails,
      cardId: c.id,
      oracleId: card.oracleId,
      name: c.name,
      manaCost: c.manaCost,
      supertypes: c.supertypes,
      cardTypes: c.cardTypes,
      subtypes: c.subtypes,
      imageUriSmall: c.small,
      imageUriNormal: c.small.replace('/small/', '/normal/'),
    };
    return card;
  });
  return { ...deck, cards };
}
