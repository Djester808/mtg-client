import { TestBed } from '@angular/core/testing';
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

  const draw = (...labels: string[]) => {
    const fixture = TestBed.createComponent(PieChartComponent);
    host.appendChild(fixture.nativeElement);
    fixture.componentRef.setInput(
      'slices',
      labels.map((label) => ({ label, value: 3, color: 'var(--chart-bar)' })),
    );
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  it('keeps the Deck Stats donut and legend compact at drawer and phone widths', () => {
    draw('Land', 'Instant', 'Creature');
    for (const width of [267, 343]) {
      host.style.width = width + 'px';
      const rows = host.querySelectorAll<HTMLElement>('.pc-legend-row');
      expect(host.querySelector('svg')!.getBoundingClientRect().width).toBe(128);
      expect(rows[1].offsetTop - rows[0].offsetTop).toBe(23);
      const master = 130 + 10 + 3 * 23 - 4;
      expect(Math.abs(host.clientHeight / master - 1)).toBeLessThan(0.08);
    }
  });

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

  it('draws the full circle and names the count and share even with motion reduced', () => {
    root.classList.add('reduce-motion');
    const el = draw('Creatures');
    expect(el.querySelector('svg circle')?.getAttribute('stroke-dasharray')).toBe('100 0');
    expect(el.querySelector('.pc-total')?.textContent?.trim()).toBe('3');
    const row = el.querySelector<HTMLElement>('.pc-legend-row')!;
    expect(row.getAttribute('aria-label')).toBe('Creatures, 3, 100%');
    expect(row.tabIndex).toBe(0);
    expect(el.getAnimations({ subtree: true })).toEqual([]);
  });

  // One copy of 12,344 is neither nothing nor everything (MtgEngine#837).
  it('shows a tiny share as under 1% and the rest as over 99%', () => {
    const fixture = TestBed.createComponent(PieChartComponent);
    fixture.componentRef.setInput('slices', [
      { label: 'Blue', value: 12343, color: 'var(--chart-bar)' },
      { label: 'Green', value: 1, color: 'var(--chart-bar)' },
    ]);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(Array.from(el.querySelectorAll('.pc-pct'), (e) => e.textContent)).toEqual([
      '>99%',
      '<1%',
    ]);
  });

  function rings(outer: number[], inner: number[]) {
    const fixture = TestBed.createComponent(PieChartComponent);
    const slices = (values: number[]) =>
      values.map((value, i) => ({ label: 'c' + i, value, color: 'var(--chart-bar)' }));
    fixture.componentRef.setInput('slices', slices(outer));
    fixture.componentRef.setInput('inner', slices(inner));
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const drawn = (ring: string) =>
      Array.from(
        el.querySelectorAll('circle.' + ring),
        (c) => +c.getAttribute('stroke-dasharray')!.split(' ')[0],
      );
    return { el, outer: drawn('outer'), inner: drawn('inner') };
  }

  it('draws two rings with no legend and no number in the middle when given an inner one', () => {
    const { el, outer, inner } = rings([1, 1], [2]);
    expect(outer.length).toBe(2);
    expect(inner).toEqual([100]);
    expect(el.querySelector('.pc-legend')).toBeNull();
    expect(el.querySelector('.pc-center')).toBeNull();
  });

  it('keeps a very small share of a ring wide enough to see, taking the room from the rest', () => {
    const { outer } = rings([999, 1], [1]);
    // 1.5 of 100, less the seam: 0.1% alone would draw 0.075.
    expect(outer[1]).toBeCloseTo(1.5 - 1.5 / 4, 2);
    expect(outer[0]).toBeCloseTo(98.5 - 0.6, 2);
  });

  it('draws the only ring at the outer size when the other side is empty', () => {
    const { el, outer, inner } = rings([], [3]);
    expect(outer).toEqual([]);
    expect(inner).toEqual([100]);
    expect(el.querySelector('circle')!.getAttribute('r')).toBe('76');
  });

  it('lines up the numbers and shares of a breakdown legend at their right, evenly apart', () => {
    host.style.width = '400px';
    const fixture = TestBed.createComponent(PieChartComponent);
    const el = fixture.nativeElement as HTMLElement;
    el.setAttribute('breakdown', '');
    host.appendChild(el);
    fixture.componentRef.setInput('breakdown', '');
    fixture.componentRef.setInput('slices', [
      { label: 'Regular', value: 12343, color: 'var(--chart-bar)' },
      { label: 'Foil', value: 1, color: 'var(--chart-bar)' },
      { label: 'Etched', value: 1, color: 'var(--chart-bar)' },
    ]);
    fixture.detectChanges();
    const ink = (selector: string) =>
      Array.from(el.querySelectorAll(selector), (node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return range.getBoundingClientRect();
      });
    const counts = ink('.pc-count');
    const shares = ink('.pc-pct');
    for (const column of [counts, shares])
      expect(new Set(column.map((r) => Math.round(r.right))).size).toBe(1);
    // The widest share keeps a clear gap from the numbers.
    const gap = Math.min(...shares.map((r) => r.left)) - counts[0].right;
    expect(Math.round(gap)).toBe(8);
  });
});

// Moved from the stats chart's own floor checks when it stopped drawing pies (MtgEngine#1159).
describe('PieChartComponent text floor', () => {
  for (const scale of [1, 2])
    it(`draws its labels and shares at the floor at ${scale * 100}% text`, () => {
      const host = document.body.appendChild(document.createElement('div'));
      host.style.setProperty('--text-scale', String(scale));
      const fixture = TestBed.createComponent(PieChartComponent);
      host.appendChild(fixture.nativeElement);
      fixture.componentRef.setInput('slices', [{ label: 'Creatures', value: 31, color: 'red' }]);
      fixture.detectChanges();
      const sizes = ['.pc-total', '.pc-label', '.pc-count', '.pc-pct'].map(
        (c) => getComputedStyle(host.querySelector(c)!).fontSize,
      );
      host.remove();
      // The ring's total is twice the floor, up to 26 px.
      const total = scale === 1 ? '24px' : '26px';
      expect(sizes).toEqual([total, ...Array(3).fill(`${12 * scale}px`)]);
    });
});
