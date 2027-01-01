import { formatCount } from './format-count';
import { HttpErrorResponse } from '@angular/common/http';
import { TimeoutError } from 'rxjs';
import { PrintingDto } from '../models/card.models';
import { CARD_FINISHES, finishInfo, readerFinishWords } from '../models/card-finishes';
import { CardFinish } from '../models/collection.models';
import { describeHttpError } from './http-error.utils';
import {
  CollectionImportLine,
  CollectionImportPreviewDto,
  CollectionImportPrintingDto,
  CollectionImportRowDto,
  CollectionImportSource,
} from '../models/collection-import.models';
import { SelectMenuOption } from '../components/select-menu/select-menu.component';
import { printingOption } from './printing-options';

/** The printing the user picked for a row the server could not pin, by the row's file line. */
export type ImportChoices = ReadonlyMap<number, CollectionImportPrintingDto>;

export interface ImportTally {
  /** Rows that will be imported: matched, or given a printing. */
  ready: number;
  /** Ready rows whose file gave no finish, by the finish each one is counted as. */
  assumed: Record<CardFinish, number>;
  copies: number;
  /** Ambiguous rows still without a printing; they are skipped. */
  open: number;
  /** Rows whose card the server could not find; they are skipped unless fixed. */
  notFound: number;
  unavailable: number;
  invalid: number;
}

export function chosenPrinting(
  row: CollectionImportRowDto,
  choices: ImportChoices,
): CollectionImportPrintingDto | null {
  return row.match ?? choices.get(row.line) ?? null;
}

/** The finish a row is imported with: the picked printing's own, when it carries one. */
export function lineFinish(
  row: CollectionImportRowDto,
  printing: CollectionImportPrintingDto | null | undefined,
): CardFinish {
  return printing?.finish ?? row.finish;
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
        finish: lineFinish(row, printing),
        quantity: row.quantity,
        condition: row.condition,
        board: row.board,
        purchasePrice: row.purchasePrice,
        currency: row.currency,
        tags: row.tags,
        notes: row.notes,
        location: row.location ?? null,
        // The counts the preview drew, so a binder changed since is not overwritten.
        ...(printing.owned ? { seen: printing.owned } : {}),
      });
  }
  return lines;
}

/** Letters A to Z folded and nothing else, the API's match for location names (SQLite NOCASE). */
export const foldName = (name: string) => name.trim().replace(/[A-Z]/g, (c) => c.toLowerCase());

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
  const tally: ImportTally = {
    ready: 0,
    assumed: { nonfoil: 0, foil: 0, etched: 0 },
    copies: 0,
    open: 0,
    notFound: 0,
    unavailable: 0,
    invalid: 0,
  };
  for (const row of rows) {
    const printing = chosenPrinting(row, choices);
    if (row.status === 'invalid') tally.invalid++;
    else if (printing) {
      tally.ready++;
      if (row.finishAssumed) tally.assumed[lineFinish(row, printing)]++;
      tally.copies += row.quantity;
    } else if (row.reasonCode === 'printingUnavailable') tally.unavailable++;
    else if (row.status === 'unmatched') tally.notFound++;
    else tally.open++;
  }
  return tally;
}

/** Which finish the ready rows with none in the file are counted as, each with its number. */
export function importAssumedNote(assumed: Record<CardFinish, number>): string {
  const named = CARD_FINISHES.filter(({ value }) => assumed[value]);
  if (!named.length) return '';
  const counts = named
    .map(({ value, short }) => `${formatCount(assumed[value])} ${short}`)
    .join(', ');
  return `No finish given: ${counts}.`;
}

/** The preview with its rows' reasons in the screen's words. */
export function withReaderWords(preview: CollectionImportPreviewDto): CollectionImportPreviewDto {
  return {
    ...preview,
    rows: preview.rows?.map((row) =>
      row.reason ? { ...row, reason: readerFinishWords(row.reason) } : row,
    ),
  };
}

/**
 * Why a row is marked: the finish its printing does not come in; `tags`, the API's word for a new
 * finish that the row's own tags are too many for (MtgEngine#1070); or `other`, for a reason this
 * build does not know.
 */
