import { PrintingDto } from '../../models/card.models';

/** The most printings one page of the strip shows, however wide the row is. */
export const MAX_PER_PAGE = 5;

/**
 * How many chips `chip` px wide fit a row `row` px wide with `gap` px between them: at least
 * one, at most a page. Measured widths, not assumed ones, so larger text and a wider font
 * (DejaVu Sans on CI) give fewer chips instead of clipped ones (MtgEngine#463).
 */
export function chipsPerRow(row: number, chip: number, gap: number): number {
  if (!(chip > 0)) return MAX_PER_PAGE;
  const fit = Math.floor((row + gap) / (chip + gap));
  return Math.min(MAX_PER_PAGE, Math.max(1, fit));
}

/** A page's first index, kept inside the list: the last page ends on the last printing. */
export function clampStart(start: number, size: number, total: number): number {
  return Math.max(0, Math.min(start, total - size));
}

/**
 * A printing's accessible name. It opens with the text the chip shows ("LEA #161"), so a
 * reader who speaks what they see finds it (WCAG 2.5.3), then the set's name, then whether
 * the reader owns it — the "Owned" banner is part of the picture, not of the text.
 */
export function printingLabel(p: PrintingDto, owned: boolean): string {
  const number = p.collectorNumber ? ` #${p.collectorNumber}` : '';
  return `${p.setCode.toUpperCase()}${number}, ${p.setName}${owned ? ', owned' : ''}`;
}
