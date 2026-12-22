import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { CollectionInsight, splitSegments } from '../../services/collection-insights.service';

@Component({
  selector: 'app-split-bar',
  standalone: true,
  templateUrl: './split-bar.component.html',
  styleUrls: ['./split-bar.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SplitBarComponent {
  readonly section = input.required<CollectionInsight>();
  readonly copies = input<number>();
  readonly segments = computed(() => splitSegments(this.section(), this.copies()));
  readonly active = signal<string | null>(null);
}
