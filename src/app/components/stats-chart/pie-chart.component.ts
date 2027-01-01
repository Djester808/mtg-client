import { ChartMarkDirective } from '../collection-insights/chart-actions';
import { ChangeDetectionStrategy, Component, HostBinding, Input, OnChanges } from '@angular/core';
import { openMark, markText, shortCount } from './chart-mark';

export interface PieSlice {
  label: string;
  value: number;
  color: string;
  manaSymbol?: string;
  /** What the slice is called, where "label, value, share" does not say it. */
  name?: string;
}

const sum = (slices: PieSlice[]) => slices.reduce((n, s) => n + s.value, 0);

/** A slice under `floor` (of 100) is drawn that wide, and the others give up the room. */
function arcs(slices: PieSlice[], total: number, floor = 0) {
  const exact = slices.map((s) => (total ? (100 * s.value) / total : 0));
  const small = exact.filter((l) => l > 0 && l < floor).length;
  const large = exact.reduce((n, l) => n + (l >= floor ? l : 0), 0);
  let offset = 0;
  return slices.map((s, i) => {
    let length = exact[i];
    if (small && length) length = length < floor ? floor : (length * (100 - small * floor)) / large;
    // Keep even a single copy visible. A lone slice has no seam.
    const dash = length === 100 ? 100 : length - Math.min(length / 4, 0.6);
    const text = markText(s.label, s.value, total);
    const arc = {
      ...s,
      ...text,
      name: s.name ?? text.name,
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
  imports: [ChartMarkDirective],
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
  /**
   * A second amount of the same things, drawn as a ring inside `slices`. With it there is no
   * legend and no number in the middle: the host's table is the key. Only the outer ring presses.
   */
  @Input() inner?: PieSlice[];
  @HostBinding('class.rings') get ringed() {
    return !!this.inner;
  }
  rings: { side: 'outer' | 'inner'; r: number; width: number; rows: ReturnType<typeof arcs> }[] =
    [];
  selected?: string;
  ngOnChanges() {
    const slices = this.slices;
    const total = sum(slices);
    this.total = shortCount(total);
    this.rows = arcs(slices, total);
    this.selected = this.rows.find((row) => row.label === this.selectedLabel)?.count;
    const inner = this.inner;
    if (!inner) return;
    // The only ring there is takes the outer place.
    this.rings = (['outer', 'inner'] as const)
      .map((side) => ({ side, list: side === 'outer' ? slices : inner }))
      .filter(({ list }) => sum(list))
      .map(({ side, list }, i) => ({
        side,
        r: i ? 48 : 76,
        width: i ? 18 : 22,
        rows: arcs(list, sum(list), 1.5),
      }));
  }
}
