import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  HostListener,
  Input,
  Output,
  inject,
  signal,
} from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { DeckApiService, DeckExportFormat } from '../../services/deck-api.service';
import { DialogFocusDirective } from '../../shared/dialog-focus.directive';
import { ToBodyDirective } from '../../shared/to-body.directive';
import { copyText, fileNameFrom, saveBlob } from '../../utils/file-transfer';
import { describeHttpError } from '../../utils/http-error.utils';

export interface DeckExportOption {
  format: DeckExportFormat;
  label: string;
  description: string;
  /** A list someone pastes into another app; the file-only formats have no Copy. */
  copyable: boolean;
  /** The format has nowhere to put maybeboard cards, so they are left out. */
  noMaybeboard: boolean;
  fallbackFile: string;
}

/** In the order a player reaches for them: the app's own list, the two clients, then files. */
export const DECK_EXPORT_OPTIONS: readonly DeckExportOption[] = [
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

let nextId = 0;

/**
 * Exports the open deck in each list format, by copy or download. The server writes every
 * format (MtgEngine `DeckExportService`); this only fetches the file and hands it over.
 *
 * Escape, the close button and a tap on the backdrop close it; focus returns to Export.
 */
@Component({
  selector: 'app-deck-export-dialog',
  standalone: true,
  imports: [CommonModule, DialogFocusDirective],
  templateUrl: './deck-export-dialog.component.html',
  styleUrls: ['./deck-export-dialog.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  hostDirectives: [ToBodyDirective],
})
export class DeckExportDialogComponent {
  @Input({ required: true }) deckId = '';
  /** Copies on the maybeboard, so the formats without one can say what they leave out. */
  @Input() maybeboardCount = 0;
  @Output() closed = new EventEmitter<void>();

  readonly options = DECK_EXPORT_OPTIONS;
  readonly headingId = `deck-export-heading-${++nextId}`;
  readonly leadId = `deck-export-lead-${nextId}`;
  /** The request in flight, as "<format>:<copy|download>"; one at a time. */
  readonly pending = signal<string | null>(null);
  readonly status = signal('');
  readonly failed = signal(false);

  private readonly api = inject(DeckApiService);

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.closed.emit();
  }

  trackFormat(_: number, option: DeckExportOption): string {
    return option.format;
  }

  async copy(option: DeckExportOption): Promise<void> {
    if (!this.start(option, 'copy')) return;
    try {
      const text = firstValueFrom(this.api.exportDeck(this.deckId, option.format)).then(
        (response) => response.body?.text() ?? '',
      );
      await copyText(text);
      this.finish(`${option.label} list copied.`, false);
    } catch (error) {
      this.finish(describeHttpError(error, 'Copy failed. Use Download instead.'), true);
    }
  }

  async download(option: DeckExportOption): Promise<void> {
    if (!this.start(option, 'download')) return;
    try {
      const response = await firstValueFrom(this.api.exportDeck(this.deckId, option.format));
      const name = fileNameFrom(response.headers.get('Content-Disposition'), option.fallbackFile);
      saveBlob(response.body ?? new Blob([]), name);
      this.finish(`${name} downloaded.`, false);
    } catch (error) {
      this.finish(describeHttpError(error, 'Download failed. Please try again.'), true);
    }
  }

  isPending(option: DeckExportOption, action: 'copy' | 'download'): boolean {
    return this.pending() === `${option.format}:${action}`;
  }

  private start(option: DeckExportOption, action: 'copy' | 'download'): boolean {
    if (this.pending()) return false;
    this.pending.set(`${option.format}:${action}`);
    this.status.set('');
    this.failed.set(false);
    return true;
  }

  private finish(message: string, failed: boolean): void {
    this.pending.set(null);
    this.status.set(message);
    this.failed.set(failed);
  }
}
