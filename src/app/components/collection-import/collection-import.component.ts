import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  HostListener,
  Input,
  Output,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { map, switchMap } from 'rxjs';
import { ToBodyDirective } from '../../shared/to-body.directive';
import { DialogFocusDirective } from '../../shared/dialog-focus.directive';
import { SelectMenuComponent } from '../select-menu/select-menu.component';
import { CollectionApiService } from '../../services/collection-api.service';
import { CardApiService } from '../../services/card-api.service';
import { PrintingsService } from '../../services/printings.service';
import { CollectionUndoOffer, CollectionUndoService } from '../../services/collection-undo.service';
import {
  CollectionImportPreviewDto,
  CollectionImportPrintingDto,
  CollectionImportResultDto,
  CollectionImportRowDto,
  CollectionImportSource,
} from '../../models/collection-import.models';
import {
  candidateOptions,
  importCandidates,
  importLines,
  importRowMeta,
  importTally,
  namedCandidate,
} from '../../utils/collection-import';
import { describeHttpError } from '../../utils/http-error.utils';

/** How many matched rows the preview draws; the rest are counted, not rendered. */
export const READY_ROWS_SHOWN = 100;

/** A not-found row the user is renaming: the name typed, and the printings it found. */
interface ImportFix {
  name: string;
  busy: boolean;
  error: string;
  candidates: CollectionImportPrintingDto[];
}

/**
 * Imports a collection CSV exported from ManaBox, Moxfield, Archidekt or TCGplayer (#116):
 * choose the file, check what matched and pick printings for the rest, then commit once with
 * an hour of Undo. The server does the reading and matching; this sheet only keeps the user's
 * choices.
 */
