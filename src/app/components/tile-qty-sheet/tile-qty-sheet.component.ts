import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { DialogFocusDirective } from '../../shared/dialog-focus.directive';
import { ToBodyDirective } from '../../shared/to-body.directive';

let nextId = 0;

/**
 * How long the backdrop ignores taps after the sheet opens. The tap that raised the sheet is
 * often followed by a second one (the old double-tap-for-details habit, or a finger bounce),
 * and that second tap lands on the scrim the first one just put there (MtgEngine#248).
 */
export const SCRIM_GUARD_MS = 300;

/**
 * A tile's quantity controls, raised as a bottom sheet for a touch tap.
 *
 * On a mouse the tile's strip slides up on hover. A phone has no hover, and a tile can be
 * narrower than two 44 px buttons at the smaller zoom and density steps, so the strip cannot
 * simply be made bigger in place. The sheet holds the same controls (the host projects the
 * strip's own template) at a size a thumb can hit, in the bottom of the screen where the
 * thumb already is. The collection grid, the deck's visual and free tiles and the search
 * panel's result tiles all raise this one sheet.
 */
@Component({
  selector: 'app-tile-qty-sheet',
  standalone: true,
  imports: [DialogFocusDirective, ToBodyDirective],
  templateUrl: './tile-qty-sheet.component.html',
  styleUrls: ['./tile-qty-sheet.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TileQtySheetComponent {
  /** The card's name: the sheet is about one card, and says which. */
  @Input({ required: true }) heading!: string;
  /**
   * The tapped tile's `data-tile-key`. Closing hands focus to that tile's open button
   * (`CardOpenDirective`), looked up at close: a tap focuses nothing, and a − or + made in
   * the sheet can re-render the tile, so nothing held from the tap is reliable by then.
   */
  @Input() set tileKey(key: string | null) {
    this.returnTo = key === null ? null : `[data-tile-key="${CSS.escape(key)}"] .card-open`;
  }
  /** What `appDialogFocus` hands focus back to. */
  returnTo: string | null = null;
  @Output() closed = new EventEmitter<void>();
  /** "Card details": the host closes the sheet and opens the card's modal. */
  @Output() details = new EventEmitter<void>();

  readonly titleId = `tile-qty-sheet-title-${nextId++}`;
  private readonly openedAt = Date.now();

  onScrimClick(): void {
    if (Date.now() - this.openedAt < SCRIM_GUARD_MS) return;
    this.closed.emit();
  }
}
