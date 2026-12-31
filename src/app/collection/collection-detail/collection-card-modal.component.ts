import { CardActionsComponent } from '../../components/card-actions/card-actions.component';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  EventEmitter,
  Input,
  Output,
  inject,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { Store } from '@ngrx/store';
import { take } from 'rxjs';
import { AppState } from '../../store';
import { CollectionActions } from '../../store/collection/collection.actions';
import { selectActiveCollection } from '../../store/collection/collection.selectors';
import { CollectionCardDto, CollectionDetailDto, PrintingDto } from '../../models/card.models';
import { CollectionApiService } from '../../services/collection-api.service';
import { PrintingsService } from '../../services/printings.service';
import { CardGridFilterService } from '../../services/card-grid-filter.service';
import { CardModalComponent } from '../../components/card-modal/card-modal.component';
import { CopyLanguagePickerComponent } from '../../components/copy-language-picker/copy-language-picker.component';
import { CollectionMetadataComponent } from '../../components/collection-metadata/collection-metadata.component';
import { Actions, ofType } from '@ngrx/effects';
import { CollectionCopiesService } from './collection-copies.service';
import { NeedsConnectionDirective } from '../../shared/needs-connection.directive';
import { FinishCounts, finishTotal, withFinishQuantity } from '../../models/card-finishes';
import { shownPrintingId } from '../../components/card-modal/card-modal-price.pipe';
import { CardFinish } from '../../models/collection.models';
import {
  FinishChange,
  FinishCounterComponent,
} from '../../components/finish-counter/finish-counter.component';

/** No copies of any finish: the base a first copy's counts are written on. */
const NO_COPIES: FinishCounts = { quantity: 0, quantityFoil: 0, quantityEtched: 0 };
const NOT_BUSY: readonly CardFinish[] = [];

/** A first copy on its way to the server: there is no row to show it on until it answers. */
interface PendingAdd {
  scryfallId: string;
  language: string;
  row: FinishCounts;
  busy: readonly CardFinish[];
}

/** Combined copies behind a grouped tile, or null when the card isn't grouped. */
export type GroupedTotals = (oracleId: string) => FinishCounts | null;

/**
 * The collection page's card modal: which card is open, which printing and language it
 * shows, the owned rows behind it on a paged collection, and the note drafts. The page
 * opens it with `open(card)`. Moving the entry and refreshing after a metadata save stay
 * the page's, so they leave as events.
 */
