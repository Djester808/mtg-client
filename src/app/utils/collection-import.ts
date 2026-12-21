import { HttpErrorResponse } from '@angular/common/http';
import { TimeoutError } from 'rxjs';
import { PrintingDto } from '../models/card.models';
import { finishInfo } from '../models/card-finishes';
import { describeHttpError } from './http-error.utils';
import {
  CollectionImportLine,
  CollectionImportPrintingDto,
  CollectionImportRowDto,
} from '../models/collection-import.models';
import { SelectMenuOption } from '../components/select-menu/select-menu.component';
import { printingOption } from './printing-options';

/** The printing the user picked for a row the server could not pin, by the row's file line. */
export type ImportChoices = ReadonlyMap<number, CollectionImportPrintingDto>;

export interface ImportTally {
  /** Rows that will be imported: matched, or given a printing. */
  ready: number;
  /** Ready rows that the server counted as nonfoil because the file omitted a finish. */
  assumed: number;
  copies: number;
  /** Ambiguous rows still without a printing; they are skipped. */
  open: number;
  /** Rows whose card the server could not find; they are skipped unless fixed. */
  notFound: number;
  invalid: number;
}

export function chosenPrinting(
  row: CollectionImportRowDto,
  choices: ImportChoices,
): CollectionImportPrintingDto | null {
  return row.match ?? choices.get(row.line) ?? null;
}

/** The commit body: every row that has a printing, in file order. Rows without one are skipped. */
export function importLines(
  rows: readonly CollectionImportRowDto[],
  choices: ImportChoices,
): CollectionImportLine[] {
  const lines: CollectionImportLine[] = [];
  for (const row of rows) {
    const printing = row.status === 'invalid' ? null : chosenPrinting(row, choices);
    if (printing)
      lines.push({
        scryfallId: printing.scryfallId,
        language: row.language,
        finish: row.finish,
        quantity: row.quantity,
        condition: row.condition,
        board: row.board,
        purchasePrice: row.purchasePrice,
        currency: row.currency,
        tags: row.tags,
        notes: row.notes,
        location: row.location ?? null,
      });
  }
  return lines;
}

/** Letters A to Z folded and nothing else, the API's match for location names (SQLite NOCASE). */
const foldName = (name: string) => name.trim().replace(/[A-Z]/g, (c) => c.toLowerCase());

/**
 * The new locations the commit of these lines would create (MtgEngine#440): the preview's
 * `newLocations`, less any that only skipped rows name, in the preview's order.
 */
export function importNewLocations(
  names: readonly string[] | null | undefined,
  lines: readonly CollectionImportLine[],
): string[] {
  // mutation-gate equivalent `"Stryker was here!"`: a line without a location then names nothing the preview lists
  const kept = new Set(lines.map((line) => foldName(line.location ?? '')));
  // mutation-gate equivalent `["Stryker was here"]`: that name is on no line, so the filter drops it
  return (names ?? []).filter((name) => kept.has(foldName(name)));
}

export function importTally(
  rows: readonly CollectionImportRowDto[],
  choices: ImportChoices,
): ImportTally {
  const tally: ImportTally = { ready: 0, assumed: 0, copies: 0, open: 0, notFound: 0, invalid: 0 };
  for (const row of rows) {
    if (row.status === 'invalid') tally.invalid++;
    else if (chosenPrinting(row, choices)) {
      tally.ready++;
      if (row.finishAssumed) tally.assumed++;
      tally.copies += row.quantity;
    } else if (row.status === 'unmatched') tally.notFound++;
    else tally.open++;
  }
  return tally;
}

/** What the summary says about rows that will be skipped, each count in its own section's words. */
export function importSkipNote(tally: ImportTally): string {
  const needs = `${tally.open} ${tally.open === 1 ? 'row needs' : 'rows need'} a printing`;
  const missing = `${tally.notFound} ${tally.notFound === 1 ? 'card was' : 'cards were'} not found`;
  if (tally.open && tally.notFound)
    return `${needs}. ${missing}. Both are skipped until you choose or fix them.`;
  if (tally.open)
    return `${needs} and ${tally.open === 1 ? 'is' : 'are'} skipped until you choose one.`;
  if (tally.notFound)
    return `${missing} and ${tally.notFound === 1 ? 'is' : 'are'} skipped unless you fix ${tally.notFound === 1 ? 'it' : 'them'}.`;
  return '';
}

