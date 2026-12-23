import { ChartMarkDirective } from '../collection-insights/chart-actions';
import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { InsightChart } from '../../services/collection-insights.service';

@Component({
  selector: 'app-top-cards',
  standalone: true,
  imports: [ChartMarkDirective],
  templateUrl: './top-cards.component.html',
  styleUrls: ['./top-cards.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TopCardsComponent {
  readonly section = input.required<InsightChart>();
  readonly failed = new Set<string>();
}
