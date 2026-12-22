import { openMark } from '../stats-chart/chart-mark';
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  Input,
  OnChanges,
  OnDestroy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { PricePointDto } from '../../models/card.models';
import {
  buildPriceChart,
  ChartModel,
  DEFAULT_CHART_WIDTH,
  formatDay,
  formatEur,
  formatUsd,
  HoverSlot,
  SeriesKey,
} from '../../utils/price-chart';

interface TableColumn {
  key: SeriesKey | 'eurFoil';
  label: string;
  format: (value: number) => string;
}

/**
 * Daily price history as a line chart: non-foil (blue), foil (yellow) and etched (magenta),
 * each drawn only when the printing has a price in it. All are USD, so they share one
 * y-axis; EUR foil appears in the table only.
 *
 * The hover layer is part of the deliverable, not an extra: a crosshair snaps to the
 * nearest day and one tooltip reports every series at that day. Everything the tooltip
 * shows is also reachable without hovering — the end of each line is labelled, the axis
 * carries the rest, and the table view lists every point.
 */
@Component({
  selector: 'app-price-history-chart',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './price-history-chart.component.html',
  styleUrls: ['./price-history-chart.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PriceHistoryChartComponent implements OnChanges, AfterViewInit, OnDestroy {
  @Input() points: PricePointDto[] = [];
  /** Holds the previous render at reduced opacity while a new range loads. */
  @Input() loading = false;
  @Input() insights = false;
  @Input() view: 'chart' | 'table' = 'chart';
  /** Names the primary (`usd`) series in the tooltip and the table header. */
  @Input() seriesLabel = 'Non-foil';
  /** The chart's accessible name. */
  @Input() chartLabel = 'Price history';
  @Input() emptyText =
    'No price history recorded yet. Prices are captured daily once a card is in a collection.';

  model: ChartModel = buildPriceChart([]);
  readonly hovered = openMark<HoverSlot>();

  readonly formatUsd = (value: number) =>
    this.insights && value >= 100
      ? '$' + Math.round(value).toLocaleString('en-US')
      : formatUsd(value);
  readonly formatDay = formatDay;

  /** The host's content width in CSS px; the chart's viewBox takes it so text never scales. */
  private width = DEFAULT_CHART_WIDTH;
  private height = 190;
  private scale = 1;
  private resize?: ResizeObserver;
  private frame = 0;

  constructor(
    private cdr: ChangeDetectorRef,
    private host: ElementRef<HTMLElement>,
  ) {}

  ngAfterViewInit(): void {
    this.resize = new ResizeObserver((entries) => {
      const width = Math.floor(entries[0].contentRect.width);
      const height = Math.floor(entries[0].contentRect.height);
      const scale = this.textScale();
      if (
        !width ||
        (width === this.width &&
          (!this.insights || (height === this.height && scale === this.scale)))
      )
        return;
      // Re-render on the next frame: resizing the svg inside the callback changes the
      // host's height and trips the browser's ResizeObserver loop error. Observers fire
      // after a frame's rAF callbacks, so a pending render always runs before the next one.
      this.frame = requestAnimationFrame(() => {
        this.width = width;
        this.height = height;
        this.scale = scale;
        this.ngOnChanges();
        this.cdr.detectChanges();
      });
    });
    this.resize.observe(this.host.nativeElement);
  }

  ngOnDestroy(): void {
    this.resize?.disconnect();
    cancelAnimationFrame(this.frame);
  }

  /** The table's price columns: only the finishes this printing has a price for. */
  // mutation-gate equivalent `["Stryker was here"]`: the table renders only for a non-empty model, which needs a points binding, and ngOnChanges rebuilds the columns before that first render.
  columns: TableColumn[] = [];

  ngOnChanges(): void {
    this.model = buildPriceChart(
      this.points,
      this.seriesLabel,
      this.width,
      this.textScale(),
      this.insights ? Math.max(190, this.height) : undefined,
    );
    this.hovered.set(null);
    const all: TableColumn[] = [
      { key: 'usd', label: this.seriesLabel, format: this.formatUsd },
      { key: 'usdFoil', label: 'Foil', format: formatUsd },
      { key: 'usdEtched', label: 'Etched', format: formatUsd },
      { key: 'eurFoil', label: 'EUR foil', format: formatEur },
    ];
    this.columns = all.filter((c) => this.points.some((p) => p[c.key] != null));
  }

  /** The user's text size (`--text-scale`), which the chart's labels are drawn at. */
  private textScale(): number {
    const scale = getComputedStyle(this.host.nativeElement).getPropertyValue('--text-scale');
    return parseFloat(scale) || 1;
  }

  cell(point: PricePointDto, column: TableColumn): string {
    const value = point[column.key];
    return value != null ? column.format(value) : '—';
  }

  /** Only a plotted history needs the SVG and its legend. */
  get showChart(): boolean {
    return this.view === 'chart' && this.model.series.length > 0;
  }

  /** True once there are two series — only then does a legend earn its space. */
  get showLegend(): boolean {
    return this.model.series.length > 1;
  }

  /**
   * Snaps to the nearest day so the reader aims at a date rather than a 2px line.
   * Coordinates are converted through the SVG viewBox, since the element is scaled.
   */
  onPointerMove(event: PointerEvent): void {
    if (this.model.empty) return;
    // currentTarget rather than a template ref: Angular types an SVG #ref as HTMLElement.
    const svg = event.currentTarget as Element | null;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width === 0) return;
    const x = ((event.clientX - rect.left) / rect.width) * this.model.width;

    let nearest: HoverSlot | null = null;
    let best = Number.POSITIVE_INFINITY;
    for (const slot of this.model.hoverSlots) {
      const d = Math.abs(slot.x - x);
      if (d < best) {
        best = d;
        nearest = slot;
      }
    }
    if (nearest !== this.hovered()) {
      this.hovered.set(nearest);
      this.cdr.markForCheck();
    }
  }

  onPointerLeave(): void {
    if (this.hovered()) {
      this.hovered.set(null);
      this.cdr.markForCheck();
    }
  }

  /** Keeps the tooltip inside the plot when hovering near the right edge. */
  tooltipX(slot: HoverSlot): number {
    const width = 132;
    const max = this.model.plot.x + this.model.plot.w - width;
    return Math.max(this.model.plot.x, Math.min(slot.x + 10, max));
  }

  trackByDate = (_: number, p: PricePointDto): string => p.date;
}
