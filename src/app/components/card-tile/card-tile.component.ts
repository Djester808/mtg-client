import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  HostBinding,
  Input,
  Output,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { CollectionCardDto } from '../../models/card.models';
import { buildTypeLine } from '../../utils/card.utils';
import { ManaCostComponent } from '../mana-cost/mana-cost.component';
import { OracleSymbolsPipe } from '../../pipes/oracle-symbols.pipe';
import { CardOpenDirective } from '../../shared/card-open.directive';
import { TileArtComponent } from '../tile-art/tile-art.component';

/**
 * One card's art surface: the image, its flip button, and the click-toggled description
 * overlay — with slots for the chrome each grid puts on top of it.
 *
 * The collection grid, the deck's visual stacks and the deck's free columns each had
 * their own copy of this, including three identical copies of the ~40-line overlay and
 * two flip buttons under different class names (`.flip-btn` and `.thumb-flip`) that had
 * to be styled twice. What differs between the grids is chrome, and chrome is projected:
 *
 *   [tileBadges] — over the art: count pills, ownership marks
 *   [tileBottom] — under it: the hover strip, whose controls differ per grid
 *
 * The tile *frame* stays with the caller: it is the caller's element that carries the
 * drag handlers, the violation classes and the density modifiers, and the deck's
 * reorder code finds its rows by those classes.
 */
@Component({
  selector: 'app-card-tile',
  standalone: true,
  imports: [
    CommonModule,
    ManaCostComponent,
    OracleSymbolsPipe,
    CardOpenDirective,
    TileArtComponent,
  ],
  templateUrl: './card-tile.component.html',
  styleUrls: ['./card-tile.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CardTileComponent {
  @Input({ required: true }) card!: CollectionCardDto;

  /** Front or back art, already resolved by the caller — it owns the flip state. */
  @Input() image: string | null = null;
  // Grids style a two-faced tile by this class, never by `:has(.ct-flip)`: a :has() in that
  // position made Chromium restyle every drawn tile on each tile inserted (MtgEngine#552).
  @Input() @HostBinding('class.has-back') hasBack = false;
  @Input() flipped = false;

  /** The description overlay, toggled by the grid that owns the selection. */
  @Input() showInfo = false;

  @Output() flip = new EventEmitter<MouseEvent>();
  /** A click on the art itself, which the collection grid opens the modal from. */
  @Output() artClick = new EventEmitter<MouseEvent>();
  /** Enter or Space on the tile: the page opens the card's details. */
  @Output() details = new EventEmitter<void>();

  private typeLineMemo: { card: CollectionCardDto; value: string } | null = null;

  /** Memoized: the overlay binds it, so it runs on every change-detection pass. */
  get typeLine(): string {
    const m = this.typeLineMemo;
    if (m && m.card === this.card) return m.value;
    const value = this.card.cardDetails ? buildTypeLine(this.card.cardDetails) : '';
    this.typeLineMemo = { card: this.card, value };
    return value;
  }

  onFlip(e: MouseEvent): void {
    e.stopPropagation();
    this.flip.emit(e);
  }
}
