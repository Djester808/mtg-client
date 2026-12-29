import { motionReduced } from '../../shared/reorder-motion.directive';
import { sectionKey, sections, Section, View } from '../../services/chart-views';
import { PreferencesApiService } from '../../services/preferences-api.service';
import { ViewMenuComponent } from './view-menu.component';
import { InsightTableComponent } from './insight-table.component';
import { InsightLineComponent } from './insight-line.component';
import { RetryHoldDirective } from '../load-error/retry-hold';
import {
  ChartGroupDirective,
  ChartActions,
  chartLabels,
  clearCharts,
  selectedColor,
} from './chart-actions';
import { afterNextRender, Injector, DoCheck, viewChild, input, output } from '@angular/core';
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
  insightRows,
  setBreakdown,
  splitSegments,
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

function tiles(
  charts: InsightChart[],
  copies: number | undefined,
  setName: (code: string) => string,
) {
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
        key: sectionKey(c.title),
        heading,
        title: pair ? 'Rarity and finish' : c.title,
        sections: (pair ? [c, finish] : [c]).map((section) => ({
          ...section,
          segments: computed(() => splitSegments(section, copies)),
          rows: computed(() => insightRows(section, copies, setName)),
        })),
      };
    });
}

@Component({
  selector: 'app-collection-insights',
  standalone: true,
  imports: [
    ChartGroupDirective,
    CommonModule,
    ViewMenuComponent,
    InsightTableComponent,
    InsightLineComponent,
    CollectionValueChartComponent,
    StatsChartComponent,
    PieChartComponent,
    SetTilesComponent,
    SplitBarComponent,
    TopCardsComponent,
    MoversListComponent,
    RetryHoldDirective,
  ],
  templateUrl: './collection-insights.component.html',
  styleUrls: ['./collection-insights.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CollectionInsightsComponent implements DoCheck, OnChanges, OnDestroy {
  private readonly prefs = inject(PreferencesApiService);
  readonly saved = computed(() => this.prefs.insightViews ?? {});
  view(key: Section) {
    return (this.saved()[key] as View | undefined) ?? sections[key][1];
  }
  private readonly setTiles = viewChild(SetTilesComponent);
  readonly sets = computed(() => {
    const card = this.cards().find((c) => c.key === 'sets');
    return (
      card &&
      setBreakdown(card.sections[0], this.copies, (code) => this.catalog?.name(code) ?? code)
    );
  });
  readonly tileReason = computed(() => {
    if (this.sets()?.bars) return 'Too many sets';
    const tiles = this.setTiles();
    return tiles?.layouts().length && tiles.selected() < 0 ? 'Too little room' : '';
  });
  current(key: Section) {
    const choice = this.view(key);
    return choice === 'tiles' && this.tileReason() ? 'bars' : choice;
  }
  private previous?: Record<string, string>;
  ngDoCheck() {
    const before = this.previous;
    const saved = this.saved();
    this.previous = saved;
    if (!before || before === saved) return;
    const focus = document.activeElement;
    const article = focus?.closest('article');
    if (!article || !this.host.contains(article)) return;
    const key = article.getAttribute('data-section') as Section;
    if (!key || (before[key] ?? sections[key][1]) === this.view(key)) return;
    const trigger = article.querySelector<HTMLElement>('app-view-menu button')!;
    const label = focus!.getAttribute('aria-label');
    this.holdPosition(trigger, trigger.getBoundingClientRect().top, focus!, () => {
      const marks = article.querySelectorAll<HTMLElement>('[tabindex]:not([inert] *)');
      return Array.from(marks).find((m) => label && m.ariaLabel === label) ?? trigger;
    });
  }
  changeView(key: Section, view: View, article: HTMLElement) {
    const changed = this.current(key) !== view;
    this.prefs.save({ insightViews: { [key]: view } });
    this.previous = this.saved();
    if (!changed) return;
    afterNextRender(
      () => {
        article.querySelectorAll(':scope > :not(header, .lookup)').forEach((content) => {
          for (const a of content.getAnimations()) if (a.id === 'view-fade') a.cancel();
          if (!motionReduced(document))
            content.animate([{ opacity: 0 }, { opacity: 1 }], {
              id: 'view-fade',
              duration: 150,
              easing: 'ease-out',
            });
        });
      },
      { injector: this.injector },
    );
    const button = document.activeElement;
    if (button) this.holdPosition(button, button.getBoundingClientRect().top, button);
  }
  readonly actions = input<ChartActions>();
  readonly count = input<number>();
  readonly rows = input<number>();
  readonly lookup = input<{ title: string; message: string; retry?: () => void }>();
  /** True, or the reason: a server's wait holds Try again. */
  readonly failed = input<boolean | string>(false);
  readonly failureReason = computed(() => {
    const failed = this.failed();
    return typeof failed === 'string' ? failed : '';
  });
  readonly retry = output<void>();
  /** The button leaves the strip with the failure, so focus moves before asking again. */
  retryCount(stays: HTMLElement): void {
    stays.focus();
    this.retry.emit();
  }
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
  clear() {
    const a = this.actions()!;
    if (this.atCards()) {
      const grid = this.host.closest('.detail-shell')?.querySelector<HTMLElement>('.grid-area');
      if (grid) {
        grid.focus({ preventScroll: true });
        const area = grid.getBoundingClientRect();
        const bar = grid.querySelector('.grid-filters')?.getBoundingClientRect();
        const edge = Math.max(area.top, bar?.bottom ?? area.top);
        for (const row of Array.from(grid.querySelectorAll('[data-tile-key], .col-text-row'))) {
          const box = row.getBoundingClientRect();
          if (box.bottom > edge && box.top < area.bottom) {
            this.holdPosition(row, box.top, grid);
            break;
          }
        }
      }
    } else this.focusChart(false);
    clearCharts(a.filters);
    a.changed();
  }

  // The strip and filter tokens can both change height. Correct only the movement
  // left after native scroll anchoring, while focus still belongs to this view.
  private holdPosition(
    anchor: Element,
    top: number,
    focus: Element,
    replacement?: () => HTMLElement,
  ) {
    afterNextRender(
      () => {
        if (!anchor.isConnected) return;
        if (!focus.matches(':focus')) {
          if (!replacement || document.activeElement !== document.body) return;
          replacement().focus({ preventScroll: true });
        }
        // With the header in a side rail the shell grows and the app scrolls instead.
        const scroller = this.shortLandscape() ? '.app-content' : '.detail-shell';
        this.host.closest(scroller)?.scrollBy({
          top: anchor.getBoundingClientRect().top - top,
          behavior: 'instant',
        });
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
  private readonly shortLandscape = inject(BreakpointsService).isShortLandscape;
  readonly expanded = signal(remembered());
  private readonly charts = signal<InsightChart[]>([]);
  // Only the presence of a preference changes which charts are paired.
  private readonly savedSections = computed(() => Object.keys(this.saved()), {
    equal: (a, b) => a.length === b.length && a.every((key) => b.includes(key)),
  });
  private readonly cards = computed(() => {
    const charts = this.charts().filter(
      (c) => !c.answered || this.savedSections().includes(sectionKey(c.title)),
    );
    return tiles(charts, this.copies, (code) => this.catalog?.name(code) ?? code);
  });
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
  readonly compact = computed(
    () => this.cards().length + (this.collectionId ? 1 : 0) <= 4 && !!this.parts.length,
  );

  ngOnChanges() {
    // The pending and final counts can wrap differently. Clear removes the strip entirely.
    const mark = this.host.querySelector('.chart-action:focus');
    if (mark) this.holdPosition(mark, mark.getBoundingClientRect().top, mark);
    const summary = this.summary ?? [];
    const model = presentInsights(summary, this.copies, new Date());
    this.empty =
      this.copies === 0 ||
      !(
        model.charts.some((c) => c.money) ||
        summary.some((s) => s.points?.length || s.buckets?.length)
      );
    this.parts = model.parts;
    this.charts.set(this.empty ? [] : model.charts);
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
