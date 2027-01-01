import { formatCount } from '../../utils/format-count';
import { CurrencyPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, HostBinding, Input } from '@angular/core';

/**
 * A deck's price, on the deck list and in the deck page's header. A "+" says some cards
 * have no price; the hover text and the accessible name say how many. A deck with no price
 * at all is not drawn by its host: an unknown price is never shown as $0.
 */
@Component({
  selector: 'app-deck-price',
  standalone: true,
  imports: [CurrencyPipe],
  providers: [CurrencyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `{{ value | currency: 'USD' : 'symbol' : digits }}{{ unpriced ? '+' : '' }}`,
})
export class DeckPriceComponent {
  @HostBinding('class.deck-price') readonly hostClass = true;
  @HostBinding('attr.role') readonly role = 'group';

  @Input({ required: true }) value!: number;
  @Input() unpriced: number | null | undefined = 0;
  /** A narrow line: from $10,000 the cents go, so the count and price stand on one line. */
  @Input() narrow = false;

  get digits(): string {
    return this.narrow && this.value >= 10_000 ? '1.0-0' : '1.2-2';
  }

  constructor(private readonly currency: CurrencyPipe) {}

  private get missing(): string | null {
    const n = this.unpriced;
    return n ? `${formatCount(n)} ${n === 1 ? 'card' : 'cards'} without a price` : null;
  }

  @HostBinding('attr.title') get title(): string {
    return this.missing ?? '';
  }

  @HostBinding('attr.aria-label') get label(): string | null {
    return this.missing ? `${this.currency.transform(this.value)}, ${this.missing}` : null;
  }
}
