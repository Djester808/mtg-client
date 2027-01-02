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
import { PriceHistoryChartComponent } from '../price-history-chart/price-history-chart.component';
import { TabKeysDirective } from '../../shared/tab-keys.directive';
import { loadFailure, LoadFailure } from '../../utils/http-error.utils';
import { LoadErrorComponent } from '../load-error/load-error.component';

/**
 * A collection's total value over the last 30, 90 or 365 days, drawn by the same
 * `app-price-history-chart` the card modal uses — one chart vocabulary, one series.
 * The Insights panel mounts it only when collection value is visible.
 */
@Component({
  selector: 'app-collection-value-chart',
  standalone: true,
  imports: [CommonModule, PriceHistoryChartComponent, TabKeysDirective, LoadErrorComponent],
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

  private readonly api = inject(CollectionApiService);
  private readonly cdr = inject(ChangeDetectorRef);

  rangeIndex = 1;
  view: 'chart' | 'table' = 'chart';
  // mutation-gate equivalent `["Stryker was here"]`: the first render is during the first load, and a list with no priced day draws the same nothing as an empty one.
  points: PricePointDto[] = [];
  change = 0;
  sinceFormat?: string;

  // mutation-gate equivalent `true`: ngOnChanges runs load() before the first render, and an uncached load sets loading to true.
  loading = false;
  // mutation-gate equivalent `true`: ngOnChanges runs load() before the first render, and load() clears failed first.
  failed = false;
  failure: LoadFailure | null = null;

  /** Keyed by `${collectionId}:${days}`, so going back to a loaded range is instant. */
  private readonly cache = new Map<string, PricePointDto[]>();
  private sub: Subscription | null = null;

  ngOnChanges(): void {
    this.load();
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  private get rangeDays(): number {
    return this.ranges[this.rangeIndex].days;
  }

  selectRange(index: number): void {
    if (index === this.rangeIndex) return;
    this.rangeIndex = index;
    this.load();
  }

  toggleView(): void {
    this.view = this.view === 'chart' ? 'table' : 'chart';
  }

  private display(points: PricePointDto[]) {
    this.points = points;
    this.failed = false;
    const cents = (point: PricePointDto) => Math.round((point.usd ?? 0) * 100);
    this.change =
      points.length < 2 ? 0 : (cents(points[points.length - 1]) - cents(points[0])) / 100;
    if (points.length > 1) {
      const firstYear = points[0].date.slice(0, 4);
      this.sinceFormat =
        firstYear === points[points.length - 1].date.slice(0, 4) ? 'MMM d' : 'MMM d, y';
    }
    this.loading = false;
  }

  load(retrying = false): void {
    const key = `${this.collectionId}:${this.rangeDays}`;
    this.sub?.unsubscribe();
    // A retry keeps the panel, busy, so focus stays on its button.
    if (!retrying) this.failed = false;
    const cached = this.cache.get(key);
    if (cached) {
      this.display(cached);
      return;
    }
    // The last range clicked wins: the previous request was just unsubscribed.
    this.loading = true;
    this.sub = this.api.getValueHistory(this.collectionId, this.rangeDays).subscribe({
      next: (rows) => {
        this.display(rows.map(toPricePoint));
        this.cache.set(key, this.points);
        this.cdr.markForCheck();
      },
      error: (err) => {
        this.failure = loadFailure(err);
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
