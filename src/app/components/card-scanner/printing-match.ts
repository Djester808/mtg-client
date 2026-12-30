import { PrintingDto } from '../../models/card.models';
import { normalizeCollectorNumber } from '../../utils/card.utils';

/** What the scan knows about the printing in hand. */
export interface ScannedPrint {
  /** The exact printing, when the API resolved it. */
  scryfallId: string | null;
  setName: string | null;
  collectorNumber: string | null;
}

/**
 * The listed printing that best fits the scan: the resolved one, then set name with collector
 * number, set name, collector number, and else the first, so something is always selected.
 */
export function matchPrinting(printings: PrintingDto[], scan: ScannedPrint): PrintingDto {
  // Normalised on both sides: the reading is often zero-padded ("0082") where Scryfall has "82".
  const number = normalizeCollectorNumber(scan.collectorNumber);
  const set = scan.setName?.toLowerCase();
  const inSet = (p: PrintingDto) => {
    const name = p.setName?.toLowerCase();
    return !!set && !!name && (name.includes(set) || set.includes(name));
  };
  const numbered = (p: PrintingDto) =>
    !!number && normalizeCollectorNumber(p.collectorNumber) === number;

  return (
    printings.find((p) => p.scryfallId === scan.scryfallId) ??
    printings.find((p) => inSet(p) && numbered(p)) ??
    printings.find(inSet) ??
    printings.find(numbered) ??
    printings[0]
  );
}
