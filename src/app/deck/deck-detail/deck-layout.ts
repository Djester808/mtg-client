import { SelectMenuOption } from '../../components/select-menu/select-menu.component';
import { ViewLayoutOption } from '../../components/collection-view/collection-view.component';
import { finishQuantity } from '../../models/card-finishes';
import { CARD_GROUP_OPTIONS, CardSection } from '../../services/card-grid-filter.service';
import { CollectionCardDto } from '../../models/card.models';

// What the deck page passes to the View panel, and what its group headings say (MtgEngine#847).

/** Grid and Stacks are the visual view with its groups in rows or in columns. */
export type DeckLayout = 'list' | 'grid' | 'stacks' | 'free';

export const DECK_LAYOUTS: ViewLayoutOption[] = [
  { value: 'list', label: 'List', icon: 'bi-list' },
  { value: 'grid', label: 'Grid', icon: 'bi-grid' },
  { value: 'stacks', label: 'Stacks', icon: 'bi-layout-three-columns' },
  { value: 'free', label: 'Free arrange', icon: 'bi-arrows-move' },
];

/** The sorts that work inside a deck's groups. */
export type DeckSort = 'cmc' | 'name' | 'price' | 'rarity' | 'added';

export const DECK_SORTS: SelectMenuOption[] = [
  { value: 'cmc', label: 'Mana value' },
  { value: 'name', label: 'Name' },
  { value: 'price', label: 'Price' },
  { value: 'rarity', label: 'Rarity' },
  { value: 'added', label: 'Date added' },
];

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

const PRICE_KEYS = { nonfoil: 'usd', foil: 'usdFoil', etched: 'usdEtched' } as const;

/** A Free arrange slot as a row of one copy: a row's copies are its regular ones first. */
export function slotCopy(card: CollectionCardDto, ordinal: number): CollectionCardDto {
  const regular = finishQuantity(card, 'nonfoil');
  const foil = finishQuantity(card, 'foil');
  return {
    ...card,
    quantity: ordinal < regular ? 1 : 0,
    quantityFoil: ordinal >= regular && ordinal < regular + foil ? 1 : 0,
    quantityEtched: ordinal >= regular + foil ? 1 : 0,
  };
}

/** The groupings a deck offers, in a deck's words. */
export const DECK_GROUP_OPTIONS: SelectMenuOption[] = CARD_GROUP_OPTIONS.map((option) =>
  option.value === 'cmc' ? { ...option, label: 'Mana value' } : option,
);

const renamed = new WeakMap<CardSection[], CardSection[]>();

/**
 * A deck's section headings say "Mana value" where the shared sections say "CMC". The same
 * sections give the same array back, so a template's rows are not redrawn.
 */
export function deckSections(sections: CardSection[]): CardSection[] {
  let named = renamed.get(sections);
  if (!named) {
    named = sections.map((section) =>
      section.key.startsWith('cmc-')
        ? { ...section, label: `Mana value ${section.key.slice(4)}` }
        : section,
    );
    renamed.set(sections, named);
  }
  return named;
}

/** A heading's price, and what it leaves out. */
export interface GroupPrice {
  price: string;
  note: string;
}

/**
 * What a group's copies are worth, each at its own finish's price. A copy with no known price
 * is never counted as $0: a "+" marks a price that leaves copies out, the note says how many,
 * and a group with no known price has none.
 */
export function groupPrice(cards: readonly CollectionCardDto[]): GroupPrice {
  let total = 0;
  let priced = 0;
  let unpriced = 0;
  for (const card of cards) {
    for (const [finish, key] of Object.entries(PRICE_KEYS)) {
      const copies = finishQuantity(card, finish as keyof typeof PRICE_KEYS);
      if (!copies) continue;
      const price = card.cardDetails?.prices?.[key];
      if (price == null) unpriced += copies;
      else {
        priced += copies;
        total += copies * price;
      }
    }
  }
  return {
    price: priced ? usd.format(total) + (unpriced ? '+' : '') : '',
    note: unpriced ? `${unpriced} without price` : '',
  };
}
