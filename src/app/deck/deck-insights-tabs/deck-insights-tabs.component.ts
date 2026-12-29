import { NgFor } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { TabKeysDirective } from '../../shared/tab-keys.directive';

export type InsightsTab = 'stats' | 'mana';

/**
 * The two halves of Insights (MtgEngine#848): Stats and Mana each live in their own drawer,
 * and this switch at the top of both moves between them.
 */
@Component({
  selector: 'app-deck-insights-tabs',
  standalone: true,
  imports: [NgFor, TabKeysDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="insights-tabs" role="radiogroup" aria-label="Insights" appTabKeys>
      <span class="ctl-seg-thumb" aria-hidden="true"></span>
      <button
        *ngFor="let t of tabs"
        type="button"
        class="insights-tab"
        role="radio"
        [attr.data-tab]="t.id"
        [attr.aria-checked]="t.id === active"
        [attr.tabindex]="t.id === active ? 0 : -1"
        (click)="t.id === active || pick.emit(t.id)"
      >
        {{ t.label }}
      </button>
    </div>
  `,
  styleUrls: ['./deck-insights-tabs.component.scss'],
})
export class DeckInsightsTabsComponent {
  @Input({ required: true }) active!: InsightsTab;
  @Output() readonly pick = new EventEmitter<InsightsTab>();

  readonly tabs: { id: InsightsTab; label: string }[] = [
    { id: 'stats', label: 'Stats' },
    { id: 'mana', label: 'Mana' },
  ];
}