export type ImportMark = CardFinish | 'tags' | 'other';

/** The sentence under a marked row; `choosable` when the row has a printing picker. */
export function importMarkText(mark: ImportMark, choosable: boolean): string {
  const tags = mark === 'tags';
  const why = tags
    ? 'Your copy has over 20 tags, too many for a new finish.'
    : mark === 'other'
      ? 'The import did not accept this row.'
      : `Doesn't come in ${finishInfo(mark).short}.`;
  if (choosable) return `${why} Choose another printing or skip it.`;
  return `${why} Leave it out, or ${tags ? 'remove some tags first' : 'fix the file'}.`;
}

// An API before MtgEngine#1070 gives no reason: every line it lists is for its finish.
function markOf(reason: unknown, finish: CardFinish): ImportMark {
  if (reason == null || reason === 'finish') return finish;
  return reason === 'tags' ? 'tags' : 'other';
}

/** The lines a commit refused (MtgEngine#998, #1070). */
export interface ImportRefusal {
  /** The rows to mark, by file line, each with why. */
  lines: ReadonlyMap<number, ImportMark>;
  /** Refused lines the API counted but did not list: it lists 500 (MtgEngine#1023). */
  unlisted: number;
}

/** What {@link importLines} sends for each file line, in the order it sends them. */
export function importSent(rows: readonly CollectionImportRowDto[], choices: ImportChoices) {
  return rows.flatMap((row) => {
    const printing = row.status === 'invalid' ? null : chosenPrinting(row, choices);
    if (!printing) return [];
    return [{ line: row.line, scryfallId: printing.scryfallId, finish: lineFinish(row, printing) }];
  });
}

/**
 * The rows a refusal lists (MtgEngine#1023): `refusedLines` names each by its place in the
 * request. Null when the answer lists none that can be read, as an older API's does. Only a row
 * that is still `now` as it was `sent` is marked, so `lines` can come back empty.
 */
export function listedRefusal(
  body: unknown,
  sent: ReturnType<typeof importSent>,
  now: ReturnType<typeof importSent>,
): ImportRefusal | null {
  const answer = body as { refusedLines?: unknown; refusedLineCount?: unknown } | null;
  const listed = answer?.refusedLines;
  if (!Array.isArray(listed)) return null;
  const lines = new Map<number, ImportMark>();
  let readable = 0;
  for (const entry of listed as ({ index?: unknown; reason?: unknown } | null)[]) {
    const index = entry?.index;
    // A string such as "length" would read a property of the array.
    const row = typeof index === 'number' ? sent[index] : undefined;
    if (!row) continue;
    readable++;
    const same = now.find((n) => n.line === row.line);
    if (same?.scryfallId === row.scryfallId && same.finish === row.finish)
      lines.set(row.line, markOf(entry!.reason, row.finish));
  }
  if (!readable) return null;
  const count = answer?.refusedLineCount;
  // Entries that cannot be read stay in the total.
  const unlisted = Number.isInteger(count) ? Math.max(0, (count as number) - readable) : 0;
  return { lines, unlisted };
}

/**
 * For an answer that lists no lines (an API before MtgEngine#1023): finds the rows behind
 * `Sol Ring (PFDN 1) doesn't come in regular.`, which names the printing and the finish, not the
 * file line. Null for any other message.
 */
export function importRefusal(
  message: string,
  rows: readonly CollectionImportRowDto[],
  choices: ImportChoices,
): ImportRefusal | null {
  const found = /\(([^ ()]+) ([^ ()]*)\) doesn't come in (regular|foil|etched)\.$/.exec(message);
  if (!found) return null;
  const [, set, number, word] = found;
  const finish = CARD_FINISHES.find((f) => f.short === word)!.value;
  const lines = rows
    .filter((row) => {
      const printing = chosenPrinting(row, choices);
      return (
        row.status !== 'invalid' &&
        !!printing &&
        printing.setCode.toUpperCase() === set &&
        (printing.collectorNumber ?? '') === number &&
        lineFinish(row, printing) === finish
      );
    })
    .map((row): [number, CardFinish] => [row.line, finish]);
  return lines.length ? { lines: new Map(lines), unlisted: 0 } : null;
}

