import { DecimalPipe } from '@angular/common';
import { ChartMarkDirective } from '../collection-insights/chart-actions';
import { ChangeDetectionStrategy, Component, Input, OnChanges } from '@angular/core';
import { openMark, markText, shortCount } from './chart-mark';

export interface PieSlice {
  label: string;
  value: number;
  color: string;
  manaSymbol?: string;
}

function arcs(slices: PieSlice[], total: number) {
  let offset = 0;
  return slices.map((s) => {
    const length = total ? (100 * s.value) / total : 0;
    // Keep even a single copy visible. A lone slice has no seam.
    const dash = length === 100 ? 100 : length - Math.min(length / 4, 0.6);
    const arc = {
      ...s,
      ...markText(s.label, s.value, total),
      offset,
      dashes: dash + ' ' + (100 - dash),
    };
    offset -= length;
    return arc;
  });
}

@Component({
  selector: 'app-pie-chart',
  standalone: true,
  imports: [DecimalPipe, ChartMarkDirective],
  templateUrl: './pie-chart.component.html',
  styleUrls: ['./pie-chart.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PieChartComponent implements OnChanges {
  @Input() breakdown?: string;
  @Input() unit = '';
  total = '';
  rows: ReturnType<typeof arcs> = [];
  readonly active = openMark<string>();
  @Input() selectedLabel?: string;
  @Input() slices: PieSlice[] = [];
  selected?: string;
  ngOnChanges() {
    const slices = this.slices;
    const total = slices.reduce((sum, s) => sum + s.value, 0);
    this.total = shortCount(total);
    this.rows = arcs(slices, total);
    this.selected = this.rows.find((row) => row.label === this.selectedLabel)?.count;
  }
}
