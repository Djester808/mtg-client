import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { CollectionValueChartComponent } from './collection-value-chart.component';
import { CollectionValuePointDto } from '../../models/collection.models';
import { checkedAt, pressKey, radioGroup, radioStates, radios } from '../../testing/radio-group';
import { formatDay } from '../../utils/price-chart';

// The owner's value-over-time chart (MtgEngine#118). Only the network is faked: the real
// CollectionApiService builds the request and the real price-history chart draws what comes back.
describe('CollectionValueChartComponent', () => {
  let fixture: ComponentFixture<CollectionValueChartComponent>;
  let http: HttpTestingController;

  const url = '/api/collections/col-1/value-history';
  const rows: CollectionValuePointDto[] = [
    { date: '2026-12-01T00:00:00Z', valueUsd: 120.4, pricedCopies: 40 },
    { date: '2026-12-02T00:00:00Z', valueUsd: 131.6, pricedCopies: 41 },
  ];

  const text = (): string => (fixture.nativeElement as HTMLElement).textContent ?? '';
  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const range = (): HTMLElement => radioGroup(el(), 'Value history range');
  const rangeButton = (label: string): HTMLElement =>
    radios(range()).find((b) => b.textContent?.trim() === label)!;
  const expectDays = (days: number) =>
    http.expectOne((r) => r.url === url && r.params.get('days') === String(days));

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [CollectionValueChartComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(CollectionValueChartComponent);
    fixture.componentRef.setInput('collectionId', 'col-1');
    fixture.detectChanges();
  });

  afterEach(() => {
    http.verify();
    localStorage.clear();
  });

  it('asks for the last 90 days and labels the latest total above a two-day line', () => {
    expectDays(90).flush(rows);
    fixture.detectChanges();

    const svg = el().querySelector('svg.chart-svg');
    expect(svg?.getAttribute('aria-label')).toBe('Collection value over time');
    expect(svg?.querySelector('path')?.getAttribute('d')).toContain('L');
    expect(text()).not.toContain('is recorded in this range');
    expect(el().querySelector('.recorded-value')?.textContent?.trim()).toBe('$131.60');
    expect(el().querySelector('svg .chart-end-label text')).toBeNull();
    expect(radioStates(range())).toEqual(checkedAt(1, 3));
  });

  // MtgEngine#588: the range is one of N, so a radio group the arrows move through, wrapping.
  it('chooses a range with the arrow keys, wrapping from the first to the last', () => {
    expectDays(90).flush(rows);
    fixture.detectChanges();
    document.body.appendChild(el());
    try {
      rangeButton('30D').click();
      fixture.detectChanges();
      expectDays(30).flush(rows);
      rangeButton('30D').focus();
      pressKey('ArrowUp');
      fixture.detectChanges();
      expectDays(365).flush(rows);
      fixture.detectChanges();
      expect(document.activeElement).toBe(rangeButton('1Y'));
      expect(radioStates(range())).toEqual(checkedAt(2, 3));
    } finally {
      el().remove();
    }
  });

  it('labels the range buttons at the 13 px control size, above the 12 px floor (MtgEngine#435)', () => {
    expectDays(90).flush(rows);
    fixture.detectChanges();
    for (const label of ['30D', '90D', '1Y'])
      expect(getComputedStyle(rangeButton(label)).fontSize)
        .withContext(label)
        .toBe('13px');
  });

  it('switches to 30 days and back without refetching a range it already has', () => {
    expectDays(90).flush(rows);
    rangeButton('30D').click();
    fixture.detectChanges();
    expectDays(30).flush([rows[1]]);
    fixture.detectChanges();
    expect(radioStates(range())).toEqual(checkedAt(0, 3));
    expect(text()).toContain(`Only ${formatDay(rows[1].date, true)} is recorded in this range.`);

    rangeButton('90D').click();
    fixture.detectChanges();
    http.expectNone(url + '?days=90');
    expect(el().querySelector('.recorded-value')?.textContent?.trim()).toBe('$131.60');
    expect(text()).not.toContain('is recorded in this range');
    expect(el().querySelector('svg.chart-svg')).not.toBeNull();
  });

  it('keeps the one-day message while loading a wider range with older prices', () => {
    expectDays(90).flush([rows[1]]);
    fixture.detectChanges();
    const date = formatDay(rows[1].date, true);
    const message = `Only ${date} is recorded in this range. The chart needs two days.`;
    expect(text()).toContain(message);
    expect(text()).not.toMatch(/history starts/i);

    rangeButton('1Y').click();
    fixture.detectChanges();
    const year = expectDays(365);
    expect(text()).toContain(message);

    year.flush(rows);
    fixture.detectChanges();
    expect(text()).not.toMatch(/history starts/i);
    expect(text()).not.toContain('is recorded in this range');
    expect(el().querySelector('svg.chart-svg path')?.getAttribute('d')).toContain('L');
  });

  it('includes the starting year only across a UTC year boundary', () => {
    expectDays(90).flush(rows);
    rangeButton('1Y').click();
    expectDays(365).flush([
      { ...rows[0], date: '2025-12-23T00:00:00Z' },
      { ...rows[1], date: '2026-01-01T00:00:00Z' },
    ]);
    fixture.detectChanges();
    expect(el().querySelector('.change')?.textContent?.trim()).toMatch(/since Dec 23, 2025$/);
  });

  it('ignores a slow answer for a range the owner already left', () => {
    const slow = expectDays(90);
    rangeButton('1Y').click();
    expectDays(365).flush([rows[0]]);
    expect(slow.cancelled).toBeTrue();
    fixture.detectChanges();
    expect(el().querySelector('svg.chart-svg')).toBeNull();
    expect(el().querySelector('.recorded-value')?.textContent?.trim()).toBe('$120.40');
    expect(text()).toContain(`Only ${formatDay(rows[0].date, true)} is recorded in this range.`);
  });

  it('keeps the recorded total above the one-day message and lists the day in table view', () => {
    expectDays(90).flush([rows[0]]);
    fixture.detectChanges();
    const date = formatDay(rows[0].date, true);
    expect(el().querySelector('.recorded-value')?.textContent?.trim()).toBe('$120.40');
    expect(el().querySelector('.latest')?.textContent?.trim()).toBe('$120.40');
    const message = el().querySelector<HTMLElement>('.chart-empty')!;
    expect(message.textContent?.trim()).toBe(
      `Only ${date} is recorded in this range. The chart needs two days.`,
    );
    expect(getComputedStyle(message).paddingBlockStart).toBe('0px');
    expect(getComputedStyle(message).paddingBlockEnd).toBe('0px');
    expect(el().querySelector('svg.chart-svg')).toBeNull();
    expect(el().querySelector('.chart-legend')).toBeNull();

    el().querySelector<HTMLButtonElement>('button[aria-label="Show as table"]')!.click();
    fixture.detectChanges();
    expect(el().querySelectorAll('table tbody tr').length).toBe(1);
    const cells = Array.from(el().querySelectorAll('tbody td')).map((t) => t.textContent?.trim());
    expect(cells).toEqual([date, '$120']);
    expect(text()).not.toContain('is recorded in this range');
  });

  it('says when nothing has been recorded yet instead of drawing an empty plot', () => {
    expectDays(90).flush([]);
    fixture.detectChanges();

    expect(el().querySelector('svg.chart-svg')).toBeNull();
    expect(el().querySelector('.chart-empty')?.textContent?.trim()).toBe(
      'No value recorded yet. The first day appears within a few hours.',
    );
    expect(el().querySelector('.latest')).toBeNull();
  });

  it('reports a failed load and retries it on request', () => {
    expectDays(90).flush('boom', { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();
    const alert = el().querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('Value history could not be loaded.');

    const retry = alert!.querySelector('button')!;
    expect(retry.innerText).toBe('Try again');
    expect(getComputedStyle(retry).borderStyle).toBe('solid');
    retry.click();
    expectDays(90).flush(rows);
    fixture.detectChanges();
    expect(el().querySelector('[role="alert"]')).toBeNull();
    expect(el().querySelector('.recorded-value')?.textContent?.trim()).toBe('$131.60');
  });

  for (const [count, first, last, total, direction, triangle, change] of [
    [2, 812, 1148, '$1,148.00', 'Up', '▲', '$336.00'],
    [3, 12.42, 12.41, '$12.41', 'Down', '▼', '$0.01'],
    [3, 12.412, 12.414, '$12.41', '', '', 'No change'],
    [90, 0.99, 1, '$1.00', 'Up', '▲', '$0.01'],
  ] as const) {
    it('compares the endpoints of ' + count + ' days: ' + direction + ' ' + change, () => {
      expectDays(90).flush(
        Array.from({ length: count }, (_, i) => ({
          date: new Date(Date.UTC(2026, 8, 22 + i)).toISOString(),
          valueUsd: i === 0 ? first : i === count - 1 ? last : 900,
          pricedCopies: 3,
        })),
      );
      fixture.detectChanges();
      const latest = el().querySelector('.latest')!;
      expect(latest.querySelector('.recorded-value')?.textContent).toBe(total);
      const delta = latest.querySelector('.change')!;
      expect(delta.querySelector('[aria-hidden=true]')?.textContent ?? '').toBe(triangle);
      expect(delta.querySelector('.sr-only')?.textContent?.trim() ?? '').toBe(direction);
      expect(
        delta.textContent
          ?.replace(/[▲▼]|Up|Down/g, '')
          .replace(/\s+/g, ' ')
          .trim(),
      ).toBe(change + ' since Sep 22');
      expect(latest.lastElementChild?.textContent).toBe('includes cards you added');
      expect(latest.textContent).not.toContain('Recorded');
    });
  }

  it('names each range button for a screen reader', () => {
    expectDays(90).flush(rows);
    const buttons = radios(range());
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(['30D', '90D', '1Y']);
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
      '30 days',
      '90 days',
      '1 year',
    ]);
  });

  it('sends no second request when the active range is clicked while it loads', () => {
    rangeButton('90D').click();
    fixture.detectChanges();

    const sent = http.match((r) => r.url === url);
    expect(sent.length).toBe(1);
    expect(sent[0].cancelled).toBeFalse();
    sent[0].flush(rows);
  });

  it('dims the old chart while a new range loads, and not once a loaded range is back', () => {
    expectDays(90).flush(rows);
    fixture.detectChanges();
    const check = (change: string, opacity: string) => {
      const latest = el().querySelector('.latest')!;
      expect(getComputedStyle(latest).opacity).toBe(opacity);
      expect(el().querySelector('svg.chart-svg')!.classList.contains('is-loading')).toBe(
        opacity !== '1',
      );
      expect(latest.querySelector('.change')?.textContent?.trim()).toContain(change);
    };
    check('$11.20 since Dec 1', '1');
    rangeButton('30D').click();
    fixture.detectChanges();
    check('$11.20 since Dec 1', '0.45');
    expectDays(30).flush([{ ...rows[0], date: '2026-11-30', valueUsd: 140 }, rows[1]]);
    fixture.detectChanges();
    check('Down $8.40 since Nov 30', '1');

    rangeButton('90D').click();
    fixture.detectChanges();
    http.expectNone(url + '?days=90');
    check('$11.20 since Dec 1', '1');
  });

  it('cancels a pending request when the chart is destroyed', () => {
    const pending = expectDays(90);
    fixture.destroy();
    expect(pending.cancelled).toBeTrue();
  });

  it('can be destroyed before its first load starts', () => {
    const early = TestBed.createComponent(CollectionValueChartComponent);
    early.componentRef.setInput('collectionId', 'col-2');
    expect(() => early.destroy()).not.toThrow();
    expectDays(90).flush(rows);
  });

  it('returns from the table to the chart on a second toggle', () => {
    expectDays(90).flush(rows);
    const toggle = el().querySelector<HTMLButtonElement>('button[aria-label="Show as table"]')!;
    toggle.click();
    fixture.detectChanges();
    toggle.click();
    fixture.detectChanges();

    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(el().querySelector('table')).toBeNull();
    expect(el().querySelector('svg[aria-label="Collection value over time"]')).not.toBeNull();
  });

  it('lists every day with a Value column in the table view', () => {
    expectDays(90).flush(rows);
    const toggle = el().querySelector<HTMLButtonElement>('button[aria-label="Show as table"]')!;
    toggle.click();
    fixture.detectChanges();

    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    const headers = Array.from(el().querySelectorAll('th')).map((t) => t.textContent?.trim());
    expect(headers).toEqual(['Date', 'Value']);
    const cells = Array.from(el().querySelectorAll('tbody td')).map((t) => t.textContent?.trim());
    expect(cells).toContain('$120');
    expect(cells).toContain('$132');
  });
});