/** The rows the import leaves behind, by why, in one short line. */
export function importSkipNote(tally: ImportTally, leftOut = 0): string {
  const parts = [
    tally.open && `${formatCount(tally.open)} ${tally.open === 1 ? 'needs' : 'need'} a printing`,
    tally.unavailable && `${formatCount(tally.unavailable)} with printings that didn't load`,
    tally.notFound && `${formatCount(tally.notFound)} not found`,
    tally.invalid && `${formatCount(tally.invalid)} bad`,
    leftOut && `${formatCount(leftOut)} left out`,
  ].filter(Boolean);
  return parts.length ? `Skipped: ${parts.join(', ')}.` : '';
}

/** The footer for a refused commit. Short: the rows say why. */
export function importRefusalNote({ lines, unlisted }: ImportRefusal): string {
  const first = Math.min(...lines.keys());
  if (unlisted) {
    const total = lines.size + unlisted;
    // Kept short: on a phone at large text this sentence takes its room from the rows.
    if (lines.size)
      return `Nothing imported. ${formatCount(lines.size)} of ${formatCount(total)} rows marked.`;
    const [rows, them] = total === 1 ? ['row needs', 'it'] : ['rows need', 'them'];
    return `Nothing imported. ${formatCount(total)} more ${rows} a change. Import again to see ${them}.`;
  }
  return lines.size === 1
    ? `Nothing imported. See line ${formatCount(first)}.`
    : `Nothing imported. ${formatCount(lines.size)} rows need a change, from line ${formatCount(first)}.`;
}

/** What one press of "Leave out all" took. */
export function importLeftOutNote(taken: number, unlisted?: number): string {
  // The API counted more refused lines than it listed (MtgEngine#1048).
  const more = unlisted ? ' More may follow.' : '';
  return `Left out ${formatCount(taken)} ${taken === 1 ? 'row' : 'rows'}.${more}`;
}

/** The footer's one button for the marked rows: take them all, or give them back. */
export function importBulkLabel(leftOut: boolean, marked: number): string {
  if (leftOut) return 'Undo';
  // One row too: a file must import with no row touched, and one can be left after a try.
  if (!marked) return '';
  return marked === 1 ? 'Leave out 1 row' : `Leave out ${formatCount(marked)}`;
}

/** Why a fixed name offers no printing: `total` counts the card's printings in every finish. */
export function importNoPrintingText(finish: CardFinish, total: number, emptyReason: string) {
  if (!total) return emptyReason;
  return `No printing of this card comes in ${finishInfo(finish).short}. Change the finish in the file and import it again.`;
}

/** A fixed name that could not be looked up. */
export function importLookupErrorText(err: HttpErrorResponse): string {
  // The API's own 404 carries no detail, and the shared words for it name nothing.
  if (err.status === 404 && !err.error?.detail) return 'No card has this name. Check the spelling.';
  return describeHttpError(err, "Couldn't look up that name. Try again.");
}

/** The ranges the copy counts are paged in: "1–100", "101–150". */
export function importPageOptions(length: number, size: number): SelectMenuOption[] {
  return Array.from({ length: Math.ceil(length / size) }, (_, index) => ({
    value: String(index),
    label: formatCount(index * size + 1) + '–' + formatCount(Math.min((index + 1) * size, length)),
  }));
}

/** A row's reason without the finish it was counted as: said of a refused or unmatched row, it misleads. */
export function withoutFinishNote(reason: string): string {
  return reason.replace(/\s*Finish not given; counted as (?:regular|foil|etched)\./, '');
}

/**
 * "Line 4 · 2× foil · DE · MID #2": what the file said about the row, in one line. Regular is
 * the default finish, so it goes unsaid.
 */
