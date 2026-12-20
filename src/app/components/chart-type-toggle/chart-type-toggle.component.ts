import { NgClass, NgFor } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';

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
 * draws by name. `aria-pressed` marks the chart on now; the host page owns
 * the choice and hears a change through `chartChange`.
 */
@Component({
  selector: 'app-chart-type-toggle',
  standalone: true,
  imports: [NgClass, NgFor],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="chart-type-group"
      role="group"
      [attr.aria-label]="label + ' chart type'"
      [style.--seg-index]="segIndex[chart]"
    >
      <span class="ctl-seg-thumb" aria-hidden="true"></span>
      <button
        *ngFor="let option of options"
        type="button"
        [attr.aria-label]="option.name"
        [attr.aria-pressed]="chart === option.type"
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
    { type: 'bar', name: 'Horizontal bars', icon: 'bi-bar-chart-fill bar-sideways' },
    { type: 'vbar', name: 'Vertical bars', icon: 'bi-bar-chart-fill' },
    { type: 'pie', name: 'Pie chart', icon: 'bi-pie-chart-fill' },
  ];

  /** Where the segmented control's thumb sits for each chart: its option's place. */
  protected readonly segIndex: Readonly<Record<ChartType, number>> = { bar: 0, vbar: 1, pie: 2 };
}
