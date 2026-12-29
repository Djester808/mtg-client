import { TileMenuItem } from '../../components/tile-menu/tile-menu.component';
import { collectionValuation } from '../../models/collection-valuation';
import { DeckDetailDto } from '../../services/deck-api.service';
import { hasCommanders } from '../deck-status/deck-status';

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
 * The More menu (MtgEngine#848). A phone has no room for Commander, Publish, Rename and the
 * tags.
 */
export function deckMoreItems(deck: DeckDetailDto, phone: boolean): TileMenuItem[] {
  const items: TileMenuItem[] = [];
  if (phone) {
    const tags = deck.tags?.length ?? 0;
    if (hasCommanders(deck.format)) {
      items.push({ id: 'commander', label: 'Commander', icon: 'bi-person-badge', offlineOk: true });
    }
    items.push(
      deck.isPublished
        ? { id: 'published', label: 'Published', icon: 'bi-check2-circle', offlineOk: true }
        : { id: 'publish', label: 'Publish', icon: 'bi-share' },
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
      divider: phone,
    },
    { id: 'suggest', label: 'Suggest cards', icon: 'bi-stars' },
    { id: 'refine', label: 'Refine with AI', icon: 'bi-wrench-adjustable' },
    { id: 'export', label: 'Export', icon: 'bi-box-arrow-up', divider: true },
    { id: 'cover', label: 'Deck cover', icon: 'bi-image' },
  );
  return items;
}
