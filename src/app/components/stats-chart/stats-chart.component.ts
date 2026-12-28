import {
  ChartGroupDirective,
  ChartMarkDirective,
  insightRowFocus,
} from '../collection-insights/chart-actions';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  Input,
  NgZone,
  OnChanges,
  OnDestroy,
  inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { PieChartComponent, PieSlice } from './pie-chart.component';
import { ChartType } from '../chart-type-toggle/chart-type-toggle.component';
import { openMark, markText } from './chart-mark';
import { SetIconComponent } from '../set-icon/set-icon.component';

export interface ChartEntry {
  label: string;
  value: number;
  color?: string;
  manaSymbol?: string;
  typeSymbol?: string;
  symbols?: string[];
  setCode?: string;
  key?: string;
  name?: string;
  amount?: string;
  copiesText?: string;
}

/**
 * The longest label a vertical bar draws upright (re-measured at the 12 px floor, MtgEngine#731):
 * two characters ("7+") are 17.7 px of DejaVu Sans at 100% text and 35.4 px at 200%. A column
 * grows to its text, so the curve's eight still fit the 267 px desktop drawer at 200%.
 */
const UPRIGHT_MAX = 2;

@Component({
  selector: 'app-stats-chart',
  standalone: true,
  imports: [ChartMarkDirective, CommonModule, PieChartComponent, SetIconComponent],
  templateUrl: './stats-chart.component.html',
  styleUrls: ['./stats-chart.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StatsChartComponent implements OnChanges, OnDestroy {
  @Input() set data(data: ChartEntry[]) {
    this.entries = data;
    this.sidewaysLabels = data.some((d) => !d.manaSymbol && d.label.length > UPRIGHT_MAX);
  }
  get data(): ChartEntry[] {
    return this.entries;
  }
  @Input() type: ChartType | 'icons' = 'bar';
  @Input() insights = false;
  @Input() copies?: number;
  private readonly group = inject(ChartGroupDirective, { optional: true });
  private readonly preserveFocus = insightRowFocus();
  marks: ReturnType<typeof markText>[] = [];
  readonly active = openMark<string>();
  max = 1;
  pieSlices: PieSlice[] = [];

  /**
   * Whether the vertical bars draw their labels turned a quarter, reading up from under each
   * bar (MtgEngine#686). A word ("Enchantments", "Assembly-Worker") is wider than its column at
   * any text size and was cut to an ellipsis; turned, it is read whole whatever its length. A
   * chart whose labels are all mana symbols or short numbers (the curve's `0`..`7+`) keeps them
   * upright, and one long label turns them all, so a chart's labels always read one way.
   */
  // mutation-gate equivalent `true`: with no data the chart draws "No data" and no bars, and data arriving sets it.
  sidewaysLabels = false;

  /**
   * Whether vertical bars are drawn as horizontal ones, because the columns, each as narrow as
   * its text, are together wider than the chart (MtgEngine#731): ten creature types at 200% text
   * in the 267 px desktop drawer, or four-digit counts. Horizontal bars give each label and count
   * a line of its own, so nothing is cut and nothing scrolls sideways.
   */
  // mutation-gate equivalent `true`: the first entries set it to false in ngOnChanges, before anything is drawn.
  private crowded = false;
  /** The least width the columns were seen to need, in the chart's own text size (`em`). */
  private crowdedBelow = 0;
  /** The chart type and entries `crowdedBelow` belongs to; see ngOnChanges. */
  // mutation-gate equivalent `"Stryker was here!"`: any text that is not a chart's own signature starts the same.
  private signature = '';

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly zone = inject(NgZone);
  private frame = 0;
  /** The chart's width, or its text size (which changes its height), may let the columns fit. */
  private readonly resized = new ResizeObserver(() => this.fitNextFrame());

  constructor() {
    this.resized.observe(this.host);
  }

  private entries: ChartEntry[] = [];

  private readonly PALETTE = [
    '#f87171',
    '#fb923c',
    '#fbbf24',
    '#86efac',
    '#34d399',
    '#67e8f9',
    '#818cf8',
    '#e879f9',
    '#f472b6',
    '#a78bfa',
  ];

  // ── Fit ───────────────────────────────────────────────

  /** The chart on screen: the chosen type, or horizontal bars where the vertical ones do not fit. */
  get drawn(): ChartType | 'icons' {
    return this.crowded ? 'bar' : this.type;
  }

  ngOnChanges(): void {
    // The parent hands in a new array on every change-detection pass, so only entries that
    // differ are measured again; otherwise a crowded chart would redraw on every mouse move.
    this.max = Math.max(...this.data.map((d) => d.value), this.data[0]?.amount ? 0 : 1) || 1;
    if (this.type === 'pie')
      this.pieSlices = this.data.map((d, i) => ({ ...d, color: this.color(i, d.color) }));
    if (this.insights) {
      this.preserveFocus(this.data);
      const total = this.copies ?? this.data.reduce((sum, d) => sum + d.value, 0);
      const mana = this.group?.section().title === 'Mana curve';
      this.marks = this.data.map((d) => {
        const mark = markText(d.label, d.value, total, mana);
        return { ...mark, name: d.name ?? mark.name, count: d.amount ?? mark.count };
      });
    }
    const signature = [
      this.type,
      this.insights,
      ...this.data.map((d) => `${d.label}:${d.value}`),
    ].join('|');
    if (signature === this.signature) return;
    this.signature = signature;
    this.crowdedBelow = 0;
    this.crowded = false;
    this.fitNextFrame();
  }

  ngOnDestroy(): void {
    this.resized.disconnect();
    cancelAnimationFrame(this.frame);
  }

  /**
   * Fits before the next paint, never at once: the columns of the last entries stay in the page
   * until Angular's animations end the check, and would be measured beside the new ones; and a
   * redraw inside the resize callback would resize the chart there.
   */
  private fitNextFrame(): void {
    cancelAnimationFrame(this.frame);
    this.frame = this.zone.runOutsideAngular(() => requestAnimationFrame(() => this.fit()));
  }

  private fit(): void {
    const grid = this.host.querySelector<HTMLElement>('.type-grid');
    if (grid) {
      this.fitTiles(grid);
      return;
    }
    const em = parseFloat(getComputedStyle(this.host).fontSize);
    const columns = this.host.querySelector('.sc-vbars');
    if (columns && columns.scrollWidth > columns.clientWidth)
      this.crowdedBelow = columns.scrollWidth / em;
    this.crowded = this.host.clientWidth / em < this.crowdedBelow;
    this.cdr.detectChanges();
  }

  /** Measure the widest tile as one max-content track. Stack the counts together
   * if two full pairs would not fit, then let the grid pack the measured tiles. If two
   * stacked tiles do not fit either, one column has room for the pair again. */
  private fitTiles(grid: HTMLElement): void {
    grid.style.removeProperty('--tile-width');
    grid.classList.remove('stacked');
    const tile = grid.firstElementChild!;
    // A text-size change can leave the control at its minimum height, and
    // therefore leave the observed chart box unchanged.
    this.resized.observe(tile.querySelector('span')!);
    const width = tile.getBoundingClientRect().width;
    const gap = parseFloat(getComputedStyle(grid).columnGap);
    const fitsTwo = (w: number) => w * 2 + gap <= grid.clientWidth;
    let packed = width;
    if (!fitsTwo(width)) {
      grid.classList.add('stacked');
      packed = tile.getBoundingClientRect().width;
      if (!fitsTwo(packed) && width <= grid.clientWidth) {
        grid.classList.remove('stacked');
        packed = width;
      }
    }
    grid.style.setProperty('--tile-width', packed + 'px');
  }

  // ── Common ────────────────────────────────────────────

  // The parent rebuilds the data arrays on every change-detection pass, so without
  // label-keyed tracking every ngFor row is torn down and recreated constantly —
  // invisible before, but a permanent flicker once rows carry entrance animations.
  trackEntry(_: number, d: ChartEntry): string {
    return d.key ?? d.label;
  }

  color(i: number, override?: string): string {
    if (this.insights) return override ?? 'var(--chart-bar)';
    return override ?? this.PALETTE[i % this.PALETTE.length];
  }

  barPct(value: number): number {
    return (value / this.max) * 100;
  }
}
