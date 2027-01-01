import { PreferencesApiService } from '../../services/preferences-api.service';
import { saveAuth, clearAuth } from '../../services/auth-storage';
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
  // MtgEngine#1159: each card adds to every type it has, so only a sum above the cards counted
  // shows that one of them has two.
  it('explains a card counted twice only where the types add up to more than the cards', () => {
    const note = 'A card with two types counts in both.';
    render([chart('Types', ['Creature', 'Artifact'])], 4);
    expect(el().querySelector('[data-section=types]')).not.toBeNull();
    expect(el().textContent).not.toContain(note);
    render([chart('Types', ['Creature', 'Artifact'])], 3);
    expect(el().textContent).toContain(note);
  });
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

  describe('view transitions', () => {
    let article: HTMLElement;
    let content: HTMLElement;
    let animate: jasmine.Spy;
    let animations: jasmine.Spy;
    let reduced: boolean;

    beforeEach(() => {
      render([chart('Types')]);
      article = document.createElement('article');
      content = document.createElement('section');
      const lookup = document.createElement('div');
      lookup.className = 'lookup';
      article.append(document.createElement('header'), lookup, content);
      reduced = document.documentElement.classList.contains('reduce-motion');
      document.documentElement.classList.remove('reduce-motion');
      const match = window.matchMedia.bind(window);
      spyOn(window, 'matchMedia').and.callFake((query) =>
        match(query === '(prefers-reduced-motion: reduce)' ? 'not all' : query),
      );
      animate = spyOn(Element.prototype, 'animate');
      animations = spyOn(Element.prototype, 'getAnimations').and.returnValue([]);
    });

    afterEach(() => {
      document.documentElement.classList.toggle('reduce-motion', reduced);
    });

    it('saves an explicit current choice without movement', () => {
      const save = spyOn(TestBed.inject(PreferencesApiService), 'save');
      fixture.componentInstance.changeView('types', 'bars', article);
      fixture.detectChanges();
      expect(save).toHaveBeenCalledOnceWith({ insightViews: { types: 'bars' } });
      expect(animations).not.toHaveBeenCalled();
      expect(animate).not.toHaveBeenCalled();
    });

    it('fades only section content once and replaces only its previous view fade', () => {
      fixture.componentInstance.changeView('types', 'table', article);
      fixture.detectChanges();
      expect(animate).toHaveBeenCalledOnceWith([{ opacity: 0 }, { opacity: 1 }], {
        id: 'view-fade',
        duration: 150,
        easing: 'ease-out',
      });
      expect(animate.calls.first().object).toBe(content);
      const fade = jasmine.createSpyObj<Animation>('fade', ['cancel'], { id: 'view-fade' });
      const other = jasmine.createSpyObj<Animation>('other', ['cancel'], { id: 'other' });
      animations.and.returnValue([other, fade]);
      fixture.componentInstance.changeView('types', 'bars', article);
      fixture.detectChanges();
      expect(animations.calls.mostRecent().object).toBe(content);
      expect(fade.cancel).toHaveBeenCalledTimes(1);
      expect(other.cancel).not.toHaveBeenCalled();
      expect(animate).toHaveBeenCalledTimes(2);
    });

    it('finishes only the second view when a fade is interrupted', () => {
      animate.and.callThrough();
      animations.and.callThrough();
      render([chart('Sets', ['MAR', 'ABC'])]);
      const sets = el().querySelector<HTMLElement>('article:has(app-set-tiles)')!;
      const choose = (view: 'table' | 'bars') => {
        fixture.componentInstance.changeView('sets', view, sets);
        fixture.detectChanges();
        return sets
          .querySelector('app-set-tiles')!
          .getAnimations()
          .find((a) => a.id === 'view-fade')!;
      };
      const first = choose('table');
      expect(first.playState).toBe('running');
      const second = choose('bars');
      expect(first.playState).toBe('idle');
      second.finish();
      expect(sets.querySelector('table')).toBeNull();
      expect(sets.querySelectorAll('.sc-bar-row').length).toBe(2);
      expect(getComputedStyle(sets.querySelector('app-set-tiles')!).opacity).toBe('1');
    });
    it('switches without a fade when motion is reduced', () => {
      document.documentElement.classList.add('reduce-motion');
      fixture.componentInstance.changeView('types', 'table', article);
      fixture.detectChanges();
      expect(el().querySelector('table')).toBeTruthy();
      expect(animate).not.toHaveBeenCalled();
    });
  });

  const trigger = () => el().querySelector<HTMLButtonElement>('app-view-menu button')!;
  const options = () =>
    Array.from(document.querySelectorAll<HTMLButtonElement>('[role=menuitemradio]'));

  it('keeps an explicit Bars choice against an older response', () => {
    try {
      saveAuth('a', 'Alice', true);
      TestBed.inject(PreferencesApiService).load().subscribe();
      render([chart('Types')]);
      trigger().click();
      fixture.detectChanges();
      options()[0].click();
      fixture.detectChanges();
      http.expectOne('/api/preferences').flush({ insightViews: { types: 'table' } });
      fixture.detectChanges();
      expect(trigger().ariaLabel).toBe('Types view, Bars');
      expect(http.expectOne('/api/preferences').request.body.insightViews).toEqual({
        types: 'bars',
      });
    } finally {
      clearAuth();
    }
  });
  it('reports the fallback above 40% and restores Tiles at exactly 40%', () => {
    const show = (n: number) =>
      render(
        [
          {
            title: 'Sets',
            points: [
              { label: 'MAR', value: 100 - n },
              { label: 'Other', value: n },
            ],
          },
        ],
        100,
      );
    show(41);
    expect(trigger().ariaLabel).toBe('Sets view, Bars');
    trigger().click();
    fixture.detectChanges();
    const [tiles, bars] = options();
    expect(tiles.ariaDisabled).toBe('true');
    expect(tiles.textContent).toContain('Too many sets');
    expect(document.activeElement).toBe(tiles);
    tiles.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(bars);
    bars.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    expect(document.activeElement).toBe(tiles);
    const change = spyOn(fixture.componentInstance, 'changeView');
    tiles.click();
    fixture.detectChanges();
    expect(change).not.toHaveBeenCalled();
    expect(trigger().ariaExpanded).toBe('true');
    expect(document.activeElement).toBe(tiles);
    show(40);
    expect(trigger().ariaLabel).toBe('Sets view, Tiles');
    expect(tiles.ariaDisabled).toBeNull();
    tiles.click();
    expect(change).toHaveBeenCalledOnceWith('sets', 'tiles', jasmine.any(HTMLElement));
    expect(document.activeElement).toBe(trigger());
  });
  it('holds the same mark on late preferences and never fades a load or refetch', () => {
    const api = TestBed.inject(PreferencesApiService);
    try {
      saveAuth('a', 'Alice', true);
      api.load().subscribe();
      fixture.componentRef.setInput('actions', { filters: new CardFilters() });
      render([chart('Types', ['Creature', 'Land'])]);
      el().classList.add('detail-shell');
      const scroll: jasmine.Spy = spyOn(el(), 'scrollBy');
      const animate = spyOn(Element.prototype, 'animate');
      spyOn(trigger(), 'getBoundingClientRect').and.returnValues(
        new DOMRect(0, 75),
        new DOMRect(0, 102),
      );
      el().querySelectorAll<HTMLElement>('.sc-bar-row')[1].focus();
      http.expectOne('/api/preferences').flush({ insightViews: { types: 'table' } });
      fixture.detectChanges();
      expect(document.activeElement).toBe(el().querySelector('tbody tr:last-child [tabindex]'));
      expect(scroll).toHaveBeenCalledOnceWith({ top: 27, behavior: 'instant' });
      render([chart('Types', ['Land', 'Creature'])]);
      expect(animate).not.toHaveBeenCalled();
    } finally {
      clearAuth();
    }
  });
  it('returns to the view button when a late preference removes the focused mark', () => {
    try {
      saveAuth('a', 'Alice', true);
      TestBed.inject(PreferencesApiService).load().subscribe();
      render([chart('Types')]);
      el().querySelector<HTMLElement>('.sc-bar-row')!.focus();
      http.expectOne('/api/preferences').flush({ insightViews: { types: 'table' } });
      render([chart('Types', ['Creature', 'Land'])]);
      expect(document.activeElement).toBe(trigger());
    } finally {
      clearAuth();
    }
  });
  for (const [view, selector] of [
    ['bars', '.sc-bar-row'],
    ['icons', '.type-tile'],
  ]) {
    it('keeps focus and the single tab stop on reordered insight ' + view, () => {
      localStorage.setItem('pref.guest.display', JSON.stringify({ insightViews: { types: view } }));
      fixture.componentRef.setInput('actions', { filters: new CardFilters() });
      render([chart('Types', ['Creature', 'Land'])]);
      const mark = el().querySelector<HTMLElement>(selector)!;
      mark.focus();
      for (const labels of [
        ['Land', 'Creature'],
        ['Creature', 'Land'],
      ]) {
        render([chart('Types', labels)]);
        expect(document.activeElement).toBe(mark);
        expect(Array.from(el().querySelectorAll(selector + '[tabindex="0"]'))).toEqual([mark]);
      }
    });
  }
  it('reserves a compact row for at most four charts including history, only with a summary', () => {
    const charts = ['Types', 'Sets', 'Rarity', 'Most valuable', 'Movers since added'].map((t) =>
      chart(t),
    );
    const summary = chart('Finish', ['Foil']);
    const compact = () => el().querySelector('.collection-insights')!.classList.contains('compact');
    render(charts.slice(0, 3), 2);
    expect(compact()).toBeFalse();
    for (const id of [null, 'binder']) {
      fixture.componentRef.setInput('collectionId', id);
      const limit = id ? 3 : 4;
      for (const n of [limit - 1, limit, limit + 1]) {
        render([...charts.slice(0, n), summary], 2);
        expect(compact())
          .withContext(String(id) + ' ' + n)
          .toBe(n <= limit);
      }
      if (id) http.expectOne((r) => r.url.includes('/collections/binder/value-history')).flush([]);
    }
  });

  it('updates single-answer sections when keys change and keeps their rows on view-only saves', () => {
    const views = signal<Record<string, string>>({ types: 'icons', sets: 'table' });
    spyOnProperty(TestBed.inject(PreferencesApiService), 'insightViews').and.callFake(views);
    render([chart('Types', ['Land']), chart('Sets', ['MAR']), chart('Finish', ['Foil'])], 2);
    expect(titles()).toEqual(['Types', 'Sets']);
    const before = fixture.componentInstance.visible();
    views.set({ sets: 'table', types: 'bars' });
    fixture.detectChanges();
    expect(fixture.componentInstance.visible()).toBe(before);
    expect(el().querySelector('.sc-bar-row')?.textContent).toContain('Land');
    views.set({ types: 'bars', rarityAndFinish: 'donut' });
    fixture.detectChanges();
    expect(titles()).toEqual(['Types', 'Finish']);
    views.set({ types: 'bars', rarityAndFinish: 'donut', sets: 'table' });
    fixture.detectChanges();
    expect(titles()).toEqual(['Types', 'Sets', 'Finish']);
  });

  it('offers each view in order and draws server Bars with shared names and identities', () => {
    const api = TestBed.inject(PreferencesApiService);
    try {
      saveAuth('a', 'Alice', true);
      api.load().subscribe();
      http.expectOne('/api/preferences').flush({
        insightViews: {
          colors: 'bars',
          sets: 'bars',
          rarityAndFinish: 'bars',
          mostValuable: 'bars',
        },
      });
      render([
        { ...chart('Color identity'), buckets: chart('Colors', ['U', 'G']).points },
        chart('Sets', ['MAR', 'ABC']),
        chart('Rarity', ['rare', 'common']),
        chart('Finish', ['foil', 'nonfoil']),
        {
          title: 'Most valuable',
          money: true,
          points: ['a', 'b'].map((oracleId, i) => ({
            label: 'Twin',
            oracleId,
            value: i + 1,
            copies: 2,
          })),
        },
      ]);
      const menus = Array.from(el().querySelectorAll<HTMLButtonElement>('app-view-menu button'));
      expect(menus.length).toBe(4);
      for (const button of menus) {
        button.click();
        fixture.detectChanges();
        expect(
          options()
            .map((o) => o.textContent!.trim())
            .slice(1),
        ).toEqual(
          button.ariaLabel?.startsWith('Rarity') ? ['Bars', 'Table', 'Donut'] : ['Bars', 'Table'],
        );
        expect(button.ariaLabel).toContain('view, Bars');
        button.click();
        fixture.detectChanges();
      }
      expect(el().querySelectorAll('app-stats-chart').length).toBe(5);
      const rows = Array.from(el().querySelectorAll<HTMLElement>('.sc-bar-row'));
      expect(rows.map((r) => r.ariaLabel)).toEqual(
        jasmine.arrayContaining([
          'March, 2, 50%',
          'Blue, 2, 50%',
          'Rare, 2, 50%',
          'Regular, 2, 50%',
          'Twin, $1.00, 2 copies, 50%',
        ]),
      );
      expect(
        rows.find((r) => r.ariaLabel?.startsWith('Blue,'))?.querySelector('.ms-u'),
      ).toBeTruthy();
      const twins = rows.filter((r) => r.ariaLabel?.startsWith('Twin'));
      expect(twins.map((r) => r.querySelector('.sc-val')!.textContent)).toEqual(['$1.00', '$2.00']);
      twins[1].dispatchEvent(new Event('pointerenter'));
      fixture.detectChanges();
      expect(twins.map((r) => !!r.querySelector('[role=tooltip]'))).toEqual([false, true]);
    } finally {
      clearAuth();
    }
  });
  it('switches the open panel to another account before and after its preferences arrive', () => {
    const api = TestBed.inject(PreferencesApiService);
    try {
      saveAuth('a', 'Alice', true);
      api.load().subscribe();
      http.expectOne('/api/preferences').flush({ insightViews: { types: 'table' } });
      render([chart('Types')]);
      expect(el().querySelector('table')).toBeTruthy();
      saveAuth('b', 'Bob', true);
      api.load().subscribe();
      fixture.detectChanges();
      expect(el().querySelector('table')).toBeNull();
      http.expectOne('/api/preferences').flush({ insightViews: { types: 'table' } });
      fixture.detectChanges();
      expect(el().querySelector('table')).toBeTruthy();
      api.save({ insightViews: { types: 'bars' } });
      http.expectOne('/api/preferences').flush({});
      fixture.detectChanges();
      expect(el().querySelector('table')).toBeNull();
    } finally {
      clearAuth();
    }
  });
  it('keeps focus on the same type through a reordered refresh', () => {
    localStorage.setItem(
      'pref.guest.display',
      JSON.stringify({ insightViews: { types: 'table' } }),
    );
    fixture.componentRef.setInput('actions', { filters: new CardFilters() });
    render([chart('Types', ['Creature', 'Land'])]);
    el().querySelector<HTMLElement>('tbody [tabindex="0"]')!.focus();
    render([chart('Types', ['Land', 'Creature'])]);
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Creature, 2, 50%');
    expect(document.activeElement?.closest('tr')).toBe(
      el().querySelector<HTMLTableRowElement>('tbody tr:last-child'),
    );
    expect(document.activeElement?.getAttribute('tabindex')).toBe('0');
    render([chart('Types', ['Creature', 'Land'])]);
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Creature, 2, 50%');
    expect(document.activeElement?.getAttribute('tabindex')).toBe('0');
  });
  it('shows one column heading per split table and names regular finishes', () => {
    localStorage.setItem(
      'pref.guest.display',
      JSON.stringify({ insightViews: { rarityAndFinish: 'table' } }),
    );
    render([chart('Rarity', ['rare', 'common']), chart('Finish', ['foil', 'nonfoil'])]);
    expect(el().querySelector('h4')).toBeNull();
    expect(
      Array.from(el().querySelectorAll('tbody td:first-child'), (td) => td.textContent!.trim()),
    ).toEqual(['Common', 'Rare', 'Regular', 'Foil']);
  });
  it('labels mana, months and sets and distinguishes missing copies', () => {
    localStorage.setItem(
      'pref.guest.display',
      JSON.stringify({
        insightViews: {
          manaCurve: 'table',
          cardsAdded: 'table',
          sets: 'table',
          mostValuable: 'table',
        },
      }),
    );
    render([
      chart('Mana curve', ['1', '2']),
      chart('Acquisitions', [new Date().toISOString().slice(0, 7)]),
      chart('Sets', ['MAR', 'ABC']),
      chart('Most valuable'),
    ]);
    expect(
      Array.from(el().querySelectorAll('thead th:first-child'), (th) =>
        th.textContent!.trim(),
      ).sort(),
    ).toEqual(['Card', 'Mana value', 'Month', 'Set']);
    expect(el().querySelector('[aria-label="Mana value 1, 2 cards, 50%"]')).toBeTruthy();
    expect(
      el().querySelector('table[aria-label="Most valuable"] tbody td:nth-child(2)')!.textContent,
    ).toBe('\u2014');
  });
  it('compensates for the shift of a focused view button when a table replaces a chart', () => {
    render([chart('Types')]);
    el().classList.add('detail-shell');
    const scroll: jasmine.Spy = spyOn(el(), 'scrollBy');
    trigger().click();
    const button = trigger();
    spyOn(button, 'getBoundingClientRect').and.returnValues(
      new DOMRect(0, 160),
      new DOMRect(0, 130),
    );
    options()[1].click();
    fixture.detectChanges();
    expect(document.activeElement).toBe(button);
    expect(scroll).toHaveBeenCalledWith({ top: -30, behavior: 'instant' });
  });
  it('changes view even with no active element', () => {
    render([chart('Types')]);
    spyOnProperty(document, 'activeElement', 'get').and.returnValue(null);
    fixture.componentInstance.changeView('types', 'table', el().querySelector('article')!);
    fixture.detectChanges();
    expect(el().querySelector('table')).toBeTruthy();
  });
  it('keeps inside presses open, ignores outside presses while closed and restores focus without scrolling', () => {
    render([chart('Types')]);
    const press = (e: Element) =>
      e.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    const remove = spyOn(document, 'removeEventListener').and.callThrough();
    press(document.body);
    expect(remove.calls.allArgs().some(([type]) => type === 'scroll')).toBeFalse();
    const focus = spyOn(trigger(), 'focus').and.callThrough();
    trigger().click();
    press(options()[0]);
    press(trigger().firstElementChild!);
    fixture.detectChanges();
    expect(options().length).toBe(3);
    trigger().click();
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(document.activeElement).toBe(trigger());
  });
  it('fits above the bottom trigger then follows it down from the top on scroll', () => {
    render([chart('Types')]);

    const rect = spyOn(trigger(), 'getBoundingClientRect').and.returnValue(
      new DOMRect(innerWidth - 150, innerHeight - 48, 120, 36),
    );
    trigger().click();
    const menu = options()[0].parentElement!;
    expect(menu.offsetLeft + menu.offsetWidth).toBe(innerWidth - 30);
    expect(menu.offsetTop + menu.offsetHeight).toBe(innerHeight - 52);
    expect(menu.style.transformOrigin).toBe('right bottom');
    expect(menu.style.maxWidth).toBe(innerWidth - 16 + 'px');
    expect(menu.style.maxHeight).toBe(menu.offsetHeight + 'px');
    rect.and.returnValue(new DOMRect(0, 20, 60, 36));
    el().dispatchEvent(new Event('scroll'));
    expect(menu.offsetLeft).toBe(8);
    expect(menu.offsetTop).toBe(60);
    expect(menu.style.maxHeight).toBe(innerHeight - 68 + 'px');
    expect(menu.style.transformOrigin).toBe('right top');
    trigger().click();
    fixture.detectChanges();
    window.dispatchEvent(new Event('resize'));
    expect(options().length).toBe(0);
  });
  it('names the gains and losses view and omits copies only for changes', () => {
    render([chart('Movers since added')]);
    expect(trigger().innerText.trim()).toBe('Gains and losses');
    trigger().click();
    fixture.detectChanges();
    expect(options()[0].innerText.trim()).toBe('Gains and losses');
    options()[1].click();
    fixture.detectChanges();
    expect(Array.from(el().querySelectorAll('th'), (h) => h.textContent!.trim())).toEqual([
      'Card',
      'Change',
    ]);
    expect(el().querySelectorAll('tbody tr:first-child td').length).toBe(2);
  });
  it('draws the ranked type symbols and counts with a neutral fallback and keeps selection across views', () => {
    const filters = new CardFilters();
    fixture.componentRef.setInput('actions', { filters, changed: jasmine.createSpy() });
    localStorage.setItem(
      'pref.guest.display',
      JSON.stringify({ insightViews: { types: 'icons' } }),
    );
    const labels = [
      'Creature',
      'Instant',
      'Sorcery',
      'Enchantment',
      'Artifact',
      'Land',
      'Planeswalker',
      'Token',
      'Battle',
      'Conspiracy',
      'Dungeon',
      'Phenomenon',
      'Plane',
      'Scheme',
      'Tribal',
      'Vanguard',
      'Unknown',
      'Other',
    ];
    render([{ title: 'Types', points: labels.map((label, i) => ({ label, value: i + 1 })) }], 20);
    const tiles = Array.from(el().querySelectorAll<HTMLElement>('.type-tile'));
    expect(tiles.map((t) => t.querySelector('i')?.className)).toEqual([
      'ms ms-multiple',
      'ms ms-multiple',
      'ms ms-vanguard',
      'ms ms-tribal',
      'ms ms-scheme',
      'ms ms-plane',
      'ms ms-phenomenon',
      'ms ms-dungeon',
      'ms ms-conspiracy',
      'ms ms-battle',
      'ms ms-token',
      'ms ms-planeswalker',
      'ms ms-land',
      'ms ms-artifact',
      'ms ms-enchantment',
      'ms ms-sorcery',
      'ms ms-instant',
      'ms ms-creature',
    ]);
    expect(tiles[1]?.getAttribute('role')).toBe('img');
    expect(tiles[9]?.ariaLabel).toBe('Battle, 9, 45%');
    expect(tiles[9]?.textContent).toMatch(/Battle\s*9/);
    expect(el().textContent).toContain('A card with two types counts in both.');
    tiles[9]?.click();
    expect([...filters.types]).toEqual(['Battle']);
    trigger().click();
    fixture.detectChanges();
    options()[0].click();
    fixture.detectChanges();
    expect(el().querySelector('.sc-bar-row.chart-selected')?.ariaLabel).toBe('Battle, 9, 45%');
  });

  it('reveals a single finish on a late saved Donut and keeps its menu on Split bar', () => {
    try {
      saveAuth('a', 'Alice', true);
      TestBed.inject(PreferencesApiService).load().subscribe();
      render([chart('Finish', ['Foil'])], 2);
      expect(el().querySelector('app-view-menu')).toBeNull();
      http.expectOne('/api/preferences').flush({ insightViews: { rarityAndFinish: 'donut' } });
      fixture.detectChanges();
      expect(el().querySelector('circle')?.getAttribute('stroke-dasharray')).toBe('100 0');
      const button = trigger();
      button.click();
      fixture.detectChanges();
      options()
        .find((o) => o.textContent?.trim() === 'Split bar')!
        .click();
      fixture.detectChanges();
      const save = http.expectOne('/api/preferences');
      expect(save.request.body.insightViews).toEqual({ rarityAndFinish: 'splitBar' });
      save.flush(save.request.body);
      expect(trigger()).toBe(button);
      expect(button.ariaLabel).toBe('Finish view, Split bar');
      expect(el().querySelector('app-split-bar')).not.toBeNull();
    } finally {
      clearAuth();
    }
  });

  for (const [key, title, label] of [
    ['colors', 'Colors', 'Blue'],
    ['sets', 'Sets', 'March'],
  ]) {
    it('restores only the saved single answer for ' + title, () => {
      render(
        [
          { ...chart('Color identity', ['U']), buckets: [{ label: 'U', value: 2 }] },
          chart('Sets', ['MAR']),
          chart('Finish', ['Foil']),
        ],
        2,
      );
      expect(titles()).toEqual([]);
      TestBed.inject(PreferencesApiService).save({ insightViews: { [key]: 'table' } });
      fixture.detectChanges();
      expect(titles()).toEqual([title]);
      expect(el().querySelector('tbody')?.textContent).toContain(label);
      expect(el().querySelector('.summary')?.textContent).toContain('MAR');
    });
  }

  it('shows an icon share on focus and hover and dismisses it on Escape, blur or leave', () => {
    localStorage.setItem(
      'pref.guest.display',
      JSON.stringify({ insightViews: { types: 'icons' } }),
    );
    render([chart('Types', ['Battle', 'Land'])]);
    const tile = el().querySelector<HTMLElement>('.type-tile')!;
    const tip = () => tile.querySelector('[role=tooltip]')?.textContent?.trim();
    for (const [start, end] of [
      ['focus', 'blur'],
      ['pointerenter', 'pointerleave'],
    ]) {
      for (const escape of [false, true]) {
        tile.dispatchEvent(new Event(start));
        fixture.detectChanges();
        expect(tip()).toBe('Battle, 2, 50%');
        tile.dispatchEvent(
          escape ? new KeyboardEvent('keydown', { key: 'Escape' }) : new Event(end),
        );
        fixture.detectChanges();
        expect(tip()).toBeUndefined();
      }
    }
  });

  it('shows a single type only with an explicit Bars choice', () => {
    render([chart('Types', ['Artifact'])], 2);
    expect(el().querySelector('app-view-menu')).toBeNull();
    TestBed.inject(PreferencesApiService).save({ insightViews: { types: 'bars' } });
    fixture.detectChanges();
    expect(trigger().ariaLabel).toBe('Types view, Bars');
  });

  it('keeps one type and both whole rings reachable for one card', () => {
    localStorage.setItem(
      'pref.guest.display',
      JSON.stringify({ insightViews: { types: 'icons', rarityAndFinish: 'donut' } }),
    );
    render(
      [chart('Types', ['Artifact']), chart('Rarity', ['rare']), chart('Finish', ['nonfoil'])].map(
        (c) => ({ ...c, points: [{ ...c.points![0], value: 1 }] }),
      ),
      1,
    );
    expect(el().querySelector('.type-tile')?.ariaLabel).toBe('Artifact, 1, 100%');
    expect(
      Array.from(el().querySelectorAll('circle'), (c) => [
        c.getAttribute('stroke'),
        c.getAttribute('stroke-dasharray'),
      ]),
    ).toEqual([
      ['var(--chart-rare)', '100 0'],
      ['var(--chart-common)', '100 0'],
    ]);
    expect(Array.from(el().querySelectorAll('.pc-legend-row'), (r) => r.ariaLabel)).toEqual([
      'Rare, 1, 100%',
      'Regular, 1, 100%',
    ]);
  });

  for (const [kind, values, order, split] of [
    ['mixed', [1, -2, -5, 7, -4], [7, 1, -5, -4, -2], 2],
    ['more gains', [2, 6, -3, 4], [6, 4, 2, -3], 3],
    ['gains', [1, 5, 2, 4, 3], [5, 4, 3, 2, 1], 3],
    ['losses', [-1, -4, -3, -2], [-4, -3, -2, -1], 2],
  ] as const) {
    it('reads Movers Art down each column, then in the same order on phones: ' + kind, () => {
      localStorage.setItem(
        'pref.guest.display',
        JSON.stringify({ insightViews: { movers: 'art' } }),
      );
      fixture.componentRef.setInput('actions', { filters: new CardFilters() });
      render([
        {
          title: 'Movers since added',
          points: values.map((value) => ({ value, label: String(value), oracleId: String(value) })),
        },
      ]);
      const host = el().querySelector<HTMLElement>('app-top-cards')!;
      const rows = Array.from(host.querySelectorAll('li'));
      expect(rows.map((r) => r.querySelector('strong')!.textContent)).toEqual(order.map(String));
      for (const width of [494, 493]) {
        host.style.width = width + 'px';
        const rects = rows.map((r) => r.getBoundingClientRect());
        expect(rects.map((b) => b.left - rects[0].left)).toEqual(
          order.map((_, i) => (width === 494 && i >= split ? 253 : 0)),
        );
        for (let j = 1; j < rows.length; j++) {
          if (width === 494 && j === split) expect(rects[j].top).toBe(rects[0].top);
          else expect(rects[j].top).toBeGreaterThan(rects[j - 1].top);
        }
      }
      rows[0].focus();
      for (const row of rows.slice(1)) {
        document.activeElement!.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
        );
        fixture.detectChanges();
        expect(document.activeElement).toBe(row);
        expect(Array.from(host.querySelectorAll('[tabindex="0"]'))).toEqual([row]);
      }
    });
  }

  it('uses signed art for movers only, forwards the card and removes prices when hidden', () => {
    const lookup = jasmine.createSpy();
    fixture.componentRef.setInput('actions', { filters: new CardFilters(), lookup });
    localStorage.setItem('pref.guest.display', JSON.stringify({ insightViews: { movers: 'art' } }));
    const gain = { label: 'Up', value: 2.01, oracleId: 'up', artUri: 'data:,', copies: 2 };
    const loss = { label: 'Down', value: -0.01, oracleId: 'down' };
    render([
      { title: 'Movers since added', points: [loss, gain] },
      { title: 'Most valuable', points: [gain] },
    ]);
    const rows = Array.from(el().querySelectorAll<HTMLElement>('app-top-cards li'));
    expect(rows.map((r) => r.ariaLabel)).toEqual([
      'Up, +$2.01, 2 copies',
      'Down, −$0.01',
      'Up, $2.01, 2 copies, 50%',
    ]);
    expect(rows.map((r) => r.querySelector<HTMLElement>('.price')?.innerText.trim())).toEqual([
      '↑ +$2.01\n2 copies',
      '↓ −$0.01',
      '$2.01 · 2 copies',
    ]);
    expect(rows[1]?.querySelector('strong')?.textContent).toBe('Down');
    rows[1]?.click();
    expect(lookup).toHaveBeenCalledOnceWith(
      jasmine.objectContaining(loss),
      rows[1],
      'Movers since added',
    );
    TestBed.inject(UiPreferencesService).update({ hideCollectionValue: true });
    fixture.detectChanges();
    expect(
      el().querySelector('app-top-cards, [role=tooltip], [aria-label*="$"], [title*="$"]'),
    ).toBeNull();
    expect(el().textContent).not.toContain('$');
  });

  it('shows boundary shares exactly as announced', () => {
    render(
      [
        {
          title: 'Types',
          points: [
            { label: 'Creature', value: 499 },
            { label: 'Instant', value: 1 },
          ],
        },
      ],
      500,
    );
    trigger().click();
    fixture.detectChanges();
    options()[1].click();
    fixture.detectChanges();
    expect(Array.from(el().querySelectorAll('tbody td:last-child'), (c) => c.textContent)).toEqual([
      '>99%',
      '<1%',
    ]);
    expect(el().querySelector('th')!.textContent).toBe('Type');
  });
  it('tracks nested scrolling until dismissal or destruction', () => {
    render([chart('Types')]);
    const remove = spyOn(document, 'removeEventListener').and.callThrough();
    const add = spyOn(document, 'addEventListener').and.callThrough();
    const rect = spyOn(trigger(), 'getBoundingClientRect').and.callThrough();
    trigger().click();
    fixture.detectChanges();
    rect.calls.reset();
    el().dispatchEvent(new Event('scroll'));
    expect(rect).toHaveBeenCalled();
    const listener = add.calls
      .allArgs()
      .find((args) => args[0] === 'scroll' && args[2] === true)?.[1];
    expect(listener).toBeDefined();
    trigger().click();
    fixture.detectChanges();
    expect(remove).toHaveBeenCalledWith('scroll', listener!, true);
    trigger().click();
    fixture.detectChanges();
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    fixture.detectChanges();
    expect(options().length).toBe(0);
    expect(remove.calls.allArgs().filter((args) => args[1] === listener).length).toBe(2);
    trigger().click();
    fixture.detectChanges();
    remove.calls.reset();
    fixture.destroy();
    expect(remove).toHaveBeenCalledWith('scroll', listener!, true);
  });
  it('leaves with the shared menu exit motion, still looking like the menu', async () => {
    const motion = TestBed.inject(UiPreferencesService);
    motion.state.set({ ...motion.state(), reduceMotion: false });
    document.documentElement.classList.remove('reduce-motion');
    spyOn(window, 'matchMedia').and.returnValue({ matches: false } as MediaQueryList);
    document.body.append(el());
    render([chart('Types')], 6);
    trigger().click();
    fixture.detectChanges();
    const open = getComputedStyle(document.querySelector('[role=menu]')!).backgroundColor;
    options()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    const copies = document.querySelectorAll<HTMLElement>('[data-leaving="menu"]');
    expect(copies.length).toBe(1);
    const leaving = copies[0];
    expect(leaving.inert).toBeTrue();
    expect(getComputedStyle(leaving).backgroundColor).toBe(open);
    expect(options().length).toBe(0);
    await new Promise((done) => setTimeout(done, 500));
    expect(document.querySelector('[data-leaving="menu"]')).toBeNull();
  });
  it('keeps the Types menu through refresh and restores focus on Escape and choice', () => {
    render([chart('Types')], 6);
    trigger().click();
    fixture.detectChanges();
    expect(options().map((o) => o.innerText.trim())).toEqual(['Bars', 'Table', 'Icons']);
    expect(options()[0].getAttribute('aria-checked')).toBe('true');
    render([chart('Types', ['Land', 'Instant'])], 6);
    options()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(options().length).toBe(0);
    expect(document.activeElement).toBe(trigger());
    trigger().click();
    fixture.detectChanges();
    options()[1].click();
    fixture.detectChanges();
    expect(document.activeElement).toBe(trigger());
    expect(el().querySelector('tbody')!.textContent).toContain('Land');
    fixture.destroy();
    fixture = TestBed.createComponent(CollectionInsightsComponent);
    render([chart('Types')], 6);
    expect(el().querySelector('table')).toBeTruthy();
  });
  it('shows all seven buckets and carries exact blue through the switch with one arrow group', () => {
    const filters = new CardFilters();
    filters.toggleColor('U');
    filters.colorMode = 'exactly';
    fixture.componentRef.setInput('actions', { filters, changed: jasmine.createSpy() });
    render(
      [{ ...chart('Color identity', ['U', 'G']), buckets: chart('Colors', ['U', 'G']).points }],
      10,
    );
    trigger().click();
    fixture.detectChanges();
    options()[1].click();
    fixture.detectChanges();
    const blue = el().querySelector<HTMLElement>('.sc-bar-row[aria-label^="Blue,"]')!;
    expect(blue.getAttribute('aria-pressed')).toBe('true');
    trigger().click();
    fixture.detectChanges();
    options()[2].click();
    fixture.detectChanges();
    const rows = el().querySelectorAll<HTMLElement>('tbody tr');
    const marks = el().querySelectorAll<HTMLElement>('tbody td:first-child [tabindex]');
    expect(rows.length).toBe(7);
    expect(el().querySelector('th')!.textContent).toBe('Color');
    expect(rows[1].querySelector('.ms.ms-cost.ms-u[aria-hidden=true]')).toBeTruthy();
    expect(el().querySelectorAll('tbody [tabindex="0"]').length).toBe(1);
    expect(rows[1].lastElementChild!.textContent).toBe('50%');
    expect(marks[1].getAttribute('aria-label')).toBe('Blue, 2, 50%');
    expect(marks[1].getAttribute('aria-pressed')).toBe('true');
    marks[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    expect(document.activeElement).toBe(marks[1]);
    marks[1].click();
    expect(filters.colors.size).toBe(0);
  });

  it('restores all 200 set rows from a guest reload, including the longest name', () => {
    localStorage.setItem('pref.guest.display', JSON.stringify({ insightViews: { sets: 'table' } }));
    const names = Array.from({ length: 200 }, (_, i) => String(i).padStart(60, 'A'));
    render([chart('Sets', names)], 400);
    const rows = el().querySelectorAll('tbody tr');
    expect(rows.length).toBe(200);
    expect(rows[0].querySelector('app-set-icon')).toBeTruthy();
    expect(rows[199].firstElementChild!.textContent).toBe(names[199]);
  });
  it('names each set row as its tile does, not by its code', () => {
    localStorage.setItem('pref.guest.display', JSON.stringify({ insightViews: { sets: 'table' } }));
    render([chart('Sets', ['MAR', 'B'])]);
    const row = el().querySelector('tbody tr')!;
    expect(row.firstElementChild!.textContent!.trim()).toBe('March');
    expect(row.querySelector('[tabindex]')?.getAttribute('aria-label')).toBe('March, 2, 50%');
  });
  it('opens the selected card from the value table and hides all amounts on request', () => {
    localStorage.setItem(
      'pref.guest.display',
      JSON.stringify({ insightViews: { mostValuable: 'table' } }),
    );
    const lookup = jasmine.createSpy();
    fixture.componentRef.setInput('actions', { filters: new CardFilters(), lookup });
    render(
      [
        {
          title: 'Most valuable',
          points: [{ label: 'Card', value: 2063.32, oracleId: 'card', copies: 2 }],
        },
      ],
      1,
    );
    const row = el().querySelector<HTMLElement>('tbody tr')!;
    expect(Array.from(el().querySelectorAll('th'), (h) => h.textContent!.trim())).toEqual([
      'Card',
      'Copies',
      'Value',
    ]);
    expect(row.lastElementChild!.textContent).toBe('$2,063.32');
    const mark = row.querySelector<HTMLElement>('[tabindex]')!;
    mark.click();
    expect(lookup).toHaveBeenCalledWith(
      jasmine.objectContaining({ oracleId: 'card' }),
      mark,
      'Most valuable',
    );
    const prefs = TestBed.inject(UiPreferencesService);
    prefs.state.set({ ...prefs.state(), hideCollectionValue: true });
    fixture.detectChanges();
    expect(el().querySelector('table')).toBeNull();
    expect(el().textContent).not.toContain('$');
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
  it('says the server’s wait by the count and holds Try again for it (MtgEngine#982)', () => {
    jasmine.clock().install();
    const filters = new CardFilters();
    filters.toggleColor('U');
    fixture.componentRef.setInput('actions', { filters });
    fixture.componentRef.setInput('failed', 'Too many requests. Try again in 37 seconds.');
    const retry = jasmine.createSpy();
    fixture.componentInstance.retry.subscribe(retry);
    render([chart('Mana curve', ['1'])]);
    const strip = el().querySelector('.chart-strip')!;
    expect(strip.textContent).toContain('Too many requests. Try again in 37 seconds.');
    const button = strip.querySelector<HTMLButtonElement>('span button')!;
    button.click();
    expect(retry).not.toHaveBeenCalled();
    expect(button.getAttribute('aria-disabled')).toBe('true');
    jasmine.clock().tick(37000);
    jasmine.clock().uninstall();
    fixture.detectChanges();
    button.click();
    expect(retry).toHaveBeenCalledTimes(1);
  });
  it('holds the card lookup’s Retry for the wait, then says it can be pressed', () => {
    jasmine.clock().install();
    const retry = jasmine.createSpy();
    fixture.componentRef.setInput('lookup', {
      title: 'Mana curve',
      message: 'Could not load card. Too many requests. Try again in 37 seconds.',
      retry,
    });
    render([chart('Mana curve', ['1'])]);
    const line = () => el().querySelector('.lookup')!;
    line().querySelector('button')!.click();
    expect(retry).not.toHaveBeenCalled();
    jasmine.clock().tick(37000);
    jasmine.clock().uninstall();
    fixture.detectChanges();
    expect(line().textContent).toContain('You can try again now.');
    line().querySelector('button')!.click();
    expect(retry).toHaveBeenCalledTimes(1);
  });
  describe('line views', () => {
    const points = () =>
      Array.from(el().querySelectorAll<HTMLElement>('app-insight-line [tabindex]'));
    function choose(name: string) {
      trigger().click();
      const item = Array.from(options()).find((o) => o.textContent!.trim() === name);
      expect(item).withContext(name).toBeDefined();
      item?.click();
      fixture.detectChanges();
    }
    const month = (back: number) => {
      const now = new Date();
      return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back));
    };
    const date = (back: number) => month(back).toISOString().slice(0, 7);
    const label = (back: number) =>
      month(back).toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
    it('keeps counts against their own dots and hides crowded valleys', async () => {
      render([chart('Mana curve', ['0', '4', '7'])], 6);
      choose('Line');
      const plot = el().querySelector<HTMLElement>('app-insight-line .plot')!;
      const counts = points().map((e) => e.querySelector<HTMLElement>('.count')!);
      for (const count of counts) count.style.width = '32px';
      const resize = async (width: number) => {
        plot.style.cssText = 'flex:none;height:100px;width:' + width + 'px';
        await new Promise<void>((resolve) => {
          const observer = new ResizeObserver(() => {
            observer.disconnect();
            // Let the observer finish before the next resize.
            requestAnimationFrame(() => resolve());
          });
          observer.observe(plot);
        });
        fixture.detectChanges();
      };
      const shown = () =>
        counts.flatMap((e, i) => (getComputedStyle(e).visibility === 'visible' ? [i] : []));
      for (const width of [320, 240]) {
        await resize(width);
        expect(shown()).toEqual([0, 2, 4, 7]);
        const dots = points().map((e) => e.querySelector('.dot')!.getBoundingClientRect());
        const boxes = Array.from(plot.querySelectorAll('.axis,.count')).filter(
          (e) => getComputedStyle(e).visibility === 'visible',
        );
        const card = plot.parentElement!.getBoundingClientRect();
        for (const i of shown()) {
          const r = counts[i].getBoundingClientRect();
          const distance = (d: DOMRect) =>
            Math.hypot(
              Math.max(0, r.left - d.left - 4, d.left + 4 - r.right),
              Math.max(0, r.top - d.top - 4, d.top + 4 - r.bottom),
            );
          expect(distance(dots[i])).toBe(10);
          expect(distance(dots[i])).toBeLessThan(
            Math.min(...dots.filter((_, j) => j !== i).map(distance)),
          );
          expect(
            r.left >= card.left &&
              r.right <= card.right &&
              r.top >= card.top &&
              r.bottom <= card.bottom,
          ).toBeTrue();
          for (const e of boxes) {
            if (e === counts[i]) continue;
            const b = e.getBoundingClientRect();
            expect(
              r.right <= b.left || r.left >= b.right || r.bottom <= b.top || r.top >= b.bottom,
            ).toBeTrue();
          }
          for (let j = 1; j < dots.length; j++) {
            const a = dots[j - 1],
              b = dots[j];
            const y = (x: number) =>
              a.top + 4 + ((b.top - a.top) * (x - a.left - 4)) / (b.left - a.left);
            const l = Math.max(r.left - 1, a.left + 4),
              h = Math.min(r.right + 1, b.left + 4);
            if (l <= h)
              expect(
                Math.min(y(l), y(h)) > r.bottom + 1 || Math.max(y(l), y(h)) < r.top - 1,
              ).toBeTrue();
          }
        }
      }
      // The first point is on the baseline with a steep rise and no room below.
      render([chart('Mana curve', ['1', '4', '7'])], 6);
      counts[0].style.width = '40px';
      await resize(240);
      const first = points()[0].querySelector('.dot')!.getBoundingClientRect();
      expect(shown()).toContain(0);
      expect(counts[0].getBoundingClientRect().left - first.right).toBe(4);
    });
    // A turned phone or a new text size brings no click or request with it, so these two
    // never call detectChanges after the change: the screen has to update on its own.
    describe('with no other event', () => {
      // Two frames: ResizeObserver reports between the first one's layout and its paint.
      const painted = () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
      const plot = () => el().querySelector<HTMLElement>('app-insight-line .plot')!;
      const counts = () => points().map((e) => e.querySelector<HTMLElement>('.count')!);
      const root = document.documentElement;
      let scale: string;
      beforeEach(() => (scale = root.style.getPropertyValue('--text-scale')));
      afterEach(() => root.style.setProperty('--text-scale', scale));

      async function line(curve = chart('Mana curve', ['0', '4', '7'])) {
        render([curve], 6);
        choose('Line');
        fixture.autoDetectChanges();
        await painted();
      }
      // Renders the first placement, as any later click would. Then lets the menu's own
      // timers finish: one still pending would render the change under test for it.
      async function placed(curve?: CollectionInsight) {
        await line(curve);
        await fixture.whenStable();
        fixture.detectChanges();
        await painted();
      }

      it('shows the counts as soon as Line opens', async () => {
        await line();
        expect(
          counts().filter((e) => getComputedStyle(e).visibility === 'visible').length,
        ).toBeGreaterThan(1);
      });

      it('hides the crowded counts when the plot narrows', async () => {
        await placed();
        for (const count of counts()) count.style.width = '32px';
        const size = async (width: number, height: number) => {
          plot().style.cssText = `flex:none;width:${width}px;height:${height}px`;
          await painted();
        };
        const shown = () =>
          counts().flatMap((e, i) => (getComputedStyle(e).visibility === 'visible' ? [i] : []));
        // Wide and flat enough for the sloping segments to pass under every count.
        await size(800, 40);
        expect(shown()).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
        await size(240, 100);
        expect(shown()).toEqual([0, 2, 4, 7]);
      });

      it('keeps each count against its dot when the text size changes', async () => {
        root.style.setProperty('--text-scale', '2');
        // A steep first segment puts a count below its dot, by an offset that holds its height.
        await placed({
          title: 'Mana curve',
          points: [1234, 3456, 2900, 2110, 1230, 789, 500, 126].map((value, i) => ({
            label: String(i),
            value,
          })),
        });
        // From the dot's centre to the nearest edge of each visible count.
        const gaps = () =>
          counts().flatMap((count, i) => {
            if (getComputedStyle(count).visibility === 'hidden') return [];
            const r = count.getBoundingClientRect();
            const d = points()[i].querySelector('.dot')!.getBoundingClientRect();
            const x = d.left + d.width / 2,
              y = d.top + d.height / 2;
            return [
              Math.round(
                Math.hypot(
                  Math.max(0, r.left - x, x - r.right),
                  Math.max(0, r.top - y, y - r.bottom),
                ),
              ),
            ];
          });
        const against = () => gaps().filter((gap) => gap < 8 || gap > 12);
        expect(against()).withContext('200% text').toEqual([]);
        expect(counts().some((e) => parseFloat(e.style.translate.split(' ')[1]) > 0))
          .withContext('a count below its dot')
          .toBeTrue();
        root.style.setProperty('--text-scale', '1');
        await painted();
        expect(gaps().length).toBeGreaterThan(1);
        expect(against()).withContext('100% text').toEqual([]);
      });
    });
    it('keeps the column names, lands and selected mana filter across Line and Table', () => {
      const filters = new CardFilters();
      const refresh = () => fixture.componentRef.setInput('actions', { filters, changed: refresh });
      refresh();
      render([{ ...chart('Mana curve', ['0', '3', '7', '9']), lands: 2 }], 8);
      const names = Array.from(el().querySelectorAll('.sc-vbar-col'), (e) => e.ariaLabel);
      expect(names.length).toBe(8);
      choose('Line');
      expect(points().map((e) => e.ariaLabel)).toEqual(names);
      expect(el().querySelector('polyline')?.getAttribute('points')).toBe(
        '6.25,50 18.75,100 31.25,100 43.75,50 56.25,100 68.75,100 81.25,100 93.75,0',
      );
      expect(points().map((e) => e.querySelector('.count')?.textContent?.trim())).toEqual([
        '2',
        '0',
        '0',
        '2',
        '0',
        '0',
        '0',
        '4',
      ]);
      expect(el().textContent).toContain('0 includes 2 lands');
      points()[7]?.click();
      fixture.detectChanges();
      expect(filters.cmc).toBe('7+');
      expect(points()[7]?.getAttribute('aria-pressed')).toBe('true');
      choose('Table');
      expect(el().querySelector('tbody .chart-selected')?.ariaLabel).toBe(
        'Mana value 7+, 4 cards, 50%',
      );
      choose('Line');
      expect(points()[7]?.classList.contains('chart-selected')).toBeTrue();
    });
    it('carries the running sum through a missing month without changing the monthly table', () => {
      fixture.componentRef.setInput('actions', { filters: new CardFilters() });
      render(
        [
          {
            title: 'Acquisitions',
            points: [
              { label: date(0), value: 3 },
              { label: date(2), value: 1200 },
            ],
          },
        ],
        1500,
      );
      choose('Running total');
      expect(
        el().querySelector('app-insight-line')!.parentElement!.querySelector('app-stats-chart'),
      ).toBeNull();
      expect(el().textContent).toContain('Added in the last 12 months');
      expect(points().map((p) => p.ariaLabel)).toEqual([
        label(2) + ', running total 1,200',
        label(1) + ', running total 1,200',
        label(0) + ', running total 1,203',
      ]);
      expect(points().map((p) => p.tabIndex)).toEqual([0, -1, -1]);
      points()[0]?.focus();
      points()[0]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
      fixture.detectChanges();
      expect(document.activeElement).toBe(points()[2]);
      expect(el().querySelector('[role=tooltip]')?.textContent).toContain('1,203');
      choose('Table');
      expect(
        Array.from(el().querySelectorAll('tbody td:nth-child(2)'), (e) => e.textContent!.trim()),
      ).toEqual(['1,200', '0', '3']);
    });
    for (const [title, key, view] of [
      ['Mana curve', 'manaCurve', 'line'],
      ['Acquisitions', 'cardsAdded', 'runningTotal'],
    ]) {
      it('draws one labelled point from a saved ' + view + ' choice for a single card', () => {
        localStorage.setItem(
          'pref.guest.display',
          JSON.stringify({ insightViews: { [key]: view } }),
        );
        render(
          [{ title, points: [{ label: title === 'Mana curve' ? '4' : date(0), value: 1 }] }],
          1,
        );
        expect(points().length).toBe(1);
        expect(points()[0]?.querySelector('.count')?.textContent?.trim()).toBe('1');
        expect(el().querySelector('polyline')).toBeNull();
      });
    }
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
    const toggle = el().querySelector<HTMLButtonElement>('.collection-insights > button')!;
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
      const toggle = () => el().querySelector('.collection-insights > button[aria-expanded]')!;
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

describe('Set table outside the binder', () => {
  it('uses the code without a catalog', () => {
    TestBed.configureTestingModule({
      imports: [CollectionInsightsComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    localStorage.setItem('pref.guest.display', JSON.stringify({ insightViews: { sets: 'table' } }));
    try {
      const f = TestBed.createComponent(CollectionInsightsComponent);
      f.componentRef.setInput('summary', [
        {
          title: 'Sets',
          points: [
            { label: 'MAR', value: 2 },
            { label: 'ABC', value: 1 },
          ],
        },
      ]);
      f.componentRef.setInput('copies', 3);
      f.detectChanges();
      expect(f.nativeElement.querySelector('tbody td').textContent.trim()).toBe('MAR');
    } finally {
      localStorage.removeItem('pref.guest.display');
    }
  });
});
