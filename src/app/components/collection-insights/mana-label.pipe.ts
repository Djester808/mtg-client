import { Pipe, PipeTransform } from '@angular/core';
import { COLOR_CHIPS } from '../filter-chips/filter-chip-sets';

/** A colour label drawn as mana symbols beside the colour names they stand for. */
export interface ManaLabel {
  /** Mana-font suffixes (`w`, `u`, `multicolor`…), in WUBRG order whatever the label's. */
  symbols: string[];
  /** The words that say the same thing: "Black", "White, Blue", "Colorless". */
  name: string;
}

/**
 * Reads a Colors or Color identity label ("B", "WU", "Colorless", "Multicolor") through the
 * filter chips' colour vocabulary, so a row shows each symbol once with its name instead of
 * the symbol and its letter (MtgEngine#435). Any other label ("Other") is null and stays text.
 */
@Pipe({ name: 'manaLabel', standalone: true })
export class ManaLabelPipe implements PipeTransform {
  transform(label: string): ManaLabel | null {
    const named = COLOR_CHIPS.find((c) => c.title === label);
    // An identity arrives in any order ("BGUW"); the chips' own order is the game's WUBRG.
    const chips = named ? [named] : COLOR_CHIPS.filter((c) => label.includes(c.code));
    if (chips.length !== label.length && !named) return null;
    return {
      symbols: chips.map((c) => c.symbol!),
      name: chips.map((c) => c.title).join(', '),
    };
  }
}
