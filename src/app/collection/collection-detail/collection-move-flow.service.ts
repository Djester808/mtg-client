import { ChangeDetectorRef, DestroyRef, ElementRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Store } from '@ngrx/store';
import { Actions, ofType } from '@ngrx/effects';
import { Observable, filter, map, take } from 'rxjs';
import {
  MAX_BULK_ROWS,
  TOO_MANY_ROWS,
  seenCard,
  seenCards,
  selectionWords,
} from '../../utils/seen-cards';
import { CollectionCardDto, CollectionDto } from '../../models/card.models';
import { CollectionApiService } from '../../services/collection-api.service';
import { flyCardGhost, FlightSource, visibleRect } from '../../shared/fly-card';
import { AppState } from '../../store';
import { CollectionActions } from '../../store/collection/collection.actions';
import {
  selectActiveCollection,
  selectCollections,
} from '../../store/collection/collection.selectors';
import { finishSplit, finishTotal } from '../../models/card-finishes';

/** One instance per collection detail page, anchored to that page's tile grid. */
@Injectable()
export class CollectionMoveFlow {
  private readonly store = inject(Store<AppState>);
  private readonly actions = inject(Actions);
  private readonly collectionApi = inject(CollectionApiService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly destroyRef = inject(DestroyRef);
  private collectionId = '';
  private closeCard!: () => void;
  /** Every other collection — where a card from this one can be moved. */
  moveTargets$!: Observable<CollectionDto[]>;

  /** The entry being moved, or null when the move dialog is closed. */
  moveCard: CollectionCardDto | null = null;
  moveError = '';
  moveBusy = false;
  /** The bulk move was refused because the page is out of date: the dialog offers Reload. */
  moveStale = false;
  private shownAtOpen: readonly CollectionCardDto[] = [];

  /** Multi-select: tiles become checkable and the bulk bar appears. */
  selectMode = false;
  selectedIds = new Set<string>();
  /** True while the bulk dialog is open, so it can share the picker with single moves. */
  bulkMoveOpen = false;
  bind(collectionId: string, closeCard: () => void): void {
    this.collectionId = collectionId;
    this.closeCard = closeCard;
    // The list is needed for the move dialog's destinations; it also keeps the counts
    // fresh after a move lands.
    this.store.dispatch(CollectionActions.loadCollections());
    this.moveTargets$ = this.store
      .select(selectCollections)
      .pipe(map((cols) => cols.filter((c) => c.id !== this.collectionId)));
  }

  openMove(entry: CollectionCardDto): void {
    this.moveError = '';
    this.moveCard = entry;
    this.cdr.markForCheck();
  }

  closeMove(): void {
    this.moveCard = null;
    this.moveBusy = false;
    this.cdr.markForCheck();
  }

  /** The dialog's explanatory line, naming the card and how many copies travel. */
  moveLead(entry: CollectionCardDto): string {
    const name = entry.cardDetails?.name ?? 'this card';
    const copies = finishTotal(entry) > 1 ? ` (${finishSplit(entry)})` : '';
    return `Move ${name}${copies} to another collection. It keeps when you added it and what it cost then.`;
  }

  /**
   * Moves the whole row. The copies land in a collection that isn't on screen, so the
   * ghost flies to the Collection nav link — the way back to where they went — and the
   * toast names the destination.
   */
  confirmMove(
    entry: CollectionCardDto,
    targetId: string,
    options?: {
      newName?: string;
      quantity?: number;
      quantityFoil?: number;
      quantityEtched?: number;
    },
  ): void {
    if (this.moveBusy) return;
    if (options?.newName) {
      this.moveBusy = true;
      this.cdr.markForCheck();
      this.collectionApi
        .createCollection({ name: options.newName })
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          // The list is re-read once the move lands (refreshListAfterTransfer$): reading it
          // now could race the move and list the new collection empty.
          next: (target) => this.dispatchMove(entry, target, options),
          error: () => {
            this.moveBusy = false;
            this.moveError = 'The collection could not be created. Please retry.';
            this.cdr.markForCheck();
          },
        });
      return;
    }
    this.moveTargets$.pipe(take(1)).subscribe((targets) => {
      const target = targets.find((t) => t.id === targetId);
      if (!target) return;

      this.dispatchMove(entry, target, options);
    });
  }

  private dispatchMove(
    entry: CollectionCardDto,
    target: Pick<CollectionDto, 'id' | 'name'>,
    options?: { quantity?: number; quantityFoil?: number; quantityEtched?: number },
  ): void {
    const from = this.tileArtRect(entry.id);
    this.store.dispatch(
      CollectionActions.moveCard({
        collectionId: this.collectionId,
        cardId: entry.id,
        request: {
          targetCollectionId: target.id,
          seen: seenCard(entry),
          ...(options?.quantity != null
            ? {
                quantity: options.quantity,
                quantityFoil: options.quantityFoil,
                quantityEtched: options.quantityEtched,
              }
            : {}),
        },
        targetName: target.name,
        cardName: entry.cardDetails?.name ?? 'Card',
      }),
    );
    this.closeMove();
    this.closeCard();

    const to = visibleRect(document.querySelector('.nav-link[href="/collection"], .nav-link'));
    if (!from || !to) return;
    void flyCardGhost({
      from,
      to,
      imageUrl:
        entry.cardDetails?.imageUriArtCrop ??
        entry.cardDetails?.imageUriSmall ??
        entry.cardDetails?.imageUriNormal ??
        null,
    });
  }

  // ---- Multi-select ---------------------------------------------

  toggleSelectMode(): void {
    this.selectMode = !this.selectMode;
    if (!this.selectMode) this.selectedIds.clear();
    this.cdr.markForCheck();
  }

  /** Whether a tile stands for every row of its card. The page sets this and `rowsOf`. */
  merged: () => boolean = () => false;
  /** The stored rows a tile stands for: itself, or every printing's when printings are merged. */
  rowsOf: (tile: CollectionCardDto) => readonly CollectionCardDto[] = (tile) => [tile];

  toggleSelected(card: CollectionCardDto, event: Event): void {
    event.stopPropagation();
    const on = this.isSelected(card);
    for (const row of this.rowsOf(card)) {
      if (on) this.selectedIds.delete(row.id);
      else this.selectedIds.add(row.id);
    }
    // A Set mutates in place, so OnPush needs telling explicitly.
    this.cdr.markForCheck();
  }

  isSelected(card: CollectionCardDto): boolean {
    return this.rowsOf(card).some((row) => this.selectedIds.has(row.id));
  }

  /** A selected tile takes in every row it now stands for: it must not act on only some. */
  completeTiles(tiles: readonly CollectionCardDto[], rowsOf = this.rowsOf): void {
    for (const tile of tiles) {
      const rows = rowsOf(tile);
      if (rows.some((row) => this.selectedIds.has(row.id)))
        for (const row of rows) this.selectedIds.add(row.id);
    }
  }

  /** A filtered-out or paged-away row must never be included in a bulk action. */
  retainVisible(rows: readonly CollectionCardDto[]): void {
    const visible = new Set(rows.map((row) => row.id));
    for (const id of this.selectedIds) {
      if (!visible.has(id)) this.selectedIds.delete(id);
    }
  }

  selectAll(tiles: readonly CollectionCardDto[]): void {
    // Only what is on screen — selecting cards hidden by the filter would move things
    // the user cannot see.
    for (const tile of tiles) for (const row of this.rowsOf(tile)) this.selectedIds.add(row.id);
    this.cdr.markForCheck();
  }

  clearSelection(): void {
    this.selectedIds.clear();
    this.cdr.markForCheck();
  }

  openBulkMove(): void {
    if (this.selectedIds.size === 0) return;
    this.moveError = this.tooMany ? TOO_MANY_ROWS : '';
    this.moveStale = false;
    // The counts the reader saw: a re-read behind the window does not move them (#997).
    this.store
      .select(selectActiveCollection)
      .pipe(take(1))
      .subscribe((shown) => (this.shownAtOpen = shown?.cards ?? []));
    this.bulkMoveOpen = true;
    this.cdr.markForCheck();
  }

  closeBulkMove(): void {
    if (this.moveBusy) return;
    this.bulkMoveOpen = false;
    this.cdr.markForCheck();
  }

  get bulkMoveHeading(): string {
    return `Move ${selectionWords(this.selectedIds, this.shownAtOpen, this.merged())}`;
  }

  /** More rows than one request takes. */
  get tooMany(): boolean {
    return this.selectedIds.size > MAX_BULK_ROWS;
  }

  confirmBulkMove(targetId: string): void {
    const ids = [...this.selectedIds];
    if (ids.length === 0 || this.tooMany || this.moveBusy) return;

    this.moveTargets$.pipe(take(1)).subscribe((targets) => {
      const target = targets.find((t) => t.id === targetId);
      if (!target) return;

      // Capture every rect before the rows leave the DOM.
      const flights = ids
        .map((id) => ({ from: this.tileArtRect(id), img: this.tileImageFor(id) }))
        .filter((f): f is { from: DOMRect; img: string | null } => f.from !== null);

      // The move is atomic. Keep the rows and the destination until the server accepts it.
      const collectionId = this.collectionId;
      this.moveBusy = true;
      this.moveError = '';
      this.moveStale = false;
      this.cdr.markForCheck();
      this.actions
        .pipe(
          ofType(CollectionActions.moveCardsSuccess, CollectionActions.moveCardsFailure),
          filter((action) => action.collectionId === collectionId),
          take(1),
          takeUntilDestroyed(this.destroyRef),
        )
        .subscribe((action) => {
          this.moveBusy = false;
          if (action.type === CollectionActions.moveCardsFailure.type) {
            this.moveError = action.error;
            this.moveStale = !!action.stale;
            this.cdr.markForCheck();
            return;
          }
          this.selectedIds.clear();
          this.closeBulkMove();
          this.flyBatch(flights);
        });
      this.store.dispatch(
        CollectionActions.moveCards({
          collectionId: this.collectionId,
          cardIds: ids,
          targetCollectionId: target.id,
          targetName: target.name,
          seen: seenCards(ids, this.shownAtOpen),
          what: selectionWords(new Set(ids), this.shownAtOpen, this.merged()),
        }),
      );
    });
  }

  private flyBatch(flights: { from: DOMRect; img: string | null }[]): void {
    const to = visibleRect(document.querySelector('.nav-link[href="/collection"], .nav-link'));
    if (!to) return;
    // Stagger so the batch reads as several cards travelling, not one blur.
    flights.slice(0, 12).forEach((f, i) => {
      setTimeout(() => void flyCardGhost({ from: f.from, to, imageUrl: f.img }), i * 70);
    });
  }

  private tileImageFor(cardId: string): string | null {
    const el = this.host.nativeElement.querySelector<HTMLElement>(
      `.card-wrap[data-card-id="${cardId}"] .ct-art`,
    );
    const bg = el?.style.backgroundImage ?? '';
    const match = /url\(["']?(.*?)["']?\)/.exec(bg);
    return match ? match[1] : null;
  }

  /** The art rect of a card's tile in the grid, for the flight's starting point. */
  private tileArtRect(cardId: string): DOMRect | null {
    return visibleRect(
      this.host.nativeElement.querySelector(`.card-wrap[data-card-id="${cardId}"] .ct-art`),
    );
  }

  /**
   * Swap-mode add acknowledgment: the card's ghost flies onto its own side-list row
   * (pulsing it as it lands), or onto the list header while the row does not exist yet.
   */
  flyIntoSideList(flight: FlightSource | undefined, oracleId: string, pulse: () => void): void {
    const row = visibleRect(
      this.host.nativeElement.querySelector(`.side-list-row[data-oracle-id="${oracleId}"]`),
    );
    const to = row ?? visibleRect(this.host.nativeElement.querySelector('.side-list-header'));
    if (!to) return;
    const land = () => {
      if (row) pulse();
    };
    if (!flight) {
      land();
      return;
    }
    flyCardGhost({ from: flight.from, to, imageUrl: flight.imageUrl }).then(land);
  }
}
