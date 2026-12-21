import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, Input, OnChanges, inject } from '@angular/core';
import { CollectionOwnershipService } from '../../services/collection-ownership.service';
import { FinishPipe } from '../../pipes/finish.pipe';
@Component({
  selector: 'app-owned-card-badge',
  standalone: true,
  imports: [CommonModule, FinishPipe],
  template:
    "<span *ngIf=\"ownership.count(oracleId,printing) as count\">Owned across collections: {{count.normal+count.foil+count.etched}} <small>({{count.normal}} {{ ('nonfoil' | finish).short }}, {{count.foil}} {{ ('foil' | finish).short }}, {{count.etched}} {{ ('etched' | finish).short }})</small></span>",
  styles: [
    ':host{display:block;color:var(--text-secondary);font-size:calc(var(--type-min) * var(--text-scale,1));overflow-wrap:anywhere;}small{font:inherit;}',
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OwnedCardBadgeComponent implements OnChanges {
  @Input({ required: true }) oracleId = '';
  @Input() printing?: string | null;
  readonly ownership = inject(CollectionOwnershipService);
  ngOnChanges(): void {
    this.ownership.ensure();
  }
}
