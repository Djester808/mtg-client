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
import { CollectionSetMenuService } from '../../collection/collection-detail/collection-set-menu.service';
import {
  CollectionInsight,
  insightRows,
  setBreakdown,
  tileCaption,
  setLayouts,
} from '../../services/collection-insights.service';
import { SetIconComponent } from '../set-icon/set-icon.component';
import { StatsChartComponent } from '../stats-chart/stats-chart.component';

/** Keep measuring the complete caption even when hidden, including after fonts and icons load. */
@Directive({ selector: '[appTileCaption]', standalone: true })
class TileCaptionDirective implements AfterViewInit, OnDestroy {
  private readonly caption = inject(ElementRef<HTMLElement>).nativeElement;
  private readonly zone = inject(NgZone);
  readonly named = signal(true);
  private observer!: ResizeObserver;

  ngAfterViewInit() {
    const caption = this.caption;
    const title = caption.querySelector('strong')!;
    const count = caption.querySelector('small')!;
    const icon = caption.querySelector('app-set-icon');
    this.observer = new ResizeObserver(() => {
      const area = caption.getBoundingClientRect();
      const fit = tileCaption(
        area,
        title.getBoundingClientRect(),
        count.getBoundingClientRect(),
        icon ? icon.getBoundingClientRect().right - area.left : 0,
      );
      caption.dataset['fit'] = fit;
      const named = fit === 'full' || fit === 'label';
      if (named !== this.named()) this.zone.run(() => this.named.set(named));
    });
    for (const el of [caption, title, count, icon]) if (el) this.observer.observe(el);
  }
  ngOnDestroy() {
    this.observer.disconnect();
  }
}

@Component({
  selector: 'app-set-tiles',
  standalone: true,
  imports: [ChartMarkDirective, SetIconComponent, StatsChartComponent, TileCaptionDirective],
  templateUrl: './set-tiles.component.html',
  styleUrls: ['./set-tiles.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SetTilesComponent implements AfterViewInit, OnDestroy {
  readonly section = input.required<CollectionInsight>();
  readonly copies = input<number>();
  private readonly catalog = inject(CollectionSetMenuService, { optional: true });
  readonly model = computed(() =>
    setBreakdown(this.section(), this.copies(), (code) => this.catalog?.name(code) ?? code),
  );
  private readonly tree = viewChild.required<ElementRef<HTMLElement>>('tree');
  private readonly captions = viewChildren(TileCaptionDirective);
  private readonly zone = inject(NgZone);
  private readonly aspect = signal(1);
  private readonly observer = new ResizeObserver(([entry]) => {
    const { width, height } = entry.contentRect;
    if (width && height) this.zone.run(() => this.aspect.set(width / height));
  });
  readonly barRows = input<ReturnType<typeof insightRows>>();
  readonly layouts = computed(() =>
    this.barRows() ? [] : setLayouts(this.model(), this.aspect()),
  );
  // Hidden layouts retain their dimensions so widening can restore the first complete map.
  readonly selected = computed(() => {
    const captions = this.captions();
    let offset = 0;
    return this.layouts().findIndex((layout) => {
      const start = offset;
      offset += layout.length;
      return captions.slice(start, offset).every((c) => c.named());
    });
  });
  readonly bars = computed(() => this.selected() < 0);
  readonly active = openMark<string>();

  ngAfterViewInit() {
    this.observer.observe(this.tree().nativeElement);
  }
  ngOnDestroy() {
    this.observer.disconnect();
  }
}
