import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PriceHistoryChartComponent } from './price-history-chart.component';
import { PricePointDto } from '../../models/card.models';
import { formatDay } from '../../utils/price-chart';

function day(date: string, prices: Partial<PricePointDto> = {}): PricePointDto {
  return {
    date,
    usd: null,
    usdFoil: null,
    usdEtched: null,
    eur: null,
    eurFoil: null,
    tix: null,
    ...prices,
  };
}

describe('PriceHistoryChartComponent table', () => {
  let fixture: ComponentFixture<PriceHistoryChartComponent>;

  function render(points: PricePointDto[]): HTMLElement {
    fixture.componentRef.setInput('points', points);
    fixture.componentRef.setInput('view', 'table');
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  function headers(el: HTMLElement): string[] {
    return Array.from(el.querySelectorAll('thead th')).map((th) => th.textContent!.trim());
  }

  function firstRow(el: HTMLElement): string[] {
    return Array.from(el.querySelectorAll('tbody tr:first-child td')).map((td) =>
      td.textContent!.trim(),
    );
  }

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [PriceHistoryChartComponent] });
    fixture = TestBed.createComponent(PriceHistoryChartComponent);
  });

  it('keeps the card modal wording when the host passes no labels', () => {
    fixture.componentRef.setInput('points', []);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.chart-empty')!.textContent!.trim()).toBe(
      'No price history recorded yet. Prices are captured daily once a card is in a collection.',
    );

    render([day('2026-12-01', { usd: 1 }), day('2026-12-02', { usd: 2 })]);
    fixture.componentRef.setInput('view', 'chart');
    fixture.detectChanges();
    expect(el.querySelector('svg.chart-svg')!.getAttribute('aria-label')).toBe('Price history');
  });

  it('shows one day as a dated message in chart view and a row in table view', () => {
    const first = day('2026-12-01T00:00:00Z', { usd: 1, usdFoil: 2 });
    const date = formatDay(first.date, true);
    const el = render([first]);
    expect(el.querySelectorAll('table tbody tr').length).toBe(1);
    expect(firstRow(el)).toEqual([date, '$1.00', '$2.00']);
    expect(el.textContent).not.toContain('is recorded in this range');

    fixture.componentRef.setInput('view', 'chart');
    fixture.detectChanges();
    expect(el.textContent?.trim()).toBe(
      `Only ${date} is recorded in this range. The chart needs two days.`,
    );
    expect(el.querySelector('svg.chart-svg')).toBeNull();
    expect(el.querySelector('.chart-legend')).toBeNull();
  });

  it('draws the lines and legend without the message at two days', () => {
    fixture.componentRef.setInput('points', [
      day('2026-12-01', { usd: 1, usdFoil: 2 }),
      day('2026-12-02', { usd: 2, usdFoil: 3 }),
    ]);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelectorAll('svg.chart-svg path[fill="none"]').length).toBe(2);
    expect(el.querySelector('.chart-legend')).not.toBeNull();
    expect(el.textContent).not.toContain('is recorded in this range');
  });

  it('writes the empty message in upright 12 px body text (MtgEngine#435)', () => {
    fixture.componentRef.setInput('points', []);
    fixture.detectChanges();
    const style = getComputedStyle(
      (fixture.nativeElement as HTMLElement).querySelector('.chart-empty')!,
    );
    expect(style.fontSize).toBe('12px');
    expect(style.fontStyle).toBe('normal');
  });

  it('lists only the non-foil column for a plain printing', () => {
    const el = render([day('2026-12-01T00:00:00Z', { usd: 1.25, eur: 1 })]);
    expect(headers(el)).toEqual(['Date', 'Non-foil']);
  });

  it('groups thousands in every price column of the table', () => {
    const points = [day('2026-12-01', { usd: 1943, usdFoil: 2500, eurFoil: 1800 })];
    expect(firstRow(render(points)).slice(1)).toEqual(['$1,943', '$2,500', '€1,800']);
  });

  it('adds etched and EUR foil columns when the printing has those prices', () => {
    const el = render([
      day('2026-12-01T00:00:00Z', { usd: 1, usdFoil: 2, usdEtched: 7.5, eurFoil: 3.25 }),
    ]);
    expect(headers(el)).toEqual(['Date', 'Non-foil', 'Foil', 'Etched', 'EUR foil']);
    expect(firstRow(el).slice(1)).toEqual(['$1.00', '$2.00', '$7.50', '€3.25']);
  });

  it('drops the non-foil column for an etched-only printing', () => {
    const el = render([day('2026-12-01T00:00:00Z', { usdEtched: 7.5 })]);
    expect(headers(el)).toEqual(['Date', 'Etched']);
  });

  it('marks a missing day for a shown column with a dash', () => {
    const el = render([
      day('2026-12-01T00:00:00Z', { usd: 1 }),
      day('2026-12-02T00:00:00Z', { usd: 1, usdFoil: 2 }),
    ]);
    expect(firstRow(el)[2]).toBe('—');
  });

  it('dates every row with its year, so a one-year range is unambiguous', () => {
    const el = render([
      day('2025-12-15T00:00:00Z', { usd: 1 }),
      day('2026-12-15T00:00:00Z', { usd: 2 }),
    ]);
    const dates = Array.from(el.querySelectorAll('tbody tr td:first-child')).map((td) =>
      td.textContent!.trim(),
    );
    expect(dates[0]).toContain('2025');
    expect(dates[1]).toContain('2026');
    expect(dates[0]).not.toEqual(dates[1]);
  });
});

