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
import { CollectionCopiesService } from './collection-copies.service';
import { FinishPipe } from '../../pipes/finish.pipe';

/** Combined copies behind a grouped tile, or null when the card isn't grouped. */
export type GroupedTotals = (oracleId: string) => { quantity: number; quantityFoil: number } | null;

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
    CopyLanguagePickerComponent,
    CollectionMetadataComponent,
    FinishPipe,
  ],
  templateUrl: './collection-card-modal.component.html',
  styleUrls: ['./collection-card-modal.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CollectionCardModalComponent {
  /** The page's group totals: the modal's count badges show them for a grouped card. */
  @Input({ required: true }) groupedTotals!: GroupedTotals;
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
  modalViewScryfallId: string | null = null;
  modalFlipped = false;
  private noteDraft = new Map<string, string>();

  constructor() {
    this.collection$.pipe(takeUntilDestroyed()).subscribe((col) => {
      // mutation-gate equivalent `["Stryker was here"]`: a string has no id, so it matches no draft
      this.dropSavedNoteDrafts(col?.cards ?? []);
      if (col?.pageData && this.selectedCard) this.loadModalRows(col.id, this.selectedCard);
    });
  }

  get modalPrintings(): PrintingDto[] {
    return this.selectedCard ? (this.printings.cached(this.selectedCard.oracleId) ?? []) : [];
  }

  open(card: CollectionCardDto): void {
    this.selectedCard = card;
    this.modalRows = [card];
    this.collection$.pipe(take(1)).subscribe((col) => {
      if (col?.pageData) this.loadModalRows(col.id, card);
    });
    this.modalLanguage = card.language ?? 'en';
    this.modalFlipped = false;
    const cached = this.printings.cached(card.oracleId);
    this.modalViewScryfallId = card.scryfallId ?? cached?.[0]?.scryfallId ?? null;
    if (!cached) this.loadPrintings(card.oracleId);
    this.cdr.markForCheck();
  }

  close(): void {
    this.selectedCard = null;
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

  /** A card opened without a printing shows the newest once the printings land. */
  private loadPrintings(oracleId: string): void {
    this.printings
      .get(oracleId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((printings) => {
        if (
          this.selectedCard?.oracleId === oracleId &&
          !this.modalViewScryfallId &&
          printings.length
        )
          this.modalViewScryfallId = printings[0].scryfallId;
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
  modalCount(col: CollectionDetailDto, card: CollectionCardDto): number | null {
    return (
      this.groupedTotals(card.oracleId)?.quantity ?? this.viewedEntry(col, card)?.quantity ?? null
    );
  }

  modalFoilCount(col: CollectionDetailDto, card: CollectionCardDto): number | null {
    return (
      this.groupedTotals(card.oracleId)?.quantityFoil ??
      this.viewedEntry(col, card)?.quantityFoil ??
      null
    );
  }

  // ---- Modal quantity controls ----------------------------------

  modalChangeEtched(col: CollectionDetailDto, card: CollectionCardDto, delta: number): void {
    const entry = this.viewedEntry(col, card);
    if (entry?.id) {
      this.copies.adjustCopies(col.id, entry, 'etched', delta);
    } else if (delta > 0 && this.modalViewScryfallId) {
      this.store.dispatch(
        CollectionActions.addCard({
          collectionId: col.id,
          request: {
            oracleId: card.oracleId,
            scryfallId: this.modalViewScryfallId,
            language: this.modalLanguage ?? 'en',
            quantity: 0,
            quantityFoil: 0,
            quantityEtched: 1,
          },
        }),
      );
    }
  }

  modalIncrementNormal(col: CollectionDetailDto, card: CollectionCardDto): void {
    const entry = this.viewedEntry(col, card);
    if (entry?.id) {
      this.copies.adjustCopies(col.id, entry, 'normal', 1);
    } else if (this.modalViewScryfallId) {
      this.store.dispatch(
        CollectionActions.addCard({
          collectionId: col.id,
          request: {
            oracleId: card.oracleId,
            scryfallId: this.modalViewScryfallId,
            quantity: 1,
            ...(this.modalLanguage && this.modalLanguage !== 'en'
              ? { language: this.modalLanguage }
              : {}),
          },
        }),
      );
    }
  }

  modalDecrementNormal(col: CollectionDetailDto, card: CollectionCardDto): void {
    const entry = this.viewedEntry(col, card);
    if (entry?.id) this.copies.adjustCopies(col.id, entry, 'normal', -1);
  }

  modalIncrementFoil(col: CollectionDetailDto, card: CollectionCardDto): void {
    const entry = this.viewedEntry(col, card);
    if (entry?.id) {
      this.copies.adjustCopies(col.id, entry, 'foil', 1);
    } else if (this.modalViewScryfallId) {
      this.store.dispatch(
        CollectionActions.addCard({
          collectionId: col.id,
          request: {
            oracleId: card.oracleId,
            scryfallId: this.modalViewScryfallId,
            quantity: 0,
            quantityFoil: 1,
            ...(this.modalLanguage && this.modalLanguage !== 'en'
              ? { language: this.modalLanguage }
              : {}),
          },
        }),
      );
    }
  }

  modalDecrementFoil(col: CollectionDetailDto, card: CollectionCardDto): void {
    const entry = this.viewedEntry(col, card);
    if (entry?.id) this.copies.adjustCopies(col.id, entry, 'foil', -1);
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

  viewedEntry(col: CollectionDetailDto, card: CollectionCardDto): CollectionCardDto | null {
    return this.filterRules.ownedEntry(
      col.pageData ? this.modalRows : col.cards,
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
