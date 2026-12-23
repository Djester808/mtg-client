import { CardFilters } from '../../models/card-filters';
import { CollectionSetMenuService } from '../../collection/collection-detail/collection-set-menu.service';
import { signal } from '@angular/core';
import { BreakpointsService } from '../../shared/breakpoints.service';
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

  const el = (): HTMLElement => fixture.nativeElement;
  const titles = () =>
    Array.from(el().querySelectorAll('article h3'), (h) => h.textContent!.trim());
  const phone = signal(false);
  const chart = (title: string, labels = ['A', 'B']): CollectionInsight => ({
    title,
    points: labels.map((label) => ({ label, value: 2 })),
  });
  function render(summary: CollectionInsight[] | null, copies = 4) {
    fixture.componentRef.setInput('summary', summary);
    fixture.componentRef.setInput('copies', copies);
    fixture.detectChanges();
  }
  beforeEach(() => {
    phone.set(false);
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [CollectionInsightsComponent],
      providers: [
        {
          provide: CollectionSetMenuService,
          useValue: { name: (code: string) => (code === 'MAR' ? 'March' : code) },
        },
        { provide: BreakpointsService, useValue: { isPhone: phone } },
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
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

  it('names the set and rarity and only reports a known collection share', () => {
    const filters = new CardFilters();
    filters.selectSet('mar');
    filters.rarities.add('common');
    fixture.componentRef.setInput('actions', { filters });
    fixture.componentRef.setInput('count', 3);
    fixture.componentRef.setInput('rows', 3);
    render([], 8);
    const strip = el().querySelector('.chart-strip')!;
    expect(strip.querySelector('strong')!.textContent).toBe('Common · March');
    expect(strip.textContent).toContain('38% of this collection');
    fixture.componentRef.setInput('copies', undefined);
    fixture.detectChanges();
    expect(strip.textContent).not.toContain('%');
  });

  it('shows a single color in the strip and its bucket count in the ring', () => {
    const filters = new CardFilters();
    filters.toggleColor('U');
    fixture.componentRef.setInput('actions', { filters });
    render([{ ...chart('Color identity'), buckets: chart('Colors', ['U', 'G']).points }]);
    expect(el().querySelector('.chart-strip .ms-u')).not.toBeNull();
    expect(el().querySelector('.pc-center')!.textContent).toMatch(/2\s*of 4 cards/);
  });

  it('uses only the server summary and renders a single empty state', () => {
    fixture.componentRef.setInput('collectionId', 'id');
    for (const summary of [null, [], [{}], [chart('Mana curve', [])], [chart('Types')]]) {
      render(summary, 0);
      expect(titles()).toEqual([]);
      expect(el().querySelectorAll('[role=status]').length).toBe(1);
      expect(el().querySelector('.summary')?.textContent?.trim()).toBe(
        'Insights appear once cards are added.',
      );
    }
  });

  it('keeps an empty money chart beside an empty breakdown', () => {
    render([chart('Types', []), { title: 'Most valuable' }]);
    expect(titles()).toEqual(['Types', 'Most valuable']);
    expect(el().textContent).toContain('No priced cards yet.');
    expect(el().querySelector('[role=status]')).toBeNull();
  });

  it('shows the populated breakdown when another section has neither points nor buckets', () => {
    render([
      { title: 'Types' },
      { title: 'Color identity', buckets: chart('Colors', ['G', 'B']).points },
    ]);
    expect(titles()).toEqual(['Colors', 'Types']);
    expect(el().querySelector('.pc-wrap')?.textContent).toMatch(/4\s*cards/);
    expect(el().querySelector('[role=status]')).toBeNull();
  });

  it('says a populated binder has no summary, and still charts its value over time', () => {
    fixture.componentRef.setInput('collectionId', 'id');
    render([chart('Mana curve', [])], 5);
    http.expectOne((r) => r.url.includes('value-history')).flush([]);
    expect(el().querySelector('.summary[role=status]')?.textContent?.trim()).toBe(
      'No collection insights available.',
    );
    expect(titles()).toEqual(['Value over time']);
  });

  it('labels the donut total and emphasizes the shared answers', () => {
    render(
      [
        { ...chart('Color identity', ['B', 'G']), buckets: chart('Colors', ['B', 'G']).points },
        chart('Types', ['Creature']),
        chart('Rarity', ['rare']),
      ],
      4,
    );
    expect(el().querySelector('.pc-wrap')?.textContent).toMatch(/4\s*cards/);
    render([chart('Types', ['Creature']), chart('Rarity', ['rare'])], 2);
    expect(el().querySelector('.summary strong')?.textContent).toBe('rare creatures');
  });

  it('shows a signed full-width gain for a single penny', () => {
    render([{ title: 'Movers since added', max: 1, points: [{ label: 'Island', value: 0.01 }] }]);
    expect(el().querySelector('.insight-label strong')?.textContent?.trim()).toBe('+$0.01');
    expect(el().querySelector<HTMLElement>('.insight-track > div')?.style.width).toBe('100%');
  });

  it('keeps the identity symbols and set icons on older servers and omits missing lands', () => {
    render([
      chart('Colors', ['B', 'W']),
      chart('Color identity', ['GB', 'Colorless']),
      chart('Sets', ['HOB', 'Other']),
      chart('Mana curve', ['0', '3']),
    ]);
    expect(titles()).toEqual(['Colors', 'Mana curve', 'Sets']);
    expect(el().querySelectorAll('.ms-b, .ms-g, .ms-c').length).toBe(3);
    expect(el().querySelector('.sc-label')?.textContent?.trim()).toBe('Black, Green');
    expect(el().querySelectorAll('app-set-icon').length).toBe(1);
    expect(el().textContent).not.toContain('includes');
  });

  it('folds five charts on phones, remembers expansion and keeps the focused mark on refresh', () => {
    phone.set(true);
    const data = [
      chart('Types'),
      chart('Rarity'),
      chart('Finish'),
      chart('Most valuable'),
      chart('Movers since added'),
      chart('Sets'),
      chart('Acquisitions', ['2001-01', '2001-02']),
      { ...chart('Mana curve', ['0', '1']), lands: 2 },
      { ...chart('Color identity', ['G', 'B']), buckets: chart('Colors', ['G', 'B']).points },
    ];
    render(data);
    expect(titles()).toEqual(['Colors', 'Mana curve', 'Most valuable']);
    const toggle = el().querySelector<HTMLButtonElement>('button')!;
    expect(toggle.textContent).toContain('Show all charts (5 more)');
    toggle.click();
    fixture.detectChanges();
    expect(titles()).toEqual([
      'Movers since added',
      'Colors',
      'Mana curve',
      'Types',
      'Sets',
      'Rarity and finish',
      'Most valuable',
      'Cards added',
    ]);
    expect(el().textContent).toContain('0 includes 2 lands');
    expect(el().textContent).toContain('No cards added in the last 12 months.');
    const mark = el().querySelector<HTMLElement>('.pc-legend-row')!;
    mark.focus();
    render(structuredClone(data));
    expect(document.activeElement).toBe(mark);
    fixture.destroy();
    fixture = TestBed.createComponent(CollectionInsightsComponent);
    render(data);
    expect(titles().length).toBe(8);
  });

  it('lists five cards in server order, keeps whole prices and replaces missing or broken art', () => {
    const points = Array.from({ length: 6 }, (_, i) => ({
      label: 'Card ' + i,
      value: 10 - i,
      copies: [2, 1, undefined, 3, 4, 5][i],
      artUri: i === 3 ? undefined : '/assets/card-' + i + '.jpg',
    }));
    render([{ title: 'Most valuable', points }]);
    const list = el().querySelector('app-top-cards ol')!;
    const items = Array.from(list.querySelectorAll('li'));
    expect(items.map((item) => item.querySelector('strong')!.textContent)).toEqual([
      'Card 0',
      'Card 1',
      'Card 2',
      'Card 3',
      'Card 4',
    ]);
    expect(items.map((item) => item.querySelector('.price')!.textContent!.trim())).toEqual([
      '$10.00 · 2 copies',
      '$9.00 · 1 copy',
      '$8.00',
      '$7.00 · 3 copies',
      '$6.00 · 4 copies',
    ]);
    expect(list.querySelector('[tabindex], button, a, [role=tooltip]')).toBeNull();
    expect(items[3].querySelector('.bi-image')).not.toBeNull();
    const image = items[0].querySelector('img')!;
    expect(image.getAttribute('src')).toBe(points[0].artUri!);
    expect(image.getAttribute('alt')).toBe('');
    expect(image.loading).toBe('lazy');
    image.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(items[0].querySelector('img')).toBeNull();
    expect(items[0].querySelector('.bi-image')).not.toBeNull();
  });

  it('draws gains and losses without points and closes the signed copy tooltip on Escape', () => {
    const data = {
      title: 'Movers since added',
      gains: [{ label: 'Island', value: 3, copies: 1 }],
      losses: [{ label: 'Swamp', value: -6 }],
    };
    render([data]);
    const row = el().querySelector<HTMLElement>('app-movers-list [role=img]')!;
    const name = 'Island, +$3.00, 1 copy';
    expect(row.getAttribute('aria-label')).toBe(name);
    row.focus();
    fixture.detectChanges();
    expect(el().querySelector('[role=tooltip]')?.textContent).toBe(name);
    row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(el().querySelector('[role=tooltip]')).toBeNull();
    expect(document.activeElement).toBe(row);
  });

  it('shows both empty cards even when they are the entire summary', () => {
    render([{ title: 'Movers since added' }, chart('Most valuable', [])]);
    expect(titles()).toEqual(['Movers since added', 'Most valuable']);
    expect(el().textContent).toContain('No price changes since you added these cards.');
    expect(el().textContent).toContain('No priced cards yet.');
    expect(el().querySelector('[role=status]')).toBeNull();
  });

  it('can show value before any inputs arrive, with no heading to focus', () => {
    fixture.detectChanges();
    expect(() => fixture.componentInstance.showValue()).not.toThrow();
    expect(el().querySelector('article')).toBeNull();
    expect(el().querySelector('[role=status]')?.textContent?.trim()).toBe(
      'No collection insights available.',
    );
  });

  for (const [scenario, id, money, expanded, heading] of [
    ['a wishlist with only folded movers', null, 'Movers since added', true, 'Movers since added'],
    ['a collection with folded movers', 'id', 'Movers since added', false, 'Value over time'],
    ['a wishlist with a primary money card', null, 'Most valuable', false, 'Most valuable'],
  ] as const) {
    it('shows value and focuses the first money heading on a phone for ' + scenario, () => {
      phone.set(true);
      const prefs = TestBed.inject(UiPreferencesService);
      prefs.state.set({ ...prefs.state(), hideCollectionValue: true });
      const key = 'collection.insights.showAll';
      localStorage.setItem(key, 'false');
      fixture.componentRef.setInput('collectionId', id);
      render([chart('Mana curve', ['1', '2']), chart('Types'), chart(money)]);
      const toggle = () => el().querySelector('button[aria-expanded]')!;
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
      expect(titles()).toEqual(['Mana curve']);

      const show = el().querySelector<HTMLButtonElement>('.hidden-value button')!;
      show.focus();
      show.click();
      fixture.detectChanges();
      if (id) http.expectOne((r) => r.url.includes('value-history')).flush([]);
      expect(toggle().getAttribute('aria-expanded')).toBe(String(expanded));
      expect(titles().includes('Types')).toBe(expanded);
      expect(el().querySelector('h3[tabindex="-1"]')?.textContent).toBe(heading);
      expect(document.activeElement).toBe(el().querySelector('h3[tabindex="-1"]'));
      expect(localStorage.getItem(key)).toBe('false');
    });
  }

  for (const id of ['id', null]) {
    it(
      'hides unflagged money and restores focus to the first money heading for ' +
        (id ?? 'wishlist'),
      () => {
        const prefs = TestBed.inject(UiPreferencesService);
        prefs.state.set({ ...prefs.state(), hideCollectionValue: true });
        const update = spyOn(prefs, 'update').and.callThrough();
        fixture.componentRef.setInput('collectionId', id);
        render(
          [
            chart('Most valuable', ['Secret']),
            chart('Movers since added', ['Secret']),
            chart('Types'),
          ],
          2,
        );
        http.expectNone((r) => r.url.includes('value-history'));
        expect(el().textContent).not.toMatch(/Secret|\$/);
        expect(titles()).toEqual(['Types']);
        expect(el().textContent).not.toContain('Highlights');
        const show = el().querySelector<HTMLButtonElement>('button')!;
        expect(show.textContent?.trim()).toBe('Show value');
        show.focus();
        show.click();
        fixture.detectChanges();
        expect(update).toHaveBeenCalledOnceWith({ hideCollectionValue: false });
        if (id) http.expectOne((r) => r.url.includes('value-history')).flush([]);
        expect(document.activeElement).toBe(el().querySelector('h3'));
        expect(document.activeElement?.textContent).toBe(
          id ? 'Value over time' : 'Movers since added',
        );
        expect(document.activeElement?.getAttribute('tabindex')).toBe('-1');
      },
    );
  }
});
