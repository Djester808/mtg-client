import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PriceHistoryChartComponent } from './price-history-chart.component';
import { PricePointDto } from '../../models/card.models';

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

    render([day('2026-12-01T00:00:00Z', { usd: 1 })]);
    fixture.componentRef.setInput('view', 'chart');
    fixture.detectChanges();
    expect(el.querySelector('svg.chart-svg')!.getAttribute('aria-label')).toBe('Price history');
  });

  it('lists only the non-foil column for a plain printing', () => {
    const el = render([day('2026-12-01T00:00:00Z', { usd: 1.25, eur: 1 })]);
    expect(headers(el)).toEqual(['Date', 'Non-foil']);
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
