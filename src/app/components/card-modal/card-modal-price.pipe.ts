import { Pipe, PipeTransform } from '@angular/core';
import { CARD_FINISHES, FinishCounts, finishQuantity } from '../../models/card-finishes';
import { CardFinish, CardPricesDto, CollectionCardDto } from '../../models/card.models';

/** Today's price field for each finish the Prices tab's Finish choice offers. */
export const FINISH_PRICE = { nonfoil: 'usd', foil: 'usdFoil', etched: 'usdEtched' } as const;

/** What this finish cost when the copy was added; null when nothing was recorded. */
export function priceWhenAdded(entry: CollectionCardDto | null, finish: CardFinish): number | null {
  const details = entry?.finishData?.[finish];
  if (details) return details.priceAtAdd;
  const field = {
    nonfoil: 'priceUsdAtAdd',
    foil: 'priceUsdFoilAtAdd',
    etched: 'priceUsdEtchedAtAdd',
  } as const;
  return entry?.[field[finish]] ?? null;
}

/**
 * The header's price for the finishes held: the first of them with a price, else a dash on the
 * first of them, never another finish's amount. With none held, the first priced finish, or a
 * dash. Every amount but the regular one carries its finish's name.
 */
@Pipe({ name: 'modalPrice', standalone: true })
export class ModalPricePipe implements PipeTransform {
  transform(prices: CardPricesDto | null, entry: FinishCounts | null) {
    const held = entry ? CARD_FINISHES.filter((f) => finishQuantity(entry, f.value) > 0) : [];
    const offered = held.length ? held : CARD_FINISHES;
    const priced = offered.find((f) => prices?.[FINISH_PRICE[f.value]] != null);
    const finish = priced ?? held[0];
    return {
      label: !finish || finish.value === 'nonfoil' ? '' : finish.label + ' ',
      amount: priced ? prices![FINISH_PRICE[priced.value]] : null,
    };
  }
}