describe('PriceHistoryChartComponent sizing (#336)', () => {
  let fixture: ComponentFixture<PriceHistoryChartComponent>;
  let host: HTMLElement;

  const month = Array.from({ length: 30 }, (_, i) =>
    day(`2026-11-${String(i + 1).padStart(2, '0')}T00:00:00Z`, { usd: 1 + i / 10, usdFoil: 4 }),
  );

  /** The observer fires after layout and re-renders on the frame after; three frames is past both. */
  const frame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));
  const settle = async () => {
    await frame();
    await frame();
    await frame();
  };

  async function renderAt(width: number, points = month): Promise<SVGSVGElement> {
    host.style.width = `${width}px`;
    fixture.componentRef.setInput('points', points);
    fixture.detectChanges();
    await settle();
    fixture.detectChanges();
    return fixture.nativeElement.querySelector('svg.chart-svg');
  }

  /** The size a reader sees: the CSS font size times the svg's scale from viewBox to screen. */
  function renderedFontPx(svg: SVGSVGElement, text: Element): number {
    const scale = svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
    return parseFloat(getComputedStyle(text).fontSize) * scale;
  }

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [PriceHistoryChartComponent] });
    fixture = TestBed.createComponent(PriceHistoryChartComponent);
    host = fixture.nativeElement as HTMLElement;
    document.body.appendChild(host);
  });

  afterEach(() => host.remove());

  it('sizes the viewBox to the host width so svg units are css pixels', async () => {
    const svg = await renderAt(300);
    expect(svg.viewBox.baseVal.width).toBe(300);
    expect(svg.getBoundingClientRect().width).toBe(300);

    const fractional = await renderAt(400.6);
    expect(fractional.viewBox.baseVal.width).toBe(400);

    const wide = await renderAt(700);
    expect(wide.viewBox.baseVal.width).toBe(700);
  });

  it('renders every axis and end label at 11px or more on a phone-width card', async () => {
    const svg = await renderAt(300);
    const labels = Array.from(svg.querySelectorAll('text'));
    expect(labels.length).toBeGreaterThan(5);
    for (const label of labels) {
      expect(renderedFontPx(svg, label)).withContext(label.textContent!).toBeGreaterThanOrEqual(11);
    }
  });

  // MtgEngine#556 review: the user's text size reaches the chart, so at 200% the latest values
  // move inside the plot instead of running past the right edge on a phone.
  it('keeps the end labels inside the chart at 200% text', async () => {
    host.style.setProperty('--text-scale', '2');
    const svg = await renderAt(276);
    const right = svg.getBoundingClientRect().right;
    const ends = Array.from(svg.querySelectorAll('.chart-end-label text'));
    expect(ends.length).toBe(2);
    for (const end of ends) {
      expect(end.getAttribute('text-anchor')).toBe('end');
      expect(end.getBoundingClientRect().right).toBeLessThanOrEqual(right);
    }
  });

  it('refits a single price line when only the text size changes', async () => {
    host.style.width = '331px';
    fixture.componentRef.setInput('points', [
      day('2026-11-29', { usd: 99 }),
      day('2026-11-30', { usd: 101 }),
    ]);
    fixture.detectChanges();
    await settle();
    const chart = fixture.componentInstance;
    const normal = chart.model.plot.x;
    host.style.setProperty('--text-scale', '2');
    await settle();
    expect(chart.model.plot.x).toBeGreaterThan(normal);
    host.style.setProperty('--text-scale', '1');
    await settle();
    expect(chart.model.plot.x).toBe(normal);
  });

  it('keeps neighbouring date labels apart at the narrowest width', async () => {
    const svg = await renderAt(240);
    const dates = Array.from(svg.querySelectorAll('.chart-axis-text text[text-anchor="middle"]'))
      .map((t) => t.getBoundingClientRect())
      .sort((a, b) => a.left - b.left);
    expect(dates.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < dates.length; i++) {
      expect(dates[i].left).toBeGreaterThan(dates[i - 1].right);
    }
  });

  it('keeps its last width while the host is hidden', async () => {
    await renderAt(300);
    host.style.display = 'none';
    await settle();
    expect(fixture.componentInstance.model.width).toBe(300);
  });

  function openTooltip(svg: SVGSVGElement, pointerType: string): void {
    const box = svg.getBoundingClientRect();
    svg.dispatchEvent(
      new PointerEvent('pointermove', {
        pointerType,
        clientX: box.right - 8,
        clientY: box.top + 50,
      }),
    );
    fixture.detectChanges();
    expect(host.querySelector('.chart-tooltip')).not.toBeNull();
  }

  it('refits Insights on a whole-pixel height change and keeps the tooltip on a fraction', async () => {
    host.style.boxSizing = 'content-box';
    host.style.height = '300px';
    host.style.setProperty('--text-scale', '1');
    fixture.componentRef.setInput('insights', true);
    const svg = await renderAt(375, [day('2026-12-01', { usd: 1 }), day('2026-12-02', { usd: 2 })]);
    const line = () => svg.querySelector('path[fill="none"]')!.getAttribute('d');
    expect(svg.getAttribute('viewBox')).toBe('0 0 375 300');
    expect(line()).toBe('M47.00,276.00 L367.00,12.00');

    for (const [pointerType, height] of [
      ['mouse', 300],
      ['touch', 301],
    ] as const) {
      openTooltip(svg, pointerType);
      host.style.height = `${height}.75px`;
      await settle();
      expect(host.querySelector('.tooltip-value')?.textContent?.trim()).toBe('$2.00');

      host.style.height = `${height + 1}px`;
      await settle();
      expect(host.querySelector('.chart-tooltip')).toBeNull();
    }
    expect(svg.getAttribute('viewBox')).toBe('0 0 375 302');
    expect(line()).toBe('M47.00,278.00 L367.00,12.00');
  });

  it('keeps the tooltip open when only the height changes', async () => {
    const svg = await renderAt(300);
    openTooltip(svg, 'mouse');

    host.style.height = '400px';
    await settle();
    fixture.detectChanges();
    expect(host.querySelector('.chart-tooltip')).not.toBeNull();
  });

  it('drops a resize still waiting for its frame when destroyed', async () => {
    await renderAt(300);
    const chart = fixture.componentInstance;
    // Hold the frame scheduler so the destroy lands between the observer and its frame.
    let pending: FrameRequestCallback | null = null;
    spyOn(window, 'requestAnimationFrame').and.callFake((cb) => {
      pending = cb;
      return 42;
    });
    spyOn(window, 'cancelAnimationFrame').and.callFake((id) => {
      if (id === 42) pending = null;
    });
    host.style.width = '500px';
    for (let i = 0; i < 20 && !pending; i++) {
      await new Promise<void>((done) => setTimeout(done, 10));
    }
    expect(pending).withContext('the observer queued a render').not.toBeNull();

    fixture.destroy();
    (pending as FrameRequestCallback | null)?.(0);
    expect(chart.model.width).toBe(300);
  });

  it('stops following the host once destroyed', async () => {
    await renderAt(300);
    const chart = fixture.componentInstance;
    fixture.destroy();
    host.style.width = '500px';
    await settle();
    expect(chart.model.width).toBe(300);
  });
});
