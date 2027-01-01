import { sectionKey, sections, View } from '../../services/chart-views';
import { PreferencesApiService } from '../../services/preferences-api.service';
import { RetryHoldDirective } from '../load-error/retry-hold';
import {
  InsightCardsComponent,
  InsightMark,
  Lookup,
  OpenCard,
} from '../insight-cards/insight-cards.component';
import { insightPosition } from '../insight-cards/insight-position';
import {
  ChartActions,
  chartLabels,
  clearCharts,
  selectedColor,
  markActions,
} from './chart-actions';
import { viewChild, input, output } from '@angular/core';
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
  setBreakdown,
} from '../../services/collection-insights.service';
import { UiPreferencesService } from '../../services/ui-preferences.service';
import { BreakpointsService } from '../../shared/breakpoints.service';
import { CollectionValueChartComponent } from '../collection-value-chart/collection-value-chart.component';

const showAllKey = 'collection.insights.showAll';
const primary = new Set(['Colors', 'Mana curve', 'Most valuable']);

function remembered() {
  try {
    return localStorage.getItem(showAllKey) === 'true';
  } catch {
    return false;
  }
}

function tiles(charts: InsightChart[], copies?: number, setName?: (code: string) => string) {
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
      const key = sectionKey(c.title);
      const [, ...views] = sections[key];
      return {
        key,
        views,
        heading,
        title: pair ? 'Rarity and finish' : c.title,
        sections: pair ? [c, finish] : [c],
        tiles: c.title === 'Sets' ? setBreakdown(c, copies, setName) : undefined,
      };
    });
}

@Component({
  selector: 'app-collection-insights',
  standalone: true,
  imports: [CommonModule, CollectionValueChartComponent, InsightCardsComponent, RetryHoldDirective],
  templateUrl: './collection-insights.component.html',
  styleUrls: ['./collection-insights.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CollectionInsightsComponent implements OnChanges, OnDestroy {
  private readonly prefs = inject(PreferencesApiService);
  readonly saved = computed(() => this.prefs.insightViews ?? {});

  private readonly grid = viewChild.required(InsightCardsComponent);
  changeView(key: string, view: View, article: HTMLElement) {
    this.grid().transition(key, view, article);
    this.prefs.save({ insightViews: { [key]: view } });
  }
  readonly setName = (code: string) => this.catalog?.name(code) ?? code;
  readonly marks = computed(() => markActions(this.actions()));
  pick({ section, point }: InsightMark) {
    this.marks()!.choose(section, point);
  }
  open({ point, button, title }: OpenCard) {
    this.actions()!.lookup(point, button, title);
  }
  readonly actions = input<ChartActions>();
  readonly count = input<number>();
  readonly rows = input<number>();
  readonly lookup = input<Lookup>();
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
      this.host.querySelector<HTMLElement>(
        '.chart-selected[tabindex]:not([inert] *):not(.pc-wrap *)',
      ) ??
      this.host.querySelector<HTMLElement>(
        '.chart-action[tabindex]:not([inert] *):not(.pc-wrap *)',
      );
    mark?.focus({ preventScroll: true });
    if (center) mark?.scrollIntoView({ block: 'center' });
  }
  readonly showCards = output<void>();
  private readonly catalog = inject(CollectionSetMenuService, { optional: true });
  private readonly holdPosition = insightPosition();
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

  @Input() summary: CollectionInsight[] | null = null;
  @Input() copies?: number;
  @Input() collectionId: string | null = null;
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly preferences = inject(UiPreferencesService);
  readonly hidden = computed(() => this.preferences.state().hideCollectionValue);
  readonly phone = inject(BreakpointsService).isPhone;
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
    return tiles(charts, this.copies, this.setName);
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
    this.host.querySelector<HTMLElement>('h3[tabindex="-1"]')?.focus();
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
