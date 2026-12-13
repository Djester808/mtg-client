import { CardDto } from './card.models';

export interface ForumPostSummary {
  id: string;
  deckId: string;
  authorUsername: string;
  deckName: string;
  deckCoverUri: string | null;
  deckFormat: string | null;
  description: string | null;
  colorIdentity: string[];
  cardCount: number;
  commentCount: number;
  publishedAt: string;
}

/**
 * One card row of a published deck, as anonymous readers get it (API `PublicDeckCardDto`).
 * Deliberately not `CollectionCardDto`: the owner's notes, tags, condition, language,
 * acquisition date and price at add never leave the owner's endpoints (MtgEngine #24).
 */
export interface PublicDeckCard {
  id: string;
  oracleId: string;
  scryfallId: string | null;
  quantity: number;
  quantityFoil: number;
  quantityEtched: number;
  board: 'main' | 'side' | 'maybe';
  cardDetails: CardDto | null;
}

/** A published deck. Public, so its author is named by username only. */
export interface ForumPostDetail {
  id: string;
  deckId: string;
  authorUsername: string;
  deckName: string;
  deckCoverUri: string | null;
  deckFormat: string | null;
  commanderOracleId: string | null;
  secondaryCommanderOracleId?: string | null;
  commanderImageUri: string | null;
  commanderName: string | null;
  description: string | null;
  colorIdentity: string[];
  publishedAt: string;
  updatedAt: string;
  cards: PublicDeckCard[];
  comments: ForumComment[];
}

export interface ForumComment {
  id: string;
  authorUsername: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}
