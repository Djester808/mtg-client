import { Pipe, PipeTransform } from '@angular/core';
import { CARD_FINISHES, FinishCounts, finishQuantity } from '../../models/card-finishes';
import {
  CardDto,
  CardFinish,
  CardPricesDto,
  CollectionCardDto,
  PrintingDto,
} from '../../models/card.models';

/** Today's price field for each finish the Prices tab's Finish choice offers. */
export const FINISH_PRICE = { nonfoil: 'usd', foil: 'usdFoil', etched: 'usdEtched' } as const;

/**
 * The open entry, when its copies are of the printing on view: a deck or a binder hands in
 * the row it was opened from whichever printing is browsed. A row that names no printing
 * counts for any, as the binder gives it only when none of its rows names one. In a deck it
 * means the default printing: `unpinned` is then the card, which describes that printing.
 */
export function heldRow(
  entry: CollectionCardDto | null,
  viewedId: string | null,
  viewed: PrintingDto | undefined,
  unpinned: CardDto | null,
): CollectionCardDto | null {
  if (entry?.scryfallId) return entry.scryfallId === viewedId ? entry : null;
  if (!unpinned || !viewedId) return entry;
  // Without a match, compare nothing.
  return viewed && isDefaultPrinting(viewed, unpinned) ? entry : null;
}

/** A deck card names its default printing by set and number: the one its tile shows. */
export function isDefaultPrinting(printing: PrintingDto, card: CardDto): boolean {
  return printing.setCode === card.setCode && printing.collectorNumber === card.collectorNumber;
}

/**
 * Keep a selected or searched ID while loading. A nonempty list missing it supplies
 * the first entry. Older cards identify their printing by set and number (#1012, #1174).
 */
export function shownPrintingId(
  printings: readonly PrintingDto[],
  card: CardDto | null | undefined,
  selected = card?.scryfallId,
): string | null {
  if (selected) {
    return !printings.length || printings.some((p) => p.scryfallId === selected)
      ? selected
      : printings[0].scryfallId;
  }
  const shown = card && printings.find((p) => isDefaultPrinting(p, card));
  return (shown ?? printings[0])?.scryfallId ?? null;
}

/** The Finish menu, the same list while the printing and the copies are the same. */
export class FinishChoices {
  private memo: {
    offered: readonly CardFinish[] | undefined;
    held: FinishCounts | null;
    value: { value: CardFinish; label: string }[];
  } | null = null;

  /** The viewed printing's finishes and any held of it; all three while it lists none. */
  of(offered: readonly CardFinish[] | undefined, held: FinishCounts | null) {
    const m = this.memo;
    if (m && m.offered === offered && m.held === held) return m.value;
    const value = CARD_FINISHES.filter(
      (f) => !offered || offered.includes(f.value) || (held && finishQuantity(held, f.value) > 0),
    ).map(({ value, label }) => ({ value, label }));
    this.memo = { offered, held, value };
    return value;
  }
}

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

/** Today's price measured against what a copy cost when it was added. */
export interface PriceDelta {
  then: number;
  now: number;
  diff: number;
  /** Null when the add-time price was zero — a percentage change would be meaningless. */
  percent: number | null;
  direction: 'up' | 'down' | 'flat';
}

/** The move from the add-time price to today's; null when either is missing. */
export function movedSince(then: number | null, now: number | null): PriceDelta | null {
  if (then == null || now == null) return null;
  const diff = now - then;
  return {
    then,
    now,
    diff,
    // A card added at zero (unpriced then, priced now) has no meaningful percentage.
    percent: then > 0 ? (diff / then) * 100 : null,
    direction: diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat',
  };
}

/**
 * The finish the Prices tab compares: the reader's choice while the printing comes in it,
 * else the first finish held of it, else the first it has a price for.
 */
export function startingFinish(
  chosen: CardFinish | null,
  offered: readonly CardFinish[] | null | undefined,
  copies: FinishCounts | null,
  prices: CardPricesDto | null,
): CardFinish {
  const offers = (f: CardFinish) => !offered || offered.includes(f);
  if (chosen && offers(chosen)) return chosen;
  const finishes = CARD_FINISHES.map((f) => f.value);
  return (
    (copies && finishes.find((f) => finishQuantity(copies, f) > 0)) ??
    finishes.find((f) => offers(f) && prices?.[FINISH_PRICE[f]] != null) ??
    finishes.find(offers) ??
    'nonfoil'
  );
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
