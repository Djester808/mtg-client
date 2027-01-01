import { formatCount } from './format-count';
import { CARD_FINISHES, finishQuantity } from '../models/card-finishes';
import { CollectionCardDto } from '../models/collection.models';
import {
  CollectionImportBoard,
  CollectionImportCounts,
  CollectionImportPrintingDto,
  CollectionImportRowDto,
} from '../models/collection-import.models';
import { ImportChoices, chosenPrinting, lineFinish } from './collection-import';

const loaded = (row: CollectionImportRowDto) => row.reasonCode !== 'printingUnavailable';

/** A second read may fail a card the first one loaded: that row stays as it was. */
export function keepLoaded(before: CollectionImportRowDto[], after: CollectionImportRowDto[]) {
  const good = new Map(before.filter(loaded).map((row) => [row.line, row]));
  return after.map((row) => (loaded(row) ? row : (good.get(row.line) ?? row)));
}

/** Whether a row that loaded both times now says something else about what is owned. */
export function ownedCountsDiffer(
  before: CollectionImportRowDto[],
  after: CollectionImportRowDto[],
) {
  const owned = (row: CollectionImportRowDto) =>
    JSON.stringify([row.match, ...(row.candidates ?? [])].map((p) => p && [p.scryfallId, p.owned]));
  const was = new Map(before.filter(loaded).map((row) => [row.line, owned(row)]));
  return after.some((row) => loaded(row) && was.has(row.line) && was.get(row.line) !== owned(row));
}

/** Only manual corrections need a lookup. A failed lookup is different from an empty binder. */
export function addOwnedCounts(
  candidates: CollectionImportPrintingDto[],
  row: CollectionImportRowDto,
  cards: CollectionCardDto[] | null,
) {
  if (!cards) return candidates;
  const matching = new Map(
    cards
      .filter(
        (card) => (card.board ?? 'main') === row.board && (card.language ?? 'en') === row.language,
      )
      .map((card) => [card.scryfallId, card]),
  );
  return candidates.map((candidate) => {
    const card = matching.get(candidate.scryfallId);
    return {
      ...candidate,
      owned: Object.fromEntries(
        CARD_FINISHES.map(({ value }) => [value, card ? finishQuantity(card, value) : 0]),
      ) as CollectionImportCounts,
    };
  });
}

/**
 * Puts a second preview's counts under the choices already made. A fixed name's printings are not
 * in the preview, so theirs come from `cards`, the rows as they are now.
 */
export function recountChoices<T extends { candidates: CollectionImportPrintingDto[] }>(
  rows: readonly CollectionImportRowDto[],
  fixes: ReadonlyMap<number, T>,
  choices: ImportChoices,
  cards: CollectionCardDto[],
) {
  const byLine = new Map(rows.map((row) => [row.line, row]));
  const nextFixes = new Map(fixes);
  for (const [line, fix] of nextFixes) {
    const row = byLine.get(line);
    if (row)
      nextFixes.set(line, { ...fix, candidates: addOwnedCounts(fix.candidates, row, cards) });
  }
  const nextChoices = new Map<number, CollectionImportPrintingDto>();
  for (const [line, chosen] of choices) {
    const previewed = byLine.get(line)?.candidates;
    const candidates = previewed?.length ? previewed : (nextFixes.get(line)?.candidates ?? []);
    const printing = candidates.find((c) => c.scryfallId === chosen.scryfallId);
    if (printing) nextChoices.set(line, printing);
  }
  return { fixes: nextFixes, choices: nextChoices };
}

interface Group {
  name: string;
  meta: string;
  current?: CollectionImportCounts | null;
  incoming: Partial<CollectionImportCounts>;
}

/** The boards by the names the deck page's tabs give them, not their codes (MtgEngine#414). */
const BOARD_NAMES: Record<CollectionImportBoard, string> = {
  main: 'Main deck',
  side: 'Sideboard',
  maybe: 'Maybeboard',
};

const total = (counts: CollectionImportCounts) => counts.nonfoil + counts.foil + counts.etched;

function describe(counts: CollectionImportCounts) {
  const copies = total(counts);
  if (!copies) return '0 copies';
  const finishes = CARD_FINISHES.filter(({ value }) => counts[value]).map(
    ({ value, short }) => formatCount(counts[value]) + '\u00a0' + short,
  );
  return (
    formatCount(copies) + (copies === 1 ? ' copy' : ' copies') + ' (' + finishes.join(', ') + ')'
  );
}

/** Match commit semantics. Repeated file lines add together before replacing a finish. */
export function copyComparisons(rows: readonly CollectionImportRowDto[], choices: ImportChoices) {
  const groups = new Map<string, Group>();
  for (const row of rows) {
    const printing = chosenPrinting(row, choices);
    if (!printing || row.status === 'invalid') continue;
    const key = [printing.scryfallId, row.language, row.board].join('|');
    let group = groups.get(key);
    if (!group) {
      const set =
        printing.setCode.toUpperCase() +
        (printing.collectorNumber ? ' #' + printing.collectorNumber : '');
      group = {
        name: printing.name,
        meta: [set, row.language.toUpperCase(), BOARD_NAMES[row.board]].join(' · '),
        incoming: {},
      };
      groups.set(key, group);
    }
    group.current ??= printing.owned;
    const { incoming } = group;
    const finish = lineFinish(row, printing);
    incoming[finish] = (incoming[finish] ?? 0) + row.quantity;
  }
  return Array.from(groups.values(), ({ name, meta, current, incoming }) => {
    const exceeded = Object.values(incoming).some((n) => n > 9999);
    const after = current && !exceeded ? { ...current, ...incoming } : null;
    return {
      name,
      meta,
      exceeded,
      now: current && describe(current),
      after: after && describe(after),
      totals: current && after ? { before: total(current), after: total(after) } : null,
    };
  });
}

/**
 * The copies of every compared printing before and after the import, summed, for the done step
 * (MtgEngine#416). Null when any printing's current count is unknown: a partial sum would be wrong.
 */
export function copyTotals(groups: ReturnType<typeof copyComparisons>) {
  let before = 0,
    after = 0;
  for (const { totals } of groups) {
    if (!totals) return null;
    before += totals.before;
    after += totals.after;
  }
  return { before, after };
}
