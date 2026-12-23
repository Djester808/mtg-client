import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { CollectionSetMenuService } from '../../collection/collection-detail/collection-set-menu.service';
import { ChartMarkDirective, ChartGroupDirective } from './chart-actions';
import {
  setBreakdown,
  splitSegments,
  InsightChart,
} from '../../services/collection-insights.service';
import { SetIconComponent } from '../set-icon/set-icon.component';
import { markText } from '../stats-chart/chart-mark';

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
    <table [attr.aria-label]="chart().title">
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
        @for (row of rows(); track $index) {
          <tr [appMark]="row" [index]="$index" [attr.aria-label]="row.name">
            <td>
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
              <span>{{ row.label }}</span>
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
export class InsightTableComponent {
  readonly copies = input<number>();
  readonly chart = inject(ChartGroupDirective).section;
  readonly movers = computed(() => this.chart().title === 'Movers since added');
  readonly heading = computed(() =>
    this.chart().money ? 'Card' : (headings[this.chart().title] ?? this.chart().title),
  );
  private readonly catalog = inject(CollectionSetMenuService, { optional: true });
  readonly rows = computed(() => {
    const section = this.chart(),
      title = section.title;
    const points: InsightChart['points'] =
      title === 'Sets'
        ? setBreakdown(section, this.copies(), (code) => this.catalog?.name(code) ?? code).points
        : title === 'Rarity' || title === 'Finish'
          ? splitSegments(section, this.copies())
          : (section.slices ?? section.points);
    const total = (!section.slices && this.copies()) || points.reduce((sum, p) => sum + p.value, 0);
    return points.map((p, i) => {
      const text = markText(p.label, p.value, total, title === 'Mana curve');
      return {
        ...p,
        slice: section.slices?.[i],
        name: p.name ?? text.name,
        count: (section.money ? p.copies : p.value)?.toLocaleString('en-US') ?? '\u2014',
        result: p.amount ?? text.shareText,
      };
    });
  });
}
