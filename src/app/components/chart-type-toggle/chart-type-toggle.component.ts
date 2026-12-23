import { views } from '../../services/chart-views';
import { NgClass, NgFor } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { TabKeysDirective } from '../../shared/tab-keys.directive';

/** How a deck stats section draws its numbers. */
export type ChartType = 'bar' | 'vbar' | 'pie';

interface ChartTypeOption {
  readonly type: ChartType;
  readonly name: string;
  readonly icon: string;
}

/**
 * The chart-type switch on each Deck Stats section (MtgEngine#494): horizontal bars, vertical
 * bars or a pie. It is the app's segmented control (`ctl-segmented`, the same one the
 * collection View panel's Layout uses), so each option is a `--ctl-h` square (36 px with a
 * mouse, 44 px on touch or a phone), wears the shared focus ring, and says which chart it
 * draws by name. It is a radio group (MtgEngine#588): the chart on now is the checked radio and
 * the group's one Tab stop, and the arrows choose. The host page owns the choice and hears a
 * change through `chartChange`.
 */
@Component({
  selector: 'app-chart-type-toggle',
  standalone: true,
  imports: [NgClass, NgFor, TabKeysDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="chart-type-group"
      role="radiogroup"
      [attr.aria-label]="label + ' chart type'"
      appTabKeys
      [style.--seg-index]="segIndex[chart]"
    >
      <span class="ctl-seg-thumb" aria-hidden="true"></span>
      <button
        *ngFor="let option of options"
        type="button"
        role="radio"
        [attr.aria-label]="option.name"
        [attr.aria-checked]="chart === option.type"
        [attr.tabindex]="chart === option.type ? 0 : -1"
        [title]="option.name"
        (click)="chartChange.emit(option.type)"
      >
        <i class="bi" [ngClass]="option.icon" aria-hidden="true"></i>
      </button>
    </div>
  `,
  styleUrls: ['./chart-type-toggle.component.scss'],
})
export class ChartTypeToggleComponent {
  /** The section the switch belongs to, e.g. "Card Types"; names the group. */
  @Input({ required: true }) label!: string;
  /** The chart drawn now. */
  @Input() chart: ChartType = 'bar';
  /** The chart the user picked. */
  @Output() chartChange = new EventEmitter<ChartType>();

  readonly options: readonly ChartTypeOption[] = [
    { type: 'bar', name: views.bars.deck, icon: views.bars.icon },
    { type: 'vbar', name: views.columns.deck, icon: views.columns.icon },
    { type: 'pie', name: views.donut.deck, icon: views.donut.icon },
  ];

  /** Where the segmented control's thumb sits for each chart: its option's place. */
  protected readonly segIndex: Readonly<Record<ChartType, number>> = { bar: 0, vbar: 1, pie: 2 };
}
