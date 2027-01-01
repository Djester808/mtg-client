import { ChartMarkDirective } from '../collection-insights/chart-actions';
import { openMark } from '../stats-chart/chart-mark';
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  computed,
  Directive,
  ElementRef,
  inject,
  input,
  NgZone,
  OnDestroy,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { InsightTableComponent } from './insight-table.component';
import { View } from '../../services/chart-views';
import { insightRows, setLayouts, TileModel } from '../../services/collection-insights.service';
import { tileCaption } from '../../services/tile-caption';
import { SetIconComponent } from '../set-icon/set-icon.component';
import { StatsChartComponent } from '../stats-chart/stats-chart.component';

/** Keep measuring the complete caption even when hidden, including after fonts and icons load. */
@Directive({ selector: '[appTileCaption]', standalone: true })
class TileCaptionDirective implements AfterViewInit, OnDestroy {
  private readonly caption = inject(ElementRef<HTMLElement>).nativeElement;
  private readonly zone = inject(NgZone);
  readonly named = signal(true);
  /** Drawn under its short name, because the long one did not fit. */
  readonly abbreviated = signal(false);
  /** Named, with no room for its amount as well. */
  readonly bare = signal(false);
  private observer!: ResizeObserver;

  ngAfterViewInit() {
    const caption = this.caption;
    const title = caption.querySelector('strong')!;
    const short = caption.querySelector('.short');
    const count = caption.querySelector('small')!;
    const icon = caption.querySelector('app-set-icon');
    this.observer = new ResizeObserver(() => {
      const area = caption.getBoundingClientRect();
      const fit = tileCaption(
        area,
        title.getBoundingClientRect(),
        count.getBoundingClientRect(),
        icon ? icon.getBoundingClientRect().right - area.left : 0,
        short?.getBoundingClientRect(),
        !!caption.closest('.money'),
      );
      caption.dataset['fit'] = fit;
      const bare = fit === 'name' || fit === 'short-name';
      const named = bare || fit === 'full' || fit === 'label' || fit === 'short';
      const abbreviated = fit === 'short' || fit === 'short-name';
      if (named !== this.named() || abbreviated !== this.abbreviated() || bare !== this.bare())
        this.zone.run(() => {
          this.named.set(named);
          this.abbreviated.set(abbreviated);
          this.bare.set(bare);
        });
    });
    for (const el of [caption, title, short, count, icon]) if (el) this.observer.observe(el);
  }
  ngOnDestroy() {
    this.observer.disconnect();
  }
}

@Component({
  selector: 'app-set-tiles',
  standalone: true,
  imports: [
    InsightTableComponent,
    ChartMarkDirective,
    SetIconComponent,
    StatsChartComponent,
    TileCaptionDirective,
  ],
  templateUrl: './set-tiles.component.html',
  styleUrls: ['./set-tiles.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SetTilesComponent implements AfterViewInit, OnDestroy {
  readonly copies = input<number>();
  readonly model = input.required<TileModel>();
  readonly view = input.required<View>();
  private readonly tree = viewChild.required<ElementRef<HTMLElement>>('tree');
  private readonly captions = viewChildren(TileCaptionDirective);
  private readonly zone = inject(NgZone);
  private readonly aspect = signal(1);
  private readonly observer = new ResizeObserver(([entry]) => {
    const { width, height } = entry.contentRect;
    if (width && height) this.zone.run(() => this.aspect.set(width / height));
  });
  readonly rows = input.required<ReturnType<typeof insightRows>>();
  readonly layouts = computed(() => setLayouts(this.model(), this.aspect()));
  // Hidden layouts retain their dimensions so widening can restore the first complete map.
  readonly selected = computed(() => {
    const captions = this.captions();
    const layouts = this.layouts();
    // With a rest and two groups or more, the last drawing is the stacked one.
    const stackedIndex =
      this.model().rest && this.model().points.length > 1 ? layouts.length - 1 : -1;
    let offset = 0;
    const scores = layouts.map((layout, index) => {
      const start = offset;
      offset += layout.length;
      const shown = captions.slice(start, offset);
      const unnamed = shown.filter((c) => !c.named()).length;
      const bare = shown.filter((c) => c.bare()).length;
      // The heights of stacked rows are set, not money: each row has to say its amount.
      if (index === stackedIndex && bare) return captions.length + 1;
      // A tile without its name counts for more than every tile without its amount.
      return unnamed * (captions.length + 1) + bare;
    });
    // A side by side map may do without an amount, which its tooltip has, never without a name.
    // With no map that will do, both kinds give way to bars.
    if (!this.model().rest) return scores.indexOf(0);
    const best = Math.min(...scores);
    return best <= captions.length ? scores.indexOf(best) : -1;
  });
  /** The maps where one name is short, so that its neighbours are written the same way. */
  readonly shortNames = computed(() => {
    const captions = this.captions();
    let offset = 0;
    return this.layouts().map((layout) => {
      const start = offset;
      offset += layout.length;
      return captions.slice(start, offset).some((c) => c.abbreviated());
    });
  });
  readonly bars = computed(() => this.view() !== 'tiles' || this.selected() < 0);
  readonly active = openMark<string>();

  ngAfterViewInit() {
    this.observer.observe(this.tree().nativeElement);
  }
  ngOnDestroy() {
    this.observer.disconnect();
  }
}
