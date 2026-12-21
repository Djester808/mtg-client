import { TestBed } from '@angular/core/testing';
import { Chart } from 'chart.js';
import { PieChartComponent } from './pie-chart.component';

describe('PieChartComponent', () => {
  const root = document.documentElement;
  let host: HTMLElement;

  beforeEach(() => {
    host = document.body.appendChild(document.createElement('div'));
    host.style.width = '120px';
  });

  afterEach(() => {
    root.classList.remove('reduce-motion');
    host.remove();
  });

  const draw = (label: string) => {
    const fixture = TestBed.createComponent(PieChartComponent);
    host.appendChild(fixture.nativeElement);
    fixture.componentRef.setInput('slices', [{ label, value: 3, color: '#22c55e' }]);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };
  const animation = (el: HTMLElement): unknown =>
    Chart.getChart(el.querySelector('canvas')!)!.config.options!.animation;

  // It ended in an ellipsis at the legend's edge (MtgEngine#731).
  for (const label of ['Legendary Enchantment Creature', 'Donaudampfschifffahrtsgesellschaft'])
    it(`reads "${label}" whole in a legend narrower than it`, () => {
      const text = draw(label).querySelector<HTMLElement>('.pc-label')!;
      expect(text.scrollWidth).toBeLessThanOrEqual(text.clientWidth);
      expect(text.clientHeight).toBeGreaterThan(20);
    });

  it('keeps a word in one piece, its share dropping under it where both do not fit a line', () => {
    // 120 px has room for the word (90 px in DejaVu Sans, 75 in Segoe UI) but not for the share too.
    const el = draw('Planeswalkers');
    const label = el.querySelector('.pc-label')!.getBoundingClientRect();
    const share = el.querySelector('.pc-pct')!.getBoundingClientRect();
    // The share is one line, so a label no taller than it is one line too.
    expect(label.height).toBe(share.height);
    expect(share.top).toBeGreaterThanOrEqual(label.bottom);
    expect(Math.round(share.right)).toBe(Math.round(el.getBoundingClientRect().right));
  });

  // The arcs are drawn on a canvas, which the stylesheet's reduced-motion rule does not reach.
  it('sweeps its arcs in, and draws them at once under reduced motion', () => {
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
      expect(animation(draw('Creatures'))).toEqual({
        animateRotate: true,
        animateScale: false,
        duration: 650,
        easing: 'easeOutQuint',
      });
    root.classList.add('reduce-motion');
    expect(animation(draw('Creatures'))).toBe(false);
  });
});
