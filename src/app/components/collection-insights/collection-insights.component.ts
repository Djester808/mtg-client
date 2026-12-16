import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, Input, inject } from '@angular/core';
import { CollectionCardDto } from '../../models/card.models';
import {
  CollectionInsight,
  CollectionInsightsService,
} from '../../services/collection-insights.service';
import { UiPreferencesService } from '../../services/ui-preferences.service';
import { CollectionValueChartComponent } from '../collection-value-chart/collection-value-chart.component';
import { ManaCostComponent } from '../mana-cost/mana-cost.component';
import { SetIconComponent } from '../set-icon/set-icon.component';
@Component({
  selector: 'app-collection-insights',
  standalone: true,
  imports: [CommonModule, CollectionValueChartComponent, ManaCostComponent, SetIconComponent],
  templateUrl: './collection-insights.component.html',
  styleUrls: ['./collection-insights.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CollectionInsightsComponent {
  @Input({ required: true }) cards: CollectionCardDto[] = [];
  @Input() summary: CollectionInsight[] | null = null;
  /** The owner's collection; when set, the value-over-time chart leads the insights. */
  @Input() collectionId: string | null = null;
  readonly insights = inject(CollectionInsightsService);
  readonly preferences = inject(UiPreferencesService);
}
