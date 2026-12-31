import { TileMenuItem } from '../../components/tile-menu/tile-menu.component';
import { collectionValuation } from '../../models/collection-valuation';
import { DeckDetailDto } from '../../services/deck-api.service';

/**
 * The main board's price for the header, counted as the deck list's is. Null when no copy
 * has a price: an unknown price is never shown as $0.
 */
export function deckPrice(deck: DeckDetailDto): { value: number; unpriced: number } | null {
  const main = deck.cards.filter((c) => (c.board ?? 'main') === 'main');
  const { value, priced, copies } = collectionValuation(main);
  return priced ? { value, unpriced: copies - priced } : null;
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
