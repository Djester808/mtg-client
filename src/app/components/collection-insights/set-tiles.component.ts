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
import {
  insightRows,
  tileCaption,
  setLayouts,
  TileModel,
} from '../../services/collection-insights.service';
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
      );
      caption.dataset['fit'] = fit;
      const named = fit === 'full' || fit === 'label' || fit === 'short';
      const abbreviated = fit === 'short';
      if (named !== this.named() || abbreviated !== this.abbreviated())
        this.zone.run(() => {
          this.named.set(named);
          this.abbreviated.set(abbreviated);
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
    let offset = 0;
    const hidden = this.layouts().map((layout) => {
      const start = offset;
      offset += layout.length;
      const shown = captions.slice(start, offset).map((c) => c.named());
      const count = shown.filter((named) => !named).length;
      // A map that cannot name its largest tile comes after every map that can.
      return count && !shown[0] ? count + captions.length : count;
    });
    const whole = hidden.indexOf(0);
    // With a rest there is no giving way to bars: take the map that hides the fewest words.
    return whole < 0 && this.model().rest ? hidden.indexOf(Math.min(...hidden)) : whole;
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