@Component({
  selector: 'app-collection-import',
  standalone: true,
  imports: [CommonModule, FormsModule, DialogFocusDirective, SelectMenuComponent],
  hostDirectives: [ToBodyDirective],
  templateUrl: './collection-import.component.html',
  styleUrls: ['./collection-import.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CollectionImportComponent {
  @Input({ required: true }) collectionId = '';
  @Input({ required: true }) collectionName = '';
  @Output() readonly closed = new EventEmitter<void>();
  /** The collection changed: after a commit and after its Undo. */
  @Output() readonly imported = new EventEmitter<void>();

  private readonly api = inject(CollectionApiService);
  private readonly cards = inject(CardApiService);
  private readonly printings = inject(PrintingsService);
  private readonly undoer = inject(CollectionUndoService);

  readonly sources: { value: CollectionImportSource | ''; label: string }[] = [
    { value: '', label: 'Find out from the file' },
    { value: 'manabox', label: 'ManaBox' },
    { value: 'moxfield', label: 'Moxfield' },
    { value: 'archidekt', label: 'Archidekt' },
    { value: 'tcgplayer', label: 'TCGplayer' },
  ];
  readonly sourceNames: Record<CollectionImportSource, string> = {
    manabox: 'ManaBox',
    moxfield: 'Moxfield',
    archidekt: 'Archidekt',
    tcgplayer: 'TCGplayer',
  };

  readonly file = signal<File | null>(null);
  source: CollectionImportSource | '' = '';
  readonly busy = signal(false);
  readonly error = signal('');
  readonly preview = signal<CollectionImportPreviewDto | null>(null);
  readonly choices = signal<ReadonlyMap<number, CollectionImportPrintingDto>>(new Map());
  readonly fixes = signal<ReadonlyMap<number, ImportFix>>(new Map());
  readonly result = signal<CollectionImportResultDto | null>(null);
  readonly offer = signal<CollectionUndoOffer | null>(null);
  readonly undone = signal(false);

  readonly step = computed(() => (this.result() ? 'done' : this.preview() ? 'preview' : 'choose'));
  private readonly rows = computed(() => this.preview()?.rows ?? []);
  readonly tally = computed(() => importTally(this.rows(), this.choices()));
  readonly toChoose = computed(() => this.rows().filter((r) => r.status === 'ambiguous'));
  readonly notFound = computed(() => this.rows().filter((r) => r.status === 'unmatched'));
  readonly invalid = computed(() => this.rows().filter((r) => r.status === 'invalid'));
  private readonly matched = computed(() => this.rows().filter((r) => r.status === 'matched'));
  readonly matchedCount = computed(() => this.matched().length);
  readonly meta = computed(() => new Map(this.rows().map((r) => [r.line, importRowMeta(r)])));
  readonly readyShown = computed(() => this.matched().slice(0, READY_ROWS_SHOWN));
  readonly readyHidden = computed(() => Math.max(0, this.matched().length - READY_ROWS_SHOWN));
  /** Options per row line, built once per preview or fix rather than on every check. */
  readonly options = computed(() => {
    const options = new Map<number, ReturnType<typeof candidateOptions>>();
    for (const row of this.toChoose()) options.set(row.line, candidateOptions(row.candidates));
    for (const [line, fix] of this.fixes()) options.set(line, candidateOptions(fix.candidates));
    return options;
  });

  pickFile(input: HTMLInputElement) {
    this.file.set(input.files?.[0] ?? null);
    this.error.set('');
  }

  read() {
    const file = this.file();
    if (this.busy()) return;
    if (!file) {
      this.error.set('Choose a CSV file to import.');
      return;
    }
    this.busy.set(true);
    this.error.set('');
    this.api.previewImport(this.collectionId, file, this.source || null).subscribe({
      next: (preview) => {
        this.busy.set(false);
        this.choices.set(new Map());
        this.fixes.set(new Map());
        this.preview.set(preview);
      },
      error: (e) => {
        this.busy.set(false);
        this.error.set(describeHttpError(e, 'The file could not be read. Please try again.'));
      },
    });
  }

  back() {
    if (this.busy()) return;
    this.preview.set(null);
    this.error.set('');
  }

  choose(row: CollectionImportRowDto, scryfallId: string) {
    const candidates = row.candidates.length
      ? row.candidates
      : (this.fixes().get(row.line)?.candidates ?? []);
    const printing = candidates.find((c) => c.scryfallId === scryfallId);
    this.choices.update((all) => {
      const next = new Map(all);
      if (printing) next.set(row.line, printing);
      else next.delete(row.line);
      return next;
    });
  }

  skip(row: CollectionImportRowDto) {
    this.choices.update((all) => {
      const next = new Map(all);
      next.delete(row.line);
      return next;
    });
  }

  startFix(row: CollectionImportRowDto) {
    this.setFix(row.line, { name: row.name, busy: false, error: '', candidates: [] });
  }

  rename(row: CollectionImportRowDto, name: string) {
    const fix = this.fixes().get(row.line);
    if (fix) this.setFix(row.line, { ...fix, name });
  }

  /** Looks the typed name up in the catalogue and offers its printings for this row. */
  find(row: CollectionImportRowDto) {
    const fix = this.fixes().get(row.line);
    const name = fix?.name.trim() ?? '';
    if (!fix || fix.busy) return;
    if (!name) {
      this.setFix(row.line, { ...fix, error: 'Type the card name.' });
      return;
    }
    this.skip(row);
    this.setFix(row.line, { ...fix, busy: true, error: '', candidates: [] });
    this.cards
      .getCardByName(name)
      .pipe(
        switchMap((card) => {
          this.setFix(row.line, { ...fix, name: card.name, busy: true, error: '', candidates: [] });
          return this.printings
            .get(card.oracleId)
            .pipe(map((list) => importCandidates(card.name, card.oracleId, list)));
        }),
      )
      .subscribe({
        next: (candidates) => {
          const current = this.fixes().get(row.line) ?? fix;
          this.setFix(row.line, {
            ...current,
            busy: false,
            error: candidates.length ? '' : 'No printing of this card is in the catalogue.',
            candidates,
          });
          const named =
            namedCandidate(row, candidates) ?? (candidates.length === 1 ? candidates[0] : null);
          if (named) this.choose(row, named.scryfallId);
        },
        error: (e) =>
          this.setFix(row.line, {
            ...fix,
            busy: false,
            error: describeHttpError(e, 'No card has this name. Check the spelling.'),
            candidates: [],
          }),
      });
  }

  commit() {
    const lines = importLines(this.rows(), this.choices());
    if (this.busy() || !lines.length) return;
    this.busy.set(true);
    this.error.set('');
    this.api
      .importCards(this.collectionId, lines, `Imported cards into ${this.collectionName}.`)
      .subscribe({
        next: (result) => {
          this.busy.set(false);
          // The sheet offers this Undo itself, for its hour, so the banner would only cover the
          // sheet's actions. It gets the offer back when the sheet closes.
          const offer = this.undoer.offer();
          if (offer?.kind === 'import') {
            this.offer.set(offer);
            this.undoer.hide();
          }
          this.result.set(result);
          this.imported.emit();
        },
        error: (e) => {
          this.busy.set(false);
          this.error.set(describeHttpError(e, 'The import could not be saved. Please try again.'));
        },
      });
  }

  undo() {
    const offer = this.offer();
    if (!offer || this.undoer.busy()) return;
    if (offer.expires <= Date.now()) {
      this.offer.set(null);
      this.error.set('The hour to undo this import has passed.');
      return;
    }
    this.error.set('');
    this.undoer.undo(offer, (undone) => {
      this.offer.set(null);
      if (undone) {
        this.undone.set(true);
        this.imported.emit();
      } else this.error.set(this.undoer.error());
    });
  }

  readonly undoBusy = this.undoer.busy;

  close() {
    if (this.busy()) return;
    const offer = this.offer();
    if (offer && !this.undone()) this.undoer.show(offer);
    this.closed.emit();
  }

  @HostListener('document:keydown.escape') escape() {
    this.close();
  }

  trackLine(_: number, row: CollectionImportRowDto) {
    return row.line;
  }

  private setFix(line: number, fix: ImportFix) {
    this.fixes.update((all) => new Map(all).set(line, fix));
  }
}
