import { NgFor } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  HostBinding,
  Input,
  Output,
} from '@angular/core';
import { TabKeysDirective } from '../../shared/tab-keys.directive';
import { PanelWidthButtonComponent } from './panel-width-button.component';

export type InsightsTab = 'stats' | 'mana';

/**
 * The two views share one Insights drawer and keep the switch mounted.
 */
@Component({
  selector: 'app-deck-insights-tabs',
  standalone: true,
  imports: [NgFor, TabKeysDirective, PanelWidthButtonComponent],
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
    <!-- Mana has no summary row, so Wide stands beside the switch (MtgEngine#1159). -->
    @if (widthButton !== null) {
      <app-panel-width-button [wide]="widthButton" (toggle)="widen.emit()" />
    }
  `,
  styleUrls: ['./deck-insights-tabs.component.scss'],
})
export class DeckInsightsTabsComponent {
  @HostBinding('class.with-width') get withWidth() {
    return this.widthButton !== null;
  }
  @Input({ required: true }) active!: InsightsTab;
  /** The drawer is drawn wide. */
  @Input() @HostBinding('class.wide') wide = false;
  /** What the Wide button says, or null where the head has none. */
  @Input() widthButton: boolean | null = null;
  @Output() readonly pick = new EventEmitter<InsightsTab>();
  @Output() readonly widen = new EventEmitter<void>();

  readonly tabs: { id: InsightsTab; label: string }[] = [
    { id: 'stats', label: 'Stats' },
    { id: 'mana', label: 'Mana' },
  ];
}