/**
 * "Line 4 · 2× foil · DE · MID #2": what the file said about the row, in one line. Regular is
 * the default finish, so it goes unsaid.
 */
export function importRowMeta(row: CollectionImportRowDto): string {
  const finish = row.finish === 'nonfoil' ? '' : finishInfo(row.finish).short;
  const copies = [row.quantity + '×', finish].filter(Boolean).join(' ');
  const set = row.match
    ? row.match.setCode.toUpperCase() +
      (row.match.collectorNumber ? ' #' + row.match.collectorNumber : '')
    : row.setCode
      ? row.setCode.toUpperCase() + (row.collectorNumber ? ' #' + row.collectorNumber : '')
      : '';
  return [
    'Line ' + row.line,
    row.status === 'invalid' ? '' : copies,
    row.language === 'en' ? '' : row.language.toUpperCase(),
    set,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** A catalogue printing, as the import's candidate list carries it. */
export function importCandidates(
  name: string,
  oracleId: string,
  printings: readonly PrintingDto[],
): CollectionImportPrintingDto[] {
  return printings.map((p) => ({
    scryfallId: p.scryfallId,
    oracleId,
    name,
    setCode: p.setCode,
    setName: p.setName,
    collectorNumber: p.collectorNumber,
    imageUriSmall: p.imageUriSmall,
  }));
}

/** The candidate the file named by set and collector number, when exactly one fits. */
export function namedCandidate(
  row: CollectionImportRowDto,
  candidates: readonly CollectionImportPrintingDto[],
): CollectionImportPrintingDto | null {
  const set = row.setCode?.toLowerCase();
  if (!set) return null;
  const fits = candidates.filter(
    (c) =>
      c.setCode.toLowerCase() === set &&
      (!row.collectorNumber ||
        c.collectorNumber?.toLowerCase() === row.collectorNumber.toLowerCase()),
  );
  return fits.length === 1 ? fits[0] : null;
}

/**
 * The picker's options. The set name rides in the label, because a phone has no hover to show
 * the title, and "CLB #187" alone does not tell a set the user may not know by its code.
 */
export function candidateOptions(
  candidates: readonly CollectionImportPrintingDto[],
): SelectMenuOption[] {
  return candidates.map((c) => {
    const short = printingOption(c as unknown as PrintingDto);
    return { ...short, label: short.label + ' · ' + c.setName, buttonLabel: short.label };
  });
}

/** The largest file a preview reads: the API's CollectionImportLimits.MaxFileBytes. */
export const IMPORT_MAX_FILE_BYTES = 2 * 1024 * 1024;

/** The API's own words for a file past the limit, so both refusals read the same. */
export const IMPORT_TOO_LARGE = 'The file is larger than 2 MB. Split it and import each part.';

/**
 * How long the sheet waits for a preview. The API reads 5,000 rows in well under a second; a
 * preview still pending after this is a dropped connection, and the sheet must not sit on
 * "Reading file…" for minutes.
 */
export const IMPORT_PREVIEW_TIMEOUT_MS = 60_000;

/** Why this file cannot be previewed before it is sent, or '' when it can. */
export function importFileError(file: File | null): string {
  if (!file) return 'Choose a CSV or TXT file to import.';
  return file.size > IMPORT_MAX_FILE_BYTES ? IMPORT_TOO_LARGE : '';
}

/**
 * What the sheet says when a preview fails. A 413 from the server's body limit carries a
 * generic detail, so it gets the file-size wording; a preview the sheet stopped waiting for
 * says so rather than "Cannot reach the server".
 */
export function previewErrorText(err: unknown): string {
  if (err instanceof TimeoutError) return 'The server did not answer in time. Please try again.';
  if (err instanceof HttpErrorResponse && err.status === 413) return IMPORT_TOO_LARGE;
  return describeHttpError(err, 'The file could not be read. Please try again.');
}
