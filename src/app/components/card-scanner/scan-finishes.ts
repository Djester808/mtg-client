import { CardFinish } from '../../models/collection.models';

/** The finishes the scanner's review offers, in the order its segmented control shows them. */
export const SCAN_FINISHES: readonly { value: CardFinish; label: string }[] = [
  { value: 'nonfoil', label: 'Nonfoil' },
  { value: 'foil', label: 'Foil' },
  { value: 'etched', label: 'Etched' },
];

/** Each finish's place in `SCAN_FINISHES`: the segmented control's thumb sits at it. */
export const SCAN_FINISH_INDEX = Object.fromEntries(
  SCAN_FINISHES.map((f, i) => [f.value, i]),
) as Record<CardFinish, number>;
