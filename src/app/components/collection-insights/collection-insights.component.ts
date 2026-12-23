import {
  ChartGroupDirective,
  ChartActions,
  chartLabels,
  clearCharts,
  selectedColor,
} from './chart-actions';
import { afterNextRender, Injector, input, output } from '@angular/core';
import { CollectionSetMenuService } from '../../collection/collection-detail/collection-set-menu.service';
import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  Input,
  OnChanges,
  OnDestroy,
  ViewChild,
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
import { TopCardsComponent } from './top-cards.component';
import { MoversListComponent } from './movers-list.component';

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
    ChartGroupDirective,
    CommonModule,
    CollectionValueChartComponent,
    StatsChartComponent,
    PieChartComponent,
    SetTilesComponent,
    SplitBarComponent,
    TopCardsComponent,
    MoversListComponent,
  ],
  templateUrl: './collection-insights.component.html',
  styleUrls: ['./collection-insights.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CollectionInsightsComponent implements OnChanges, OnDestroy {
  readonly actions = input<ChartActions>();
  readonly count = input<number>();
  readonly rows = input<number>();
  readonly lookup = input<{ title: string; message: string; retry?: () => void }>();
  readonly failed = input(false);
  readonly retry = output<void>();
  readonly atCards = signal(false);
  private resize?: ResizeObserver;
  private intersection?: IntersectionObserver;
  @ViewChild('strip') set strip(ref: ElementRef<HTMLElement> | undefined) {
    this.disconnect();
    const shell = this.host.closest<HTMLElement>('.detail-shell');
    const body = shell?.querySelector('.detail-body');
    if (!ref || !shell || !body) return;
    const strip = ref.nativeElement;
    const fit = () => shell.style.setProperty('--strip-height', strip.offsetHeight + 'px');
    fit();
    this.resize = new ResizeObserver(fit);
    this.resize.observe(strip);
    this.intersection = new IntersectionObserver(
      ([entry]) => this.atCards.set(entry.intersectionRatio >= 0.95),
      { threshold: 0.95 },
    );
    this.intersection.observe(body);
  }
  private disconnect() {
    this.resize?.disconnect();
    this.intersection?.disconnect();
    this.host.closest<HTMLElement>('.detail-shell')?.style.removeProperty('--strip-height');
  }
  ngOnDestroy() {
    this.disconnect();
  }
  focusChart(center = true) {
    const mark =
      this.host.querySelector<HTMLElement>('.chart-selected[tabindex]:not([inert] *)') ??
      this.host.querySelector<HTMLElement>('.chart-action[tabindex]:not([inert] *)');
    mark?.focus({ preventScroll: true });
    if (center) mark?.scrollIntoView({ block: 'center' });
  }
  readonly showCards = output<void>();
  private readonly catalog = inject(CollectionSetMenuService, { optional: true });
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly color = computed(() => {
    const a = this.actions();
    return a && selectedColor(a.filters);
  });
  readonly labels = computed(() => {
    const a = this.actions();
    const code = a?.filters.set?.toUpperCase();
    return a && chartLabels(a.filters, code && (this.catalog?.name(code) ?? code));
  });
  private clearing = false;
  clear() {
    const a = this.actions()!;
    const shell = this.host.closest('.detail-shell');
    const top = shell?.scrollTop ?? 0;
    this.clearing = true;
    if (this.atCards())
      shell?.querySelector<HTMLElement>('.grid-area')?.focus({ preventScroll: true });
    else this.focusChart(false);
    clearCharts(a.filters);
    a.changed();
    // Removing the sticky strip can move the browser's scroll anchor.
    afterNextRender(
      () => {
        this.clearing = false;
        if (shell) shell.scrollTop = top;
      },
      { injector: this.injector },
    );
  }
  @Input() summary: CollectionInsight[] | null = null;
  @Input() copies?: number;
  @Input() collectionId: string | null = null;
  @ViewChild('moneyHeading') private heading?: ElementRef<HTMLElement>;
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly preferences = inject(UiPreferencesService);
  readonly hidden = computed(() => this.preferences.state().hideCollectionValue);
  readonly phone = inject(BreakpointsService).isPhone;
  readonly expanded = signal(remembered());
  private readonly cards = signal<ReturnType<typeof tiles>>([]);
  readonly hasMoney = computed(() => this.cards().some((c) => c.sections[0].money));
  private readonly all = computed(() =>
    this.hidden() ? this.cards().filter((c) => !c.sections[0].money) : this.cards(),
  );
  readonly more = computed(() => this.all().filter((c) => !primary.has(c.title)).length);
  readonly visible = computed(() =>
    this.phone() && !this.expanded() ? this.all().filter((c) => primary.has(c.title)) : this.all(),
  );
  parts: ReturnType<typeof presentInsights>['parts'] = [];
  empty = true;
  compact = false;

  ngOnChanges() {
    // The pending and final counts can wrap differently. Correct only the movement
    // left after native scroll anchoring on each render.
    const mark = this.host.querySelector('.chart-action:focus');
    if (mark && !this.clearing) {
      const top = mark.getBoundingClientRect().top;
      afterNextRender(
        () => {
          if (mark.matches(':focus'))
            this.host
              .closest('.detail-shell')
              ?.scrollBy({ top: mark.getBoundingClientRect().top - top, behavior: 'instant' });
        },
        { injector: this.injector },
      );
    }
    const summary = this.summary ?? [];
    const model = presentInsights(summary, this.copies, new Date());
    this.empty =
      this.copies === 0 ||
      !(
        model.charts.some((c) => c.money) ||
        summary.some((s) => s.points?.length || s.buckets?.length)
      );
    this.parts = model.parts;
    const cards = this.empty ? [] : tiles(model.charts);
    this.cards.set(cards);
    this.compact = !!model.sentence && cards.length + (this.collectionId ? 1 : 0) <= 4;
  }

  showValue() {
    this.preferences.update({ hideCollectionValue: false });
    // A wishlist can have only movers, which are normally folded on a phone.
    if (!this.collectionId && !this.visible().some((c) => c.sections[0].money))
      this.expanded.set(true);
    this.cdr.detectChanges();
    this.heading?.nativeElement.focus();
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
