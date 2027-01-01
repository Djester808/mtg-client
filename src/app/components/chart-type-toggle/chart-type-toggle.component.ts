import { NgClass, NgFor } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
} from '@angular/core';
import { TabKeysDirective } from '../../shared/tab-keys.directive';

interface ChartTypeOption<T extends string> {
  readonly type: T;
  readonly name: string;
  readonly icon: string;
}

/**
 * The chart-type switch on each commander chart (MtgEngine#494); each chart supplies its own
 * options. It is the app's segmented control (`ctl-segmented`, the same one the collection View
 * panel's Layout uses), so each option is a `--ctl-h` square (36 px with a mouse, 44 px on touch
 * or a phone), wears the shared focus ring, and says which chart it draws by name. It is a radio
 * group (MtgEngine#588): the chart on now is the checked radio and the group's one Tab stop, and
 * the arrows choose. The host page owns the choice and hears a change through `chartChange`.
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
      [style.--seg-index]="segIndex"
      [style.--seg-count]="options.length"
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
export class ChartTypeToggleComponent<T extends string> implements OnChanges {
  /** The section the switch belongs to, e.g. "Card Types"; names the group. */
  @Input({ required: true }) label!: string;
  /** The chart drawn now. */
  @Input({ required: true }) chart!: T;
  /** The chart the user picked. */
  @Output() chartChange = new EventEmitter<T>();

  @Input({ required: true }) options!: readonly ChartTypeOption<T>[];

  /** Where the segmented control's thumb sits for each chart: its option's place. */
  protected segIndex = 0;
  ngOnChanges(): void {
    this.segIndex = this.options.findIndex((option) => option.type === this.chart);
  }
}
