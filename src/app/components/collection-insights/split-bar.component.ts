import { ChartMarkDirective } from '../collection-insights/chart-actions';
import { openMark } from '../stats-chart/chart-mark';
import { PieSlice } from '../stats-chart/pie-chart.component';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { CollectionInsight, splitSegments } from '../../services/collection-insights.service';

@Component({
  selector: 'app-split-bar',
  standalone: true,
  imports: [ChartMarkDirective],
  templateUrl: './split-bar.component.html',
  styleUrls: ['./split-bar.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SplitBarComponent {
  readonly section = input.required<CollectionInsight>();
  readonly copies = input<number>();
  /**
   * A bar of the host's own slices, drawn only: the host has the key and the controls, and a
   * press on a segment goes to its row there.
   */
  readonly slices = input<readonly PieSlice[]>();
  readonly segments = computed(
    () =>
      this.slices()
        ?.filter((s) => s.value > 0)
        .map((s) => ({ ...s, name: s.name! })) ?? splitSegments(this.section(), this.copies()),
  );
  readonly active = openMark<string>();
}
