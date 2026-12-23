import { CardFilters } from '../../models/card-filters';
import { CollectionSetMenuService } from '../../collection/collection-detail/collection-set-menu.service';
import { Component, signal } from '@angular/core';
import { BreakpointsService } from '../../shared/breakpoints.service';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { CollectionInsightsComponent } from './collection-insights.component';
import { ChartActions, ChartGroupDirective, ChartMarkDirective } from './chart-actions';
import { CollectionInsight, InsightChart } from '../../services/collection-insights.service';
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
  const landscape = signal(false);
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
    landscape.set(false);
    TestBed.configureTestingModule({
      imports: [CollectionInsightsComponent],
      providers: [
        {
          provide: CollectionSetMenuService,
          useValue: { name: (code: string) => (code === 'MAR' ? 'March' : code) },
        },
        { provide: BreakpointsService, useValue: { isPhone: phone, isShortLandscape: landscape } },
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

  it('clears type and rarity before notifying the binder', () => {
    const filters = new CardFilters();
    filters.types.add('Land');
    filters.rarities.add('rare');
    const changed = jasmine.createSpy().and.callFake(() => {
      expect(filters.types.size).toBe(0);
      expect(filters.rarities.size).toBe(0);
    });
    fixture.componentRef.setInput('actions', { filters, changed });
    render([]);
    fixture.componentInstance.clear();
    expect(changed).toHaveBeenCalledTimes(1);
  });
  it('switches at 95% of the body and returns focus to the grid without scrolling on Clear', () => {
    const shell = el();
    shell.className = 'detail-shell';
    const body = document.createElement('div');
    body.className = 'detail-body';
    const grid = document.createElement('div');
    grid.className = 'grid-area';
    grid.tabIndex = -1;
    body.append(grid);
    shell.append(body);
    let notify: (ratio: number) => void;
    const observe = jasmine.createSpy();
    const disconnect = jasmine.createSpy();
    spyOn(window, 'IntersectionObserver').and.callFake(function (
      this: IntersectionObserver,
      callback: IntersectionObserverCallback,
      options: IntersectionObserverInit,
    ) {
      expect(options.threshold).toBe(0.95);
      notify = (intersectionRatio) =>
        callback([{ intersectionRatio } as IntersectionObserverEntry], this);
      return { observe, disconnect };
    } as never);
    const filters = new CardFilters();
    filters.types.add('Land');
    fixture.componentRef.setInput('actions', { filters, changed: () => undefined });
    render([]);
    const strip = shell.querySelector<HTMLElement>('.chart-strip')!;
    expect(observe).toHaveBeenCalledOnceWith(body);
    expect(shell.style.getPropertyValue('--strip-height')).toBe(strip.offsetHeight + 'px');
    for (const ratio of [0.95, 0.949, 1]) {
      notify!(ratio);
      fixture.detectChanges();
      expect(strip.textContent).toContain(ratio >= 0.95 ? 'Back to charts' : 'Show cards');
    }
    const focus = spyOn(grid, 'focus').and.callThrough();
    const scroll: jasmine.Spy = spyOn(shell, 'scrollBy');
    spyOn(grid, 'getBoundingClientRect').and.returnValue(new DOMRect(0, 100, 320, 400));
    const hidden = document.createElement('div');
    hidden.dataset['tileKey'] = 'previous';
    const visible = hidden.cloneNode() as HTMLElement;
    grid.append(hidden, visible);
    spyOn(hidden, 'getBoundingClientRect').and.returnValue(new DOMRect(0, 20, 100, 80));
    spyOn(visible, 'getBoundingClientRect').and.returnValues(
      new DOMRect(0, 116, 100, 80),
      new DOMRect(0, 42, 100, 80),
    );
    const clear = strip.querySelector('button')!;
    clear.focus();
    clear.click();
    fixture.componentRef.setInput('actions', { filters });
    fixture.detectChanges();
    expect(document.activeElement).toBe(grid);
    expect(scroll).toHaveBeenCalledOnceWith({ top: -74, behavior: 'instant' });
    expect(focus).toHaveBeenCalledOnceWith({ preventScroll: true });
    expect(shell.style.getPropertyValue('--strip-height')).toBe('');
    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  it('corrects only the remaining movement of the selected mark in short landscape', () => {
    landscape.set(true);
    const shell = el();
    shell.className = 'app-content';
    const filters = new CardFilters('exactly');
    filters.toggleColor('G');
    fixture.componentRef.setInput('actions', { filters, changed: () => undefined });
    render([{ ...chart('Color identity'), buckets: chart('Colors', ['U', 'G']).points }]);
    const mark = shell.querySelector<HTMLElement>('.pc-legend-row.chart-selected')!;
    const scroll: jasmine.Spy = spyOn(shell, 'scrollBy');
    spyOn(mark, 'getBoundingClientRect').and.returnValues(new DOMRect(0, 155), new DOMRect(0, 134));
    shell.querySelector<HTMLButtonElement>('.chart-strip button')!.click();
    fixture.componentRef.setInput('actions', { filters });
    fixture.detectChanges();
    expect(document.activeElement).toBe(mark);
    expect(scroll).toHaveBeenCalledOnceWith({ top: -21, behavior: 'instant' });
  });

  it('clears at the charts without centring the focused mark', () => {
    fixture.componentRef.setInput('actions', {
      filters: new CardFilters(),
      changed: () => undefined,
    });
    render([]);
    const mark = document.createElement('button');
    mark.className = 'chart-selected';
    mark.tabIndex = 0;
    el().append(mark);
    spyOn(mark, 'focus');
    spyOn(mark, 'scrollIntoView');
    fixture.componentInstance.clear();
    expect(mark.focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(mark.scrollIntoView).not.toHaveBeenCalled();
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

  it('does not highlight either mono-color for an exact pair', () => {
    const filters = new CardFilters('exactly');
    filters.toggleColor('U');
    filters.toggleColor('G');
    fixture.componentRef.setInput('actions', { filters });
    render([{ ...chart('Color identity'), buckets: chart('Colors', ['U', 'G']).points }]);
    expect(el().querySelector('strong')!.textContent).toBe('Exactly blue and green');
    expect(el().querySelector('.chart-selected')).toBeNull();
  });
  for (const [code, label, selected] of [
    ['U', 'Includes blue', false],
    ['C', 'Colorless', true],
    ['M', 'Multicolor', true],
  ] as const) {
    it('describes ' + label + ' and marks only matching buckets', () => {
      const filters = new CardFilters();
      filters.toggleColor(code);
      fixture.componentRef.setInput('actions', { filters });
      render([{ ...chart('Color identity'), buckets: chart('Colors', [code, 'G']).points }]);
      expect(el().querySelector('strong')!.textContent).toBe(label);
      expect(el().querySelectorAll('.pc-legend-row.chart-selected').length).toBe(Number(selected));
      expect(/of 4 cards/.test(el().querySelector('.pc-center')!.textContent!)).toBe(selected);
    });
  }
  for (const exact of [false, true]) {
    it('returns focus to ' + (exact ? 'the cleared mark' : 'the first available mark'), () => {
      const filters = new CardFilters();
      filters.toggleColor('G');
      if (exact) filters.colorMode = 'exactly';
      fixture.componentRef.setInput('actions', { filters, changed: () => undefined });
      render([{ ...chart('Color identity'), buckets: chart('Colors', ['U', 'G']).points }]);
      const clear = el().querySelector<HTMLButtonElement>('.chart-strip button')!;
      clear.focus();
      clear.click();
      expect(document.activeElement).toBe(el().querySelectorAll('.pc-legend-row')[exact ? 4 : 0]);
    });
  }
  it('leaves focus on Clear while retrying the count', () => {
    const filters = new CardFilters();
    filters.toggleColor('U');
    fixture.componentRef.setInput('actions', { filters });
    fixture.componentRef.setInput('failed', true);
    const retry = jasmine.createSpy();
    fixture.componentInstance.retry.subscribe(retry);
    render([chart('Mana curve', ['1'])]);
    const button = el().querySelector<HTMLButtonElement>('.chart-strip span button')!;
    button.focus();
    button.click();
    expect(retry).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(el().querySelector('[aria-label="Clear chart selection"]'));
  });
  it('names the mana group and its buttons', () => {
    fixture.componentRef.setInput('actions', { filters: new CardFilters() });
    render([chart('Mana curve', ['2', '3'])]);
    expect(el().querySelector('[role=group]')?.getAttribute('aria-label')).toBe('Mana curve');
    expect(el().querySelectorAll('.chart-action')[2]?.getAttribute('aria-label')).toBe(
      'Mana value 2, 2 cards, 50%',
    );
  });
  it('shows a single color in the strip and its bucket count in the ring', () => {
    const filters = new CardFilters();
    filters.toggleColor('U');
    filters.colorMode = 'exactly';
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
@Component({
  standalone: true,
  imports: [ChartGroupDirective, ChartMarkDirective],
  template: ` <section [appChart]="chart" [actions]="actions">
    <div class="stack">
      @for (p of chart.points; track $index) {
        <div class="pc-legend-row" [appMark]="p" [index]="$index"></div>
      }
    </div>
    <div class="key"><span [appMark]="chart.points[0]" [index]="0" [passive]="true"></span></div>
    <i [appMark]="chart.points[0]" [index]="0" [proxy]="true" [passive]="true"></i>
  </section>`,
})
class MarkHostComponent {
  chart!: InsightChart;
  actions?: ChartActions;
}

describe('Collection chart interactions', () => {
  function draw(
    title: string,
    label: string,
    options: {
      money?: boolean;
      oracleId?: string;
      tailLabels?: number;
      tail?: boolean;
      setCode?: string;
    } = {},
    filters = new CardFilters(),
    readonly = false,
  ) {
    const fixture = TestBed.createComponent(MarkHostComponent);
    const changed = jasmine.createSpy(),
      lookup = jasmine.createSpy();
    fixture.componentInstance.chart = {
      title,
      ...options,
      points: [
        { label, value: 1, ...options },
        { label: title === 'Finish' ? 'Regular' : 'Second', value: 1 },
      ],
    };
    if (!readonly) fixture.componentInstance.actions = { filters, changed, lookup };
    fixture.detectChanges();
    const host: HTMLElement = fixture.nativeElement;
    const [first, second] = Array.from(host.querySelectorAll<HTMLElement>('.pc-legend-row'));
    return {
      first,
      second,
      key: host.querySelector('span')!,
      arc: host.querySelector('i')!,
      fixture,
      changed,
      lookup,
      filters,
    };
  }
  function press(el: HTMLElement, key: string) {
    return el.dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true, bubbles: true }));
  }
  for (const [title, label, opts] of [
    ['Types', 'Unknown', {}],
    ['Types', 'Other', { tailLabels: 2 }],
    ['Types', 'Group', { tail: true }],
    ['Colors', 'Purple', {}],
    ['Sets', 'Missing', {}],
    ['Prices', 'Missing', { money: true }],
    ['Misc', 'Card', { oracleId: 'id' }],
  ] as const) {
    it('only previews ' + title + ' ' + label, () => {
      const { first, changed, lookup } = draw(title, label, opts);
      expect(first.getAttribute('role')).toBe('img');
      expect(first.classList.contains('chart-action')).toBeFalse();
      const focus = spyOn(first, 'focus').and.callThrough();
      first.click();
      expect(focus).toHaveBeenCalledOnceWith({ preventScroll: true });
      expect(press(first, 'Enter')).toBeTrue();
      expect(changed).not.toHaveBeenCalled();
      expect(lookup).not.toHaveBeenCalled();
    });
  }
  it('focuses the stack segment when clicking an aggregate key', () => {
    const { first, key } = draw('Types', 'Other', { tailLabels: 2 });
    expect(key.hasAttribute('tabindex')).toBeFalse();
    const focus = spyOn(first, 'focus').and.callThrough();
    key.click();
    expect(focus).toHaveBeenCalledOnceWith({ preventScroll: true });
    expect(document.activeElement).toBe(first);
  });
  it('keeps missing money artwork out of the tab order and skips lookup', () => {
    const { key, lookup } = draw('Prices', 'Missing', { money: true });
    const focus = spyOn(key, 'focus');
    key.click();
    expect(focus).toHaveBeenCalledOnceWith({ preventScroll: true });
    expect(key.hasAttribute('tabindex')).toBeFalse();
    expect(lookup).not.toHaveBeenCalled();
  });
  it('opens money artwork by keyboard when identified', () => {
    const { key, lookup } = draw('Prices', 'Card', { money: true, oracleId: 'id' });
    expect(key.tabIndex).toBe(0);
    expect(press(key, 'Enter')).toBeFalse();
    expect(lookup).toHaveBeenCalledOnceWith(
      jasmine.objectContaining({ oracleId: 'id' }),
      key,
      'Prices',
    );
  });
  it('retains a tab stop when the focused tail disappears', () => {
    const { fixture, first, second } = draw('Types', 'Creature');
    second.focus();
    fixture.detectChanges();
    const c = fixture.componentInstance;
    c.chart = { ...c.chart, points: c.chart.points.slice(0, 1) };
    fixture.detectChanges();
    expect(first.tabIndex).toBe(0);
  });
  it('wraps focus without selecting and consumes only arrows and activation', () => {
    const { first, second, key, changed, filters, fixture } = draw('Types', 'Creature');
    expect([first.tabIndex, second.tabIndex, key.getAttribute('tabindex')]).toEqual([0, -1, '-1']);
    first.focus();
    expect(press(first, 'ArrowLeft')).toBeFalse();
    fixture.detectChanges();
    expect(document.activeElement).toBe(second);
    expect([first.tabIndex, second.tabIndex]).toEqual([-1, 0]);
    expect(press(second, 'Tab')).toBeTrue();
    expect(changed).not.toHaveBeenCalled();
    expect(press(second, ' ')).toBeFalse();
    expect([...filters.types]).toEqual(['Second']);
    expect(changed).toHaveBeenCalledTimes(1);
  });
  it('leaves read-only clicks and arrows to the browser', () => {
    const { first } = draw('Types', 'Creature', {}, new CardFilters(), true);
    const focus = spyOn(first, 'focus');
    first.click();
    expect(focus).not.toHaveBeenCalled();
    expect(press(first, 'ArrowRight')).toBeTrue();
  });
  it('delegates arcs to the legend without adding a tab stop', () => {
    const { first, arc, changed } = draw('Colors', 'Blue');
    expect(arc.hasAttribute('tabindex')).toBeFalse();
    const focus = spyOn(first, 'focus').and.callThrough();
    arc.click();
    expect(focus.calls.first().args).toEqual([{ preventScroll: true }]);
    expect(document.activeElement).toBe(first);
    expect(changed).toHaveBeenCalledTimes(1);
  });
  for (const [title, label, field, value, empty] of [
    ['Mana curve', '3', 'cmc', '3', null],
    ['Finish', 'Foil', 'finish', 'foil', ''],
    ['Sets', 'March', 'set', 'mar', null],
  ] as const) {
    it('selects and clears ' + title, () => {
      const f = new CardFilters();
      for (const expected of [value, empty]) {
        const { first, changed } = draw(title, label, { setCode: 'MAR' }, f);
        expect(first.classList.contains('chart-action')).toBeTrue();
        expect(first.classList.contains('chart-selected')).toBe(expected === empty);
        expect(first.getAttribute('aria-pressed')).toBe(String(expected === empty));
        const focus = spyOn(first, 'focus').and.callThrough();
        first.click();
        expect(focus).toHaveBeenCalledOnceWith({ preventScroll: true });
        expect(f[field]).toBe(expected);
        expect(changed).toHaveBeenCalledTimes(1);
      }
    });
  }
  it('allows ordinary Other types and named rarities beside a tail', () => {
    const f = new CardFilters();
    draw('Types', 'Other', {}, f).first.click();
    f.rarities.add('rare');
    draw('Rarity', 'Common', { tailLabels: 2 }, f).first.click();
    expect([...f.types]).toEqual(['Other']);
    expect([...f.rarities]).toEqual(['common']);
  });
  it('narrows inclusive and multiple colors before clearing a single exact color', () => {
    const f = new CardFilters();
    f.toggleColor('U');
    for (const multiple of [false, true]) {
      if (multiple) f.toggleColor('G');
      draw('Colors', 'Blue', {}, f).first.click();
      expect([...f.colors]).toEqual(['U']);
      expect(f.colorMode).toBe('exactly');
    }
    draw('Colors', 'Blue', {}, f).first.click();
    expect(f.colors.size).toBe(0);
    expect(f.colorMode).toBe('includes');
  });
});