export function importRowMeta(
  row: CollectionImportRowDto,
  choice?: CollectionImportPrintingDto,
): string {
  const counted = lineFinish(row, row.match ?? choice);
  const finish = counted === 'nonfoil' ? '' : finishInfo(counted).short;
  const copies = [formatCount(row.quantity) + '×', finish].filter(Boolean).join(' ');
  const set = row.match
    ? row.match.setCode.toUpperCase() +
      (row.match.collectorNumber ? ' #' + row.match.collectorNumber : '')
    : row.setCode
      ? row.setCode.toUpperCase() + (row.collectorNumber ? ' #' + row.collectorNumber : '')
      : '';
  return [
    'Line ' + formatCount(row.line),
    row.status === 'invalid' ? '' : copies,
    row.language === 'en' ? '' : row.language.toUpperCase(),
    set,
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * The catalogue printings "Fix name" offers for a row, as the import's candidate list carries
 * them. A finish the file named leaves out the printings that lack it, as the server's own
 * candidates do. With no finish in the file, each printing is counted as the first finish it
 * comes in (regular, foil, etched), the rule the server applies to a matched row. A printing
 * whose finishes are unknown is kept, as the server does not check it.
 */
export function importCandidates(
  name: string,
  oracleId: string,
  printings: readonly PrintingDto[],
  row: Pick<CollectionImportRowDto, 'finish' | 'finishAssumed'>,
): CollectionImportPrintingDto[] {
  const candidates: CollectionImportPrintingDto[] = [];
  for (const p of printings) {
    const offered = p.finishes;
    const finish = !offered
      ? row.finish
      : row.finishAssumed
        ? CARD_FINISHES.find(({ value }) => offered.includes(value))?.value
        : offered.includes(row.finish)
          ? row.finish
          : undefined;
    if (!finish) continue;
    candidates.push({
      scryfallId: p.scryfallId,
      oracleId,
      name,
      setCode: p.setCode,
      setName: p.setName,
      collectorNumber: p.collectorNumber,
      imageUriSmall: p.imageUriSmall,
      ...(finish === row.finish ? {} : { finish }),
    });
  }
  return candidates;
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
    const counted = c.finish ? ' · counts as ' + finishInfo(c.finish).short : '';
    return {
      ...short,
      label: short.label + ' · ' + c.setName + counted,
      buttonLabel: short.label,
    };
  });
}

/** A not-found row the user is renaming: the name typed, and the printings it found. */
export interface ImportFix {
  name: string;
  busy: boolean;
  error: string;
  candidates: CollectionImportPrintingDto[];
}

/** Each picker's options by row line: the rows to choose for, and the rows with a fixed name. */
export function importRowOptions(
  toChoose: readonly CollectionImportRowDto[],
  fixes: ReadonlyMap<number, ImportFix>,
): Map<number, SelectMenuOption[]> {
  const options = new Map<number, SelectMenuOption[]>();
  for (const row of toChoose) options.set(row.line, candidateOptions(row.candidates));
  for (const [line, fix] of fixes) options.set(line, candidateOptions(fix.candidates));
  return options;
}

/** The file formats the sheet offers, and each one's name in the summary. */
export const IMPORT_SOURCES: { value: CollectionImportSource | ''; label: string }[] = [
  { value: '', label: 'Find out from the file' },
  { value: 'csv', label: 'Full CSV' },
  { value: 'manabox', label: 'ManaBox' },
  { value: 'moxfield', label: 'Moxfield' },
  { value: 'archidekt', label: 'Archidekt' },
  { value: 'tcgplayer', label: 'TCGplayer' },
  { value: 'text', label: 'Text list (TXT)' },
];
export const IMPORT_SOURCE_NAMES: Record<CollectionImportSource, string> = {
  csv: 'Full CSV',
  manabox: 'ManaBox',
  moxfield: 'Moxfield',
  archidekt: 'Archidekt',
  tcgplayer: 'TCGplayer',
  text: 'Text list',
};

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

/** Native file inputs handle both the picker and drops. A deck can also be dropped on its list. */
export function pickedImportFile(files: FileList | null, deck = false) {
  const file = files?.[0] ?? null;
  const error = file ? importFileError(file) : '';
  if (deck && file && !error && file.name.includes('.') && !/\.(txt|csv|dek)$/i.test(file.name))
    return { file, error: 'Choose a TXT, CSV or DEK file.' };
  return { file, error };
}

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
