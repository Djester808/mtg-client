import { TileMenuItem } from '../../components/tile-menu/tile-menu.component';
import { collectionValuation } from '../../models/collection-valuation';
import { DeckDetailDto, DeckDto } from '../../services/deck-api.service';
import { hasCommanders } from '../card-rules';

/**
 * The main board's price for the header, counted as the deck list's is. Null when no copy
 * has a price: an unknown price is never shown as $0.
 */
export function deckPrice(deck: DeckDetailDto): { value: number; unpriced: number } | null {
  const main = deck.cards.filter((c) => (c.board ?? 'main') === 'main');
  const { value, priced, copies } = collectionValuation(main);
  return priced ? { value, unpriced: copies - priced } : null;
}

/** What the header draws while the deck is on its way (MtgEngine#1194). */
export interface AwaitedDeck {
  /** Stands in for the deck in the header only: it has no cards and no verdict yet. */
  deck: DeckDetailDto;
  copies: number;
  price: ReturnType<typeof deckPrice>;
  commander: { full: string | null; front: string | null };
}

/**
 * The header keeps the room of the deck that is coming, from the row the deck list already
 * has. With no row (a direct link) it keeps the usual one: a Commander deck, a one-line name.
 */
export function awaitedDeck(id: string, row?: DeckDto): AwaitedDeck {
  const format = row ? row.format : 'commander';
  const copies = row?.cardCount ?? 0;
  const names = [row?.commanderName, row?.secondaryCommanderName].filter((n): n is string => !!n);
  const full = names.join(' + ') || null;
  const front = names.map((name) => name.split(' // ')[0]).join(' + ') || null;
  return {
    copies,
    price: row?.priceUsd != null ? { value: row.priceUsd, unpriced: row.unpricedCount ?? 0 } : null,
    commander: { full, front: front === full ? null : front },
    deck: {
      id,
      name: row?.name ?? 'Loading…',
      coverUri: row?.coverUri ?? null,
      format,
      commanderOracleId: row?.commanderOracleId ?? null,
      tags: [],
      notes: null,
      isPublished: false,
      createdAt: '',
      updatedAt: '',
      cards: [],
      // A commander deck's count names its size, "100/100", the wider form.
      ...(hasCommanders(format) && {
        legality: {
          isLegal: false,
          cardCount: copies,
          minCards: 100,
          maxCards: 100,
          issues: [],
          cards: [],
        },
      }),
      legalityCheck: 'pending',
    },
  };
}

/**
 * The More menu (MtgEngine#848). It holds Publish on every width; the compact header has no
 * room for Rename and the tags either.
 */
export function deckMoreItems(deck: DeckDetailDto, compact: boolean): TileMenuItem[] {
  const items: TileMenuItem[] = [];
  items.push(
    deck.isPublished
      ? { id: 'published', label: 'Published', icon: 'bi-check2-circle', offlineOk: true }
      : { id: 'publish', label: 'Publish', icon: 'bi-share' },
  );
  if (compact) {
    const tags = deck.tags?.length ?? 0;
    items.push(
      { id: 'rename', label: 'Rename', icon: 'bi-pencil' },
      {
        id: 'tags',
        label: 'Tags',
        icon: 'bi-tags',
        value: tags ? `${tags}` : undefined,
        offlineOk: true,
      },
    );
  }
  items.push(
    {
      id: 'notes',
      label: 'Notes',
      icon: 'bi-journal-text',
      offlineOk: true,
      divider: compact,
    },
    { id: 'suggest', label: 'Suggest cards', icon: 'bi-stars' },
    { id: 'refine', label: 'Refine with AI', icon: 'bi-wrench-adjustable' },
    { id: 'export', label: 'Export', icon: 'bi-box-arrow-up', divider: true },
    { id: 'cover', label: 'Deck cover', icon: 'bi-image' },
  );
  return items;
}
