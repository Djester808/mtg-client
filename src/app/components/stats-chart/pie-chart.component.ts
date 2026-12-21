import {
  Component,
  Input,
  ViewChild,
  ElementRef,
  AfterViewInit,
  OnChanges,
  OnDestroy,
  SimpleChanges,
  inject,
} from '@angular/core';
import { CommonModule, DOCUMENT } from '@angular/common';
import { motionReduced } from '../../shared/reorder-motion.directive';
import {
  Chart,
  DoughnutController,
  ArcElement,
  Tooltip,
  Legend,
  type ChartData,
  type ChartOptions,
} from 'chart.js';

Chart.register(DoughnutController, ArcElement, Tooltip, Legend);

export interface PieSlice {
  label: string;
  value: number;
  color: string;
  manaSymbol?: string;
}

@Component({
  selector: 'app-pie-chart',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="pc-wrap">
      <canvas #canvas></canvas>
    </div>
    <div class="pc-legend">
      <div
        class="pc-legend-row"
        *ngFor="let s of slices; let i = index; trackBy: trackSlice"
        [style.--i]="i"
      >
        <i
          *ngIf="s.manaSymbol"
          class="ms ms-cost ms-shadow pc-ms"
          [ngClass]="'ms-' + s.manaSymbol"
        ></i>
        <span *ngIf="!s.manaSymbol" class="pc-dot" [style.background]="s.color"></span>
        <span class="pc-label">{{ s.label }}</span>
        <span class="pc-pct">{{ pct(s.value) }}%</span>
      </div>
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .pc-wrap {
        width: 130px;
        margin: 0 auto 10px;
      }
      canvas {
        width: 100% !important;
        height: auto !important;
      }
      .pc-legend {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .pc-legend-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0 var(--space-2);
        font-size: calc(var(--type-min) * var(--text-scale, 1));
        animation: pc-fade-up 0.45s cubic-bezier(0.22, 1, 0.36, 1) both;
        animation-delay: calc(var(--i, 0) * 45ms);
      }
      @keyframes pc-fade-up {
        from {
          opacity: 0;
          transform: translateY(4px);
        }
      }
      .pc-dot {
        width: 8px;
        height: 8px;
        border-radius: 2px;
        flex-shrink: 0;
        /* Forced colours leave the canvas's arcs as painted, so their key keeps its colours too. */
        forced-color-adjust: none;
      }
      .pc-ms {
        font-size: calc(14px * var(--text-scale, 1));
        flex-shrink: 0;
      }
      .pc-label {
        /* Read whole: a long label wraps between words. Where one word and the share do not fit
           a line together ("Planeswalkers" at 200% text), the share drops under it, and only a
           word wider than the legend, less its dot and the gap, breaks. */
        flex: 1;
        max-width: calc(100% - 8px - var(--space-2));
        overflow-wrap: break-word;
        color: var(--text-dim);
      }
      .pc-pct {
        margin-left: auto;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
        color: var(--text-primary);
      }
    `,
  ],
})
export class PieChartComponent implements AfterViewInit, OnChanges, OnDestroy {
  @Input() slices: PieSlice[] = [];
  @ViewChild('canvas') canvasRef!: ElementRef<HTMLCanvasElement>;

  private readonly document = inject(DOCUMENT);
  private chart: Chart | null = null;
  /** Content signature of the last-rendered slices; see ngOnChanges. */
  private renderedSig = '';

  trackSlice(_: number, s: PieSlice): string {
    return s.label;
  }

  get total(): number {
    return this.slices.reduce((s, d) => s + d.value, 0) || 1;
  }

  pct(value: number): number {
    return Math.round((value / this.total) * 100);
  }

  ngAfterViewInit(): void {
    this.createChart();
  }

  ngOnChanges(_changes: SimpleChanges): void {
    // The parent rebuilds the slices array every change-detection pass (which mouse
    // movement triggers), so gate the animated chart update on the content actually
    // changing — updating on identity alone re-animated the doughnut continuously.
    const sig = this.sliceSig();
    if (sig === this.renderedSig) return;
    this.renderedSig = sig;
    if (this.chart) this.syncChart();
  }

  private sliceSig(): string {
    return this.slices.map((s) => `${s.label}:${s.value}:${s.color}`).join('|');
  }

  ngOnDestroy(): void {
    this.chart?.destroy();
  }

  private createChart(): void {
    const canvas = this.canvasRef?.nativeElement;
    if (!canvas) return;
    this.renderedSig = this.sliceSig();
    this.chart = new Chart(canvas, {
      type: 'doughnut',
      data: this.buildData(),
      options: this.buildOptions(),
    });
  }

  private syncChart(): void {
    if (!this.chart) return;
    this.chart.data = this.buildData();
    // Animated update: arcs glide to their new angles instead of snapping.
    this.chart.update();
  }

  private buildData(): ChartData<'doughnut'> {
    return {
      labels: this.slices.map((s) => s.label),
      datasets: [
        {
          data: this.slices.map((s) => s.value),
          backgroundColor: this.slices.map((s) => s.color),
          borderColor: 'rgba(0,0,0,0.4)',
          borderWidth: 1.5,
          hoverOffset: 4,
        },
      ],
    };
  }

  private buildOptions(): ChartOptions<'doughnut'> {
    return {
      responsive: true,
      maintainAspectRatio: true,
      cutout: '40%',
      // Sweep the arcs in on creation, close to the app's shared decelerating ease. The canvas is
      // out of reach of the stylesheet's reduced-motion rule, so it asks for itself.
      animation: motionReduced(this.document)
        ? false
        : { animateRotate: true, animateScale: false, duration: 650, easing: 'easeOutQuint' },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (ctx) => {
              const total = (ctx.dataset.data as number[]).reduce((a, b) => a + b, 0) || 1;
              const pct = Math.round(((ctx.raw as number) / total) * 100);
              return ` ${ctx.label}: ${ctx.raw} (${pct}%)`;
            },
          },
        },
      },
    };
  }
}
