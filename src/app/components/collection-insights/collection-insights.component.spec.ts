import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { CollectionInsightsComponent } from './collection-insights.component';
import { CollectionInsight } from '../../services/collection-insights.service';
import { UiPreferencesService } from '../../services/ui-preferences.service';

// The binder's Insights panel (MtgEngine#427, #435), laid out by the real stylesheet in a
// real browser. Only the value-history request is faked.
describe('CollectionInsightsComponent', () => {
  let fixture: ComponentFixture<CollectionInsightsComponent>;
  let http: HttpTestingController;

  const titles = [
    'Mana curve',
    'Colors',
    'Types',
    'Rarity',
    'Sets',
    'Finish',
    'Color identity',
    'Most valuable',
    'Movers since added',
    'Acquisitions',
  ];
  const chart = (title: string, labels = ['A', 'B', 'C', 'D', 'E', 'F']): CollectionInsight => ({
    title,
    points: labels.map((label, i) => ({ label, value: i + 1 })),
    max: labels.length,
  });

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const panel = (): HTMLElement => el().querySelector('.collection-insights')!;
  const cards = (): HTMLElement[] => Array.from(el().querySelectorAll('article'));
  const lefts = (): number[] => [
    ...new Set(cards().map((c) => Math.round(c.getBoundingClientRect().left))),
  ];

  function render(width: number, summary: CollectionInsight[], collectionId: string | null = null) {
    el().style.width = `${width}px`;
    fixture.componentRef.setInput('cards', []);
    fixture.componentRef.setInput('summary', summary);
    fixture.componentRef.setInput('collectionId', collectionId);
    fixture.detectChanges();
    if (collectionId) {
      http.expectOne((r) => r.url.endsWith('/value-history')).flush([]);
      fixture.detectChanges();
    }
  }

  /** The label column of each row of one chart, as a reader hears it. */
  function rowLabels(title: string): { text: string; symbols: string[] }[] {
    const card = cards().find((c) => c.querySelector('h3')!.textContent!.trim() === title)!;
    return Array.from(card.querySelectorAll('.insight-label > span')).map((span) => ({
      text: span.textContent!.trim(),
      symbols: Array.from(span.querySelectorAll('i.ms[aria-hidden="true"]')).map(
        (i) => Array.from(i.classList).filter((c) => !/^ms(-cost|-shadow)?$/.test(c))[0],
      ),
    }));
  }

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [CollectionInsightsComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    const preferences = TestBed.inject(UiPreferencesService);
    preferences.state.set({ ...preferences.state(), hideCollectionValue: false });
    fixture = TestBed.createComponent(CollectionInsightsComponent);
  });

  afterEach(() => {
    http.verify();
    localStorage.clear();
  });

  it('stacks every chart in one column on a 375 px phone, with no scroller on either axis', () => {
    render(
      375,
      titles.map((t) => chart(t)),
    );

    expect(cards().length).toBe(10);
    expect(lefts().length).toBe(1);
    const p = panel();
    expect(p.scrollWidth).toBeLessThanOrEqual(p.clientWidth);
    expect(p.scrollHeight).toBeLessThanOrEqual(p.clientHeight);
    for (const c of cards()) {
      expect(c.getBoundingClientRect().right).toBeLessThanOrEqual(p.getBoundingClientRect().right);
      expect(c.scrollHeight).toBeLessThanOrEqual(c.clientHeight);
    }
  });

  it('fills a 1280 px panel with four columns, in reading order', () => {
    render(
      1280,
      titles.map((t) => chart(t)),
    );

    expect(lefts().length).toBe(4);
    const order = cards().map((c) => c.querySelector('h3')!.textContent!.trim());
    expect(order).toEqual(titles);
    const tops = cards().map((c) => Math.round(c.getBoundingClientRect().top));
    expect(tops[3]).toBe(tops[0]);
    expect(tops[4]).toBeGreaterThan(tops[0]);
    expect(panel().scrollWidth).toBeLessThanOrEqual(panel().clientWidth);
  });

  it('gives Value over time two columns once two fit, and one column on a phone', () => {
    const widthOf = (c: HTMLElement) => Math.round(c.getBoundingClientRect().width);

    render(608, [chart('Types')], 'col-1');
    const [value, types] = cards();
    expect(value.classList).toContain('value-over-time');
    expect(widthOf(value)).toBe(2 * widthOf(types) + 16);

    el().style.width = '607px';
    expect(widthOf(value)).toBe(widthOf(types));
  });

  it('draws each colour once as its symbol beside its name, never beside its letter', () => {
    render(375, [
      chart('Colors', ['B', 'Multicolor', 'Colorless', 'Other']),
      chart('Color identity', ['WU', 'BGUW', 'G', 'WW', 'Other']),
      chart('Rarity', ['B']),
    ]);

    expect(rowLabels('Colors')).toEqual([
      { text: 'Black', symbols: ['ms-b'] },
      { text: 'Multicolor', symbols: ['ms-multicolor'] },
      { text: 'Colorless', symbols: ['ms-c'] },
      { text: 'Other', symbols: [] },
    ]);
    expect(rowLabels('Color identity')).toEqual([
      { text: 'White, Blue', symbols: ['ms-w', 'ms-u'] },
      // Scryfall sends an identity in any order; the row reads in the game's WUBRG order.
      { text: 'White, Blue, Black, Green', symbols: ['ms-w', 'ms-u', 'ms-b', 'ms-g'] },
      { text: 'Green', symbols: ['ms-g'] },
      // Not a colour label: a repeated letter stays text.
      { text: 'WW', symbols: [] },
      { text: 'Other', symbols: [] },
    ]);
    // Only the two colour charts read labels as colours.
    expect(rowLabels('Rarity')).toEqual([{ text: 'B', symbols: [] }]);
  });
});
