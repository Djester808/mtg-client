import { TileArtComponent } from '../tile-art/tile-art.component';
import { ChartMarkDirective } from '../collection-insights/chart-actions';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { InsightChart } from '../../services/collection-insights.service';

@Component({
  selector: 'app-top-cards',
  standalone: true,
  imports: [TileArtComponent, ChartMarkDirective],
  templateUrl: './top-cards.component.html',
  styleUrls: ['./top-cards.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TopCardsComponent {
  readonly section = input.required<InsightChart>();
  /** One row per card: small art, the name, the value at the right edge. */
  readonly rows = input(false);
  // The diverging chart ends with the largest loss. In Art each column starts
  // with its largest change, in the same order as keyboard and phone navigation.
  readonly layout = computed(() => {
    const { title, points } = this.section();
    if (title !== 'Movers since added') return { cards: points, split: points.length };
    const gains = points.filter((p) => p.value > 0);
    const losses = points.filter((p) => p.value < 0).sort((a, b) => a.value - b.value);
    return {
      cards: [...gains, ...losses],
      split: gains.length && losses.length ? gains.length : Math.ceil(points.length / 2),
    };
  });
}
