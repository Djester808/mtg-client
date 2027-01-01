import {
  DoCheck,
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
} from '@angular/core';
import { ChartMarkDirective, ChartGroupDirective, insightRowFocus } from './chart-actions';
import { insightRows } from '../../services/collection-insights.service';
import { SetIconComponent } from '../set-icon/set-icon.component';

const headings: Record<string, string> = {
  Colors: 'Color',
  'Mana curve': 'Mana value',
  Types: 'Type',
  Sets: 'Set',
  'Cards added': 'Month',
};

@Component({
  selector: 'app-insight-table',
  standalone: true,
  imports: [ChartMarkDirective, SetIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <table
      [class.money]="chart().money"
      [class.grouped]="!!chart().column"
      [attr.aria-label]="chart().title"
    >
      <thead>
        <tr>
          <th scope="col">{{ heading() }}</th>
          @if (!movers()) {
            <th scope="col">{{ chart().money ? 'Copies' : 'Count' }}</th>
          }
          <th scope="col">
            {{ chart().money ? (movers() ? 'Change' : 'Value') : 'Share' }}
          </th>
        </tr>
      </thead>
      <tbody>
        @for (row of rows(); track row.key) {
          <tr>
            <td>
              <span [appMark]="row" [index]="$index" [attr.aria-label]="row.name">
                @if (row.slice?.manaSymbol) {
                  <i
                    aria-hidden="true"
                    class="ms ms-cost ms-{{ row.slice?.manaSymbol }}"
                    [style.background-color]="row.slice?.color"
                  ></i>
                }
                @if (row.setCode) {
                  <app-set-icon [setCode]="row.setCode" [setName]="row.label" />
                }
                <span>{{ row.label }}</span></span
              >
            </td>
            @if (!movers()) {
              <td>{{ row.count }}</td>
            }
            <td>{{ row.result }}</td>
          </tr>
        }
      </tbody>
    </table>
  `,
  styleUrls: ['./insight-table.component.scss'],
})
export class InsightTableComponent implements DoCheck {
  private readonly group = inject(ChartGroupDirective);
  private readonly preserveFocus = insightRowFocus();
  ngDoCheck() {
    this.preserveFocus(this.rows());
  }
  readonly rows = input.required<ReturnType<typeof insightRows>>();
  readonly chart = this.group.section;
  readonly movers = computed(() => this.chart().title === 'Movers since added');
  readonly heading = computed(
    () =>
      this.chart().column ??
      (this.chart().money ? 'Card' : (headings[this.chart().title] ?? this.chart().title)),
  );
}
