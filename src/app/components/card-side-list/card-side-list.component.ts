import { TileArtComponent } from '../tile-art/tile-art.component';
import { CountTabComponent } from '../count-tab/count-tab.component';
import {
  Component,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Input,
  Output,
  EventEmitter,
  OnDestroy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { CollectionCardDto } from '../../models/card.models';
import { ManaCostComponent } from '../mana-cost/mana-cost.component';
import { FinishPipe } from '../../pipes/finish.pipe';
import { finishTotal } from '../../models/card-finishes';
import { NeedsConnectionDirective } from '../../shared/needs-connection.directive';
import { BreakpointsService } from '../../shared/breakpoints.service';
import { isTouchTap } from '../../shared/touch-tap';

/**
 * Compact Arena-style list of the cards a deck or collection holds, used as the
 * right-hand sidebar while the search browser occupies the board area (swap mode).
 * Rows are one entry each: count, name over an art-crop strip, mana cost; the
 * quantity controls show on hover or focus. A touch row is the deck Build list's
 * phone row with one pair, regular copies; the rest of it opens the host's quantity
 * sheet (only the sheet where the pair does not fit). With a mouse a single click expands the row into a full
 * card preview; a quick second click emits `rowOpen` for the host's card modal —
 * the same click language as the grid tiles. The host projects its own header
 * (title, board tabs, exit button) through the `side-list-header` slot.
 */
@Component({
  selector: 'app-card-side-list',
  standalone: true,
  imports: [
    TileArtComponent,
    CountTabComponent,
    CommonModule,
    ManaCostComponent,
    FinishPipe,
    NeedsConnectionDirective,
  ],
  templateUrl: './card-side-list.component.html',
  styleUrls: ['./card-side-list.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CardSideListComponent implements OnDestroy {
  @Input() cards: CollectionCardDto[] = [];
  /** Collection context: separate normal/foil counts and control pairs. */
  @Input() foilMode = false;
  @Input() emptyText = 'No cards yet';

  /** Emitted on a quick double click — the host opens its card modal. */
  @Output() rowOpen = new EventEmitter<CollectionCardDto>();
  @Output() rowCounts = new EventEmitter<CollectionCardDto>();
  @Output() rowInc = new EventEmitter<CollectionCardDto>();
  @Output() rowDec = new EventEmitter<CollectionCardDto>();
  @Output() rowIncFoil = new EventEmitter<CollectionCardDto>();
  @Output() rowDecFoil = new EventEmitter<CollectionCardDto>();

  /** Row currently playing its landed-card pulse. */
  pulsedOracleId: string | null = null;
  private pulseTimer: ReturnType<typeof setTimeout> | null = null;

  /** Entry whose full-card preview is expanded below its row. */
  expandedId: string | null = null;
  /** Entry whose preview is playing its exit animation before removal. */
  closingId: string | null = null;
  private closeTimer: ReturnType<typeof setTimeout> | null = null;
  private lastRowClick: { id: string; time: number } | null = null;

  constructor(
    private cdr: ChangeDetectorRef,
    private breakpoints: BreakpointsService,
  ) {}

  /** Plays the preview's exit animation, then removes it — the mirror of the entrance. */
  private beginCollapse(id: string): void {
    this.closingId = id;
    if (this.closeTimer) clearTimeout(this.closeTimer);
    // Must outlast row-preview-out so the element is not yanked mid-animation.
    this.closeTimer = setTimeout(() => {
      this.closingId = null;
      this.closeTimer = null;
      this.cdr.markForCheck();
    }, 240);
  }

  /**
   * Single click toggles the row's card preview; a second click within the window
   * opens the modal instead (same click-stream detection the grid tiles use).
   */
  onRowClick(card: CollectionCardDto, event?: MouseEvent): void {
    if (event && this.fingerOnMouseRow(event)) {
      this.rowCounts.emit(card);
      return;
    }
    const now = performance.now();
    if (this.lastRowClick?.id === card.id && now - this.lastRowClick.time < 350) {
      this.lastRowClick = null;
      if (this.expandedId) this.beginCollapse(this.expandedId);
      this.expandedId = null;
      this.rowOpen.emit(card);
      return;
    }
    this.lastRowClick = { id: card.id, time: now };
    if (this.expandedId === card.id) {
      this.expandedId = null;
      this.beginCollapse(card.id);
    } else {
      if (this.expandedId) this.beginCollapse(this.expandedId);
      this.expandedId = card.id;
      // Reopening a still-closing preview: cancel the exit so it does not vanish.
      if (this.closingId === card.id) {
        this.closingId = null;
        if (this.closeTimer) {
          clearTimeout(this.closeTimer);
          this.closeTimer = null;
        }
      }
    }
    this.cdr.markForCheck();
  }

  /** A press of a row's count button. */
  press(event: MouseEvent, card: CollectionCardDto, step: EventEmitter<CollectionCardDto>): void {
    (this.fingerOnMouseRow(event) ? this.rowCounts : step).emit(card);
  }

  /**
   * A finger on a device that hovers (a laptop with a touchscreen) meets the mouse row, whose
   * buttons are not drawn until the pointer is over it: it gets the quantity sheet instead.
   */
  private fingerOnMouseRow(event: MouseEvent): boolean {
    return !this.breakpoints.isTouch() && isTouchTap(event, this.breakpoints.isTouch);
  }

  /**
   * Mobile Chrome can aim a tap in the gap at a nearby button. The synthesized
   * click already has adjusted coordinates. Check the actual lift point first,
   * leaving scrolling, mouse clicks and keyboard activation alone.
   */
  checkTap(event: TouchEvent): void {
    const { clientX, clientY } = event.changedTouches[0];
    const button = document.elementFromPoint(clientX, clientY)?.closest('.row-btn');
    if (!button?.contains(event.target as Node)) event.preventDefault();
  }

  fullImage(card: CollectionCardDto): string | null {
    return card.cardDetails?.imageUriNormal ?? card.cardDetails?.imageUriSmall ?? null;
  }

  /** Pulses the row for an oracle id — the landing acknowledgment for a fly ghost. */
  pulse(oracleId: string): void {
    // Retrigger cleanly if the same row is hit twice in quick succession.
    this.pulsedOracleId = null;
    this.cdr.markForCheck();
    if (this.pulseTimer) clearTimeout(this.pulseTimer);
    setTimeout(() => {
      this.pulsedOracleId = oracleId;
      this.cdr.markForCheck();
      this.pulseTimer = setTimeout(() => {
        this.pulsedOracleId = null;
        this.pulseTimer = null;
        this.cdr.markForCheck();
      }, 700);
    });
  }

  ngOnDestroy(): void {
    if (this.pulseTimer) clearTimeout(this.pulseTimer);
    if (this.closeTimer) clearTimeout(this.closeTimer);
  }

  trackById(_i: number, card: CollectionCardDto): string {
    return card.id;
  }

  name(card: CollectionCardDto): string {
    return card.cardDetails?.name ?? card.oracleId;
  }

  qty(card: CollectionCardDto): number {
    return finishTotal(card);
  }

  art(card: CollectionCardDto): string | null {
    return card.cardDetails?.imageUriArtCrop ?? card.cardDetails?.imageUriNormal ?? null;
  }
}
