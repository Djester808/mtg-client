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
import { Subject, Subscription, takeUntil, timeout } from 'rxjs';
import { copyComparisons, copyTotals, recountChoices } from '../../utils/import-counts';
import { findPrintings } from './find-printings';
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
import { CollectionCardDto } from '../../models/collection.models';
import {
  IMPORT_PREVIEW_TIMEOUT_MS,
  ImportRefusal,
  candidateOptions,
  importAssumedNote,
  importFileError,
  pickedImportFile,
  importLines,
  importMarkText,
  importNewLocations,
  importRefusal,
  importRefusalNote,
  importRowMeta,
  importSent,
  IMPORT_SOURCES,
  IMPORT_SOURCE_NAMES,
  importSkipNote,
  importTally,
  lineFinish,
  listedRefusal,
  namedCandidate,
  previewErrorText,
  withReaderWords,
  withoutFinishNote,
} from '../../utils/collection-import';
import { finishInfo } from '../../models/card-finishes';
import { rereadImport } from '../../utils/import-reread';
import { showRefusedRow } from '../../utils/import-row-focus';
import { describeHttpError, retryAfterSeconds, waitMs } from '../../utils/http-error.utils';

/** How many matched rows the preview draws; the rest are counted, not rendered. */
export const READY_ROWS_SHOWN = 100;

