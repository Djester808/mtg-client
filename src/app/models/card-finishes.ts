import { formatCount } from '../utils/format-count';
import { CardFinish, CollectionCardDto } from './collection.models';

/**
 * The one place the client names a finish (MtgEngine#634). The scanner, the filters, the grid
 * filter, the import preview and every count or glyph on screen read it, so they cannot disagree
 * about a finish's name, glyph or order. File formats (import and export) keep their own spellings.
 */
export interface FinishInfo {
  value: CardFinish;
  /** The finish's name on a control: "Regular", "Foil", "Etched". */
  label: string;
  /** The same word inside running text: "2 regular · 1 foil". */
  short: string;
  /** Drawn `aria-hidden` beside a count; the label always carries the meaning. */
  glyph: string | null;
}

/** Regular, foil, etched: the order every list, split and control shows them in. */
export const CARD_FINISHES: readonly FinishInfo[] = [
  { value: 'nonfoil', label: 'Regular', short: 'regular', glyph: null },
  { value: 'foil', label: 'Foil', short: 'foil', glyph: '✦' },
  { value: 'etched', label: 'Etched', short: 'etched', glyph: '◆' },
];

/** The per-finish copy counts a collection row carries. */
export type FinishCounts = Pick<CollectionCardDto, 'quantity' | 'quantityFoil' | 'quantityEtched'>;

const FIELD: Record<CardFinish, keyof FinishCounts> = {
  nonfoil: 'quantity',
  foil: 'quantityFoil',
  etched: 'quantityEtched',
};

export function finishInfo(finish: CardFinish): FinishInfo {
  return CARD_FINISHES.find((f) => f.value === finish)!;
}

/** A server sentence in the reader's words: the API says "nonfoil" where the screen says "regular". */
export function readerFinishWords(text: string): string {
  return text.replace(/\bnonfoil\b/g, finishInfo('nonfoil').short);
}

/** Copies of one finish; a row from an API that predates etched reads 0 for it. */
export function finishQuantity(row: FinishCounts, finish: CardFinish): number {
  return row[FIELD[finish]] ?? 0;
}

/** A copy of `row` holding `quantity` copies of `finish`. The row passed in is not changed. */
export function withFinishQuantity<T extends FinishCounts>(
  row: T,
  finish: CardFinish,
  quantity: number,
): T {
  return { ...row, [FIELD[finish]]: quantity };
}

/** The finishes the row has copies of, in registry order. */
export function ownedFinishes(row: FinishCounts): CardFinish[] {
  return CARD_FINISHES.filter((f) => finishQuantity(row, f.value) > 0).map((f) => f.value);
}

/** The finishes the printing comes in that the row has no copies of yet, in registry order. */
export function addableFinishes(
  row: FinishCounts,
  printing: { finishes?: readonly CardFinish[] } | null,
): CardFinish[] {
  // TODO(#633): every printing carries its finishes once the API exposes them; until then a
  // printing that does not say offers all three.
  const offered = printing?.finishes ?? CARD_FINISHES.map((f) => f.value);
  const owned = ownedFinishes(row);
  return CARD_FINISHES.map((f) => f.value).filter((f) => offered.includes(f) && !owned.includes(f));
}

/** ["2 regular", "1 foil", "2 etched"]: one part per owned finish, in registry order. */
export function finishSplitParts(row: FinishCounts): string[] {
  return CARD_FINISHES.filter((f) => finishQuantity(row, f.value) > 0).map(
    (f) => `${formatCount(finishQuantity(row, f.value))} ${f.short}`,
  );
}

/** "2 regular · 1 foil · 2 etched": the owned finishes only, empty when there are none. */
export function finishSplit(row: FinishCounts): string {
  return finishSplitParts(row).join(' · ');
}

/** Tile bars abbreviate thousands, never claiming a copy the reader does not own. */
export function shortCount(count: number): string {
  return count < 1000 ? String(count) : Math.floor(count / 100) / 10 + 'K';
}

/** Copies of every finish together: the one place the client adds a row's counts up. */
export function finishTotal(row: FinishCounts): number {
  return CARD_FINISHES.reduce((sum, f) => sum + finishQuantity(row, f.value), 0);
}

/** The most finish glyphs a count tab draws before it counts the rest as `+N`. */
const MARKS_SHOWN = 2;

/**
 * The glyphs a count tab draws for the owned finishes it is given, in the order given: the
 * finishes that have a glyph, at most two, and how many more there are. Regular has no
 * glyph, so a card owned only in regular draws none. It takes the list rather than a row
 * so that a finish the registry does not have yet is drawn by the same rule (MtgEngine#635).
 */
export function finishMarks(owned: readonly FinishInfo[]): { shown: FinishInfo[]; more: number } {
  const marked = owned.filter((f) => f.glyph);
  return { shown: marked.slice(0, MARKS_SHOWN), more: Math.max(0, marked.length - MARKS_SHOWN) };
}
