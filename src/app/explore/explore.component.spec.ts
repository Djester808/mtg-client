import { By } from '@angular/platform-browser';
import { signal } from '@angular/core';
import { BreakpointsService } from '../shared/breakpoints.service';
import { SelectMenuComponent } from '../components/select-menu/select-menu.component';
import { TestBed, fakeAsync, tick, flush, discardPeriodicTasks } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';
import { provideMockStore } from '@ngrx/store/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { OfflineNoticeService } from '../shared/offline-notice.service';
import { ExploreComponent } from './explore.component';
import { ExploreApiService, ExploreEntry, ExplorePage } from '../services/explore-api.service';
import { DeckApiService, DeckDetailDto, DeckDto } from '../services/deck-api.service';
import { CardDto, CollectionCardDto } from '../models/card.models';

describe('Explore', () => {
  it('keeps the latest submitted search when responses arrive out of order', () => {
    const c = TestBed.createComponent(ExploreComponent).componentInstance;
    const first = new Subject<ExploreEntry[]>(),
      second = new Subject<ExploreEntry[]>();
    api.search.and.returnValues(first, second);
    c.searchText = 'old';
    c.search();
    c.searchText = 'new';
    c.search();
    second.next([{ ...entry, name: 'new' }]);
    first.next([{ ...entry, name: 'old' }]);
    expect(c.directory()[0].name).toBe('new');
  });
  const card = { oracleId: 'sol', name: 'Sol Ring', prices: { usd: 2 } } as CardDto;
  const entry: ExploreEntry = {
    name: 'Sol Ring',
    card,
    decks: 20,
    potential: 40,
    inclusion: 0.5,
    synergy: 0.1,
    trend: 2,
    quantity: 2,
  };
  const page = {
    hasPage: true,
    subject: card,
    kind: 'average',
    variant: '',
    sections: [{ tag: 'artifact', title: 'Artifacts', cards: [entry] }],
    variants: [],
    similar: [],
    commanders: [],
    charts: [],
    fetchedAt: '2026-10-20',
  } as unknown as ExplorePage;
  let params: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  let api: jasmine.SpyObj<ExploreApiService>;
  let decks: jasmine.SpyObj<DeckApiService>;
  beforeEach(() => {
    params = new BehaviorSubject(convertToParamMap({}));
    api = jasmine.createSpyObj('ExploreApiService', ['directory', 'page', 'search', 'copyAverage']);
    api.directory.and.returnValue(of({ fetchedAt: '2026-10-20', commanders: [entry] }));
    api.page.and.returnValue(of(page));
    api.search.and.returnValue(of([entry]));
    decks = jasmine.createSpyObj('DeckApiService', ['getDecks', 'addCard']);
    decks.getDecks.and.returnValue(of([]));
    decks.addCard.and.returnValue(of({} as CollectionCardDto));
    TestBed.configureTestingModule({
      imports: [ExploreComponent],
      providers: [
        provideRouter([]),
        provideMockStore({ initialState: { auth: { token: 'token' } } }),
        {
          provide: ActivatedRoute,
          useValue: {
            paramMap: params,
            queryParamMap: of(convertToParamMap({ variant: 'budget' })),
            snapshot: { data: { kind: 'average' } },
          },
        },
        { provide: ExploreApiService, useValue: api },
        { provide: DeckApiService, useValue: decks },
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
  });
  /** Which layout is drawn: Karma's own window is not one to rely on. */
  const screen = (phone: boolean) =>
    Object.assign(TestBed.inject(BreakpointsService), {
      isPhone: signal(phone),
      isShortLandscape: signal(false),
    });
  it('opens commander entries on card pages as commanders', () => {
    const c = TestBed.createComponent(ExploreComponent).componentInstance;
    c.page.set({ ...page, kind: 'card' });
    const commander = { ...entry, kind: 'commander' };
    expect(c.link(commander)).toEqual(['/explore', 'commanders', 'sol']);
  });
  it('narrows a phone list through one sheet that counts, clears and keeps the address', () => {
    TestBed.overrideProvider(ActivatedRoute, {
      useValue: {
        paramMap: params,
        queryParamMap: of(convertToParamMap({ q: 'nothing', rarity: 'rare' })),
        snapshot: {
          data: { kind: 'average' },
          paramMap: convertToParamMap({ id: 'sol' }),
          queryParams: { rarity: 'rare' },
        },
      },
    });
    screen(true);
    params.next(convertToParamMap({ id: 'sol' }));
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    const f = TestBed.createComponent(ExploreComponent);
    const c = f.componentInstance;
    f.detectChanges();
    const sheet = c.sheet();
    expect(sheet.key).toBe('explore');
    expect(sheet.count).toBe('0 of 1 card');
    expect(sheet.tokens.map((t) => t.name)).toEqual(['Search: nothing', 'Rarity: Rare']);
    expect(c.isHome).toBeFalse();
    expect(c.sortOptions()[0].buttonPrefix).toBe('Sort');
    expect(f.nativeElement.querySelector('.sheet-tools .filters-trigger')).not.toBeNull();
    sheet.clear();
    expect(navigate.calls.mostRecent().args[1]?.queryParams).toEqual({
      q: null,
      section: null,
      color: null,
      rarity: null,
      type: null,
      with: null,
      without: null,
    });
    sheet.keepAddress()();
    expect(navigate.calls.mostRecent().args[1]?.queryParams).toEqual({ rarity: 'rare' });
    f.destroy();
  });
  it('keeps the row of fields, and no sheet, on a wide screen', () => {
    screen(false);
    const f = TestBed.createComponent(ExploreComponent);
    f.detectChanges();
    expect(f.componentInstance.isHome).toBeTrue();
    expect(f.componentInstance.sortOptions()[0].buttonPrefix).toBeUndefined();
    expect(f.nativeElement.querySelector('.filters-trigger')).toBeNull();
    expect(f.componentInstance.sheet().count).toBe('1 result');
    f.destroy();
  });
  it('restores sorting from the page URL', () => {
    TestBed.overrideProvider(ActivatedRoute, {
      useValue: {
        paramMap: params,
        queryParamMap: of(
          convertToParamMap({ sort: 'name', q: 'ring', view: 'grid', section: 'artifact' }),
        ),
        snapshot: { data: { kind: 'commander' } },
      },
    });
    const c = TestBed.createComponent(ExploreComponent).componentInstance;
    expect(c.sort()).toBe('name');
    expect(c.query()).toBe('ring');
    expect(c.view()).toBe('grid');
    expect(c.section()).toBe('artifact');
  });
  it('loads directory, searches both kinds, and filters immutable sections', () => {
    const c = TestBed.createComponent(ExploreComponent).componentInstance;
    expect(c.directory()).toEqual([entry]);
    expect(c.loading()).toBeFalse();
    c.search();
    expect(api.search).not.toHaveBeenCalled();
    c.searchText = '   ';
    c.search();
    expect(api.search).not.toHaveBeenCalled();
    c.searchText = ' Ring ';
    c.searchKind = 'card';
    c.search();
    expect(api.search).toHaveBeenCalledWith('Ring', 'card');
    expect(c.link(entry)).toEqual(['/explore', 'cards', 'sol']);
    c.query.set('missing');
    expect(c.visibleSections()).toEqual([]);
    c.query.set('ring');
    expect(c.visibleSections()[0].cards).toEqual([entry]);
    c.page.set(page);
    c.section.set('artifact');
    expect(c.totalCards()).toBe(2);
    c.section.set('other');
    expect(c.visibleSections()).toEqual([]);
  });
  it('reloads pages when route parameters change and reports upstream errors', () => {
    const c = TestBed.createComponent(ExploreComponent).componentInstance;
    params.next(convertToParamMap({ id: 'sol' }));
    expect(api.page).toHaveBeenCalledWith('sol', 'average', 'budget');
    expect(c.page()).toBe(page);
    api.page.and.returnValue(throwError(() => new Error('offline')));
    params.next(convertToParamMap({ id: 'other' }));
    expect(c.error()).toContain("didn't load");
    expect(c.page()).toBeNull();
    api.search.and.returnValue(throwError(() => new Error('offline')));
    c.searchText = 'Ring';
    c.search();
    expect(c.error()).toContain('Search');
    const router = TestBed.inject(Router);
    spyOn(router, 'navigate').and.resolveTo(true);
    c.changeVariant('budget');
    expect(router.navigate).toHaveBeenCalled();
  });
  it('refreshes saved deck choices only while Add is open and keeps the draft', () => {
    const c = TestBed.createComponent(ExploreComponent).componentInstance;
    const notice = TestBed.inject(OfflineNoticeService);
    c.openAdd(entry);
    c.destination = 'deck';
    c.quantity = 7;
    notice.showingSaved(100);
    decks.getDecks.and.returnValue(of([{ id: 'deck', name: 'Renamed' } as DeckDto]));
    notice.reachedServer();
    expect(c.decks().map((d) => d.name)).toEqual(['Renamed']);
    expect(c.destination).toBe('deck');
    expect(c.quantity).toBe(7);
    c.pending.set(null);
    notice.serverUnreachable();
    notice.reachedServer();
    expect(decks.getDecks).toHaveBeenCalledTimes(2);
  });

  it('adds the selected quantity once and preserves the dialog on failure', () => {
    const c = TestBed.createComponent(ExploreComponent).componentInstance;
    c.openAdd(entry);
    expect(c.quantity).toBe(2);
    c.add();
    expect(decks.addCard).not.toHaveBeenCalled();
    c.destination = 'deck';
    c.quantity = 1.5;
    c.add();
    expect(decks.addCard).not.toHaveBeenCalled();
    c.quantity = 2;
    c.add();
    expect(decks.addCard).toHaveBeenCalledWith('deck', {
      oracleId: 'sol',
      quantity: 2,
      quantityFoil: 0,
    });
    expect(c.pending()).toBeNull();
    expect(c.notice()).toContain('Added');
    decks.addCard.and.returnValue(throwError(() => new Error()));
    c.openAdd(entry);
    c.destination = 'deck';
    c.add();
    expect(c.pending()).toBe(entry);
    expect(c.saving()).toBeFalse();
    expect(c.notice()).toContain('could not');
    decks.getDecks.and.returnValue(throwError(() => new Error()));
    c.openAdd(entry);
    expect(c.notice()).toContain('loaded');
  });
  it('copies the entire average deck and reports failure without a partial deck', () => {
    const c = TestBed.createComponent(ExploreComponent).componentInstance;
    c.copyAverage();
    expect(api.copyAverage).not.toHaveBeenCalled();
    c.page.set(page);
    api.copyAverage.and.returnValue(of({ id: 'copied' } as DeckDetailDto));
    const router = TestBed.inject(Router);
    spyOn(router, 'navigate').and.resolveTo(true);
    c.copyAverage();
    expect(router.navigate).toHaveBeenCalledWith(['/deck', 'copied']);
    expect(c.saving()).toBeFalse();
    api.copyAverage.and.returnValue(throwError(() => new Error()));
    c.copyAverage();
    expect(c.notice()).toContain('No partial deck');
    expect(c.saving()).toBeFalse();
  });
  it('routes each filter by its stored key and uses the menu choice for search, variant and destination', () => {
    const f = TestBed.createComponent(ExploreComponent);
    const c = f.componentInstance;
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    f.detectChanges();
    const choose = (name: string, value: string) => {
      const host = f.debugElement
        .queryAll(By.directive(SelectMenuComponent))
        .find((el) => el.componentInstance.ariaLabel === name);
      expect(host).withContext(name).toBeDefined();
      const menu: SelectMenuComponent = host!.componentInstance;
      const row = menu.options.find((o) => o.value === value)!;
      expect(row).withContext(name).toBeDefined();
      menu.valueChange.emit(row.value);
    };
    choose('Search for', 'card');
    c.searchText = 'Ring';
    c.search();
    expect(api.search).toHaveBeenCalledWith('Ring', 'card');
    c.page.set({
      ...page,
      variants: [
        { key: '', label: 'All decks', decks: null },
        { key: 'budget', label: 'Budget', decks: 42 },
      ],
    });
    f.detectChanges();
    for (const [label, key, value] of [
      ['Section', 'section', 'artifact'],
      ['Sort', 'sort', 'mv'],
      ['View', 'view', 'grid'],
      ['Direction', 'dir', 'asc'],
      ['Group by', 'group', 'rarity'],
      ['Color identity', 'color', 'U'],
      ['Rarity', 'rarity', 'rare'],
      ['Type', 'type', 'Artifact'],
      ['Deck variant', 'variant', 'budget'],
    ]) {
      choose(label, value);
      expect(navigate.calls.mostRecent().args[1]?.queryParams).toEqual({ [key]: value });
    }
    decks.getDecks.and.returnValue(of([{ id: 'a', name: 'Deck A' } as DeckDto]));
    c.openAdd(entry);
    f.detectChanges();
    choose('Destination', 'a');
    c.add();
    expect(decks.addCard).toHaveBeenCalledWith('a', {
      oracleId: 'sol',
      quantity: 2,
      quantityFoil: 0,
    });
  });
  it('shows safe sort defaults but keeps unsupported filters from shared links active', () => {
    TestBed.overrideProvider(ActivatedRoute, {
      useValue: {
        paramMap: params,
        queryParamMap: of(
          convertToParamMap({
            limit: '?',
            sort: '?',
            view: '?',
            dir: '?',
            group: '?',
            color: 'X',
            type: 'Other',
            rarity: 'special',
          }),
        ),
        snapshot: { data: {} },
      },
    });
    screen(false);
    const f = TestBed.createComponent(ExploreComponent);
    f.detectChanges();
    const labels = Array.from(
      f.nativeElement.querySelectorAll('.explore-filters .asm-label'),
      (el: HTMLElement) => el.textContent?.trim(),
    );
    expect(labels).toEqual([
      'Deck count',
      'Descending',
      'List',
      'Category',
      'X',
      'special',
      'Other',
    ]);
    expect(f.componentInstance.advanced().limit).toBe(40);
    expect(f.componentInstance.visibleSections()).toEqual([]);
  });
  it('names every rarity with a capital and keeps the address value in lower case', () => {
    const f = TestBed.createComponent(ExploreComponent);
    f.detectChanges();
    const menu: SelectMenuComponent = f.debugElement
      .queryAll(By.directive(SelectMenuComponent))
      .find((el) => el.componentInstance.ariaLabel === 'Rarity')!.componentInstance;
    expect(menu.options.map((o) => [o.value, o.label])).toEqual([
      ['', 'Any rarity'],
      ['common', 'Common'],
      ['uncommon', 'Uncommon'],
      ['rare', 'Rare'],
      ['mythic', 'Mythic'],
    ]);
  });
  it('keeps the same variant button while its replacement loads', () => {
    const query = new BehaviorSubject(convertToParamMap({ variant: '' }));
    const variants = [
      { key: '', label: 'All decks', decks: null },
      { key: 'budget', label: 'Budget', decks: 42 },
    ];
    const next = new Subject<ExplorePage>();
    params.next(convertToParamMap({ id: 'sol' }));
    TestBed.overrideProvider(ActivatedRoute, {
      useValue: { paramMap: params, queryParamMap: query, snapshot: { data: { kind: 'average' } } },
    });
    api.page.and.returnValues(of({ ...page, variants }), next);
    const f = TestBed.createComponent(ExploreComponent);
    f.detectChanges();
    const trigger = () => f.nativeElement.querySelector('.variant-label button');
    const first = trigger();
    expect(first.textContent.trim()).toBe('All decks');
    query.next(convertToParamMap({ variant: 'budget' }));
    f.detectChanges();
    expect(trigger()).toBe(first);
    expect(first.textContent.trim()).toBe('Budget · 42 decks');
    expect(f.nativeElement.querySelector('.explore-search')).toBeNull();
    next.next({ ...page, variants, variant: 'budget' });
    f.detectChanges();
    expect(trigger()).toBe(first);
    expect(first.textContent.trim()).toBe('Budget · 42 decks');
  });
  it('follows suggestion links with the arrow keys, then returns to the original words', () => {
    const f = TestBed.createComponent(ExploreComponent);
    const c = f.componentInstance;
    c.searchText = 'Sol';
    c.suggestions.set([entry, { ...entry, name: 'Sol Talisman' }]);
    f.detectChanges();
    const field = f.nativeElement.querySelector('.explore-search input');
    field.focus();
    const press = (key: string) =>
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
      );
    press('ArrowDown');
    expect(document.activeElement?.textContent?.trim()).toBe('Sol Ring');
    press('ArrowDown');
    expect(document.activeElement?.textContent?.trim()).toBe('Sol Talisman');
    press('ArrowUp');
    expect(document.activeElement?.textContent?.trim()).toBe('Sol Ring');
    press('Escape');
    expect(document.activeElement).toBe(field);
    expect(c.suggestions()).toEqual([]);
    expect(c.searchText).toBe('Sol');
  });
  const leaveBy = {
    'leaving the field': (field: HTMLElement) =>
      field.dispatchEvent(new FocusEvent('focusout', { bubbles: true })),
    Escape: (field: HTMLElement) =>
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
  };
  for (const [way, leave] of Object.entries(leaveBy)) {
    it(`still says why a search was refused after ${way} during the pause`, fakeAsync(() => {
      const f = TestBed.createComponent(ExploreComponent);
      const c = f.componentInstance;
      f.detectChanges();
      const detail = 'Names that long cannot be searched.';
      api.search.and.returnValue(
        throwError(() => new HttpErrorResponse({ status: 400, error: { detail } })),
      );
      c.searchText = 'Sol';
      c.search();
      tick(100);
      leave(f.nativeElement.querySelector('.explore-search input'));
      tick(400);
      expect(c.refusal()?.message).toBe(detail);
      f.destroy();
      discardPeriodicTasks();
      flush();
    }));
    it(`does not open the list for an answer that arrives after ${way}`, fakeAsync(() => {
      const f = TestBed.createComponent(ExploreComponent);
      const c = f.componentInstance;
      f.detectChanges();
      const field = f.nativeElement.querySelector('.explore-search input');
      c.onSearchInput('So');
      tick(100);
      leave(field);
      tick(200);
      expect(c.suggestions()).toEqual([]);
      c.onSearchInput('Sol');
      tick(200);
      expect(c.suggestions()).toEqual([entry]);
      f.destroy();
      flush();
    }));
    it(`does not open the list for a request already sent before ${way}`, fakeAsync(() => {
      const f = TestBed.createComponent(ExploreComponent);
      const c = f.componentInstance;
      f.detectChanges();
      const answer = new Subject<ExploreEntry[]>();
      api.search.and.returnValue(answer);
      c.onSearchInput('Sol');
      tick(200);
      expect(api.search).toHaveBeenCalledWith('Sol', 'commander');
      leave(f.nativeElement.querySelector('.explore-search input'));
      answer.next([entry]);
      expect(c.suggestions()).toEqual([]);
      f.destroy();
      flush();
    }));
  }
});
