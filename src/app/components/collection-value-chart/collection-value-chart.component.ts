import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  Input,
  OnChanges,
  OnDestroy,
  inject,
} from '@angular/core';
import { Subscription } from 'rxjs';
import { CollectionValuePointDto, PricePointDto } from '../../models/collection.models';
import { CollectionApiService } from '../../services/collection-api.service';
import { UiPreferencesService } from '../../services/ui-preferences.service';
import { PriceHistoryChartComponent } from '../price-history-chart/price-history-chart.component';
import { TabKeysDirective } from '../../shared/tab-keys.directive';

/**
 * A collection's total value over the last 30, 90 or 365 days, drawn by the same
 * `app-price-history-chart` the card modal uses — one chart vocabulary, one series.
 * Money, so it follows the owner's "hide collection value" preference.
 */
@Component({
  selector: 'app-collection-value-chart',
  standalone: true,
  imports: [CommonModule, PriceHistoryChartComponent, TabKeysDirective],
  templateUrl: './collection-value-chart.component.html',
  styleUrls: ['./collection-value-chart.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CollectionValueChartComponent implements OnChanges, OnDestroy {
  // mutation-gate equivalent `"Stryker was here!"`: the input is required, so the host binds an id before the first ngOnChanges reads it.
  @Input({ required: true }) collectionId = '';

  readonly ranges = [
    { days: 30, label: '30D', name: '30 days' },
    { days: 90, label: '90D', name: '90 days' },
    { days: 365, label: '1Y', name: '1 year' },
  ];

  readonly preferences = inject(UiPreferencesService);
  private readonly api = inject(CollectionApiService);
  private readonly cdr = inject(ChangeDetectorRef);

  rangeDays = 90;
  view: 'chart' | 'table' = 'chart';
  // mutation-gate equivalent `["Stryker was here"]`: the first render is during the first load, and a list with no priced day draws the same nothing as an empty one.
  points: PricePointDto[] = [];
  // mutation-gate equivalent `true`: ngOnChanges runs load() before the first render, and an uncached load sets loading to true.
  loading = false;
  // mutation-gate equivalent `true`: ngOnChanges runs load() before the first render, and load() clears failed first.
  failed = false;

  /** Keyed by `${collectionId}:${days}`, so going back to a loaded range is instant. */
  private readonly cache = new Map<string, PricePointDto[]>();
  private sub: Subscription | null = null;

  ngOnChanges(): void {
    this.load();
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  selectRange(days: number): void {
    if (days === this.rangeDays) return;
    this.rangeDays = days;
    this.load();
  }

  toggleView(): void {
    this.view = this.view === 'chart' ? 'table' : 'chart';
  }

  load(): void {
    const key = `${this.collectionId}:${this.rangeDays}`;
    this.sub?.unsubscribe();
    this.failed = false;
    const cached = this.cache.get(key);
    if (cached) {
      this.points = cached;
      this.loading = false;
      return;
    }
    // The last range clicked wins: the previous request was just unsubscribed.
    this.loading = true;
    this.sub = this.api.getValueHistory(this.collectionId, this.rangeDays).subscribe({
      next: (rows) => {
        this.points = rows.map(toPricePoint);
        this.cache.set(key, this.points);
        this.loading = false;
        this.cdr.markForCheck();
      },
      error: () => {
        // mutation-gate equivalent `["Stryker was here"]`: a list with no priced day builds the same empty chart as [], and the chart is hidden while failed.
        this.points = [];
        // mutation-gate equivalent `true`: the chart is hidden while failed, and every way out (retry, another range) calls load(), which sets loading again.
        this.loading = false;
        this.failed = true;
        this.cdr.markForCheck();
      },
    });
  }
}

/** The chart plots a printing's `usd` slot; a day's total goes there. */
function toPricePoint(row: CollectionValuePointDto): PricePointDto {
  return {
    date: row.date,
    usd: row.valueUsd,
    usdFoil: null,
    usdEtched: null,
    eur: null,
    eurFoil: null,
    tix: null,
  };
}
