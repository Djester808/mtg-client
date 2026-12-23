import {
  afterNextRender,
  DoCheck,
  Injector,
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
} from '@angular/core';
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
    <table [class.money]="chart().money" [attr.aria-label]="chart().title">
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
  private readonly injector = inject(Injector);
  private previous?: ReturnType<InsightTableComponent['rows']>;

  ngDoCheck() {
    const rows = this.rows();
    const before = this.previous;
    if (before === rows) return;
    this.previous = rows;
    const mark = document.activeElement;
    if (!before || !(mark instanceof HTMLElement) || !this.group.host.contains(mark)) return;
    const key = before[mark.closest('tr')!.sectionRowIndex].key;
    const index = rows.findIndex((row) => row.key === key);
    if (index < 0) return;
    this.group.current.set(index);
    // Moving a keyed row can detach its focused control during reconciliation.
    afterNextRender(
      () => {
        if (mark.isConnected && document.activeElement === document.body)
          mark.focus({ preventScroll: true });
      },
      { injector: this.injector },
    );
  }

  readonly copies = input<number>();
  readonly chart = this.group.section;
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
        key: p.oracleId ?? p.setCode ?? p.label,
        slice: section.slices?.[i],
        name: p.name ?? text.name,
        count: (section.money ? p.copies : p.value)?.toLocaleString('en-US') ?? '\u2014',
        result: p.amount ?? text.shareText,
      };
    });
  });
}
