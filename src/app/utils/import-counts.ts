import { CollectionCardDto } from '../models/collection.models';
import {
  CollectionImportCounts,
  CollectionImportPrintingDto,
  CollectionImportRowDto,
} from '../models/collection-import.models';
import { ImportChoices, chosenPrinting } from './collection-import';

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
      owned: {
        nonfoil: card?.quantity ?? 0,
        foil: card?.quantityFoil ?? 0,
        etched: card?.quantityEtched ?? 0,
      },
    };
  });
}

interface Group {
  name: string;
  meta: string;
  current?: CollectionImportCounts | null;
  incoming: Partial<CollectionImportCounts>;
}

function describe(counts: CollectionImportCounts) {
  const total = counts.nonfoil + counts.foil + counts.etched;
  if (!total) return '0 copies';
  const finishes = Object.entries(counts)
    .filter(([, value]) => value)
    .map(([finish, value]) => value + '\u00a0' + finish);
  return total + (total === 1 ? ' copy' : ' copies') + ' (' + finishes.join(', ') + ')';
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
        meta: [set, row.language.toUpperCase(), row.board].join(' · '),
        incoming: {},
      };
      groups.set(key, group);
    }
    group.current ??= printing.owned;
    const { incoming } = group;
    incoming[row.finish] = (incoming[row.finish] ?? 0) + row.quantity;
  }
  return Array.from(groups.values(), ({ name, meta, current, incoming }) => {
    const exceeded = Object.values(incoming).some((n) => n > 9999);
    return {
      name,
      meta,
      exceeded,
      now: current && describe(current),
      after: current && !exceeded && describe({ ...current, ...incoming }),
    };
  });
}