/** Added when the API counted more refused lines than it listed (MtgEngine#1048). */
const MORE_MAY_FOLLOW = ' More may follow.';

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

  readonly sources = IMPORT_SOURCES;
  readonly sourceNames = IMPORT_SOURCE_NAMES;

  readonly file = signal<File | null>(null);
  source: CollectionImportSource | '' = '';
  /**
   * A preview is on its way. Unlike {@link busy} it never locks the sheet: Cancel, Close and
   * Escape stay live and drop the request, so a lost connection cannot trap the user.
   */
  readonly reading = signal(false);
  readonly retrySeconds = signal(0);
  readonly retryResult = signal('');
  readonly retryError = signal('');
  private retryTimer?: ReturnType<typeof setTimeout>;
  private readSub: Subscription | null = null;
  private readonly cancelFixes = new Subject<void>();
  /** A commit is on its way. It locks the sheet: an import half-seen is worse than a wait. */
  readonly busy = signal(false);
  /** A name is being looked up; its answer changes the lines, so Import waits for it. */
  readonly looking = computed(() => [...this.fixes().values()].some((fix) => fix.busy));
  readonly error = signal('');
  readonly preview = signal<CollectionImportPreviewDto | null>(null);
  readonly choices = signal<ReadonlyMap<number, CollectionImportPrintingDto>>(new Map());
  readonly fixes = signal<ReadonlyMap<number, ImportFix>>(new Map());
  readonly result = signal<CollectionImportResultDto | null>(null);
  readonly offer = signal<CollectionUndoOffer | null>(null);
  readonly undone = signal(false);

  readonly step = computed(() => (this.result() ? 'done' : this.preview() ? 'preview' : 'choose'));
  /** Ready rows the reader left out after the server refused them. */
  readonly dropped = signal<ReadonlySet<number>>(new Set());
  /** The binder changed under the preview: "Preview again" takes Import's place. */
  readonly stale = signal(false);
  /** The counts on screen are from a second read; the reader is told to check them. */
  readonly recounted = signal(false);
  /** The rows the last commit was refused for. */
  readonly refused = signal<ImportRefusal | null>(null);
  /** The rows the last "Leave out all" took, each with its mark, kept for its one Undo. */
  readonly leftOut = signal<ImportRefusal['lines'] | null>(null);
  /** After that button the footer alone speaks; the summary speaks again once a row changes. */
  readonly quietSummary = signal(false);
  /** The footer: a refusal is worded from the rows still marked, so it never names a settled one. */
  readonly footerError = computed(() => {
    const refused = this.refused();
    if (!refused) return this.error();
    // What is left of the refusal after "Leave out all" is said by the step's own sentence.
    return this.leftOut() ? '' : importRefusalNote(refused);
  });
  /** Said in the footer and to a screen reader: why Import waits, or what one press took. */
  readonly footerNote = computed(() => {
    if (this.looking()) return 'Looking up a card name. Import waits for it.';
    const taken = this.leftOut();
    if (!taken) return '';
    const rows = taken.size === 1 ? 'row' : 'rows';
    return `Left out ${taken.size} ${rows}.${this.refused()?.unlisted ? MORE_MAY_FOLLOW : ''}`;
  });
  /** The footer's one button for the marked rows: take them all, or give them back. */
  readonly bulkLabel = computed(() => {
    if (this.leftOut()) return 'Undo';
    const marked = this.refused()?.lines.size ?? 0;
    // One row too: a file must import with no row touched, and one can be left after a try.
    if (!marked) return '';
    return marked === 1 ? 'Leave out 1 row' : `Leave out ${marked}`;
  });
  private readonly rows = computed(() =>
    (this.preview()?.rows ?? []).filter((row) => !this.dropped().has(row.line)),
  );
  readonly tally = computed(() => importTally(this.rows(), this.choices()));
  readonly assumedNote = computed(() => importAssumedNote(this.tally().assumed));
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
  readonly skipNote = computed(() => importSkipNote(this.tally(), this.dropped().size));
  /** Locations the commit would create, so 40 new boxes never arrive without notice (MtgEngine#440). */
  readonly newLocations = computed(() =>
    // mutation-gate equivalent `this.preview().newLocations`: read only by the summary, drawn once a preview is in
    importNewLocations(this.preview()?.newLocations, importLines(this.rows(), this.choices())),
  );
  readonly toChoose = computed(() => this.rows().filter((r) => r.status === 'ambiguous'));
  readonly unavailable = computed(() =>
    this.rows().filter((r) => r.reasonCode === 'printingUnavailable'),
  );
  readonly notFound = computed(() =>
    this.rows().filter((r) => r.status === 'unmatched' && r.reasonCode !== 'printingUnavailable'),
  );
  readonly invalid = computed(() => this.rows().filter((r) => r.status === 'invalid'));
  private readonly matched = computed(() => this.rows().filter((r) => r.status === 'matched'));
  readonly matchedCount = computed(() => this.matched().length);
  readonly meta = computed(
    () => new Map(this.rows().map((r) => [r.line, importRowMeta(r, this.choices().get(r.line))])),
  );
  /** The first hundred, and any refused row past them: the reader must be able to reach it. */
  readonly readyShown = computed(() =>
    this.matched().filter(
      (row, index) => index < READY_ROWS_SHOWN || this.refused()?.lines.has(row.line),
    ),
  );
  readonly readyHidden = computed(() => this.matched().length - this.readyShown().length);
  /** Options per row line, built once per preview or fix rather than on every check. */
  readonly options = computed(() => {
    const options = new Map<number, ReturnType<typeof candidateOptions>>();
    for (const row of this.toChoose()) options.set(row.line, candidateOptions(row.candidates));
    for (const [line, fix] of this.fixes()) options.set(line, candidateOptions(fix.candidates));
    return options;
  });

  setSource(value: string) {
    if (this.source !== value) this.resetRetry();
    this.source = value as CollectionImportSource | '';
  }

  /** Takes the chosen file, and says at once when it is too large to send. */
  pickFile(input: HTMLInputElement) {
    const { file, error } = pickedImportFile(input.files);
    this.resetRetry();
    this.file.set(file);
    this.error.set(error);
  }

  read() {
    const file = this.file();
    if (this.busy() || this.reading()) return;
    this.error.set(importFileError(file));
    if (this.error() || !file) return;
    this.reading.set(true);
    this.readSub = this.api
      .previewImport(this.collectionId, file, this.source || null)
      .pipe(timeout({ first: IMPORT_PREVIEW_TIMEOUT_MS }))
      .subscribe({
        next: (preview) => {
          this.endRead();
          this.choices.set(new Map());
          this.fixes.set(new Map());
          this.dropped.set(new Set());
          this.refused.set(null);
          this.leftOut.set(null);
          this.quietSummary.set(false);
          this.preview.set(withReaderWords(preview));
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
    this.resetRetry();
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
    this.refused.set(null);
    this.leftOut.set(null);
    this.stale.set(false);
    this.recounted.set(false);
    this.error.set('');
  }

  choose(row: CollectionImportRowDto, scryfallId: string) {
    if (this.busy()) return;
    this.countPage.set(0);
    this.quietSummary.set(false);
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
    if (this.unmark(row.line)) this.focusNextRefused();
  }

  skip(row: CollectionImportRowDto) {
    if (this.busy()) return;
    this.quietSummary.set(false);
    this.forget(row.line);
    if (this.unmark(row.line)) return this.focusNextRefused();
    // The Skip button goes with the choice, which would drop focus to <body>.
    this.cdr.detectChanges();
    this.rowElement(row.line)?.focus({ preventScroll: true });
  }

  /** The printing to import the row with is chosen no longer. */
  private forget(line: number) {
    this.countPage.set(0);
    this.choices.update((all) => {
      const next = new Map(all);
      next.delete(line);
      return next;
    });
  }

  /** The reason under a row, without its finish where that would mislead. */
  reason(row: CollectionImportRowDto): string {
    const reason = row.reason ?? '';
    return this.refused()?.lines.has(row.line) || row.status === 'unmatched'
      ? withoutFinishNote(reason)
      : reason;
  }

  /** Why a marked row was refused and what to do; `choosable` when it has a printing picker. */
  markText = (line: number, choosable: boolean) =>
    importMarkText(this.refused()!.lines.get(line)!, choosable);

  /** The finish a row without one in the file is counted as, in the screen's word. */
  finishWord(row: CollectionImportRowDto): string {
    return finishInfo(lineFinish(row, this.choices().get(row.line))).short;
  }

  /** Takes a refused ready row out of this import, then goes on to the next one. */
  leaveOut(row: CollectionImportRowDto) {
    if (this.busy()) return;
    this.countPage.set(0);
    this.quietSummary.set(false);
    this.dropped.update((all) => new Set(all).add(row.line));
    this.unmark(row.line);
    this.focusNextRefused();
  }

  /**
   * Leaves out every row marked right now, or gives back exactly the rows the last press took.
   * Nothing is sent, and the button stays put, so focus stays on it.
   */
  leaveOutAll() {
    if (this.busy()) return;
    this.countPage.set(0);
    this.quietSummary.set(true);
    const refused = this.refused();
    const taken = this.leftOut();
    if (taken) {
      this.dropped.update((all) => new Set([...all].filter((line) => !taken.has(line))));
      this.refused.set({ lines: taken, unlisted: refused?.unlisted ?? 0 });
      this.leftOut.set(null);
      return;
    }
    const marked = refused!.lines;
    this.dropped.update((all) => new Set([...all, ...marked.keys()]));
    this.leftOut.set(marked);
    this.refused.set(refused!.unlisted ? { ...refused!, lines: new Map() } : null);
  }

  /** Takes one row's refusal mark off and leaves the others; false when it had none. */
  private unmark(line: number): boolean {
    const refused = this.refused();
    if (!refused?.lines.has(line)) return false;
    const lines = new Map(refused.lines);
    lines.delete(line);
    // Lines the API counted but did not list keep the footer up after the last mark goes.
    this.refused.set(lines.size || refused.unlisted ? { ...refused, lines } : null);
    return true;
  }

  /** On to the first row still refused; with none left, to the summary. */
  private focusNextRefused() {
    const lines = this.refused()?.lines;
    if (lines?.size) this.focusRow(Math.min(...lines.keys()));
    else this.focusStep();
  }

  private rowElement(line: number) {
    return this.host.nativeElement.querySelector<HTMLElement>(`[data-line="${line}"]`);
  }

  private focusRow(line: number) {
    this.cdr.detectChanges();
    showRefusedRow(this.host.nativeElement, this.rowElement(line));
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
    if (!fix || fix.busy || this.busy() || this.reading()) return;
    if (!name) {
      this.setFix(row.line, { ...fix, error: 'Type the card name.' });
      return;
    }
    this.quietSummary.set(false);
    this.forget(row.line);
    this.unmark(row.line);
    this.setFix(row.line, { ...fix, busy: true, error: '', candidates: [] });
    const apis = { cards: this.cards, printings: this.printings, api: this.api };
    findPrintings(apis, this.collectionId, row, name, (found) =>
      this.setFix(row.line, { ...fix, name: found, busy: true, error: '', candidates: [] }),
    )
      .pipe(takeUntil(this.cancelFixes))
      .subscribe({
        next: ({ total, candidates, emptyReason }) => {
          const current = this.fixes().get(row.line) ?? fix;
          this.setFix(row.line, {
            ...current,
            busy: false,
            error: candidates.length
              ? ''
              : total
                ? `No printing of this card comes in ${finishInfo(row.finish).short}. Change the finish in the file and import it again.`
                : emptyReason,
            candidates,
          });
          // A lone printing is picked only when the catalogue holds one: after others were left
          // out for their finish, the reader chooses.
          const named = namedCandidate(row, candidates) ?? (total === 1 ? candidates[0] : null);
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
    if (this.busy() || this.reading() || this.looking() || !lines.length || this.overLimit())
      return;
    // Taken now: a refusal names lines by their place in this request.
    const sent = importSent(this.rows(), this.choices());
    this.busy.set(true);
    this.error.set('');
    this.refused.set(null);
    this.recounted.set(false);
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
          // Nothing is left to give back once the rows are saved.
          this.leftOut.set(null);
          this.resetRetry();
          this.result.set(result);
          this.imported.emit();
          this.focusStep();
        },
        error: (e) => {
          this.busy.set(false);
          const message = describeHttpError(e, 'The import could not be saved. Please try again.');
          const now = importSent(this.rows(), this.choices());
          const refused =
            listedRefusal(e?.error, sent, now) ??
            importRefusal(message, this.rows(), this.choices());
          if (!refused?.lines.size) {
            this.error.set(message);
            // The API asks for a fresh preview: the button for it takes Import's place.
            if (message.endsWith('Preview the file again.')) {
              this.stale.set(true);
              this.cdr.detectChanges();
              this.host.nativeElement
                .querySelector<HTMLElement>('.import-actions .import-primary')
                ?.focus({ preventScroll: true });
            }
            return;
          }
          // New marks end the earlier step: the button offers these instead.
          this.leftOut.set(null);
          this.refused.set(refused);
          this.focusNextRefused();
        },
      });
  }

  /**
   * Reads the same file again for unavailable printings or after the binder changed.
   * The reader's choices, fixed names, left-out rows and place in the list all stay.
   */
  previewAgain(retry = false) {
    const file = this.file();
    if (!file || this.busy() || this.reading() || this.looking() || this.retrySeconds()) return;
    const missing = this.unavailable();
    if (retry && !missing.length) return;
    this.resetRetry();
    if (retry) this.quietSummary.set(true);
    this.reading.set(true);
    this.error.set('');
    this.recounted.set(false);
    this.readSub = rereadImport(this.api, this.collectionId, file, this.source || null, () =>
      this.fixes(),
    ).subscribe({
      next: ({ preview, cards }) => {
        this.readSub = null;
        this.reading.set(false);
        this.recount(preview, cards, retry ? missing : null);
      },
      error: (e) => {
        this.readSub = null;
        this.reading.set(false);
        const message = previewErrorText(e);
        if (retry) this.retryError.set(message);
        else this.error.set(message);
        if (e.status === 429)
          this.holdRetry(retryAfterSeconds(e.headers) ?? Math.ceil(waitMs(message) / 1000));
      },
    });
  }

  private resetRetry() {
    clearTimeout(this.retryTimer);
    this.retrySeconds.set(0);
    this.retryResult.set('');
    this.retryError.set('');
  }

  private holdRetry(seconds: number) {
    const until = Date.now() + seconds * 1000;
    const update = () => {
      const left = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      this.retrySeconds.set(left);
      if (left) this.retryTimer = setTimeout(update, 1000);
      else this.retryError.set('');
    };
    update();
  }

  private recount(
    preview: CollectionImportPreviewDto,
    cards: CollectionCardDto[],
    missing: CollectionImportRowDto[] | null,
  ) {
    const host = this.host.nativeElement;
    const button = host.querySelector<HTMLElement>('.import-retry button');
    const top = button?.getBoundingClientRect().top;
    const sections = Array.from(host.querySelectorAll('details'), (section) => ({
      section,
      open: section.open,
    }));
    const { fixes, choices } = recountChoices(preview.rows, this.fixes(), this.choices(), cards);
    this.fixes.set(fixes);
    this.choices.set(choices);
    this.preview.set(preview);
    this.stale.set(false);
    this.error.set('');
    this.recounted.set(!missing);
    if (missing) {
      const left = new Set(this.unavailable().map((row) => row.line));
      const loaded = missing.filter((row) => !left.has(row.line)).length;
      this.retryResult.set(
        `${loaded} ${loaded === 1 ? 'card' : 'cards'} loaded, ${left.size} still missing`,
      );
      if (left.size) this.holdRetry(15);
    }
    this.cdr.detectChanges();
    // A count crossing eight changes the default disclosure state. Keep the reader's choice.
    for (const { section, open } of sections) section.open = open;
    if (missing) {
      const target = this.unavailable().length
        ? button
        : (host.querySelector<HTMLElement>('#import-missing, #import-bad, .import-ready h3') ??
          host.querySelector<HTMLElement>('#import-choose, .import-counts h3') ??
          host.querySelector<HTMLElement>('[data-step-focus]'));
      if (target && top !== undefined) {
        const body = host.querySelector<HTMLElement>('.import-body')!;
        body.scrollTop += target.getBoundingClientRect().top - top;
        target.focus({ preventScroll: true });
      }
      return;
    }
    // Without moving the list: the reader goes on from where they were.
    (
      host.querySelector<HTMLElement>('.import-actions .import-primary:not(:disabled)') ??
      host.querySelector<HTMLElement>('[data-step-focus]')
    )?.focus({ preventScroll: true });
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
