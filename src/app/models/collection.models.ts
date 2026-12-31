import { CardDto } from './card.models';
import type { SeenCard } from '../utils/seen-cards';

export interface CollectionDto {
  id: string;
  name: string;
  description: string | null;
  coverUri: string | null;
  cardCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CollectionCardDto {
  storageLocationId?: string | null;
  language?: string;
  condition?: string | null;
  tags?: string[];
  id: string;
  oracleId: string;
  scryfallId: string | null;
  quantity: number;
  quantityFoil: number;
  quantityEtched?: number;
  notes: string | null;
  board?: string;
  addedAt: string;
  /** Market price when this entry was created; null for entries predating price tracking. */
  priceUsdAtAdd?: number | null;
  priceUsdFoilAtAdd?: number | null;
  priceUsdEtchedAtAdd?: number | null;
  finishData?: Record<
    string,
    { condition: string | null; tags: string[]; addedAt: string | null; priceAtAdd: number | null }
  >;
  cardDetails: CardDto | null;
}

/** Moves copies of one card row to another collection; omit quantities to move it whole. */
export interface MoveCardRequest {
  seen?: SeenCard;
  targetCollectionId: string;
  quantity?: number | null;
  quantityFoil?: number | null;
  quantityEtched?: number | null;
}

/**
 * The whole-collection half of `CollectionPageData`, which most card changes answer with
 * (MtgEngine#115), so the page updates its header, value line, Insights and set filter
 * without refetching. Null when the id names a deck, or from an API that predates it.
 */
export type CollectionSummary = Pick<
  CollectionPageData,
  'totalRows' | 'valuation' | 'insights' | 'setOptions'
>;

/** A fold answers with the surviving row and the ids it absorbed instead of totals. */
export interface CollectionCardChangedDto extends CollectionCardDto {
  removedIds?: string[];
  summary?: CollectionSummary | null;
}

/** Remove answers with the rows that changed, the ids that left, and the new totals. */
export interface CollectionCardsChangedDto {
  rows: CollectionCardDto[];
  removedIds: string[];
  summary?: CollectionSummary | null;
}

export interface MoveCardResultDto {
  /** The destination row after the moved copies were folded in. */
  target: CollectionCardDto;
  /** What is left in the source, or null when the row moved whole. */
  sourceRemainder: CollectionCardDto | null;
  /** The source collection's new totals. */
  summary?: CollectionSummary | null;
}

/** Moves several whole card rows at once. */
export interface MoveCardsRequest {
  targetCollectionId: string;
  cardIds: string[];
  /** What the reader saw, one row per id in the same order; the API refuses a changed row. */
  seen?: SeenCard[];
}

export interface MoveCardsResultDto {
  cardsMoved: number;
  cardsFolded: number;
  copiesTransferred: number;
  /** Source rows that no longer exist, so the view can drop them. */
  removedCardIds: string[];
  /** The source collection's new totals. */
  summary?: CollectionSummary | null;
}

export interface MergeCollectionsRequest {
  sourceCollectionId: string;
  deleteSource?: boolean;
}

export interface MergeCollectionsResultDto {
  cardsMoved: number;
  cardsFolded: number;
  copiesTransferred: number;
  sourceDeleted: boolean;
  target: CollectionDetailDto;
}

/**
 * What can happen to a card in a collection. Mirrors the API's
 * `CollectionCardEventType`, which serializes as its name, not an ordinal.
 */
export type CardHistoryEventType =
  | 'Added'
  | 'QuantityChanged'
  | 'PrintingChanged'
  | 'Removed'
  | 'MovedOut'
  | 'MovedIn';

/**
 * One entry in the card modal's History tab.
 *
 * Every name here is the value recorded when the event happened, not resolved now — a
 * collection can be renamed or deleted, and the history has to keep reading correctly
 * either way. `setCode` is only populated for events where the server already had the
 * card definition in hand (the add path), so treat null as "not recorded", not "unknown
 * printing".
 */
export interface CardHistoryEntryDto {
  id: string;
  eventType: CardHistoryEventType;
  collectionId: string;
  collectionName: string;
  isDeck: boolean;
  board: string;
  scryfallId: string | null;
  setCode: string | null;
  quantityDelta: number;
  quantityFoilDelta: number;
  quantityEtchedDelta?: number;
  quantityAfter: number;
  quantityFoilAfter: number;
  quantityEtchedAfter?: number;
  counterpartCollectionId: string | null;
  /** The other collection in a transfer; null for everything else. */
  counterpartCollectionName: string | null;
  priceUsd: number | null;
  createdAt: string;
}

/** One day's prices for a printing, from the price-history endpoint. */
export interface PricePointDto {
  date: string;
  usd: number | null;
  usdFoil: number | null;
  usdEtched: number | null;
  eur: number | null;
  eurFoil: number | null;
  tix: number | null;
}

/**
 * One day's total for a collection, from the owner-only value-history endpoint.
 * Oldest first; a day the snapshot worker missed has no point.
 */
export interface CollectionValuePointDto {
  date: string;
  valueUsd: number;
  pricedCopies: number;
}

export interface CollectionPageData {
  page: number;
  pageSize: number;
  total: number;
  totalRows: number;
  matchingCopies?: number;
  valuation: { value: number; priced: number; copies: number };
  insights: import('../services/collection-insights.service').CollectionInsight[];
  setOptions: { value: string; label: string }[];
  queryError: string | null;
}
export interface CollectionDetailDto {
  kind?: 'collection' | 'trade' | 'wishlist';
  pageData?: CollectionPageData;
  id: string;
  name: string;
  description: string | null;
  coverUri: string | null;
  createdAt: string;
  updatedAt: string;
  cards: CollectionCardDto[];
}

export interface CreateCollectionRequest {
  name: string;
  description?: string | null;
}

export interface UpdateCollectionRequest {
  name: string;
  description?: string | null;
  coverUri?: string | null;
}

/** The three finishes a collection row counts separately. */
export type CardFinish = 'nonfoil' | 'foil' | 'etched';

export interface AddCardToCollectionRequest {
  language?: string;
  oracleId: string;
  scryfallId?: string | null;
  quantity?: number;
  quantityFoil?: number;
  quantityEtched?: number;
  notes?: string | null;
  board?: string;
  /** Files the row there, also when the copies fold into an existing row. Absent keeps it. */
  storageLocationId?: string;
}

export interface UpdateCollectionCardRequest {
  seen?: { board: string; quantity: number; quantityFoil: number; quantityEtched: number };
  quantityEtched?: number;
  updateNotes?: boolean;
  quantity: number;
  quantityFoil: number;
  scryfallId?: string | null;
  notes?: string | null;
  /** Moves the row's copies to another board of a deck; `seen` must go with it. */
  board?: 'main' | 'side' | 'maybe';
}

/**
 * Scryfall's daily market prices for one printing (USD TCGplayer, EUR Cardmarket,
 * tix Cardhoarder). A null field means no listing for that finish, not zero.
 */
export interface CardPricesDto {
  usd: number | null;
  usdFoil: number | null;
  usdEtched: number | null;
  eur: number | null;
  eurFoil: number | null;
  tix: number | null;
  /** TCGplayer product id → tcgplayer.com/product/{id}. */
  tcgplayerId: number | null;
  /** Cardmarket product id (no stable public URL; unused for links). */
  cardmarketId: number | null;
  /** MTGO catalog id → cardhoarder.com/cards/{id}. */
  mtgoId: number | null;
}

export interface PrintingDto {
  scryfallId: string;
  setCode: string;
  setName: string;
  collectorNumber: string | null;
  imageUriSmall: string | null;
  imageUriNormal: string | null;
  imageUriLarge: string | null;
  imageUriNormalBack: string | null;
  oracleText: string | null;
  flavorText: string | null;
  artist: string | null;
  manaCost: string | null;
  /** Optional so object literals predating prices (tests, factories) stay valid. */
  prices?: CardPricesDto | null;
  /** The finishes this printing comes in, in registry order (MtgEngine#633). */
  finishes?: CardFinish[];
}

// SetSummaryDto lives in card.models.ts. A second, narrower copy here used to shadow
// it through card.models' re-export — which shape you got depended on the import path.
