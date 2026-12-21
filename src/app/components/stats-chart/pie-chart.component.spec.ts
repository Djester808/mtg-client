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
});
