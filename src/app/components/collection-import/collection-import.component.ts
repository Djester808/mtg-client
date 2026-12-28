import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  ElementRef,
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
import {
  Subject,
  Subscription,
  catchError,
  forkJoin,
  map,
  of,
  switchMap,
  takeUntil,
  timeout,
} from 'rxjs';
import { addOwnedCounts, copyComparisons, copyTotals } from '../../utils/import-counts';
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
  IMPORT_PREVIEW_TIMEOUT_MS,
  candidateOptions,
  importCandidates,
  importFileError,
  importLines,
  importNewLocations,
  importRowMeta,
  importSkipNote,
  importTally,
  namedCandidate,
  previewErrorText,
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
 * Imports a text list or a collection CSV (#371, #116):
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
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly sources: { value: CollectionImportSource | ''; label: string }[] = [
    { value: '', label: 'Find out from the file' },
    { value: 'csv', label: 'Full CSV' },
    { value: 'manabox', label: 'ManaBox' },
    { value: 'moxfield', label: 'Moxfield' },
    { value: 'archidekt', label: 'Archidekt' },
    { value: 'tcgplayer', label: 'TCGplayer' },
    { value: 'text', label: 'Text list (TXT)' },
  ];
  readonly sourceNames: Record<CollectionImportSource, string> = {
    csv: 'Full CSV',
    manabox: 'ManaBox',
    moxfield: 'Moxfield',
    archidekt: 'Archidekt',
    tcgplayer: 'TCGplayer',
    text: 'Text list',
  };

  readonly file = signal<File | null>(null);
  source: CollectionImportSource | '' = '';
  /**
   * A preview is on its way. Unlike {@link busy} it never locks the sheet: Cancel, Close and
   * Escape stay live and drop the request, so a lost connection cannot trap the user.
   */
  readonly reading = signal(false);
  private readSub: Subscription | null = null;
  private readonly cancelFixes = new Subject<void>();
  /** A commit is on its way. It locks the sheet: an import half-seen is worse than a wait. */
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
  readonly comparisons = computed(() => copyComparisons(this.rows(), this.choices()));
  readonly overLimit = computed(() => this.comparisons().some((group) => group.exceeded));
  /** The done step's before and after: the rows and choices stay as they were committed. */
  readonly totals = computed(() => copyTotals(this.comparisons()));
  readonly countPage = signal(0);
  readonly pageOptions = computed(() => {
    const length = this.comparisons().length;
    return Array.from({ length: Math.ceil(length / READY_ROWS_SHOWN) }, (_, index) => ({
      value: String(index),
      label: index * READY_ROWS_SHOWN + 1 + '–' + Math.min((index + 1) * READY_ROWS_SHOWN, length),
    }));
  });
  readonly countRows = computed(() => {
    const start = this.countPage() * READY_ROWS_SHOWN;
    return this.comparisons().slice(start, start + READY_ROWS_SHOWN);
  });
  readonly skipNote = computed(() => importSkipNote(this.tally()));
  /** Locations the commit would create, so 40 new boxes never arrive without notice (MtgEngine#440). */
  readonly newLocations = computed(() =>
    // mutation-gate equivalent `this.preview().newLocations`: read only by the summary, drawn once a preview is in
    importNewLocations(this.preview()?.newLocations, importLines(this.rows(), this.choices())),
  );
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

  setSource(value: string) {
    this.source = value as CollectionImportSource | '';
  }

  /** Takes the chosen file, and says at once when it is too large to send. */
  pickFile(input: HTMLInputElement) {
    const file = input.files?.[0] ?? null;
    this.file.set(file);
    this.error.set(file ? importFileError(file) : '');
  }

  read() {
    const file = this.file();
    if (this.busy() || this.reading()) return;
    const refused = importFileError(file);
    this.error.set(refused);
    if (refused || !file) return;
    this.reading.set(true);
    this.readSub = this.api
      .previewImport(this.collectionId, file, this.source || null)
      .pipe(timeout({ first: IMPORT_PREVIEW_TIMEOUT_MS }))
      .subscribe({
        next: (preview) => {
          this.endRead();
          this.choices.set(new Map());
          this.fixes.set(new Map());
          this.preview.set(preview);
          this.focusStep();
        },
        error: (e) => {
          this.endRead();
          this.error.set(previewErrorText(e));
        },
      });
  }

  /** Drops a preview in flight: the request is aborted, and nothing it returns is shown. */
  private endRead() {
    this.cancelFixes.next();
    this.countPage.set(0);
    this.readSub?.unsubscribe();
    this.readSub = null;
    this.reading.set(false);
  }

  back() {
    if (this.busy()) return;
    this.endRead();
    this.preview.set(null);
    this.error.set('');
  }

  choose(row: CollectionImportRowDto, scryfallId: string) {
    this.countPage.set(0);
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
    this.countPage.set(0);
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
          return forkJoin({
            list: this.printings.get(card.oracleId),
            cards: this.api.lookupRows(this.collectionId, [card.oracleId]).pipe(
              timeout(IMPORT_PREVIEW_TIMEOUT_MS),
              catchError(() => of(null)),
            ),
          }).pipe(
            map(({ list, cards }) =>
              addOwnedCounts(importCandidates(card.name, card.oracleId, list), row, cards),
            ),
          );
        }),
        takeUntil(this.cancelFixes),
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
            error:
              // The API's own 404 carries no detail, and the shared words for it name nothing.
              e.status === 404 && !e.error?.detail
                ? 'No card has this name. Check the spelling.'
                : describeHttpError(e, "Couldn't look up that name. Try again."),
            candidates: [],
          }),
      });
  }

  commit() {
    const lines = importLines(this.rows(), this.choices());
    if (this.busy() || !lines.length || this.overLimit()) return;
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
          this.focusStep();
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
      // The Undo button is gone either way; the result line says what happened.
      this.focusStep();
    });
  }

  readonly undoBusy = this.undoer.busy;

  close() {
    if (this.busy()) return;
    this.endRead();
    const offer = this.offer();
    if (offer && !this.undone()) this.undoer.show(offer);
    this.closed.emit();
  }

  /** Escape closes the innermost layer only: an open printing picker, else the sheet. */
  @HostListener('document:keydown.escape', ['$event']) escape(e: Event) {
    if (e.defaultPrevented || SelectMenuComponent.isAnyOpen()) return;
    this.close();
  }

  private destroyed = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      this.endRead();
    });
  }

  /**
   * Each step replaces the section the pressed button lived in, which drops focus to <body>.
   * Focus goes to the new step's status line instead, the rule the AI deck builder's steps
   * follow (`data-step-focus`).
   */
  private focusStep() {
    // An Undo can answer after the sheet was closed; a destroyed view cannot be drawn.
    if (this.destroyed) return;
    this.cdr.detectChanges();
    this.host.nativeElement.querySelector<HTMLElement>('[data-step-focus]')?.focus();
  }

  trackLine(_: number, row: CollectionImportRowDto) {
    return row.line;
  }

  private setFix(line: number, fix: ImportFix) {
    this.fixes.update((all) => new Map(all).set(line, fix));
  }
}