@Component({
  selector: 'app-collection-card-modal',
  standalone: true,
  imports: [
    CommonModule,
    CardModalComponent,
    CardActionsComponent,
    CopyLanguagePickerComponent,
    CollectionMetadataComponent,
    FinishCounterComponent,
    NeedsConnectionDirective,
  ],
  templateUrl: './collection-card-modal.component.html',
  styleUrls: ['./collection-card-modal.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CollectionCardModalComponent {
  /** The page's group totals: the modal's count badges show them for a grouped card. */
  @Input({ required: true }) groupedTotals!: GroupedTotals;
  /** The dialog's original focus target was removed during a fold. */
  @Output() returnToRow = new EventEmitter<string>();
  private foldedOpener: string | null = null;
  @Output() move = new EventEmitter<CollectionCardDto>();
  /** A metadata save landed for this collection id. */
  @Output() saved = new EventEmitter<string>();
  /** The id of a location deleted from Owned details: the page's rows still name it. */
  @Output() locationRemoved = new EventEmitter<string>();

  private store = inject<Store<AppState>>(Store);
  private printings = inject(PrintingsService);
  private collectionApi = inject(CollectionApiService);
  private filterRules = inject(CardGridFilterService);
  private copies = inject(CollectionCopiesService);
  private cdr = inject(ChangeDetectorRef);
  private destroyRef = inject(DestroyRef);

  readonly collection$ = this.store.select(selectActiveCollection);
  selectedCard: CollectionCardDto | null = null;
  modalLanguage: string | null = null;
  private modalRows: CollectionCardDto[] = [];
  private modalRowsRequest = 0;
  private pendingAdd: PendingAdd | null = null;
  /**
   * Rows the counter took the last copy of, hidden until the remove lands (a lookup read
   * before it still lists them) or is refused (they show again).
   */
  private removedIds: ReadonlySet<string> = new Set();
  /** The store's optimistic updates still in flight, counted per row id. */
  private inFlight: Readonly<Record<string, number>> = {};
  private rowsMemo: {
    rows: CollectionCardDto[] | null;
    cards: CollectionCardDto[] | null;
    gone: ReadonlySet<string> | null;
    inFlight: Readonly<Record<string, number>> | null;
    result: CollectionCardDto[];
  } = { rows: null, cards: null, gone: null, inFlight: null, result: [] };
  modalViewScryfallId: string | null = null;
  modalFlipped = false;
  private noteDraft = new Map<string, string>();

  constructor() {
    this.collection$.pipe(takeUntilDestroyed()).subscribe((col) => {
      // mutation-gate equivalent `["Stryker was here"]`: a string has no id, so it matches no draft
      this.dropSavedNoteDrafts(col?.cards ?? []);
      if (col?.pageData && this.selectedCard) this.loadModalRows(col.id, this.selectedCard);
    });
    // The server's answers, kept on the paged card's rows until the next lookup reads them:
    // a first copy's row (or its refusal, which the toast explains), a changed row (else the
    // count falls back to the lookup read before the change, then jumps again when the next
    // lookup lands), and a refused remove, whose row shows again. A remove that landed leaves
    // the rows read so far, and stops hiding the row: every lookup from here on is read after
    // it, so one that lists the row again (an undo) shows it.
    inject(Actions)
      .pipe(
        ofType(
          CollectionActions.addCardSuccess,
          CollectionActions.addCardFailure,
          CollectionActions.updateCardSuccess,
          CollectionActions.removeCardSuccess,
          CollectionActions.removeCardFailure,
        ),
        takeUntilDestroyed(),
      )
      .subscribe((action) => {
        if (action.type === CollectionActions.removeCardFailure.type) this.removedIds = new Set();
        else if (action.type === CollectionActions.removeCardSuccess.type) {
          this.modalRows = this.modalRows.filter((r) => r.id !== action.cardId);
          this.removedIds = new Set([...this.removedIds].filter((id) => id !== action.cardId));
        } else if (action.type === CollectionActions.updateCardSuccess.type) {
          const { card, removedIds } = action;
          if (action.restore)
            this.removedIds = new Set([...this.removedIds].filter((id) => id !== card.id));
          if (removedIds?.length && this.selectedCard?.oracleId === card.oracleId) {
            this.modalRows = [
              ...this.modalRows.filter((r) => !removedIds.includes(r.id) && r.id !== card.id),
              card,
            ];
            const lostOpener = removedIds.includes(this.selectedCard.id);
            if (lostOpener || this.selectedCard.id === card.id) {
              if (lostOpener) this.foldedOpener = card.id;
              this.selectedCard = card;
              this.modalViewScryfallId = card.scryfallId;
              this.modalLanguage = card.language ?? 'en';
            }
          } else this.modalRows = this.modalRows.map((r) => (r.id === card.id ? card : r));
        } else {
          this.pendingAdd = null;
          // Rows are read by the open card's oracle id, so another card's row is never shown.
          if (action.type === CollectionActions.addCardSuccess.type)
            this.modalRows = [
              ...this.modalRows.filter((r) => r.id !== action.card.id),
              action.card,
            ];
        }
        this.cdr.markForCheck();
      });
    this.store
      .select((state) => state.collection.pendingCardUpdates)
      .pipe(takeUntilDestroyed())
      .subscribe((pending) => (this.inFlight = pending ?? {}));
  }

  get modalPrintings(): PrintingDto[] {
    return this.selectedCard ? (this.printings.cached(this.selectedCard.oracleId) ?? []) : [];
  }

  open(card: CollectionCardDto): void {
    this.selectedCard = card;
    this.foldedOpener = null;
    this.modalRows = [card];
    this.pendingAdd = null;
    this.collection$.pipe(take(1)).subscribe((col) => {
      if (col?.pageData) this.loadModalRows(col.id, card);
    });
    this.modalLanguage = card.language ?? 'en';
    this.modalFlipped = false;
    const cached = this.printings.cached(card.oracleId);
    this.modalViewScryfallId = card.scryfallId ?? shownPrintingId(cached ?? [], card.cardDetails);
    if (!cached) this.loadPrintings(card.oracleId);
    this.cdr.markForCheck();
  }

  close(): void {
    this.selectedCard = null;
    if (this.foldedOpener) this.returnToRow.emit(this.foldedOpener);
    this.foldedOpener = null;
    this.cdr.markForCheck();
    const removed = this.removedWhileOpen;
    this.removedWhileOpen = [];
    for (const id of removed) this.locationRemoved.emit(id);
  }

  /**
   * Locations deleted from Owned details, reported when the modal closes (MtgEngine#440). The
   * page refetches on a delete, and a refetch rebuilds Owned details with the open location
   * sheet and any unsaved edit in it.
   */
  private removedWhileOpen: string[] = [];
  holdRemoved(id: string): void {
    this.removedWhileOpen.push(id);
  }

  /** A card opened without a printing shows its row's once the printings land. */
  private loadPrintings(oracleId: string): void {
    this.printings
      .get(oracleId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((printings) => {
        if (this.selectedCard?.oracleId === oracleId && !this.modalViewScryfallId)
          this.modalViewScryfallId = shownPrintingId(printings, this.selectedCard.cardDetails);
        this.cdr.markForCheck();
      });
  }

  private loadModalRows(collectionId: string, card: CollectionCardDto): void {
    const request = ++this.modalRowsRequest;
    this.collectionApi
      .lookupRows(collectionId, [card.oracleId])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => {
          if (this.selectedCard?.oracleId === card.oracleId && request === this.modalRowsRequest) {
            this.modalRows = rows;
            this.dropSavedNoteDrafts(rows);
            this.cdr.markForCheck();
          }
        },
        error: () => {
          if (this.selectedCard?.oracleId !== card.oracleId || request !== this.modalRowsRequest)
            return;
          this.modalRows = [];
          this.cdr.markForCheck();
        },
      });
  }

  /** Copies to show beside the name in the modal — the group total when grouped. */
  modalCounts(col: CollectionDetailDto, card: CollectionCardDto): FinishCounts | null {
    return this.groupedTotals(card.oracleId) ?? this.viewedEntry(col, card);
  }

  // ---- Modal quantity controls ----------------------------------

  /** The viewed printing's finishes; null (all three offered) until the printings land. */
  get viewedFinishes(): readonly CardFinish[] | null {
    const viewed = this.modalPrintings.find((p) => p.scryfallId === this.modalViewScryfallId);
    return viewed?.finishes ?? null;
  }

  /** The counts the finish counter shows: the viewed row, or a first copy on its way. */
  counterRow(col: CollectionDetailDto, card: CollectionCardDto): FinishCounts | null {
    return this.viewedEntry(col, card) ?? this.pendingFor(card)?.row ?? null;
  }

  /** A first copy has no row to update until the server answers: its count waits busy. */
  counterBusy(col: CollectionDetailDto, card: CollectionCardDto): readonly CardFinish[] {
    return (!this.viewedEntry(col, card) && this.pendingFor(card)?.busy) || NOT_BUSY;
  }

  private pendingFor(card: CollectionCardDto): PendingAdd | null {
    const pending = this.pendingAdd;
    return pending?.scryfallId === this.modalViewScryfallId &&
      pending.language === (this.modalLanguage ?? card.language ?? 'en')
      ? pending
      : null;
  }

  /**
   * One press of the finish counter. A row the collection holds changes in place (the store
   * shows it at once and puts it back if the server refuses); a first copy adds a row.
   */
  changeFinish(col: CollectionDetailDto, card: CollectionCardDto, change: FinishChange): void {
    const entry = this.viewedEntry(col, card);
    if (entry) {
      if (change.delta < 0 && finishTotal(entry) + change.delta <= 0)
        this.removedIds = new Set([...this.removedIds, entry.id]);
      const finish = change.finish === 'nonfoil' ? 'normal' : change.finish;
      this.copies.adjustCopies(col.id, entry, finish, change.delta);
      return;
    }
    const scryfallId = this.modalViewScryfallId;
    if (change.delta <= 0 || !scryfallId) return;
    const language = this.modalLanguage ?? card.language ?? 'en';
    const row = withFinishQuantity(NO_COPIES, change.finish, 1);
    this.pendingAdd = { scryfallId, language, row, busy: [change.finish] };
    this.store.dispatch(
      CollectionActions.addCard({
        collectionId: col.id,
        request: { oracleId: card.oracleId, scryfallId, language, ...row },
      }),
    );
  }

  getAlsoOwnedIds(col: CollectionDetailDto): string[] {
    if (!this.selectedCard) return [];
    return (col.pageData ? this.modalRows : col.cards)
      .filter(
        (c) =>
          c.oracleId === this.selectedCard!.oracleId &&
          c.scryfallId &&
          c.scryfallId !== this.selectedCard!.scryfallId,
      )
      .map((c) => c.scryfallId!);
  }

  /**
   * The open card's rows. On a paged collection they are the server's answer to the lookup,
   * except a row with a change in flight, which shows the store's copy: the store applies a
   * change at once, and a lookup can be read before the change lands. A row the counter just
   * took the last copy of is left out the same way.
   */
  private cardRows(col: CollectionDetailDto): CollectionCardDto[] {
    if (!col.pageData) return col.cards;
    const memo = this.rowsMemo;
    if (
      memo.rows === this.modalRows &&
      memo.cards === col.cards &&
      memo.gone === this.removedIds &&
      memo.inFlight === this.inFlight
    )
      return memo.result;
    const stored = new Map(col.cards.map((c) => [c.id, c]));
    const result = this.modalRows
      .filter((r) => !this.removedIds.has(r.id))
      .map((r) => ((this.inFlight[r.id] ?? 0) > 0 && stored.get(r.id)) || r);
    this.rowsMemo = {
      rows: this.modalRows,
      cards: col.cards,
      gone: this.removedIds,
      inFlight: this.inFlight,
      result,
    };
    return result;
  }

  viewedEntry(col: CollectionDetailDto, card: CollectionCardDto): CollectionCardDto | null {
    return this.filterRules.ownedEntry(
      this.cardRows(col),
      card.oracleId,
      this.modalViewScryfallId,
      this.modalLanguage ?? card.language ?? 'en',
      card.id,
    );
  }

  // ---- Modal notes -----------------------------------------------

  noteDraftValue(entry: CollectionCardDto): string {
    return this.noteDraft.get(entry.id) ?? entry.notes ?? '';
  }

  /** A draft the store now holds as the saved note is done: the saved note shows again. */
  private dropSavedNoteDrafts(rows: CollectionCardDto[]): void {
    for (const [id, draft] of this.noteDraft) {
      const row = rows.find((c) => c.id === id);
      if (row && draft === (row.notes ?? '')) this.noteDraft.delete(id);
    }
  }

  setNoteDraft(entryId: string, value: string): void {
    this.noteDraft.set(entryId, value);
  }

  saveNotes(col: CollectionDetailDto, entry: CollectionCardDto): void {
    const draft = this.noteDraft.has(entry.id)
      ? this.noteDraft.get(entry.id)!
      : (entry.notes ?? '');
    const stored = entry.notes ?? '';
    if (draft === stored) {
      this.noteDraft.delete(entry.id);
      return;
    }
    this.store.dispatch(
      CollectionActions.updateCard({
        row: entry,
        collectionId: col.id,
        cardId: entry.id,
        request: {
          quantity: entry.quantity,
          quantityFoil: entry.quantityFoil,
          notes: draft || null,
          updateNotes: true,
        },
      }),
    );
  }
}
