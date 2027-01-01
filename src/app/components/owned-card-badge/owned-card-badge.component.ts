import { formatCount } from '../../utils/format-count';
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, Input, OnChanges, inject } from '@angular/core';
import { CollectionOwnershipService } from '../../services/collection-ownership.service';
import { CARD_FINISHES } from '../../models/card-finishes';
@Component({
  selector: 'app-owned-card-badge',
  standalone: true,
  imports: [CommonModule],
  template: ` @if (ownership.count(oracleId, printing); as count) {
    @if (compact) {
      @if (count.normal + count.foil + count.etched; as total) {
        Owned {{ total | number }}
      }
    } @else {
      @if (count.normal + count.foil + count.etched; as total) {
        <span
          >Owned across collections: {{ total | number }}
          <small>({{ split(count.normal, count.foil, count.etched) }})</small></span
        >
      } @else {
        <span>Not in your collections</span>
      }
    }
  }`,
  styles: [
    ':host{display:block;color:var(--text-secondary);font-size:calc(var(--type-min) * var(--text-scale,1));overflow-wrap:anywhere;}small{font:inherit;}',
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OwnedCardBadgeComponent implements OnChanges {
  @Input({ required: true }) oracleId = '';
  @Input() compact = false;
  @Input() printing?: string | null;
  readonly ownership = inject(CollectionOwnershipService);
  ngOnChanges(): void {
    this.ownership.ensure();
  }

  /** The held finishes only, such as "6 regular, 1 foil". */
  split(...counts: number[]): string {
    return CARD_FINISHES.map((finish, i) =>
      counts[i] ? `${formatCount(counts[i])} ${finish.short}` : '',
    )
      .filter(Boolean)
      .join(', ');
  }
}
