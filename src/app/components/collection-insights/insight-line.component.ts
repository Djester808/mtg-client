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
  NgZone,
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
            [class.skip]="!countPositions()[$index]"
            [style.translate]="countPositions()[$index]"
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
  readonly countPositions = signal<(string | undefined)[]>([]);
  readonly axisStride = signal(1);
  private readonly zone = inject(NgZone);
  private readonly plot = viewChild<ElementRef<HTMLElement>>('plot');
  constructor() {
    effect((cleanup) => {
      // Remeasure after a data refresh even when the card's width stayed fixed.
      const n = this.points().length;
      const plot = this.plot()?.nativeElement;
      if (!plot) return;
      // zone.js does not patch ResizeObserver: without this nothing renders the new places.
      const observer = new ResizeObserver(() => this.zone.run(() => this.fit(plot, n)));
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

    const stride = step('.axis');
    this.axisStride.set(stride);
    const occupied = Array.from(plot.querySelectorAll('.axis'))
      .filter((_, i) => (n - 1 - i) % stride === 0)
      .map((e) => e.getBoundingClientRect());
    const rect = plot.getBoundingClientRect();
    const dots = this.points().map((p) => ({
      x: rect.left + (p.x * rect.width) / 100,
      y: rect.top + (p.y * rect.height) / 100,
    }));
    const counts = plot.querySelectorAll('.count');
    const positions: (string | undefined)[] = [];
    // Reserve both endpoints before fitting optional labels, newest first.
    const place = (i: number, edge: boolean) => {
      const { width, height } = counts[i].getBoundingClientRect();
      const { x, y } = dots[i];
      // Match the horizontal clamp in .count, independent of the previous translate.
      const start = Math.max(rect.left + 8, Math.min(x - width / 2, rect.right - 8 - width));
      const tryAt = (dx: number, dy: number) => {
        const box = new DOMRect(start + dx, y + dy - height - 10, width, height);
        if (
          occupied.some(
            (r) =>
              r.left < box.right + 2 &&
              r.right > box.left - 2 &&
              r.top < box.bottom + 2 &&
              r.bottom > box.top - 2,
          )
        )
          return false;
        const distance = (p: (typeof dots)[number]) =>
          Math.hypot(
            Math.max(0, box.left - p.x, p.x - box.right),
            Math.max(0, box.top - p.y, p.y - box.bottom),
          );
        if (dots.some((p, j) => j !== i && distance(p) <= distance(dots[i]) + 0.1)) return false;
        // Clip each segment to the label width, allowing for the 2px stroke.
        for (let j = 1; j < n; j++) {
          const a = dots[j - 1],
            b = dots[j];
          const left = Math.max(a.x, box.left - 2),
            right = Math.min(b.x, box.right + 2);
          if (left > right) continue;
          const at = (u: number) => a.y + ((b.y - a.y) * (u - a.x)) / (b.x - a.x);
          if (
            Math.min(at(left), at(right)) <= box.bottom + 2 &&
            Math.max(at(left), at(right)) >= box.top - 2
          )
            return false;
        }
        occupied.push(box);
        positions[i] = dx + 'px ' + dy + 'px';
        return true;
      };
      if (tryAt(0, 0) || tryAt(0, height + 20) || !edge) return;
      // Slide towards the outer margin while keeping the dot under the label.
      const direction = i === 0 ? -1 : 1;
      const room =
        i === 0
          ? Math.min(start - rect.left + 12, start + width - x)
          : Math.min(rect.right + 12 - start - width, x - start);
      for (let shift = 1; shift <= room; shift++) {
        if (tryAt(direction * shift, 0) || tryAt(direction * shift, height + 20)) return;
      }
      // A steep end segment can leave space beside the dot only. Start level
      // with it and keep the dot within the vertical span of the count.
      for (const left of [x - 8 - width, x + 8]) {
        if (left < rect.left - 12 || left + width > rect.right + 12) continue;
        const middle = 10 + height / 2;
        if (tryAt(left - start, middle)) return;
        for (let shift = 1; shift <= height / 2; shift++) {
          if (tryAt(left - start, middle - shift) || tryAt(left - start, middle + shift)) return;
        }
      }
    };
    if (n) place(0, true);
    if (n > 1) place(n - 1, true);
    for (let i = n - 2; i > 0; i--) place(i, false);
    this.countPositions.set(positions);
  }
}
