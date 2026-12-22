import { openMark } from '../stats-chart/chart-mark';
import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  Input,
  OnChanges,
  computed,
  inject,
  signal,
} from '@angular/core';
import {
  CollectionInsight,
  presentInsights,
  InsightChart,
} from '../../services/collection-insights.service';
import { UiPreferencesService } from '../../services/ui-preferences.service';
import { BreakpointsService } from '../../shared/breakpoints.service';
import { CollectionValueChartComponent } from '../collection-value-chart/collection-value-chart.component';
import { StatsChartComponent } from '../stats-chart/stats-chart.component';
import { PieChartComponent } from '../stats-chart/pie-chart.component';
import { SetTilesComponent } from './set-tiles.component';
import { SplitBarComponent } from './split-bar.component';

const showAllKey = 'collection.insights.showAll';
const primary = new Set(['Colors', 'Mana curve', 'Most valuable']);

function remembered() {
  try {
    return localStorage.getItem(showAllKey) === 'true';
  } catch {
    return false;
  }
}

function tiles(charts: InsightChart[]) {
  const finish = charts.find((c) => c.title === 'Finish');
  const combine = finish && charts.some((c) => c.title === 'Rarity');
  return charts
    .filter((c) => !combine || c !== finish)
    .map((c) => {
      const pair = combine && c.title === 'Rarity';
      const heading =
        c.title === 'Movers since added'
          ? ''
          : ['Most valuable', 'Cards added'].includes(c.title)
            ? 'Highlights'
            : 'Breakdown';
      return {
        heading,
        title: pair ? 'Rarity and finish' : c.title,
        sections: pair ? [c, finish] : [c],
      };
    });
}

@Component({
  selector: 'app-collection-insights',
  standalone: true,
  imports: [
    CommonModule,
    CollectionValueChartComponent,
    StatsChartComponent,
    PieChartComponent,
    SetTilesComponent,
    SplitBarComponent,
  ],
  templateUrl: './collection-insights.component.html',
  styleUrls: ['./collection-insights.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CollectionInsightsComponent implements OnChanges {
  @Input() summary: CollectionInsight[] | null = null;
  @Input() copies?: number;
  @Input() collectionId: string | null = null;
  readonly current = openMark<InsightChart['points'][number]>();
  readonly preferences = inject(UiPreferencesService);
  readonly phone = inject(BreakpointsService).isPhone;
  readonly expanded = signal(remembered());
  private readonly all = signal<ReturnType<typeof tiles>>([]);
  readonly more = computed(() => this.all().filter((c) => !primary.has(c.title)).length);
  readonly visible = computed(() =>
    this.phone() && !this.expanded() ? this.all().filter((c) => primary.has(c.title)) : this.all(),
  );
  parts: ReturnType<typeof presentInsights>['parts'] = [];
  empty = true;
  compact = false;

  ngOnChanges() {
    const summary = this.summary ?? [];
    this.empty = this.copies === 0 || !summary.some((s) => s.points?.length || s.buckets?.length);
    const model = presentInsights(summary, this.copies, new Date());
    this.parts = model.parts;
    const cards = this.empty ? [] : tiles(model.charts);
    this.all.set(cards);
    this.compact = !!model.sentence && cards.length + (this.collectionId ? 1 : 0) <= 4;
  }

  toggle() {
    this.expanded.update((open) => !open);
    try {
      localStorage.setItem(showAllKey, String(this.expanded()));
    } catch {
      /* Private browsing can deny device storage. */
    }
  }
}
