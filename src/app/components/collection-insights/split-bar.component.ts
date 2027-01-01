import { DecimalPipe } from '@angular/common';
import { ChartMarkDirective } from '../collection-insights/chart-actions';
import { openMark } from '../stats-chart/chart-mark';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { CollectionInsight, splitSegments } from '../../services/collection-insights.service';

@Component({
  selector: 'app-split-bar',
  standalone: true,
  imports: [DecimalPipe, ChartMarkDirective],
  templateUrl: './split-bar.component.html',
  styleUrls: ['./split-bar.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SplitBarComponent {
  readonly section = input.required<CollectionInsight>();
  readonly copies = input<number>();
  readonly segments = computed(() => splitSegments(this.section(), this.copies()));
  readonly active = openMark<string>();
}
