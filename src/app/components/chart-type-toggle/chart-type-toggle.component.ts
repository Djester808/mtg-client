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
 * bars or a pie. It is a group of three shared control buttons, so each one is `--ctl-h` tall
 * (36 px with a mouse, 44 px on touch or a phone), wears the shared focus ring and states, and
 * says which chart it draws by name. `aria-pressed` marks the chart on now; the host page owns
 * the choice and hears a change through `chartChange`.
 */
@Component({
  selector: 'app-chart-type-toggle',
  standalone: true,
  imports: [NgClass, NgFor],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="chart-type-group" role="group" [attr.aria-label]="label + ' chart type'">
      <button
        *ngFor="let option of options"
        type="button"
        class="chart-type-btn"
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
}
