import { formatCount } from '../utils/format-count';
import { ExportOption } from '../components/export-dialog/export-dialog.component';
import { DeckExportFormat } from '../services/deck-api.service';

interface DeckExportOption extends ExportOption<DeckExportFormat> {
  /** The format has nowhere to put maybeboard cards, so they are left out. */
  noMaybeboard: boolean;
}

/** In the order a player reaches for them: the app's own list, the two clients, then files. */
const DECK_EXPORT_OPTIONS: readonly DeckExportOption[] = [
  {
    format: 'text',
    label: 'Plain text',
    description: 'Card counts under Commander, Deck, Sideboard and Maybeboard.',
    copyable: true,
    noMaybeboard: false,
    fallbackFile: 'deck.txt',
  },
  {
    format: 'arena',
    label: 'MTG Arena',
    description: "Paste into Arena's Import. Keeps the deck's name.",
    copyable: true,
    noMaybeboard: true,
    fallbackFile: 'deck-arena.txt',
  },
  {
    format: 'moxfield',
    label: 'Moxfield text',
    description: 'Each printing by set and number, with foil and etched marks.',
    copyable: true,
    noMaybeboard: false,
    fallbackFile: 'deck-moxfield.txt',
  },
  {
    format: 'mtgo',
    label: 'MTGO (.dek)',
    description: 'A deck file for Magic Online. The commander goes in the sideboard.',
    copyable: false,
    noMaybeboard: true,
    fallbackFile: 'deck.dek',
  },
  {
    format: 'csv',
    label: 'CSV',
    description: 'One row per card and finish, with its board, for a spreadsheet.',
    copyable: false,
    noMaybeboard: false,
    fallbackFile: 'deck.csv',
  },
];

/**
 * The deck's export formats, each noting the maybeboard it leaves out when the deck has one.
 * The server writes every format (MtgEngine `DeckExportService`).
 */
export function deckExportOptions(maybeboardCount: number): ExportOption<DeckExportFormat>[] {
  const note =
    maybeboardCount > 0
      ? `Leaves out the maybeboard (${formatCount(maybeboardCount)} ${maybeboardCount === 1 ? 'card' : 'cards'}).`
      : undefined;
  return DECK_EXPORT_OPTIONS.map(({ noMaybeboard, ...option }) =>
    noMaybeboard && note ? { ...option, notes: [note] } : option,
  );
}
