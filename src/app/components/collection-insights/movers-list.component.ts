import { ChartMarkDirective } from '../collection-insights/chart-actions';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { InsightChart } from '../../services/collection-insights.service';
import { openMark } from '../stats-chart/chart-mark';

@Component({
  selector: 'app-movers-list',
  standalone: true,
  imports: [ChartMarkDirective],
  templateUrl: './movers-list.component.html',
  styleUrls: ['./movers-list.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MoversListComponent {
  readonly section = input.required<InsightChart>();
  readonly current = openMark<InsightChart['points'][number]>();
  readonly mixed = computed(() => {
    const rows = this.section().points;
    return rows.some((p) => p.value > 0) && rows.some((p) => p.value < 0);
  });
}
