import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { PieChartComponent, PieSlice } from './pie-chart.component';
import { ChartType } from '../chart-type-toggle/chart-type-toggle.component';
import { ScrollEdgesDirective } from '../../directives/scroll-edges.directive';

export interface ChartEntry {
  label: string;
  value: number;
  color?: string;
  manaSymbol?: string;
}

/**
 * The longest label a vertical bar draws upright (re-measured at the 12 px floor, MtgEngine#731):
 * two characters ("7+") are 18 px of DejaVu Sans at 100% text and 28 px at 160%, inside the Mana
 * Curve's narrowest column (30 px, the desktop drawer). Three ("Elf") are 23 px at 100% and 37 px
 * at 160%. At 200% "7+" is 35 px, and a chart that narrow turns its labels too (the stylesheet's
 * container query on `sc-vbars--text`).
 */
const UPRIGHT_MAX = 2;

@Component({
  selector: 'app-stats-chart',
  standalone: true,
  imports: [CommonModule, PieChartComponent, ScrollEdgesDirective],
  templateUrl: './stats-chart.component.html',
  styleUrls: ['./stats-chart.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StatsChartComponent {
  @Input() set data(data: ChartEntry[]) {
    this.entries = data;
    this.sidewaysLabels = data.some((d) => !d.manaSymbol && d.label.length > UPRIGHT_MAX);
    this.textLabels = !data.some((d) => d.manaSymbol);
  }
  get data(): ChartEntry[] {
    return this.entries;
  }
  @Input() type: ChartType = 'bar';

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
   * Whether every label is text, none a mana symbol: such a chart turns its upright labels too
   * where it is narrow for its text size (MtgEngine#731). A mana symbol is never turned.
   */
  // mutation-gate equivalent `true`: with no data the chart draws "No data" and no bars, and data arriving sets it.
  textLabels = false;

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

  // ── Common ────────────────────────────────────────────

  // The parent rebuilds the data arrays on every change-detection pass, so without
  // label-keyed tracking every ngFor row is torn down and recreated constantly —
  // invisible before, but a permanent flicker once rows carry entrance animations.
  trackEntry(_: number, d: ChartEntry): string {
    return d.label;
  }

  get max(): number {
    return Math.max(...this.data.map((d) => d.value), 1);
  }

  color(i: number, override?: string): string {
    return override ?? this.PALETTE[i % this.PALETTE.length];
  }

  barPct(value: number): number {
    return (value / this.max) * 100;
  }

  isCmcNumeric(label: string): boolean {
    return /^\d+$/.test(label);
  }

  // ── Pie (from data[]) ─────────────────────────────────

  get pieSlices(): PieSlice[] {
    return this.data.map((d, i) => ({
      label: d.label,
      value: d.value,
      color: this.color(i, d.color),
      manaSymbol: d.manaSymbol,
    }));
  }
}
