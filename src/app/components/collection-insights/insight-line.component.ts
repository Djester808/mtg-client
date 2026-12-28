import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  signal,
  viewChild,
  effect,
  input,
} from '@angular/core';
import { ChartGroupDirective, ChartMarkDirective } from './chart-actions';
import { openMark } from '../stats-chart/chart-mark';
import { linePoints } from '../../services/collection-insights.service';

@Component({
  selector: 'app-insight-line',
  standalone: true,
  imports: [ChartMarkDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="plot" #plot [style.min-width.px]="points().length * 24">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        @for (y of [0, 25, 50, 75, 100]; track y) {
          <line x1="0" x2="100" [attr.y1]="y" [attr.y2]="y" />
        }
        @if (points().length > 1) {
          <polyline [attr.points]="path()" />
        }
      </svg>
      @for (p of points(); track p.label) {
        <div
          [appMark]="p"
          [index]="$index"
          [attr.aria-label]="p.name"
          [style.left.%]="p.x"
          [style.top.%]="p.y"
          [style.width.%]="100 / points().length"
          (focus)="active.set(p.label)"
          (blur)="active.set(null)"
          (pointerenter)="active.set(p.label)"
          (pointerleave)="active.set(null)"
          (keydown.escape)="active.set(null)"
        >
          <span class="dot"></span>
          <span
            class="count"
            [class.skip]="
              !$first && !$last && ($index < stride() || ($count - 1 - $index) % stride() !== 0)
            "
            [style.margin-bottom.px]="lift()[$index]"
            [style.--x]="p.x / 100"
            >{{ p.count }}</span
          >
        </div>
        <span
          class="axis"
          aria-hidden="true"
          [style.left.%]="p.x"
          [style.--x]="p.x / 100"
          [class.skip]="($count - 1 - $index) % axisStride() !== 0"
          >{{ p.label }}</span
        >
        @if (active() === p.label) {
          <span role="tooltip" [style.left.%]="p.x" [style.top.%]="p.y" [style.--x]="p.x / 100"
            >{{ p.label }} · {{ p.count }}</span
          >
        }
      }
    </div>
    @if (running()) {
      <span class="caption">Added in the last 12 months</span>
    }
  `,
  styleUrls: ['./insight-line.component.scss'],
})
export class InsightLineComponent {
  private readonly section = inject(ChartGroupDirective).section;
  readonly running = computed(() => this.section().title === 'Cards added');
  readonly copies = input<number>();
  readonly points = computed(() => linePoints(this.section(), this.running(), this.copies()));
  readonly path = computed(() =>
    this.points()
      .map((p) => p.x + ',' + p.y)
      .join(' '),
  );
  readonly active = openMark<string>();
  readonly lift = signal<number[]>([]);
  readonly stride = signal(1);
  readonly axisStride = signal(1);
  private readonly plot = viewChild<ElementRef<HTMLElement>>('plot');
  constructor() {
    effect((cleanup) => {
      // Remeasure after a data refresh even when the card's width stayed fixed.
      const n = this.points().length;
      const plot = this.plot()?.nativeElement;
      if (!plot) return;
      const observer = new ResizeObserver(() => this.fit(plot, n));
      observer.observe(plot);
      cleanup(() => observer.disconnect());
    });
  }
  private fit(plot: HTMLElement, n: number) {
    const slot = plot.clientWidth / n;
    const step = (selector: string) => {
      const widest = Math.max(
        ...Array.from(plot.querySelectorAll<HTMLElement>(selector), (el) => el.offsetWidth),
      );
      // Account for the edge label moving inwards to keep its text inside the card.
      const inset = Math.max(0, (widest - slot) / 2 + 8);
      return Math.ceil((widest + inset + 4) / slot);
    };

    // A clamped edge label can span more than one segment. Find the highest
    // point under its width, leaving clearance for the stroke and nearby dots.
    const rect = plot.getBoundingClientRect();
    const points = this.points();
    const counts = Array.from(plot.querySelectorAll('.count'));
    this.lift.set(
      counts.map((count, i) => {
        const box = count.getBoundingClientRect();
        const left = ((box.left - rect.left - 4) * 100) / rect.width;
        const right = ((box.right - rect.left + 4) * 100) / rect.width;
        let high = points[i].y;
        for (let j = 1; j < points.length; j++) {
          const a = points[j - 1],
            b = points[j];
          if (b.x < left || a.x > right) continue;
          const x = b.y < a.y ? Math.min(b.x, right) : Math.max(a.x, left);
          high = Math.min(high, a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x));
        }
        return Math.max(0, Math.ceil(((points[i].y - high) * rect.height) / 100) - 5);
      }),
    );
    this.stride.set(step('.count'));
    this.axisStride.set(step('.axis'));
  }
}
