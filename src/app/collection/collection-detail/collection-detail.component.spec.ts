import { makeCard } from '../../testing/test-factories';
import { CardGridFilterService } from '../../services/card-grid-filter.service';
import { finishQuantity, finishTotal } from '../../models/card-finishes';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { CollectionApiService, STALE_TOAST } from '../../services/collection-api.service';
import { ComponentFixture, TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { CollectionCardModalComponent } from './collection-card-modal.component';
import {
  ApplicationRef,
  ChangeDetectorRef,
  ErrorHandler,
  NO_ERRORS_SCHEMA,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { Actions } from '@ngrx/effects';
import { Action } from '@ngrx/store';
import { firstValueFrom, NEVER, of, Subject, throwError } from 'rxjs';
import { CollectionMetadataApiService } from '../../services/collection-metadata-api.service';
import { CollectionDensity, CollectionDetailComponent } from './collection-detail.component';
import { CardApiService } from '../../services/card-api.service';
import { PrintingsService } from '../../services/printings.service';
import { PreferencesApiService, UserPreferences } from '../../services/preferences-api.service';
import { StorageLocationsService } from '../../services/storage-locations.service';
import { BinderLocations } from '../../services/binder-locations';
import { OfflineNoticeService } from '../../shared/offline-notice.service';
import { ToastService } from '../../services/toast.service';
import { NEEDS_CONNECTION, NEEDS_CONNECTION_ID } from '../../shared/needs-connection.directive';
import { collectionReducer } from '../../store/collection/collection.reducer';
import { CollectionActions } from '../../store/collection/collection.actions';
import { CollectionDetailDto, CollectionCardDto, SetSummaryDto } from '../../models/card.models';
import { CardFinish } from '../../models/collection.models';
import { ScannedCard } from '../../components/card-scanner/card-scanner.component';
import { BreakpointsService, PHONE_QUERY } from '../../shared/breakpoints.service';
import { SCRIM_GUARD_MS } from '../../components/tile-qty-sheet/tile-qty-sheet.component';
import { radioGroup, radios } from '../../testing/radio-group';
import { setPointer, styledFrame } from '../../testing/styled-frame';
import { CollectionQueryState } from '../../services/collection-query-state';
import { CardFilters } from '../../models/card-filters';
import { CollectionChoices } from '../../services/collection-api.service';
import { keepFilters, restoreFilters } from '../../services/kept-filters';
import { signedInAs } from '../../services/kept-filters.spec';

function makeCollectionCard(overrides: Partial<CollectionCardDto> = {}): CollectionCardDto {
  return {
    id: 'card-1',
    oracleId: 'oracle-1',
    scryfallId: 'scry-1',
    quantity: 1,
    quantityFoil: 0,
    notes: null,
    addedAt: '',
    cardDetails: null,
    ...overrides,
  };
}

function makeCollection(cards: CollectionCardDto[] = []): CollectionDetailDto {
  return {
    id: 'col-1',
    name: 'Test',
    description: null,
    coverUri: null,
    createdAt: '',
    updatedAt: '',
    cards,
  };
}

const INITIAL_STATE = {
  collection: {
    collections: [],
    activeCollection: makeCollection() as CollectionDetailDto | null,
    listLoading: false,
    listError: null,
    detailLoading: false,
    detailError: null as { id: string; status: number } | null,
  },
};

/** Puts a collection in the store, the way the page receives it. */
function show(store: MockStore, col: CollectionDetailDto): void {
  store.setState({ collection: { ...INITIAL_STATE.collection, activeCollection: col } });
}

/** A server-paged collection: the API filtered and sorted it, the client only shows it. */
function pagedCollection(cards: CollectionCardDto[] = []): CollectionDetailDto {
  return {
    ...makeCollection(cards),
    pageData: {
      page: 1,
      pageSize: 100,
      total: cards.length,
      totalRows: cards.length,
      valuation: { value: 0, priced: 0, copies: 0 },
      insights: [],
      setOptions: [],
      queryError: null,
    },
  };
}

async function setupTestBed(actions: Actions = new Actions(NEVER)) {
  const gameApi = jasmine.createSpyObj<CardApiService>('CardApiService', [
    'searchCards',
    'getCardRulings',
    'getSets',
  ]);
  gameApi.getCardRulings.and.returnValue(of([]));
  gameApi.searchCards.and.returnValue(of([]));
  gameApi.getSets.and.returnValue(of([]));

  const printings = jasmine.createSpyObj('PrintingsService', ['cached', 'has', 'get', 'failure']);
  printings.cached.and.returnValue(null);
  printings.has.and.returnValue(false);
  printings.get.and.returnValue(of([]));

  // Stubbed rather than given a real HttpClient: the grid's layout and grouping now
  // restore from preferences on init, and a spec has no business issuing that request.
  const preferencesApi = jasmine.createSpyObj<PreferencesApiService>('PreferencesApiService', [
    'load',
    'save',
    'cached',
  ]);
  preferencesApi.load.and.returnValue(of({}));
  preferencesApi.cached.and.returnValue({});

  const collectionApi = {
    filterChoices: jasmine.createSpy('filterChoices').and.returnValue(NEVER),
    exportCollection: jasmine.createSpy('exportCollection'),
    lookupRows: jasmine.createSpy('lookupRows').and.returnValue(of([])),
    getValueHistory: jasmine.createSpy('getValueHistory').and.returnValue(of([])),
    savedFirstPage: jasmine.createSpy('savedFirstPage').and.returnValue(of(null)),
  };

  await TestBed.configureTestingModule({
    imports: [CollectionDetailComponent, CommonModule, FormsModule],
    schemas: [NO_ERRORS_SCHEMA],
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideMockStore({ initialState: INITIAL_STATE }),
      // The tiles' finish counters fold a finish away with an Angular animation (MtgEngine#637).
      provideNoopAnimations(),
      { provide: Actions, useValue: actions },
      { provide: CollectionApiService, useValue: collectionApi },
      {
        provide: CollectionMetadataApiService,
        useValue: {
          get: () =>
            of({ language: 'en', condition: null, purchasePrice: null, currency: null, tags: [] }),
          update: () => of(undefined),
          bulk: () => of({ undoToken: 'token', expiresAt: new Date().toISOString(), affected: 1 }),
          undo: () => of(undefined),
        },
      },
      { provide: CardApiService, useValue: gameApi },
      { provide: PrintingsService, useValue: printings },
      { provide: PreferencesApiService, useValue: preferencesApi },
      // The bar above the cards: the Karma window, which can be a short landscape screen,
      // must not decide which home it takes (MtgEngine#573). The other questions stay real.
      {
        provide: BreakpointsService,
        useFactory: () =>
          Object.assign(new BreakpointsService(), { isShortLandscape: () => false }),
      },
      { provide: Router, useValue: { navigate: jasmine.createSpy() } },
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'col-1' } } } },
    ],
  }).compileComponents();

  return { printings, preferencesApi, collectionApi, gameApi };
}
describe('CollectionDetailComponent — binder set picker', () => {
  const all = { value: '__all', label: 'All Sets' };
  const neo = { value: 'neo', label: 'NEO' };
  const symbol = { ...neo, iconCode: 'neo', buttonLabel: 'NEO' };
  const named = { ...symbol, label: 'NEO · Kamigawa: Neon Dynasty' };
  const summary = { code: 'NEO', name: 'Kamigawa: Neon Dynasty', cardCount: 302, releasedAt: null };

  it('keeps the binder order and off-page symbols while names load, without adding other sets', async () => {
    const { gameApi } = await setupTestBed();
    const catalog = new Subject<SetSummaryDto[]>();
    gameApi.getSets.and.returnValue(catalog);
    const component = TestBed.createComponent(CollectionDetailComponent).componentInstance;
    const col = pagedCollection();
    const unknown = { value: 'zzz', label: 'ZZZ' };
    col.pageData!.setOptions = [all, neo, unknown];
    const fallback = { ...unknown, buttonLabel: 'ZZZ', iconCode: 'zzz' };
    const pending = component.setFilterOptions(col);
    expect(pending).toEqual([all, symbol, fallback]);
    catalog.next([summary, { ...summary, code: 'ZZZ', name: 'ZZZ' }, { ...summary, code: 'ABC' }]);
    const options = component.setFilterOptions(col);
    expect(options).toEqual([all, named, fallback]);
    expect(component.setFilterOptions(col)).toBe(options);
    expect(col.pageData!.setOptions).toEqual([all, neo, unknown]);
    const other = pagedCollection();
    expect(component.setFilterOptions(other)).toEqual([]);
    expect(gameApi.getSets).toHaveBeenCalledTimes(1);
  });

  it('names sets derived from local cards too', async () => {
    const { gameApi } = await setupTestBed();
    gameApi.getSets.and.returnValue(of([summary]));
    const cardDetails = { setCode: 'neo' } as CollectionCardDto['cardDetails'];
    const col = makeCollection([makeCollectionCard({ cardDetails })]);
    const component = TestBed.createComponent(CollectionDetailComponent).componentInstance;
    expect(component.setFilterOptions(col)).toEqual([all, named]);
  });

  it('keeps the symbol and code when the catalog is unavailable', async () => {
    const { gameApi } = await setupTestBed();
    gameApi.getSets.and.returnValue(throwError(() => new Error('offline')));
    const col = pagedCollection();
    col.pageData!.setOptions = [neo];
    expect(
      TestBed.createComponent(CollectionDetailComponent).componentInstance.setFilterOptions(col),
    ).toEqual([symbol]);
  });
});

// ── Search panel toggle ──────────────────────────────────────────────────────

describe('CollectionDetailComponent — search panel', () => {
  let component: CollectionDetailComponent;

  beforeEach(async () => {
    await setupTestBed();
    const fixture = TestBed.createComponent(CollectionDetailComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => TestBed.resetTestingModule());

  it('showSearchPanel defaults to false', () => {
    expect(component.showSearchPanel).toBeFalse();
  });

  it('toggleSearchPanel opens the panel', () => {
    component.toggleSearchPanel();
    expect(component.showSearchPanel).toBeTrue();
  });

  it('toggleSearchPanel closes the panel when already open', () => {
    component.showSearchPanel = true;
    component.toggleSearchPanel();
    expect(component.showSearchPanel).toBeFalse();
  });
});

// ── Header (MtgEngine#366) ───────────────────────────────────────────────────

describe('CollectionDetailComponent — header', () => {
  let fixture: ComponentFixture<CollectionDetailComponent>;
  let el: HTMLElement;
  const label = (b: Element) => b.textContent!.replace(/\s+/g, ' ').trim();

  beforeEach(async () => {
    await setupTestBed();
    fixture = TestBed.createComponent(CollectionDetailComponent);
    show(TestBed.inject(MockStore), {
      ...makeCollection([makeCollectionCard()]),
      description: 'Trade binder',
    });
    fixture.detectChanges();
    el = fixture.nativeElement;
  });

  afterEach(() => TestBed.resetTestingModule());

  it('replaces the old match count while a name search is pending', fakeAsync(() => {
    const store = TestBed.inject(MockStore);
    const col = pagedCollection([makeCollectionCard({ quantity: 3 })]);
    col.pageData!.valuation.copies = 3;
    col.pageData!.matchingCopies = 3;
    show(store, col);
    fixture.detectChanges();
    const count = () => label(el.querySelector('.binder-panel header [role=status]')!);
    expect(count()).toBe('3 cards');
    fixture.componentInstance.filters.query = 'Bolt';
    fixture.componentInstance.onFiltersChanged();
    fixture.detectChanges();
    expect(count()).toBe('… of 3 cards');
    tick(181);
    show(store, { ...col, pageData: { ...col.pageData!, matchingCopies: 1 } });
    fixture.detectChanges();
    expect(count()).toBe('1 of 3 cards');
  }));

  it('counts all finishes in Build without page data and uses the full valuation on a page', () => {
    const store = TestBed.inject(MockStore);
    const row = makeCollectionCard({ quantity: 2, quantityFoil: 1, quantityEtched: 2 });
    show(store, makeCollection([row]));
    fixture.componentInstance.toggleSwapMode();
    fixture.detectChanges();
    const count = () => label(el.querySelector('.side-list-count')!);
    expect(count()).toBe('5 cards');
    const page = pagedCollection([]);
    page.pageData!.valuation.copies = 1;
    show(store, page);
    fixture.detectChanges();
    expect(count()).toBe('1 card');
  });

  it('lays the header out as back, cover, title, then Insights, Import, Export, Scan and Add cards', () => {
    show(TestBed.inject(MockStore), {
      ...makeCollection([makeCollectionCard()]),
      description: 'Trade binder',
      coverUri: 'https://cards.example/art.jpg',
    });
    fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
    fixture.detectChanges();
    const header = el.querySelector('.detail-header')!;
    const buttons = Array.from(header.querySelectorAll('button')).filter(
      (b) => !b.closest('.tools-meta'),
    );
    expect(buttons.map((b) => label(b) || b.getAttribute('aria-label'))).toEqual([
      'Collections',
      'Change cover image',
      'Insights',
      'Import',
      'Export',
      'Scan',
      'Add cards',
    ]);
    const center = header.querySelector('.header-center')!;
    expect(Array.from(center.children).map((c) => c.className.split(' ')[0])).toEqual([
      'tools-lead',
      'header-desc',
    ]);
    expect(Array.from(center.querySelector('.tools-lead')!.children).map((c) => c.classList[0]))
      .withContext('the name and its line are one block')
      .toEqual(['header-title', 'tools-meta']);
  });

  it('shows the cover as a pencil in a dashed square until there is one, then its art', () => {
    const cover = () => el.querySelector<HTMLButtonElement>('.header-cover')!;
    expect(cover().querySelector('.header-cover-placeholder .bi-pencil')).not.toBeNull();
    expect(cover().getAttribute('aria-label')).toBe('Set a cover image');
    expect(getComputedStyle(cover()).borderTopStyle).toBe('dashed');
    show(TestBed.inject(MockStore), {
      ...makeCollection([makeCollectionCard()]),
      coverUri: 'https://cards.example/art.jpg',
    });
    fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
    fixture.detectChanges();
    expect(cover().getAttribute('aria-label')).toBe('Change cover image');
    expect(cover().querySelector('.header-cover-art img')?.getAttribute('src')).toBe(
      'https://cards.example/art.jpg',
    );
    expect(cover().querySelector('.header-cover-placeholder')).toBeNull();
    expect(getComputedStyle(cover()).borderTopStyle).toBe('solid');
  });

  it('reports both Insights button states for the active collection', () => {
    const dispatch = spyOn(TestBed.inject(MockStore), 'dispatch');
    const button = Array.from(el.querySelectorAll('button')).find((b) => label(b) === 'Insights')!;
    for (const open of [true, false]) {
      button.click();
      fixture.detectChanges();
      expect(!!el.querySelector('app-collection-insights')).toBe(open);
      expect(dispatch).toHaveBeenCalledWith(
        CollectionActions.insightsVisibilityChanged({ id: 'col-1', open }),
      );
    }
  });

  function charts() {
    const row = (
      id: string,
      manaValue: number,
      colorIdentity: string[],
      cardTypes: string[],
      rarity: string,
      setCode: string,
    ) =>
      makeCollectionCard({
        id,
        oracleId: id,
        cardDetails: {
          name: id,
          manaValue,
          colorIdentity,
          colors: colorIdentity.slice(0, 1),
          cardTypes,
          rarity,
          setCode,
        } as CollectionCardDto['cardDetails'],
      });
    const col = pagedCollection([
      {
        ...row('a', 6, ['U'], ['Creature', 'Artifact'], 'special', 'ABC'),
        quantityFoil: 2,
        quantityEtched: 3,
      },
      row('b', 7, ['U', 'G'], ['Creature'], 'bonus', 'ABC'),
      row('c', 14, ['R', 'B'], ['Artifact'], 'rare', 'DEF'),
      row('d', 0, [], ['Land'], 'rare', 'DEF'),
      makeCollectionCard(),
    ]);
    const page = col.pageData!;
    page.valuation.copies = 10;
    page.insights = Object.entries({
      'Color identity': { U: 6, Multicolor: 2, Colorless: 2 },
      'Mana curve': { 0: 1, 6: 6, 7: 1, '14+': 1, Unknown: 1 },
      Types: { Creature: 7, Artifact: 7, Land: 1, Unknown: 1 },
      Rarity: { special: 6, bonus: 1, rare: 2, Unknown: 1 },
      Sets: { ABC: 7, DEF: 2, Unknown: 1 },
      Finish: { Nonfoil: 5, Foil: 2, Etched: 3 },
    }).map(([title, values]) => {
      const points = Object.entries(values).map(([label, value]) => ({ label, value }));
      return { title, points, ...(title === 'Color identity' ? { buckets: points } : {}) };
    });
    page.insights.push(
      ...['Most valuable', 'Movers since added'].map((title) => ({
        title,
        money: true,
        points: [{ label: 'Alpha', value: 4, oracleId: 'a', scryfallId: 'wanted' }],
      })),
    );
    show(TestBed.inject(MockStore), col);
    fixture.componentInstance.showInsights = true;
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('.collection-insights > button')?.click();
    fixture.detectChanges();
    return col;
  }
  const find = (selector: string) =>
    el.querySelector<HTMLElement>('app-collection-insights ' + selector)!;
  const click = (selector: string) => {
    find(selector).click();
    fixture.detectChanges();
  };
  it('matches every chart count with the grid rules and preserves focus on fresh page data', fakeAsync(() => {
    const col = charts();
    const rules = TestBed.inject(CardGridFilterService);
    const marks = Array.from(
      el.querySelectorAll<HTMLElement>(
        'app-collection-insights article:not(.value-over-time) [aria-pressed][aria-label]:not(.key *):not([inert] *)',
      ),
    );
    expect(marks.length).toBe(26);
    for (const mark of marks) {
      const name = mark.getAttribute('aria-label')!;
      mark.focus();
      mark.click();
      fixture.detectChanges();
      const f = fixture.componentInstance.filters;
      expect(mark.getAttribute('aria-pressed')).withContext(name).toBe('true');
      if (f.set) expect(['abc', 'def']).toContain(f.set);
      if (f.colors.size) expect(f.colorMode).toBe('exactly');
      expect(find('.chart-strip strong').textContent).toBe(
        f.colors.size && !f.colors.has('C') && !f.colors.has('M')
          ? f.colorLabel
          : (f.set?.toUpperCase() ?? name.split(', ')[0]),
      );
      expect(find('.chart-strip').textContent).toContain('Updating');
      const cards = rules.apply(col.cards, f.toState());
      const matchingCopies = cards.reduce(
        (sum, r) => sum + (f.finish ? finishQuantity(r, f.finish as CardFinish) : finishTotal(r)),
        0,
      );
      expect(matchingCopies)
        .withContext(name)
        .toBe(parseInt(name.split(', ')[1], 10));
      tick(181);
      show(TestBed.inject(MockStore), {
        ...col,
        cards,
        pageData: {
          ...col.pageData!,
          insights: structuredClone(col.pageData!.insights),
          total: cards.length,
          matchingCopies,
        },
      });
      fixture.detectChanges();
      expect(document.activeElement).toBe(mark);
      expect(find('.chart-strip').textContent!.replace(/\s+/g, ' ')).toContain(
        matchingCopies +
          ' card' +
          (matchingCopies === 1 ? '' : 's') +
          (cards.length === matchingCopies
            ? ''
            : ' in ' + cards.length + ' row' + (cards.length === 1 ? '' : 's')),
      );
      mark.click();
      fixture.detectChanges();
      expect(find('.chart-strip')).toBeNull();
    }
    tick(181);
  }));
  it('replaces only one facet, mirrors tokens, clears chart choices and keeps search', () => {
    charts();
    const cmp = fixture.componentInstance;
    const f = cmp.filters;
    f.query = 'test';
    f.toggleColor('U');
    f.toggleType('Land');
    f.toggleType('Creature');
    cmp.onFiltersChanged();
    fixture.detectChanges();
    expect(el.querySelectorAll('.sc-bar-row[aria-pressed=true]').length).toBe(2);
    expect(find('.chart-strip strong').textContent).toBe('3 filters');
    const blue = find('.pc-legend-row[aria-label^="Blue,"]');
    const press = (mark: HTMLElement, key: string) => {
      mark.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      fixture.detectChanges();
    };
    blue.focus();
    press(blue, 'ArrowLeft');
    expect(document.activeElement).toBe(find('.pc-legend-row'));
    press(find('.pc-legend-row'), 'ArrowRight');
    expect(document.activeElement).toBe(blue);
    expect(cmp.filters.colorMode).toBe('includes');
    press(blue, 'Enter');
    expect(cmp.filters.colorMode).toBe('exactly');
    click('.sc-bar-row[aria-label^="Creature,"]');
    expect([...cmp.filters.types]).toEqual(['Creature']);
    expect(find('.chart-strip strong').textContent).toBe('Exactly blue \u00b7 Creature');
    el.querySelector<HTMLButtonElement>('[aria-label="Remove Type: Creature"]')!.click();
    fixture.detectChanges();
    expect(find('.sc-bar-row[aria-label^="Creature,"]').getAttribute('aria-pressed')).toBe('false');
    expect(find('.chart-strip strong').textContent).toBe('Exactly blue');
    press(blue, ' ');
    expect(cmp.filters.colorMode).toBe('includes');
    expect(find('.chart-strip')).toBeNull();
    find('app-pie-chart circle').dispatchEvent(new MouseEvent('click'));
    fixture.detectChanges();
    expect([...cmp.filters.colors]).toEqual(['U']);
    expect(document.activeElement).toBe(blue);
    el.querySelector<HTMLButtonElement>('[aria-label="Remove Exactly blue"]')!.click();
    fixture.detectChanges();
    expect(cmp.filters.colorMode).toBe('includes');
    expect(blue.getAttribute('aria-pressed')).toBe('false');
    blue.click();
    fixture.detectChanges();
    click('.chart-strip button');
    expect(cmp.filters.query).toBe('test');
    expect(cmp.filters.colorMode).toBe('includes');
    expect(cmp.filters.colors.size).toBe(0);
  });
  it('retries a failed lookup, reports removal and ignores an older card response', () => {
    charts();
    const api = TestBed.inject(CollectionApiService).lookupRows as jasmine.Spy;
    // The card dialog renders community links even when the test never follows them.
    Object.assign(TestBed.inject(Router), {
      events: NEVER,
      createUrlTree: () => null,
      serializeUrl: () => '',
    });
    const late = new Subject<CollectionCardDto[]>();
    const target = makeCollectionCard({
      oracleId: 'a',
      scryfallId: 'wanted',
      cardDetails: makeCard({ name: 'Alpha', oracleId: 'a' }),
    });
    api.and.returnValues(
      throwError(() => new Error()),
      of([]),
      late,
      of([makeCollectionCard(), target]),
      of([target]),
    );
    const open = spyOn(fixture.componentInstance, 'openCard').and.callThrough();
    click('.mover');
    expect(find('.lookup').textContent).toContain('Could not load card');
    click('.lookup button');
    expect(find('.lookup').textContent).toContain('No longer in this collection');
    click('.mover');
    expect(find('.lookup').textContent).toContain('Loading');
    click('app-top-cards li');
    late.next([makeCollectionCard()]);
    expect(open).toHaveBeenCalledOnceWith(target);
    // ToBodyDirective moves the modal outside the fixture.
    expect(document.querySelector('app-card-modal [role="dialog"]')).not.toBeNull();
    fixture.componentInstance.closeCard();
    fixture.detectChanges();
    expect(document.activeElement).toBe(find('app-top-cards li'));
  });

  it('keeps whole-binder shares and shared answers when the query matches fewer or no copies', () => {
    const col = pagedCollection([makeCollectionCard()]);
    const page = col.pageData!;
    page.valuation.copies = 462;
    page.insights = [
      { title: 'Finish', points: [{ label: 'Foil', value: 462 }] },
      {
        title: 'Mana curve',
        points: [
          { label: '0', value: 410 },
          { label: '1', value: 52 },
        ],
      },
    ];
    const store = TestBed.inject(MockStore);
    show(store, col);
    Array.from(el.querySelectorAll('button'))
      .find((b) => label(b) === 'Insights')!
      .click();
    fixture.detectChanges();
    const panel = el.querySelector('app-collection-insights')!;
    expect(panel.textContent).toContain('All 462 are foil.');
    expect(panel.querySelector('[aria-label="Mana value 0, 410 cards, 89%"]')).not.toBeNull();
    show(store, { ...col, cards: [], pageData: { ...page, total: 0 } });
    fixture.detectChanges();
    expect(panel.textContent).toContain('All 462 are foil.');
  });

  it('opens the insights panel under the header, not inside it, and closes it again', () => {
    const insights = Array.from(el.querySelectorAll('button')).find(
      (b) => label(b) === 'Insights',
    )!;
    expect(el.querySelector('app-collection-insights')).toBeNull();
    insights.click();
    fixture.detectChanges();
    const panel = el.querySelector('app-collection-insights')!;
    expect(panel.previousElementSibling).toBe(el.querySelector('.detail-header'));
    expect(panel.querySelector('[role=status]')?.textContent?.trim()).toBe(
      'No collection insights available.',
    );
    expect(insights.getAttribute('aria-expanded')).toBe('true');
    insights.click();
    fixture.detectChanges();
    expect(el.querySelector('app-collection-insights')).toBeNull();
    expect(insights.getAttribute('aria-expanded')).toBe('false');
  });

  it('reads Close on the add button while the search panel is open', () => {
    const add = () => el.querySelector<HTMLButtonElement>('.add-btn')!;
    expect(label(add())).toBe('Add cards');
    expect(add().getAttribute('aria-expanded')).toBe('false');
    add().click();
    fixture.detectChanges();
    expect(label(add())).toBe('Close');
    expect(add().getAttribute('aria-expanded')).toBe('true');
  });
});

// ── onPanelCardAdd ───────────────────────────────────────────────────────────

describe('CollectionDetailComponent — onPanelCardAdd', () => {
  let component: CollectionDetailComponent;
  let store: MockStore;

  beforeEach(async () => {
    await setupTestBed();
    const fixture = TestBed.createComponent(CollectionDetailComponent);
    component = fixture.componentInstance;
    store = TestBed.inject(MockStore);
    spyOn(store, 'dispatch');
    fixture.detectChanges();
    (store.dispatch as jasmine.Spy).calls.reset();
  });

  afterEach(() => TestBed.resetTestingModule());

  it('keeps the foil finish of a dragged search result', () => {
    const dataTransfer = new DataTransfer();
    dataTransfer.setData(
      'application/x-search-card',
      JSON.stringify({ oracleId: 'o', scryfallId: 'p', foil: true, language: 'ja' }),
    );
    component.onAreaDrop(new DragEvent('drop', { dataTransfer }));
    expect(store.dispatch).toHaveBeenCalledWith(
      CollectionActions.addCard({
        collectionId: 'col-1',
        request: { oracleId: 'o', scryfallId: 'p', quantity: 0, quantityFoil: 1, language: 'ja' },
      }),
    );
  });

  it('dispatches addCard with quantity 1 and quantityFoil 0 for a normal add', () => {
    component.onPanelCardAdd({ oracleId: 'oracle-x', scryfallId: 'scry-x' });

    expect(store.dispatch).toHaveBeenCalledWith(
      CollectionActions.addCard({
        collectionId: 'col-1',
        request: { oracleId: 'oracle-x', scryfallId: 'scry-x', quantity: 1, quantityFoil: 0 },
      }),
    );
  });

  it('dispatches addCard with quantity 0 and quantityFoil 1 for a foil add', () => {
    component.onPanelCardAdd({ oracleId: 'oracle-x', scryfallId: 'scry-x', foil: true });

    expect(store.dispatch).toHaveBeenCalledWith(
      CollectionActions.addCard({
        collectionId: 'col-1',
        request: { oracleId: 'oracle-x', scryfallId: 'scry-x', quantity: 0, quantityFoil: 1 },
      }),
    );
  });
});

// ── bulk edit answer (MtgEngine#115) ─────────────────────────────────────────

describe('Collection selection on the visible page', () => {
  const bolt = makeCollectionCard({
    cardDetails: { name: 'Lightning Bolt' } as CollectionCardDto['cardDetails'],
  });
  const other = makeCollectionCard({
    id: 'second',
    oracleId: 'other',
    cardDetails: { name: 'Counterspell' } as CollectionCardDto['cardDetails'],
  });
  async function selecting(col = pagedCollection([bolt, other])) {
    await setupTestBed();
    const fixture = TestBed.createComponent(CollectionDetailComponent);
    const store = TestBed.inject(MockStore);
    show(store, col);
    const host: HTMLElement = fixture.nativeElement;
    const button = (selector: string) => host.querySelector<HTMLButtonElement>(selector)!;
    const click = (selector: string) => {
      button(selector).click();
      fixture.detectChanges();
    };
    fixture.detectChanges();
    click('.collection-select');
    return { host, button, click, fixture, store, page: fixture.componentInstance };
  }

  it('offers page actions, toggles all and clears without leaving Select', async () => {
    const { host, button, click, page } = await selecting();
    expect(host.querySelector('.select-count')?.textContent?.trim()).toBe('Click cards to select');
    for (const selector of ['.select-move-btn', '.select-edit-btn']) {
      expect(button(selector).disabled).toBeTrue();
      expect(button(selector).title).toBe('Select cards first');
    }
    expect(button('.select-all').textContent?.trim()).toBe('Select all 2 on this page');
    click('.select-all');
    expect(button('.select-all').textContent?.trim()).toBe('Deselect all');
    expect(button('.select-edit-btn').disabled).toBeFalse();
    expect(button('.select-move-btn').disabled).toBeFalse();
    click('.select-all');
    expect(page.moves.selectedIds.size).toBe(0);
    click('.tile-select');
    click('.select-clear');
    expect(page.moves.selectedIds.size).toBe(0);
    click('.tile-select');
    click('.select-done');
    expect(page.moves.selectMode).toBeFalse();
    expect(page.moves.selectedIds.size).toBe(0);
    expect(document.activeElement).toBe(button('.collection-select'));
  });

  it('drops hidden selections immediately on local filters, including after clearing a filter', async () => {
    const { page } = await selecting(makeCollection([bolt, other]));
    page.moves.selectAll([bolt, other]);
    page.filters.query = 'bolt';
    page.onFiltersChanged();
    expect([...page.moves.selectedIds]).toEqual([bolt.id]);
    page.filters.query = '';
    page.onFiltersChanged();
    expect([...page.moves.selectedIds]).toEqual([bolt.id]);
    page.filters.query = 'absent';
    page.onFiltersChanged();
    expect(page.moves.selectedIds.size).toBe(0);
  });

  // mtg-client#125 review blocker: with one of two selected cards filtered away, Edit offered
  // "Remove 2 cards" and would have deleted the card nobody could see.
  it('counts, edits and removes only the selected cards the filter still shows', async () => {
    const { host, click, page, fixture } = await selecting(makeCollection([bolt, other]));
    const tiles = host.querySelectorAll<HTMLButtonElement>('.tile-select');
    tiles[0].click();
    tiles[1].click();
    fixture.detectChanges();
    expect(host.querySelector('.select-count')?.textContent?.trim()).toBe('2 selected');
    page.filters.query = 'bolt';
    page.onFiltersChanged();
    fixture.detectChanges();
    expect(host.querySelectorAll('.tile-select').length).toBe(1);
    expect(host.querySelector('.select-count')?.textContent?.trim()).toBe('1 selected');
    click('.select-edit-btn');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(document.querySelector('#bulk-title')?.textContent?.trim()).toBe('Edit 1 selected card');
    const remove = document.querySelector('.bulk-panel .bulk-remove') as HTMLButtonElement;
    expect(remove.textContent?.trim()).toBe('Remove 1 card');
    const bulk = spyOn(TestBed.inject(CollectionMetadataApiService), 'bulk').and.callThrough();
    remove.click();
    fixture.detectChanges();
    // Remove asks first, naming the cards the filter still shows; nothing is sent before it.
    expect(bulk).not.toHaveBeenCalled();
    expect(document.querySelector('app-confirm-dialog h2')?.textContent?.trim()).toBe(
      'Remove 1 card?',
    );
    (document.querySelector('app-confirm-dialog .confirm-ok') as HTMLButtonElement).click();
    expect(bulk).toHaveBeenCalledOnceWith('col-1', [bolt.id], 'remove', null, null, null, [
      {
        board: 'main',
        quantity: bolt.quantity,
        quantityFoil: bolt.quantityFoil,
        quantityEtched: 0,
      },
    ]);
  });

  // MtgEngine#367 AC3, read from the rendered page: the motion table's values and the ring.
  it('draws the checkbox, tick, ring and bar with the select-mode motion and sizes', async () => {
    const { host, click } = await selecting();
    click('.tile-select');
    const bar = getComputedStyle(host.querySelector('.select-bar')!);
    expect(bar.animationDuration).toBe('0.28s');
    expect(bar.animationTimingFunction).toBe('cubic-bezier(0.23, 1, 0.32, 1)');
    const box = host.querySelector('.tile-select i') as HTMLElement;
    const check = getComputedStyle(box);
    expect(check.animationDuration).toBe('0.15s');
    expect(check.animationTimingFunction).toBe('cubic-bezier(0.23, 1, 0.32, 1)');
    expect(check.borderTopWidth).toBe('2px');
    expect(check.borderTopLeftRadius).toBe('6px');
    // Layout size, not the rect: the check-in scale is still running here.
    expect(box.offsetWidth).toBe(22);
    expect(box.offsetHeight).toBe(22);
    expect(getComputedStyle(box, '::before').animationDuration).toBe('0.18s');
    const target = host.querySelector('.tile-select')!.getBoundingClientRect();
    expect(target.width).toBeGreaterThanOrEqual(36);
    expect(target.height).toBeGreaterThanOrEqual(36);
    const ring = getComputedStyle(host.querySelector('.card-tile.is-selected')!, '::after');
    expect(ring.borderTopWidth).toBe('3px');
    expect(ring.borderTopColor).toBe('rgb(184, 0, 224)');
  });

  it('marks Done as where focus goes after an undo empties the selection', async () => {
    const { button } = await selecting();
    expect(button('.select-done').hasAttribute('data-undo-focus')).toBeTrue();
  });

  // MtgEngine#441: the fixed undo banner stands on the dock's measured height.
  it('publishes the dock height for the undo banner and takes it back on Done', async () => {
    const { host, click } = await selecting();
    const root = document.documentElement.style;
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
    const bar = host.querySelector('app-collection-select-bar') as HTMLElement;
    expect(bar.offsetHeight).toBeGreaterThan(0);
    expect(root.getPropertyValue('--selection-dock')).toBe(bar.offsetHeight + 'px');
    click('.select-done');
    expect(root.getPropertyValue('--selection-dock')).toBe('');
  });

  it('retains only visible row IDs after reloading or changing the server page', async () => {
    const { store, page } = await selecting();
    page.moves.selectAll([bolt, other]);
    show(store, pagedCollection([other]));
    expect([...page.moves.selectedIds]).toEqual([other.id]);
    show(store, pagedCollection([bolt]));
    expect(page.moves.selectedIds.size).toBe(0);
    expect(page.moves.selectMode).toBeTrue();
  });

  it('keeps every selected printing when a group folds: its tile stands for them', async () => {
    const { page } = await selecting(
      makeCollection([bolt, { ...bolt, id: 'alt', scryfallId: 'alt' }]),
    );
    page.moves.selectAll(page.collection()!.cards);
    page.groupSameCard = true;
    page.onFiltersChanged();
    expect([...page.moves.selectedIds]).toEqual([bolt.id, 'alt']);
  });

  // MtgEngine#997: the tile's total spans printings the remove does not touch.
  it('sends the stored row’s counts, never a merged tile’s total', async () => {
    const rows = [
      { ...bolt, quantity: 2, quantityFoil: 0 },
      { ...bolt, id: 'alt', scryfallId: 'alt', quantity: 5, quantityFoil: 0 },
    ];
    const { host, click, page, fixture } = await selecting(makeCollection(rows));
    page.groupSameCard = true;
    page.onFiltersChanged();
    fixture.detectChanges();
    expect(host.querySelectorAll('.tile-select').length).toBe(1);
    click('.tile-select');
    const bulk = spyOn(TestBed.inject(CollectionMetadataApiService), 'bulk').and.callThrough();
    click('.select-edit-btn');
    await fixture.whenStable();
    fixture.detectChanges();
    (document.querySelector('.bulk-panel .bulk-remove') as HTMLButtonElement).click();
    fixture.detectChanges();
    (document.querySelector('app-confirm-dialog .confirm-ok') as HTMLButtonElement).click();
    // Both rows go (MtgEngine#1033), each with its own 2 and 5, never the tile's 7.
    expect(bulk.calls.mostRecent().args[6]).toEqual(
      rows.map(({ quantity }) => ({
        board: 'main' as const,
        quantity,
        quantityFoil: 0,
        quantityEtched: 0,
      })),
    );
  });

  it('reserves the dock height and releases it on Done', async () => {
    const { host, click } = await selecting();
    const shell = host.querySelector<HTMLElement>('.detail-shell')!;
    const bar = host.querySelector<HTMLElement>('.select-bar')!;
    await new Promise<void>((resolve) => {
      const observer = new ResizeObserver(() => {
        observer.disconnect();
        resolve();
      });
      observer.observe(bar);
    });
    expect(shell.style.getPropertyValue('--selection-height')).toBe(bar.offsetHeight + 'px');
    click('.select-done');
    expect(shell.style.getPropertyValue('--selection-height')).toBe('');
  });

  it('reveals a focused selection above the dock and just below sticky filters', async () => {
    const { host, button } = await selecting();
    const shell = host.querySelector<HTMLElement>('.detail-shell')!;
    const grid = host.querySelector<HTMLElement>('.grid-area')!;
    const filters = host.querySelector<HTMLElement>('.grid-filters')!;
    const tile = button('.tile-select');
    Object.defineProperty(shell, 'scrollTop', { value: 0, writable: true });
    Object.defineProperty(shell, 'scrollHeight', { value: 600 });
    Object.defineProperty(grid, 'scrollTop', { value: 100, writable: true });
    spyOn(filters, 'getBoundingClientRect').and.returnValue(new DOMRect(0, 100, 320, 120));
    const position = spyOn(tile, 'getBoundingClientRect').and.returnValue(
      new DOMRect(0, 200, 44, 44),
    );
    const focus = () => tile.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    button('.collection-select').dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(shell.scrollTop).toBe(0);
    focus();
    expect(grid.scrollTop).toBe(76);
    expect(shell.scrollTop).toBe(600);
    position.and.returnValue(new DOMRect(0, 240, 44, 44));
    focus();
    expect(grid.scrollTop).toBe(76);
  });

  it('does not exit selection when Escape dismisses Edit', async () => {
    const { click, page, fixture } = await selecting();
    click('.tile-select');
    click('.select-edit-btn');
    expect(page.bulkDetailsOpen).toBeTrue();
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    fixture.detectChanges();
    expect(page.bulkDetailsOpen).toBeFalse();
    expect(page.moves.selectMode).toBeTrue();
    expect(page.moves.selectedIds.size).toBe(1);
  });

  it('closes Filters on the first Escape without dropping the selection', async () => {
    const { click, page, fixture } = await selecting();
    click('.tile-select');
    click('.filters-trigger');
    const dismiss = () =>
      document.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
          cancelable: true,
        }),
      );
    dismiss();
    fixture.detectChanges();
    expect(page.moves.selectMode).toBeTrue();
    expect(page.moves.selectedIds.size).toBe(1);
    dismiss();
    expect(page.moves.selectMode).toBeFalse();
  });

  it('lets dialogs and handled keys consume Escape before it exits Select', async () => {
    const { page, click, button } = await selecting();
    const escape = (handled = false) => {
      const event = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      });
      if (handled) event.preventDefault();
      document.dispatchEvent(event);
    };
    click('.tile-select');
    page.bulkDetailsOpen = true;
    escape();
    page.bulkDetailsOpen = false;
    page.moves.bulkMoveOpen = true;
    escape();
    page.moves.bulkMoveOpen = false;
    escape(true);
    expect(page.moves.selectedIds.size).toBe(1);
    escape();
    expect(page.moves.selectMode).toBeFalse();
    expect(page.moves.selectedIds.size).toBe(0);
    expect(document.activeElement).toBe(button('.collection-select'));
    escape();
    expect(page.moves.selectMode).toBeFalse();
  });
});

describe('CollectionDetailComponent — a bulk edit answer', () => {
  let component: CollectionDetailComponent;
  let store: MockStore;

  beforeEach(async () => {
    await setupTestBed();
    const fixture = TestBed.createComponent(CollectionDetailComponent);
    component = fixture.componentInstance;
    store = TestBed.inject(MockStore);
    spyOn(store, 'dispatch');
    fixture.detectChanges();
    (store.dispatch as jasmine.Spy).calls.reset();
  });

  afterEach(() => TestBed.resetTestingModule());

  it('applies the changes in place without fetching the page again', () => {
    const result = { rows: [], removedIds: ['r1'], summary: null };
    component.bulkChanged('col-1', result);
    expect((store.dispatch as jasmine.Spy).calls.allArgs()).toEqual([
      [CollectionActions.bulkEditSuccess({ collectionId: 'col-1', result })],
    ]);
  });

  it('fetches the page again after an undo', () => {
    component.bulkChanged('col-1', null);
    expect((store.dispatch as jasmine.Spy).calls.allArgs()).toEqual([
      [CollectionActions.refreshCollection({ id: 'col-1' })],
    ]);
  });
});

// A move into a collection the dialog creates sends the move once the collection exists, and
// does not read the list first: that read could land before the move and show it empty.
describe('CollectionDetailComponent — move into a new collection', () => {
  it('moves only the selected binder row and excludes the current destination', async () => {
    const actions = new Subject<Action>();
    await setupTestBed(new Actions(actions));
    const fixture = TestBed.createComponent(CollectionDetailComponent);
    const store = TestBed.inject(MockStore);
    const activeCollection = pagedCollection([
      makeCollectionCard(),
      makeCollectionCard({ id: 'other' }),
    ]);
    store.setState({
      collection: {
        ...INITIAL_STATE.collection,
        activeCollection,
        collections: [
          { id: 'col-1', name: 'This binder' },
          { id: 'col-2', name: 'Trades' },
        ],
      },
    });
    const dispatch = spyOn(store, 'dispatch');
    // The shared picker mounts on the body, outside the collection host.
    const el = document.body;
    const click = (selector: string) => {
      el.querySelector<HTMLButtonElement>(selector)!.click();
      fixture.detectChanges();
    };
    fixture.detectChanges();
    click('.collection-select');
    expect(el.querySelector<HTMLButtonElement>('.select-move-btn')!.disabled).toBeTrue();
    click('.tile-select');
    expect(el.querySelector('.select-count')!.textContent?.trim()).toBe('1 selected');
    click('.select-move-btn');
    expect(el.querySelectorAll('.picker-target').length).toBe(1);
    expect(el.querySelector('.picker-target')!.textContent).toContain('Trades');
    click('.picker-target');
    dispatch.calls.reset();
    click('.picker-confirm');
    expect(dispatch).toHaveBeenCalledOnceWith(
      CollectionActions.moveCards({
        collectionId: 'col-1',
        targetCollectionId: 'col-2',
        targetName: 'Trades',
        cardIds: ['card-1'],
        seen: [
          {
            board: 'main',
            quantity: activeCollection.cards[0].quantity,
            quantityFoil: activeCollection.cards[0].quantityFoil,
            quantityEtched: 0,
          },
        ],
        what: '1 card',
      }),
    );
    expect(el.querySelector('.select-count')!.textContent?.trim()).toBe('1 selected');
    expect(el.querySelector('.picker-confirm')!.textContent?.trim()).toBe('Moving…');
    actions.next(
      CollectionActions.moveCardsSuccess({
        collectionId: 'col-1',
        targetCollectionId: 'col-2',
        targetName: 'Trades',
        result: { removedCardIds: ['card-1'] } as never,
      }),
    );
    fixture.detectChanges();
    // Select mode stays on after a move (MtgEngine#367), ready for the next batch.
    expect(el.querySelector('.select-count')!.textContent?.trim()).toBe('Click cards to select');
    expect(el.querySelector('[role=dialog] .picker-confirm')).toBeNull();
    TestBed.resetTestingModule();
  });

  it('moves the card into the created collection without reading the list first', async () => {
    await setupTestBed();
    const createCollection = jasmine
      .createSpy('createCollection')
      .and.returnValue(of({ id: 'col-new', name: 'Trades' }));
    TestBed.overrideProvider(CollectionApiService, {
      useValue: { exportCollection: jasmine.createSpy(), createCollection },
    });
    const fixture = TestBed.createComponent(CollectionDetailComponent);
    const store = TestBed.inject(MockStore);
    spyOn(store, 'dispatch');
    fixture.detectChanges();
    (store.dispatch as jasmine.Spy).calls.reset();

    fixture.componentInstance.moves.confirmMove(makeCollectionCard({ id: 'c1' }), '', {
      newName: 'Trades',
    });

    expect(createCollection).toHaveBeenCalledOnceWith({ name: 'Trades' });
    expect((store.dispatch as jasmine.Spy).calls.allArgs()).toEqual([
      [
        CollectionActions.moveCard({
          collectionId: 'col-1',
          cardId: 'c1',
          request: {
            targetCollectionId: 'col-new',
            seen: { board: 'main', quantity: 1, quantityFoil: 0, quantityEtched: 0 },
          },
          targetName: 'Trades',
          cardName: 'Card',
        }),
      ],
    ]);
    TestBed.resetTestingModule();
  });
});

// ── scanned card (MtgEngine#123) ─────────────────────────────────────────────

describe('CollectionDetailComponent — adding a scanned card', () => {
  let fixture: ComponentFixture<CollectionDetailComponent>;
  let store: MockStore;

  beforeEach(async () => {
    await setupTestBed();
    fixture = TestBed.createComponent(CollectionDetailComponent);
    store = TestBed.inject(MockStore);
    spyOn(store, 'dispatch');
    fixture.detectChanges();
    (store.dispatch as jasmine.Spy).calls.reset();
  });

  afterEach(() => TestBed.resetTestingModule());

  /** Opens the scanner and has it report a scan, the way its (cardFound) output does. */
  function openScanner() {
    fixture.componentInstance.showScanner = true;
    // The page is OnPush and a property set from here does not mark it, as the Scan button's
    // click does. (The copy language picker's NgModel used to mark it as a side effect.)
    fixture.debugElement.injector.get(ChangeDetectorRef).markForCheck();
    fixture.detectChanges();
    return fixture.debugElement.query(By.css('app-card-scanner'));
  }

  function scan(
    scryfallId: string | null,
    finish: CardFinish,
    storageLocationId = null as string | null,
  ): void {
    const scanned: ScannedCard = { oracleId: 'oracle-bolt', scryfallId, finish, storageLocationId };
    openScanner().triggerEventHandler('cardFound', scanned);
  }

  const added = (
    scryfallId: string | null,
    quantity: number,
    foil: number,
    etched: number,
    location: object = {},
  ) =>
    CollectionActions.addCard({
      collectionId: 'col-1',
      request: {
        oracleId: 'oracle-bolt',
        scryfallId,
        quantity,
        quantityFoil: foil,
        quantityEtched: etched,
        ...location,
      },
    });

  it('adds one nonfoil copy of the scanned printing, and the scanner stays open for the next', () => {
    scan('scry-m11', 'nonfoil');
    expect(store.dispatch).toHaveBeenCalledOnceWith(added('scry-m11', 1, 0, 0));
    // No session location: the add leaves a folded-in row's own location alone.
    expect(
      'storageLocationId' in (store.dispatch as jasmine.Spy).calls.mostRecent().args[0].request,
    )
      .withContext('storageLocationId sent')
      .toBeFalse();
    expect(fixture.componentInstance.showScanner).toBeTrue();
  });

  // MtgEngine#438: the session's "Filing into" location goes with the add.
  it("files the scanned copy in the session's location", () => {
    scan('scry-m11', 'nonfoil', 'box-a');
    expect(store.dispatch).toHaveBeenCalledOnceWith(
      added('scry-m11', 1, 0, 0, { storageLocationId: 'box-a' }),
    );
  });

  for (const wishlist of [true, false])
    it(`offers the scanner a location only for an owned binder, wishlist ${wishlist}`, () => {
      const col = makeCollection([]);
      col.kind = wishlist ? 'wishlist' : 'collection';
      show(store, col);
      expect(openScanner().componentInstance.canFile).toBe(!wishlist);
    });

  for (const kind of ['wishlist', 'collection', 'trade'] as const)
    it(`names the scanner's target after the page's list kind, ${kind}`, () => {
      const col = makeCollection([]);
      col.kind = kind;
      show(store, col);
      expect(openScanner().componentInstance.target).toBe(
        kind === 'wishlist' ? 'wishlist' : 'collection',
      );
    });

  it('adds a foil copy when Foil was chosen in review', () => {
    scan('scry-m11', 'foil');
    expect(store.dispatch).toHaveBeenCalledOnceWith(added('scry-m11', 0, 1, 0));
  });

  it('adds an etched copy when Etched was chosen in review', () => {
    scan('scry-m11', 'etched');
    expect(store.dispatch).toHaveBeenCalledOnceWith(added('scry-m11', 0, 0, 1));
  });

  it('adds the card unpinned when the scanner found no printing', () => {
    scan(null, 'nonfoil');
    expect(store.dispatch).toHaveBeenCalledOnceWith(added(null, 1, 0, 0));
  });
});

// ── filteredCards ────────────────────────────────────────────────────────────

describe('CollectionDetailComponent — filteredCards', () => {
  let component: CollectionDetailComponent;

  const CARDS = [
    makeCollectionCard({
      id: 'c1',
      oracleId: 'o1',
      cardDetails: { name: 'Lightning Bolt' } as any,
    }),
    makeCollectionCard({ id: 'c2', oracleId: 'o2', cardDetails: { name: 'Counterspell' } as any }),
    makeCollectionCard({
      id: 'c3',
      oracleId: 'o3',
      cardDetails: { name: 'Lightning Helix' } as any,
    }),
  ];

  beforeEach(async () => {
    await setupTestBed();
    const fixture = TestBed.createComponent(CollectionDetailComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => TestBed.resetTestingModule());

  it('returns all cards when filterQuery is empty', () => {
    component.filters.query = '';
    expect(component.filteredCards(makeCollection(CARDS))).toHaveSize(3);
  });

  it('returns matching cards case-insensitively', () => {
    component.filters.query = 'lightning';
    const results = component.filteredCards(makeCollection(CARDS));
    expect(results).toHaveSize(2);
    expect(results.map((c) => c.id)).toContain('c1');
    expect(results.map((c) => c.id)).toContain('c3');
  });

  it('returns empty array when no cards match', () => {
    component.filters.query = 'goblin';
    expect(component.filteredCards(makeCollection(CARDS))).toHaveSize(0);
  });
});

// ---- Nothing matches (MtgEngine#404) ------------------------------------------

describe('CollectionDetailComponent — no matching cards', () => {
  const CARDS = [
    makeCollectionCard({
      id: 'c1',
      oracleId: 'o1',
      cardDetails: {
        name: 'Llanowar Elves',
        cardTypes: ['Creature'],
        colorIdentity: ['G'],
        rarity: 'common',
      } as any,
    }),
    makeCollectionCard({
      id: 'c2',
      oracleId: 'o2',
      cardDetails: {
        name: 'Lightning Bolt',
        cardTypes: ['Instant'],
        colorIdentity: ['R'],
        rarity: 'common',
      } as any,
    }),
  ];
  let fixture: ComponentFixture<CollectionDetailComponent>;

  beforeEach(async () => {
    await setupTestBed();
    show(TestBed.inject(MockStore), makeCollection(CARDS));
    fixture = TestBed.createComponent(CollectionDetailComponent);
  });

  afterEach(() => TestBed.resetTestingModule());

  /** Sets the filters the way the bar would, renders, and reads what the page says. */
  function render(query: string, types: string[] = [], colors: string[] = []) {
    const filters = fixture.componentInstance.filters;
    filters.query = query;
    types.forEach((t) => filters.toggleType(t));
    colors.forEach((c) => filters.toggleColor(c));
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const empty = el.querySelector<HTMLElement>('.no-results');
    return {
      el,
      empty,
      title: empty?.querySelector('.empty-title')?.textContent?.trim(),
      button: empty?.querySelector<HTMLButtonElement>('button'),
    };
  }

  it('recovers The Chief Warg without losing the name search or Green', () => {
    const warg = {
      ...CARDS[0],
      cardDetails: { ...CARDS[0].cardDetails!, name: 'The Chief Warg', colorIdentity: ['B', 'G'] },
    };
    show(TestBed.inject(MockStore), makeCollection([warg as CollectionCardDto]));
    const filters = fixture.componentInstance.filters;
    filters.colorMode = 'only';
    const { el, empty } = render('Chief', [], ['G']);
    const recover = empty?.querySelector<HTMLButtonElement>('.empty-action');
    expect(recover?.textContent?.trim()).toBe('Show cards that include green');
    recover!.click();
    fixture.detectChanges();
    expect(el.querySelector('.no-results')).toBeNull();
    expect(el.querySelector('.card-wrap')).not.toBeNull();
    expect(filters.query).toBe('Chief');
    expect(el.querySelector('[aria-label="Remove Includes green"]')).not.toBeNull();
    expect(document.activeElement).toBe(el.querySelector('.filters-trigger'));
  });

  it('says the filters matched nothing and offers to clear them when only facets are set', () => {
    const { title, button } = render('', ['Instant'], ['G']);
    expect(title).toBe('No cards match these filters');
    expect(button?.textContent?.trim()).toBe('Clear all filters');
  });

  it('names the filters, not only the search, when a search and facets match nothing', () => {
    const { title, button } = render('li', ['Instant'], ['G']);
    expect(title).toBe('No cards match "li" with these filters');
    expect(button?.textContent?.trim()).toBe('Clear all filters');
  });

  it('keeps the search wording when only the search matches nothing', () => {
    const { title, button } = render('goblin');
    expect(title).toBe('No cards match "goblin"');
    expect(button?.textContent?.trim()).toBe('Clear search');
  });

  it('announces the result through a status region that was on the page before it filled', () => {
    // A live region added already filled is often not read out; it must exist, empty, first.
    const before = render('', ['Instant']);
    const regions = Array.from(before.el.querySelectorAll<HTMLElement>('[role="status"]'));
    const emptyText = new Map(regions.map((r) => [r, r.textContent!.trim()]));
    // The bar marks the OnPush page when a filter changes; this spec sets the filters itself.
    fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
    const after = render('', [], ['G']);
    const live = after.empty!.closest<HTMLElement>('[role="status"]');
    expect(live).not.toBeNull();
    expect(emptyText.get(live!)).toBe('');
    expect(live!.textContent).toContain('No cards match these filters');
  });

  it('shows no empty message while the filters still match a card', () => {
    expect(render('', ['Instant']).empty).toBeNull();
  });

  it('clears every filter, restores the binder and puts focus in the search box', () => {
    const { el, button } = render('li', ['Instant'], ['G']);
    expect(el.querySelector('.filter-tokens')).not.toBeNull();
    button!.click();
    fixture.detectChanges();
    const filters = fixture.componentInstance.filters;
    expect(filters.hasAny).toBeFalse();
    expect(fixture.componentInstance.filteredCards(makeCollection(CARDS))).toHaveSize(2);
    expect(el.querySelector('.no-results')).toBeNull();
    // The shared clear ran: the token row the bar draws went with the filters.
    expect(el.querySelector('.filter-tokens')).toBeNull();
    expect(document.activeElement).toBe(el.querySelector('app-binder-search input'));
    // Sent there, not opened: the name list stays shut over the restored binder.
    expect(el.querySelector('app-binder-search [role="listbox"]')).toBeNull();
  });

  it('drops the token row at once on a server-paged binder, before the next page arrives', () => {
    // The server answered no rows. Clearing asks for a fresh page, which has not come back,
    // so no input of the bar changes: the row must still go with the filters.
    const paged = pagedCollection(CARDS);
    show(TestBed.inject(MockStore), {
      ...paged,
      cards: [],
      pageData: { ...paged.pageData!, total: 0 },
    });
    const { el, title, button } = render('', ['Instant'], ['G']);
    expect(title).toBe('No cards match these filters');
    button!.click();
    fixture.detectChanges();
    expect(el.querySelector('.filter-tokens')).toBeNull();
    expect(el.querySelector('.no-results')).toBeNull();
  });
});

// ── Quantity mutations ───────────────────────────────────────────────────────

describe('CollectionDetailComponent — active binder reads', () => {
  it('hides stale counts during a background refresh and only accepts failures for this collection', async () => {
    const stream = new Subject<
      | ReturnType<typeof CollectionActions.refreshCollection>
      | ReturnType<typeof CollectionActions.refreshCollectionFailure>
    >();
    await setupTestBed(new Actions(stream));
    const fixture = TestBed.createComponent(CollectionDetailComponent);
    fixture.detectChanges();
    const id = 'col-1';
    const { paging } = fixture.componentInstance;
    stream.next(CollectionActions.refreshCollection({ id }));
    expect(paging.pending).toBeTrue();
    const failure = { status: 500, queryNotice: null };
    stream.next(CollectionActions.refreshCollectionFailure({ id: 'other', ...failure }));
    expect(paging.pending).toBeTrue();
    expect(paging.failed).toBeFalse();
    stream.next(CollectionActions.refreshCollectionFailure({ id, ...failure }));
    expect(paging.pending).toBeFalse();
    expect(paging.failed).toBeTrue();
    stream.next(CollectionActions.refreshCollection({ id }));
    expect(paging.pending).toBeTrue();
    expect(paging.failed).toBeFalse();
    fixture.destroy();
  });
  it('leaves the active collection when the detail page closes', async () => {
    await setupTestBed();
    const store = TestBed.inject(MockStore);
    const dispatch = spyOn(store, 'dispatch');
    const fixture = TestBed.createComponent(CollectionDetailComponent);
    fixture.detectChanges();
    dispatch.calls.reset();
    fixture.destroy();
    expect(dispatch).toHaveBeenCalledWith(CollectionActions.leaveCollection({ id: 'col-1' }));
  });

  for (const [top, bottom, expected] of [
    [99, 160, 49],
    [140, 201, 90],
    [140, 200, 50],
    [100, 160, 50],
  ]) {
    it('reveals the first card at ' + top + ' to ' + bottom + ' only if clipped', async () => {
      await setupTestBed();
      show(TestBed.inject(MockStore), pagedCollection([makeCollectionCard()]));
      const fixture = TestBed.createComponent(CollectionDetailComponent);
      fixture.detectChanges();
      const grid: HTMLElement = fixture.nativeElement.querySelector('.grid-area');
      const tile = grid.querySelector<HTMLElement>('[data-tile-key]')!;
      spyOn(grid, 'scrollIntoView');
      spyOn(grid, 'getBoundingClientRect').and.returnValue(new DOMRect(0, 100, 100, 100));
      spyOn(tile, 'getBoundingClientRect').and.returnValue(new DOMRect(0, top, 80, bottom - top));
      Object.defineProperty(grid, 'scrollTop', { value: 50, writable: true });
      fixture.componentInstance.showCards();
      expect(grid.scrollTop).toBe(expected);
      fixture.destroy();
    });
  }

  it('focuses results before aligning the bottom edge below the sticky strip', async () => {
    await setupTestBed();
    show(TestBed.inject(MockStore), pagedCollection());
    const fixture = TestBed.createComponent(CollectionDetailComponent);
    fixture.detectChanges();
    const grid: HTMLElement = fixture.nativeElement.querySelector('.grid-area');
    const focus = spyOn(grid, 'focus').and.callThrough();
    const scroll = spyOn(grid, 'scrollIntoView');
    fixture.componentInstance.showCards();
    expect(document.activeElement).toBe(grid);
    expect(focus).toHaveBeenCalledOnceWith({ preventScroll: true });
    expect(scroll).toHaveBeenCalledOnceWith({ block: 'end' });
    expect(focus).toHaveBeenCalledBefore(scroll);
    fixture.destroy();
  });
  it('ignores superseded results and retries the failed card by oracle ID', async () => {
    const { collectionApi } = await setupTestBed();
    show(TestBed.inject(MockStore), pagedCollection());
    const fixture = TestBed.createComponent(CollectionDetailComponent);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    const button: HTMLElement = fixture.nativeElement.querySelector('.grid-area');
    const focus = spyOn(button, 'focus').and.callThrough();
    const open = spyOn(page, 'openCard');
    const old = new Subject<CollectionCardDto[]>(),
      current = new Subject<CollectionCardDto[]>();
    const card = makeCollectionCard({ scryfallId: 'match' });
    collectionApi.lookupRows.and.returnValues(
      old,
      current,
      of([makeCollectionCard({ scryfallId: 'other' }), card]),
      of([]),
    );
    const lookup = (oracleId: string) =>
      page.chartActions.lookup(
        { label: 'Card', value: 1, oracleId, scryfallId: 'match' },
        button,
        'Prices',
      );
    lookup('old');
    lookup('new');
    old.next([card]);
    expect(open).not.toHaveBeenCalled();
    expect(page.lookup).toEqual({ title: 'Prices', message: 'Loading\u2026' });
    current.error(new Error('offline'));
    expect(page.lookup?.message).toBe('Could not load card');
    page.lookup!.retry!();
    expect(collectionApi.lookupRows.calls.allArgs()).toEqual([
      ['col-1', ['old']],
      ['col-1', ['new']],
      ['col-1', ['new']],
    ]);
    expect(focus).toHaveBeenCalledOnceWith({ preventScroll: true });
    expect(open).toHaveBeenCalledOnceWith(card);
    expect(page.lookup).toBeUndefined();
    lookup('gone');
    expect(page.lookup).toEqual({ title: 'Prices', message: 'No longer in this collection' });
    expect(open).toHaveBeenCalledTimes(1);
    fixture.destroy();
  });
  it('does not open a card after its trigger disappears', async () => {
    const { collectionApi } = await setupTestBed();
    const fixture = TestBed.createComponent(CollectionDetailComponent);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    const open = spyOn(page, 'openCard');
    const response = new Subject<CollectionCardDto[]>();
    collectionApi.lookupRows.and.returnValue(response);
    const button = document.createElement('button');
    fixture.nativeElement.append(button);
    page.chartActions.lookup({ label: 'Card', value: 1, oracleId: 'id' }, button, 'Prices');
    button.remove();
    response.next([makeCollectionCard()]);
    expect(page.lookup).toBeUndefined();
    expect(open).not.toHaveBeenCalled();
    fixture.destroy();
  });
  it('binds paging to the route before accepting totals and applies each new filter', async () => {
    const { preferencesApi } = await setupTestBed();
    preferencesApi.load.and.returnValue(NEVER);
    const store = TestBed.inject(MockStore);
    const collection = pagedCollection([makeCollectionCard()]);
    collection.pageData!.total = 250;
    show(store, collection);
    const fixture = TestBed.createComponent(CollectionDetailComponent);
    const page = fixture.componentInstance;
    expect(page.paging.pages).toBe(1);
    fixture.detectChanges();
    expect(page.paging.pages).toBe(3);
    const rows = spyOn(page.paging, 'rows').and.callThrough();
    page.onFiltersChanged();
    expect(rows).toHaveBeenCalledOnceWith(collection, jasmine.anything());
    store.setState({ collection: { ...INITIAL_STATE.collection, activeCollection: null } });
    page.onFiltersChanged();
    expect(rows).toHaveBeenCalledTimes(1);
    fixture.destroy();
  });

  it('resolves off-page removals by oracle ID and leaves the binder alone on lookup failure', async () => {
    const { collectionApi } = await setupTestBed();
    const store = TestBed.inject(MockStore);
    const fixture = TestBed.createComponent(CollectionDetailComponent);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    const dispatch = spyOn(store, 'dispatch');
    const card = makeCollectionCard({ id: 'other-page', oracleId: 'wanted' });
    show(store, pagedCollection());
    collectionApi.lookupRows.and.returnValue(of([card]));
    page.onPanelCardRemove('wanted');
    expect(collectionApi.lookupRows).toHaveBeenCalledOnceWith('col-1', ['wanted']);
    expect(dispatch).toHaveBeenCalledWith(
      CollectionActions.removeCard({
        row: card,
        collectionId: 'col-1',
        cardId: 'other-page',
      }),
    );
    dispatch.calls.reset();
    collectionApi.lookupRows.and.returnValue(throwError(() => new Error('offline')));
    page.onPanelCardRemove('wanted');
    store.setState({ collection: { ...INITIAL_STATE.collection, activeCollection: null } });
    page.onPanelCardRemove('wanted');
    expect(collectionApi.lookupRows).toHaveBeenCalledTimes(2);
    expect(dispatch).not.toHaveBeenCalled();
    fixture.destroy();
  });

  it('uses the latest row before repaint', async () => {
    await setupTestBed();
    const store = TestBed.inject(MockStore);
    const dispatch = spyOn(store, 'dispatch');
    const stale = makeCollectionCard({ id: 'bolt', quantity: 1 });
    show(store, makeCollection([stale]));
    const fixture = TestBed.createComponent(CollectionDetailComponent);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    page.moves.toggleSelectMode();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.select-bar')).not.toBeNull();
    page.onFiltersChanged();
    show(store, makeCollection([makeCollectionCard({ id: 'other' }), { ...stale, quantity: 4 }]));
    page.changeTileFinish(stale, { finish: 'nonfoil', delta: 1 });
    expect(dispatch).toHaveBeenCalledWith(
      CollectionActions.updateCard({
        row: { ...stale, quantity: 4 },
        collectionId: 'col-1',
        cardId: 'bolt',
        request: { quantity: 5, quantityFoil: 0 },
      }),
    );
    store.setState({ collection: { ...INITIAL_STATE.collection, activeCollection: null } });
    page.changeTileFinish(stale, { finish: 'nonfoil', delta: 1 });
    expect(dispatch).toHaveBeenCalledWith(
      CollectionActions.updateCard({
        row: stale,
        collectionId: 'col-1',
        cardId: 'bolt',
        request: { quantity: 2, quantityFoil: 0 },
      }),
    );
    fixture.destroy();
  });
});

describe('CollectionDetailComponent — quantity mutations', () => {
  let component: CollectionDetailComponent;
  let store: MockStore;

  beforeEach(async () => {
    await setupTestBed();
    const fixture = TestBed.createComponent(CollectionDetailComponent);
    component = fixture.componentInstance;
    store = TestBed.inject(MockStore);
    spyOn(store, 'dispatch');
    fixture.detectChanges();
    (store.dispatch as jasmine.Spy).calls.reset(); // clear ngOnInit loadCollection dispatch
  });

  afterEach(() => TestBed.resetTestingModule());

  // The swap-mode side list's − / + pairs.
  it('incrementNormal dispatches updateCard with quantity+1', () => {
    const card = makeCollectionCard({ id: 'c1', quantity: 2, quantityFoil: 0 });
    component.incrementNormal(card);
    expect(store.dispatch).toHaveBeenCalledWith(
      CollectionActions.updateCard({
        row: card,
        collectionId: 'col-1',
        cardId: 'c1',
        request: { quantity: 3, quantityFoil: 0 },
      }),
    );
  });

  it('decrementNormal dispatches updateCard when quantity > 1', () => {
    const card = makeCollectionCard({ id: 'c1', quantity: 3, quantityFoil: 0 });
    component.decrementNormal(card);
    expect(store.dispatch).toHaveBeenCalledWith(
      CollectionActions.updateCard({
        row: card,
        collectionId: 'col-1',
        cardId: 'c1',
        request: { quantity: 2, quantityFoil: 0 },
      }),
    );
  });

  it('decrementNormal is a no-op when quantity is 0', () => {
    const card = makeCollectionCard({ id: 'c1', quantity: 0, quantityFoil: 1 });
    component.decrementNormal(card);
    expect(store.dispatch).not.toHaveBeenCalled();
  });

  it('keeps the focus where it is when the finish pressed has no copy', () => {
    const moved = spyOn(component as unknown as { focusPastTile: () => void }, 'focusPastTile');
    component.decrementFoil(makeCollectionCard({ id: 'c1', quantity: 1, quantityFoil: 0 }));
    component.decrementNormal(makeCollectionCard({ id: 'c1', quantity: 0, quantityFoil: 1 }));
    expect(moved).not.toHaveBeenCalled();
    component.decrementFoil(makeCollectionCard({ id: 'c1', quantity: 0, quantityFoil: 1 }));
    expect(moved).toHaveBeenCalledTimes(1);
  });

  it('incrementFoil dispatches updateCard with quantityFoil+1', () => {
    const card = makeCollectionCard({ id: 'c1', quantity: 1, quantityFoil: 0 });
    component.incrementFoil(card);
    expect(store.dispatch).toHaveBeenCalledWith(
      CollectionActions.updateCard({
        row: card,
        collectionId: 'col-1',
        cardId: 'c1',
        request: { quantity: 1, quantityFoil: 1 },
      }),
    );
  });

  it('decrementFoil dispatches removeCard when foil is 1 and no normal', () => {
    const card = makeCollectionCard({ id: 'c1', quantity: 0, quantityFoil: 1 });
    component.decrementFoil(card);
    expect(store.dispatch).toHaveBeenCalledWith(
      CollectionActions.removeCard({
        row: card,
        collectionId: 'col-1',
        cardId: 'c1',
      }),
    );
  });

  // The tile's finish counter (MtgEngine#637) names the registry's finishes; `nonfoil` is the
  // row's regular copies.
  it('a regular + on a tile adds a regular copy to the row', () => {
    const card = makeCollectionCard({ id: 'c1', quantity: 2, quantityFoil: 0 });
    component.changeTileFinish(card, { finish: 'nonfoil', delta: 1 });
    expect(store.dispatch).toHaveBeenCalledWith(
      CollectionActions.updateCard({
        row: card,
        collectionId: 'col-1',
        cardId: 'c1',
        request: { quantity: 3, quantityFoil: 0 },
      }),
    );
  });

  it('a regular − on a tile takes one regular copy', () => {
    const card = makeCollectionCard({ id: 'c1', quantity: 3, quantityFoil: 0 });
    component.changeTileFinish(card, { finish: 'nonfoil', delta: -1 });
    expect(store.dispatch).toHaveBeenCalledWith(
      CollectionActions.updateCard({
        row: card,
        collectionId: 'col-1',
        cardId: 'c1',
        request: { quantity: 2, quantityFoil: 0 },
      }),
    );
  });

  it('a − on a tile’s last copy removes the row', () => {
    const card = makeCollectionCard({ id: 'c1', quantity: 1, quantityFoil: 0 });
    component.changeTileFinish(card, { finish: 'nonfoil', delta: -1 });
    expect(store.dispatch).toHaveBeenCalledWith(
      CollectionActions.removeCard({
        row: card,
        collectionId: 'col-1',
        cardId: 'c1',
      }),
    );
  });

  it('a foil + on a tile adds a foil copy', () => {
    const card = makeCollectionCard({ id: 'c1', quantity: 1, quantityFoil: 0 });
    component.changeTileFinish(card, { finish: 'foil', delta: 1 });
    expect(store.dispatch).toHaveBeenCalledWith(
      CollectionActions.updateCard({
        row: card,
        collectionId: 'col-1',
        cardId: 'c1',
        request: { quantity: 1, quantityFoil: 1 },
      }),
    );
  });

  it('an etched + and − on a tile change the etched copies', () => {
    const card = makeCollectionCard({ id: 'c1', quantity: 2, quantityFoil: 0, quantityEtched: 1 });
    component.changeTileFinish(card, { finish: 'etched', delta: 1 });
    component.changeTileFinish(card, { finish: 'etched', delta: -1 });
    expect((store.dispatch as jasmine.Spy).calls.allArgs()).toEqual([
      [
        CollectionActions.updateCard({
          row: card,
          collectionId: 'col-1',
          cardId: 'c1',
          request: { quantity: 2, quantityFoil: 0, quantityEtched: 2 },
        }),
      ],
      [
        CollectionActions.updateCard({
          row: card,
          collectionId: 'col-1',
          cardId: 'c1',
          request: { quantity: 2, quantityFoil: 0, quantityEtched: 0 },
        }),
      ],
    ]);
  });
});

describe('CollectionDetailComponent — the tile’s bar (MtgEngine#741)', () => {
  const row = (id: string, setCode: string) =>
    makeCollectionCard({
      id,
      scryfallId: `scry-${id}`,
      cardDetails: { name: 'Bolt', setCode } as CollectionCardDto['cardDetails'],
    });

  /** Two printings of one card, drawn as one tile. */
  async function grouped() {
    await setupTestBed();
    const fixture = TestBed.createComponent(CollectionDetailComponent);
    withCards(TestBed.inject(MockStore), [row('lea', 'lea'), row('m10', 'm10')]);
    fixture.componentInstance.groupSameCard = true;
    // Drawn by the application, as in the app: focus moves after the render that a click causes.
    TestBed.inject(ApplicationRef).attachView(fixture.componentRef.hostView);
    fixture.detectChanges();
    const host: HTMLElement = fixture.nativeElement;
    document.body.appendChild(host);
    const pick = () => host.querySelector<HTMLElement>('.card-wrap .fc-pick')!;
    const shown = () => host.querySelector<HTMLElement>('.card-wrap')!.dataset['cardId'];
    const choose = (text: string) => {
      const items = Array.from(document.querySelectorAll<HTMLElement>('.tile-menu .menu-item'));
      items.find((i) => i.textContent!.includes(text))!.click();
      fixture.detectChanges();
    };
    return { fixture, host, pick, shown, choose };
  }

  afterEach(() => TestBed.resetTestingModule());

  it('picks another of the card’s printings, and keeps focus on the bar that takes its place', async () => {
    const { fixture, host, pick, shown, choose } = await grouped();
    const [first, other] = shown() === 'lea' ? ['lea', 'M10'] : ['m10', 'LEA'];
    pick().click();
    fixture.detectChanges();
    choose('Printing');
    choose(other);
    expect(shown()).not.toBe(first);
    expect(document.activeElement).toBe(pick());
    fixture.destroy();
    host.remove();
  });

  it('leaves focus where it is when the printing was picked from outside the tile', async () => {
    const { fixture, host, shown } = await grouped();
    const add = host.querySelector<HTMLElement>('.add-btn')!;
    add.focus();
    const other = shown() === 'lea' ? 'm10' : 'lea';
    fixture.componentInstance.onSetChange(row(shown()!, ''), other);
    fixture.detectChanges();
    TestBed.inject(ApplicationRef).tick();
    expect(shown()).toBe(other);
    expect(document.activeElement).toBe(add);
    fixture.destroy();
    host.remove();
  });

  // A row with no set code has an empty printing menu until the lookup answers (MtgEngine#1135).
  for (const [state, strip, picker] of [
    ['failed', "Didn't load", "Printings didn't load"],
    ['found nothing', 'None found', 'No printings found'],
  ]) {
    it(`says so in both printing menus of a tile when the lookup ${state}`, async () => {
      const { printings } = await setupTestBed();
      printings.has.and.returnValue(state === 'found nothing');
      printings.failure.and.returnValue(state === 'failed' ? { message: '' } : null);
      const fixture = TestBed.createComponent(CollectionDetailComponent);
      withCards(TestBed.inject(MockStore), [row('bare', '')]);
      fixture.detectChanges();
      const host: HTMLElement = fixture.nativeElement;
      document.body.appendChild(host);
      host.querySelector<HTMLElement>('.card-wrap .fc-pick')!.click();
      fixture.detectChanges();
      expect(document.querySelector('.tile-menu')!.textContent).toContain(strip);
      fixture.componentInstance.qtySheetId = 'bare';
      fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
      fixture.detectChanges();
      document.querySelector<HTMLButtonElement>('.set-select-menu .asm-btn')!.click();
      fixture.detectChanges();
      expect(document.querySelector('.asm-menu .app-menu-empty')!.textContent!.trim()).toBe(picker);
      fixture.destroy();
      host.remove();
    });
  }
});

// A strip's − on a card's last copy takes the tile, and the control pressed, off the page.
describe('CollectionDetailComponent — focus when a tile’s last copy goes (MtgEngine#637)', () => {
  const name = (n: string) => ({ name: n }) as CollectionCardDto['cardDetails'];
  const bolt = makeCollectionCard({ id: 'bolt', cardDetails: name('Bolt'), quantity: 1 });
  const elk = makeCollectionCard({ id: 'elk', oracleId: 'o-2', cardDetails: name('Elk') });

  async function grid(cards: CollectionCardDto[]) {
    await setupTestBed();
    const fixture = TestBed.createComponent(CollectionDetailComponent);
    show(TestBed.inject(MockStore), pagedCollection(cards));
    fixture.detectChanges();
    const host: HTMLElement = fixture.nativeElement;
    const open = (id: string) =>
      host.querySelector<HTMLElement>(`.card-wrap[data-card-id="${id}"] .card-open`)!;
    return { fixture, host, open, page: fixture.componentInstance };
  }

  afterEach(() => TestBed.resetTestingModule());

  it('moves focus from the tile to the next tile', async () => {
    const { open, page } = await grid([bolt, elk]);
    open('bolt').focus();
    page.changeTileFinish(bolt, { finish: 'nonfoil', delta: -1 });
    expect(document.activeElement).toBe(open('elk'));
  });

  it('moves focus to the tile before it when the tile was the last', async () => {
    const last = { ...elk, quantity: 0, quantityFoil: 1 };
    const { open, page } = await grid([bolt, last]);
    open('elk').focus();
    page.changeTileFinish(last, { finish: 'foil', delta: -1 });
    expect(document.activeElement).toBe(open('bolt'));
  });

  it('moves focus to Add cards when no tile is left', async () => {
    const { host, open, page } = await grid([bolt]);
    open('bolt').focus();
    page.changeTileFinish(bolt, { finish: 'nonfoil', delta: -1 });
    expect(document.activeElement).toBe(host.querySelector('.add-btn'));
  });

  it('moves focus from the open menu of the removed tile to the next card', async () => {
    const { fixture, host, open } = await grid([bolt, elk]);
    const pick = host.querySelector<HTMLButtonElement>('.card-wrap .fc-pick')!;
    pick.closest<HTMLElement>('app-finish-counter')!.style.width = '80px';
    pick.click();
    fixture.detectChanges();
    const remove = document.querySelector<HTMLButtonElement>('.tile-menu .fc-dec')!;
    remove.focus();
    remove.click();
    expect(document.activeElement).toBe(open('elk'));
    fixture.destroy();
    expect(document.querySelector('.tile-menu[role=menu]')).toBeNull();
  });

  it('moves focus from the touch sheet, which sits outside the tile', async () => {
    const { open, page } = await grid([bolt, elk]);
    const sheet = document.body.appendChild(document.createElement('div'));
    sheet.className = 'qty-sheet';
    const button = sheet.appendChild(document.createElement('button'));
    button.focus();
    page.changeTileFinish(bolt, { finish: 'nonfoil', delta: -1 });
    expect(document.activeElement).toBe(open('elk'));
    sheet.remove();
  });

  it('puts focus back on the next tile when the sheet lets it fall as it closes', async () => {
    const { fixture, open, page } = await grid([bolt, elk]);
    open('bolt').focus();
    page.changeTileFinish(bolt, { finish: 'nonfoil', delta: -1 });
    (document.activeElement as HTMLElement).blur();
    TestBed.inject(ApplicationRef).tick();
    fixture.detectChanges();
    expect(document.activeElement).toBe(open('elk'));
  });

  it('leaves focus alone when a copy is left', async () => {
    const two = { ...bolt, quantity: 2 };
    const { open, page } = await grid([two, elk]);
    open('bolt').focus();
    page.changeTileFinish(two, { finish: 'nonfoil', delta: -1 });
    page.changeTileFinish(two, { finish: 'nonfoil', delta: 1 });
    expect(document.activeElement).toBe(open('bolt'));
  });

  it('counts the copies the binder holds now, not the ones the tile last drew', async () => {
    const { open, page } = await grid([bolt, elk]);
    open('bolt').focus();
    page.changeTileFinish({ ...bolt, quantity: 2 }, { finish: 'nonfoil', delta: -1 });
    expect(document.activeElement).toBe(open('elk'));
  });

  it('leaves focus alone when it is not on the tile or its sheet', async () => {
    const { host, page } = await grid([bolt, elk]);
    const add = host.querySelector<HTMLElement>('.add-btn')!;
    add.focus();
    page.changeTileFinish(bolt, { finish: 'nonfoil', delta: -1 });
    expect(document.activeElement).toBe(add);
  });
});

// ── Detail cover picker ──────────────────────────────────────────────────────

describe('CollectionDetailComponent — detail cover picker', () => {
  let component: CollectionDetailComponent;
  let store: MockStore;

  beforeEach(async () => {
    await setupTestBed();
    const fixture = TestBed.createComponent(CollectionDetailComponent);
    component = fixture.componentInstance;
    store = TestBed.inject(MockStore);
    spyOn(store, 'dispatch');
    fixture.detectChanges();
    (store.dispatch as jasmine.Spy).calls.reset();
  });

  afterEach(() => TestBed.resetTestingModule());

  it('openDetailCoverPicker sets showDetailCoverPicker to true', () => {
    component.openDetailCoverPicker();
    expect(component.showDetailCoverPicker).toBeTrue();
  });

  it('closeDetailCoverPicker sets showDetailCoverPicker to false', () => {
    component.showDetailCoverPicker = true;
    component.closeDetailCoverPicker();
    expect(component.showDetailCoverPicker).toBeFalse();
  });

  it('onDetailCoverSelected dispatches updateCollectionMeta and closes picker', () => {
    const col = makeCollection();
    col.name = 'My Col';
    (col as any).description = 'some desc';
    component.showDetailCoverPicker = true;
    component.onDetailCoverSelected(
      {
        id: 'col-1',
        name: 'My Col',
        description: 'some desc',
        coverUri: null,
        createdAt: '',
        updatedAt: '',
        cards: [],
      },
      'new-art.jpg',
    );
    expect(store.dispatch).toHaveBeenCalledWith(
      CollectionActions.updateCollectionMeta({
        id: 'col-1',
        name: 'My Col',
        description: 'some desc',
        coverUri: 'new-art.jpg',
      }),
    );
    expect(component.showDetailCoverPicker).toBeFalse();
  });

  it('onDetailCoverSelected with null removes cover', () => {
    component.onDetailCoverSelected(
      {
        id: 'col-1',
        name: 'My Col',
        description: null,
        coverUri: 'old.jpg',
        createdAt: '',
        updatedAt: '',
        cards: [],
      },
      null,
    );
    expect(store.dispatch).toHaveBeenCalledWith(
      CollectionActions.updateCollectionMeta({
        id: 'col-1',
        name: 'My Col',
        description: null,
        coverUri: null,
      }),
    );
  });
});

// ── Tile flip ────────────────────────────────────────────────────────────────

describe('CollectionDetailComponent — tile flip', () => {
  let component: CollectionDetailComponent;

  beforeEach(async () => {
    await setupTestBed();
    const fixture = TestBed.createComponent(CollectionDetailComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => TestBed.resetTestingModule());

  it('toggleTileFlip adds card id to flippedCardIds', () => {
    const card = makeCollectionCard({ id: 'c1' });
    component.toggleTileFlip(card, new MouseEvent('click'));
    expect(component.flippedCardIds.has('c1')).toBeTrue();
  });

  it('toggleTileFlip removes card id on second toggle', () => {
    const card = makeCollectionCard({ id: 'c1' });
    component.toggleTileFlip(card, new MouseEvent('click'));
    component.toggleTileFlip(card, new MouseEvent('click'));
    expect(component.flippedCardIds.has('c1')).toBeFalse();
  });

  it('tileImage returns front when not flipped', () => {
    const card = makeCollectionCard({
      id: 'c1',
      cardDetails: { imageUriNormal: 'front.jpg', imageUriNormalBack: 'back.jpg' } as any,
    });
    expect(component.tileImage(card)).toBe('front.jpg');
  });

  it('tileImage returns back when flipped', () => {
    const card = makeCollectionCard({
      id: 'c1',
      cardDetails: { imageUriNormal: 'front.jpg', imageUriNormalBack: 'back.jpg' } as any,
    });
    component.toggleTileFlip(card, new MouseEvent('click'));
    expect(component.tileImage(card)).toBe('back.jpg');
  });
});

// ── Panel decrement / remove helpers ────────────────────────────────────────

function withCards(store: MockStore, cards: CollectionCardDto[]): void {
  store.setState({
    collection: {
      collections: [],
      activeCollection: makeCollection(cards),
      listLoading: false,
      listError: null,
      detailLoading: false,
      detailError: null,
    },
  });
}

/** A `−` on the search panel's counter, for the printing and language the panel shows. */
function panelCopy(finish: CardFinish) {
  return { oracleId: 'oracle-1', scryfallId: 'scry-1', language: 'en', finish };
}

describe('CollectionDetailComponent — a panel − on a regular copy', () => {
  let component: CollectionDetailComponent;
  let store: MockStore;

  beforeEach(async () => {
    await setupTestBed();
    const fixture = TestBed.createComponent(CollectionDetailComponent);
    component = fixture.componentInstance;
    store = TestBed.inject(MockStore);
    spyOn(store, 'dispatch');
    fixture.detectChanges();
    (store.dispatch as jasmine.Spy).calls.reset();
  });

  afterEach(() => TestBed.resetTestingModule());

  it('dispatches updateCard with quantity-1 when quantity > 1', () => {
    withCards(store, [
      makeCollectionCard({ id: 'c1', oracleId: 'oracle-1', quantity: 3, quantityFoil: 1 }),
    ]);
    component.onPanelDecrement(panelCopy('nonfoil'));
    expect(store.dispatch).toHaveBeenCalledWith(
      CollectionActions.updateCard({
        row: makeCollectionCard({ id: 'c1', oracleId: 'oracle-1', quantity: 3, quantityFoil: 1 }),
        collectionId: 'col-1',
        cardId: 'c1',
        request: { quantity: 2, quantityFoil: 1 },
      }),
    );
  });

  it('dispatches removeCard when normal is 1 and there is no foil', () => {
    withCards(store, [
      makeCollectionCard({ id: 'c1', oracleId: 'oracle-1', quantity: 1, quantityFoil: 0 }),
    ]);
    component.onPanelDecrement(panelCopy('nonfoil'));
    expect(store.dispatch).toHaveBeenCalledWith(
      CollectionActions.removeCard({
        row: makeCollectionCard({ id: 'c1', oracleId: 'oracle-1', quantity: 1, quantityFoil: 0 }),
        collectionId: 'col-1',
        cardId: 'c1',
      }),
    );
  });

  it('dispatches updateCard (not removeCard) when normal is 1 but foil exists', () => {
    withCards(store, [
      makeCollectionCard({ id: 'c1', oracleId: 'oracle-1', quantity: 1, quantityFoil: 2 }),
    ]);
    component.onPanelDecrement(panelCopy('nonfoil'));
    expect(store.dispatch).toHaveBeenCalledWith(
      CollectionActions.updateCard({
        row: makeCollectionCard({ id: 'c1', oracleId: 'oracle-1', quantity: 1, quantityFoil: 2 }),
        collectionId: 'col-1',
        cardId: 'c1',
        request: { quantity: 0, quantityFoil: 2 },
      }),
    );
  });

  it('is a no-op when quantity is already 0', () => {
    withCards(store, [
      makeCollectionCard({ id: 'c1', oracleId: 'oracle-1', quantity: 0, quantityFoil: 2 }),
    ]);
    component.onPanelDecrement(panelCopy('nonfoil'));
    expect(store.dispatch).not.toHaveBeenCalled();
  });

  it('is a no-op when oracleId is not in the collection', () => {
    withCards(store, [
      makeCollectionCard({ id: 'c1', oracleId: 'oracle-1', quantity: 2, quantityFoil: 0 }),
    ]);
    component.onPanelDecrement({ ...panelCopy('nonfoil'), oracleId: 'oracle-unknown' });
    expect(store.dispatch).not.toHaveBeenCalled();
  });
});

describe('CollectionDetailComponent — a panel − on a foil or etched copy', () => {
  let component: CollectionDetailComponent;
  let store: MockStore;

  beforeEach(async () => {
    await setupTestBed();
    const fixture = TestBed.createComponent(CollectionDetailComponent);
    component = fixture.componentInstance;
    store = TestBed.inject(MockStore);
    spyOn(store, 'dispatch');
    fixture.detectChanges();
    (store.dispatch as jasmine.Spy).calls.reset();
  });

  afterEach(() => TestBed.resetTestingModule());

  it('dispatches updateCard with quantityFoil-1 when foil > 1', () => {
    withCards(store, [
      makeCollectionCard({ id: 'c1', oracleId: 'oracle-1', quantity: 2, quantityFoil: 3 }),
    ]);
    component.onPanelDecrement(panelCopy('foil'));
    expect(store.dispatch).toHaveBeenCalledWith(
      CollectionActions.updateCard({
        row: makeCollectionCard({ id: 'c1', oracleId: 'oracle-1', quantity: 2, quantityFoil: 3 }),
        collectionId: 'col-1',
        cardId: 'c1',
        request: { quantity: 2, quantityFoil: 2 },
      }),
    );
  });

  it('dispatches removeCard when foil is 1 and there is no normal', () => {
    withCards(store, [
      makeCollectionCard({ id: 'c1', oracleId: 'oracle-1', quantity: 0, quantityFoil: 1 }),
    ]);
    component.onPanelDecrement(panelCopy('foil'));
    expect(store.dispatch).toHaveBeenCalledWith(
      CollectionActions.removeCard({
        row: makeCollectionCard({ id: 'c1', oracleId: 'oracle-1', quantity: 0, quantityFoil: 1 }),
        collectionId: 'col-1',
        cardId: 'c1',
      }),
    );
  });

  it('dispatches updateCard (not removeCard) when foil is 1 but normal exists', () => {
    withCards(store, [
      makeCollectionCard({ id: 'c1', oracleId: 'oracle-1', quantity: 2, quantityFoil: 1 }),
    ]);
    component.onPanelDecrement(panelCopy('foil'));
    expect(store.dispatch).toHaveBeenCalledWith(
      CollectionActions.updateCard({
        row: makeCollectionCard({ id: 'c1', oracleId: 'oracle-1', quantity: 2, quantityFoil: 1 }),
        collectionId: 'col-1',
        cardId: 'c1',
        request: { quantity: 2, quantityFoil: 0 },
      }),
    );
  });

  it('is a no-op when quantityFoil is already 0', () => {
    withCards(store, [
      makeCollectionCard({ id: 'c1', oracleId: 'oracle-1', quantity: 2, quantityFoil: 0 }),
    ]);
    component.onPanelDecrement(panelCopy('foil'));
    expect(store.dispatch).not.toHaveBeenCalled();
  });
});

describe('CollectionDetailComponent — onPanelCardRemove', () => {
  let component: CollectionDetailComponent;
  let store: MockStore;

  beforeEach(async () => {
    await setupTestBed();
    const fixture = TestBed.createComponent(CollectionDetailComponent);
    component = fixture.componentInstance;
    store = TestBed.inject(MockStore);
    spyOn(store, 'dispatch');
    fixture.detectChanges();
    (store.dispatch as jasmine.Spy).calls.reset();
  });

  afterEach(() => TestBed.resetTestingModule());

  it('dispatches removeCard for the matching oracleId', () => {
    withCards(store, [
      makeCollectionCard({ id: 'c1', oracleId: 'oracle-1', quantity: 2, quantityFoil: 1 }),
    ]);
    component.onPanelCardRemove('oracle-1');
    expect(store.dispatch).toHaveBeenCalledWith(
      CollectionActions.removeCard({
        row: makeCollectionCard({ id: 'c1', oracleId: 'oracle-1', quantity: 2, quantityFoil: 1 }),
        collectionId: 'col-1',
        cardId: 'c1',
      }),
    );
  });

  it('is a no-op when oracleId is not in the collection', () => {
    withCards(store, [makeCollectionCard({ id: 'c1', oracleId: 'oracle-1' })]);
    component.onPanelCardRemove('oracle-not-there');
    expect(store.dispatch).not.toHaveBeenCalled();
  });
});

// ── Grouping the same card across sets ───────────────────────────────────────
// The card modal's own controls are tested in collection-card-modal.component.spec.ts.

describe('CollectionDetailComponent — grouping the same card across sets', () => {
  let component: CollectionDetailComponent;
  let store: MockStore;

  beforeEach(async () => {
    await setupTestBed();
    const fixture = TestBed.createComponent(CollectionDetailComponent);
    component = fixture.componentInstance;
    store = TestBed.inject(MockStore);
    spyOn(store, 'dispatch');
    fixture.detectChanges();
    (store.dispatch as jasmine.Spy).calls.reset();
  });

  afterEach(() => TestBed.resetTestingModule());

  function groupedCollection(): CollectionDetailDto {
    return makeCollection([
      makeCollectionCard({ id: 'r1', scryfallId: 'scry-a', quantity: 1, cardDetails: null }),
      makeCollectionCard({ id: 'r2', scryfallId: 'scry-b', quantity: 2, quantityFoil: 1 }),
    ]);
  }

  it('groups copies of one card from different sets into a single tile', () => {
    const col = groupedCollection();
    expect(component.filteredCards(col).length).toBe(2);

    component.toggleGroupSameCard();
    const grouped = component.filteredCards(col);
    expect(grouped.length).toBe(1);
    expect(grouped[0].quantity).toBe(3);
    expect(grouped[0].quantityFoil).toBe(1);
  });

  it('keeps an empty picker while loading and falls back to the owned row without a pin', () => {
    const row = makeCollectionCard({ id: 'unbound', scryfallId: null });
    expect(component.printingOptions(row)).toEqual([]);
    expect(component.singlePrintingLabel(row)).toBeNull();
    const known = { ...row, cardDetails: { setCode: 'lea' } as CollectionCardDto['cardDetails'] };
    expect(component.printingOptions(known)).toEqual([
      { value: 'unbound', label: 'LEA', iconCode: 'lea', title: 'LEA' },
    ]);
    show(store, makeCollection([known]));
    component.toggleGroupSameCard();
    expect(component.isGrouped(known.oracleId)).toBeFalse();
    expect(component.singlePrintingLabel(known)).toBe('LEA');
    expect(component.printingOptions(known)[0].value).toBe('unbound');
  });

  it('refreshes one owned printing and its grouped label when set details arrive', () => {
    const row = makeCollectionCard({
      id: 'r1',
      scryfallId: 'scry-a',
      cardDetails: { setCode: 'neo' } as CollectionCardDto['cardDetails'],
      quantity: 2,
      quantityFoil: 1,
      quantityEtched: 1,
    });
    const other = makeCollectionCard({ id: 'r2', scryfallId: null, cardDetails: null });
    show(store, makeCollection([row, other]));
    const first = component.printingOptions(row);
    expect(component.singlePrintingLabel(row)).toBe('NEO');
    expect(first[0].value).toBe('scry-a');
    expect(component.printingOptions(row)).toBe(first);
    component.toggleGroupSameCard();
    const initial = component.printingOptions(row);
    expect(initial.map((o) => o.label)).toEqual(['NEO ×4', '··· ×1']);
    expect(component.printingOptions(row)).toBe(initial);
    const cache = TestBed.inject(PrintingsService).cached as jasmine.Spy;
    cache.and.returnValue([
      { scryfallId: 'unowned', setCode: 'lea', setName: 'Alpha', collectorNumber: '8' },
      { scryfallId: 'scry-a', setCode: 'neo', setName: 'Kamigawa', collectorNumber: '12' },
    ]);
    const grouped = component.printingOptions(row);
    expect(grouped.map((o) => o.value)).toEqual(['r1', 'r2']);
    expect(grouped[0].label).toBe('NEO #12 ×4');
    expect(grouped[0].iconCode).toBe('neo');
    expect(grouped[1].label).toBe('··· ×1');
    expect(component.singlePrintingLabel(row)).toBeNull();
    component.toggleGroupSameCard();
    expect(component.singlePrintingLabel(row)).toBe('NEO #12');
    expect(component.printingOptions(row)[0].value).toBe('scry-a');
  });

  it('offers every owned printing in the grouped picker, not just the displayed one', () => {
    const col = groupedCollection();
    show(store, col);
    component.toggleGroupSameCard();

    const opts = component.printingOptions(col.cards[0]);
    expect(opts.length).toBe(2);
    expect(opts.map((o) => o.value)).toEqual(['r1', 'r2']);
    // Keyed by row, so a row that pins no printing still gets an entry.
    expect(component.singlePrintingLabel(col.cards[0])).toBeNull();
  });

  it('shows plain text instead of a picker when only one printing is owned', () => {
    const col = makeCollection([makeCollectionCard({ id: 'r1', scryfallId: 'scry-a' })]);
    show(store, col);
    component.toggleGroupSameCard();

    expect(component.singlePrintingLabel(col.cards[0])).not.toBeNull();
  });

  it('keeps an ungrouped set change on the owned row with its original quantities', () => {
    const card = makeCollectionCard({ id: 'r1', quantity: 2, quantityFoil: 3 });
    show(store, makeCollection([card]));
    const cached = TestBed.inject(PrintingsService).cached as jasmine.Spy;
    cached.and.returnValue([{ scryfallId: 'alternate' }]);
    component.onSetChange(card, 'alternate');
    expect(store.dispatch).toHaveBeenCalledWith(
      CollectionActions.updateCard({
        row: card,
        collectionId: 'col-1',
        cardId: 'r1',
        request: { quantity: 2, quantityFoil: 3, scryfallId: 'alternate' },
      }),
    );
  });

  it('switching the grouped picker changes the shown printing without touching the data', () => {
    const col = groupedCollection();
    show(store, col);
    component.toggleGroupSameCard();
    expect(component.filteredCards(col)[0].id).toBe('r1');

    (store.dispatch as jasmine.Spy).calls.reset();
    component.onSetChange(col.cards[0], 'r2');

    expect(store.dispatch).not.toHaveBeenCalled();
    expect(component.filteredCards(col)[0].id).toBe('r2');
    // Totals stay the group's, whichever member is on display.
    expect(component.filteredCards(col)[0].quantity).toBe(3);
  });

  it('reports the group total to the modal badges before the grid has been drawn', () => {
    // The badges read the group the store's collection forms. They used to read whatever
    // the last template call to filteredCards had left behind, so the order the template
    // happened to evaluate in decided the count.
    const col = groupedCollection();
    show(store, col);
    component.toggleGroupSameCard();

    expect(component.groupedTotalsFor(col.cards[0].oracleId)).toEqual({
      quantity: 3,
      quantityFoil: 1,
      quantityEtched: 0,
    });
  });

  it('drops the group totals when grouping is switched off', () => {
    const col = groupedCollection();
    show(store, col);
    component.toggleGroupSameCard();
    component.toggleGroupSameCard();

    expect(component.groupedTotals(col.cards[0].oracleId)).toBeNull();
    expect(component.isGrouped(col.cards[0].oracleId)).toBeFalse();
  });

  it('drawing the grid does not change what the picker offers', () => {
    // A filtered call with fewer rows used to overwrite the members every tile reads.
    const col = groupedCollection();
    show(store, col);
    component.toggleGroupSameCard();
    component.filteredCards(makeCollection([col.cards[0]]));

    expect(component.isGrouped(col.cards[0].oracleId)).toBeTrue();
  });
});

// ── Display: grouping, layout, density ───────────────────────────────────────
// The collection rendered one flat unlabelled grid until these were added; the grouping
// itself is CardGridFilterService's and tested there, so these cover the wiring.

describe('CollectionDetailComponent — location view', () => {
  const boxes = {
    list: () => [
      { id: 'b', name: 'Binder' },
      { id: 'd', name: 'Deck' },
    ],
    // A location filter alone now loads the names (#1081), so the panel reads these.
    loading: () => false,
    error: () => '',
    load: jasmine.createSpy('load'),
  };
  const cards = [
    makeCollectionCard({ id: 'deck', storageLocationId: 'd' }),
    makeCollectionCard({ id: 'binder', storageLocationId: 'b' }),
  ];
  it('refetches the page and drops a filter on a location deleted from the card modal (MtgEngine#440)', () => {
    const store = TestBed.inject(MockStore);
    const col = makeCollection(cards);
    show(store, col);
    const fixture = TestBed.createComponent(CollectionDetailComponent);
    const page = fixture.componentInstance;
    page.ngOnInit();
    page.filters.location = 'd';
    fixture.detectChanges();
    const dispatch = spyOn(store, 'dispatch');
    const modal = fixture.debugElement.query(By.directive(CollectionCardModalComponent));

    modal.componentInstance.locationRemoved.emit('b');
    expect(page.filters.location).toBe('d');
    modal.componentInstance.locationRemoved.emit('d');

    expect(page.filters.location).toBe('');
    expect(dispatch.calls.allArgs()).toEqual([
      [CollectionActions.refreshCollection({ id: col.id })],
      [CollectionActions.refreshCollection({ id: col.id })],
    ]);
  });
  beforeEach(async () => {
    await setupTestBed();
    boxes.load.calls.reset();
    TestBed.overrideProvider(StorageLocationsService, { useValue: boxes });
  });
  it('keeps boxes distinct offline and refreshes names on re-entry after reconnect', () => {
    let offline = true;
    const notice = { offline: () => offline, answered: signal(false), release: () => undefined };
    TestBed.overrideProvider(OfflineNoticeService, { useValue: notice });
    const col = makeCollection(cards);
    show(TestBed.inject(MockStore), col);
    const page = TestBed.createComponent(CollectionDetailComponent).componentInstance;
    page.ngOnInit();
    page.setGroupMode('location');
    expect(boxes.load).not.toHaveBeenCalled();
    expect(
      page
        .getGroups(col)
        .map((group) => group.key)
        .sort(),
    ).toEqual(['b', 'd']);
    offline = false;
    page.setGroupMode('none');
    expect(boxes.load).not.toHaveBeenCalled();
    page.setGroupMode('location');
    expect(boxes.load.calls.count()).toBe(1);
    page.setGroupMode('none');
    expect(boxes.load.calls.count()).toBe(1);
    page.setGroupMode('location');
    expect(boxes.load.calls.count()).toBe(2);
    expect(page.getGroups(col).map((group) => group.label)).toEqual(['Binder', 'Deck']);
  });
  for (const paged of [true, false])
    it(
      'separates copies across boxes and restores Merge printings for ' +
        (paged ? 'paged' : 'local') +
        ' cards',
      () => {
        const col = paged ? pagedCollection(cards) : makeCollection(cards);
        show(TestBed.inject(MockStore), col);
        const page = TestBed.createComponent(CollectionDetailComponent).componentInstance;
        page.ngOnInit();
        page.groupSameCard = true;
        expect(page.filteredCards(col).length).toBe(1);
        page.setGroupMode('location');
        expect(boxes.load).toHaveBeenCalledOnceWith(true);
        expect(page.groupSameCard).toBeFalse();
        expect(page.getGroups(col).map((g) => g.label)).toEqual(['Binder', 'Deck']);
        if (paged)
          expect(page.queries.get(col.id)).toEqual(
            jasmine.objectContaining({ group: 'location', groupSameCard: false, page: 1 }),
          );
        page.setGroupMode('none');
        expect(page.groupSameCard).toBeTrue();
        expect(page.filteredCards(col).length).toBe(1);
        if (paged) expect(page.queries.get(col.id).groupSameCard).toBeTrue();
        page.groupSameCard = false;
        page.setGroupMode('location');
        page.setGroupMode('name');
        expect(page.groupSameCard).toBeFalse();
      },
    );
  for (const wishlist of [true, false])
    it('restores location only for owned rows, wishlist ' + wishlist, () => {
      const col = makeCollection(cards);
      col.kind = wishlist ? 'wishlist' : 'collection';
      show(TestBed.inject(MockStore), col);
      (TestBed.inject(PreferencesApiService).load as jasmine.Spy).and.returnValue(
        of({ collectionGroup: 'location' }),
      );
      const fixture = TestBed.createComponent(CollectionDetailComponent);
      const page = fixture.componentInstance;
      page.ngOnInit();
      expect(fixture.debugElement.injector.get(BinderLocations).enabled()).toBe(!wishlist);
      expect(page.groupMode).toBe(wishlist ? 'none' : 'location');
      expect(boxes.load.calls.count()).toBe(wishlist ? 0 : 1);
      show(TestBed.inject(MockStore), { ...col });
      expect(boxes.load.calls.count()).toBe(wishlist ? 0 : 1);
    });
});

describe('CollectionDetailComponent — display options', () => {
  let component: CollectionDetailComponent;
  let preferencesApi: jasmine.SpyObj<PreferencesApiService>;

  beforeEach(async () => {
    ({ preferencesApi } = await setupTestBed());
    const fixture = TestBed.createComponent(CollectionDetailComponent);
    component = fixture.componentInstance;
  });

  afterEach(() => TestBed.resetTestingModule());

  it('cuts the grid into sections for the chosen mode', () => {
    const col = makeCollection([
      makeCollectionCard({ id: 'a', scryfallId: 'scry-1' }),
      makeCollectionCard({ id: 'b', scryfallId: 'scry-2' }),
    ]);
    const sections = component.getGroups(col);
    expect(sections.length).toBeGreaterThan(0);
    // Every card that survives the filter has to land in exactly one section, or the grid
    // silently drops cards the flat loop used to show.
    const total = sections.reduce((n, s) => n + s.cards.length, 0);
    expect(total).toBe(component.filteredCards(col).length);
  });

  it('resets display preferences once, leaving exact filters and search intact', () => {
    component.setZoom(0.2);
    expect(component.zoomLevel).toBe(0.5);
    expect(preferencesApi.save).toHaveBeenCalledOnceWith(
      jasmine.objectContaining({ collectionZoom: 0.5 }),
    );
    preferencesApi.save.calls.reset();
    component.setZoom(0.5);
    expect(preferencesApi.save).not.toHaveBeenCalled();
    component.setZoom(2.25);
    expect(component.zoomLevel).toBe(2);
    expect(preferencesApi.save).toHaveBeenCalledOnceWith(
      jasmine.objectContaining({ collectionZoom: 2 }),
    );
    preferencesApi.save.calls.reset();
    component.filters.query = 'Bolt';
    component.filters.tag = 'Trade';
    component.filters.setSort('price');
    component.filters.toggleSortDir();
    component.layout = 'list';
    component.groupMode = 'color';
    component.textStyle = true;
    component.density = 'name';
    component.groupSameCard = true;
    const refresh = spyOn(component, 'onFiltersChanged').and.callThrough();
    component.resetView();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(component.filters.query).toBe('Bolt');
    expect(component.filters.tag).toBe('Trade');
    expect(component.layout).toBe('visual');
    expect(component.groupMode).toBe('none');
    expect(component.textStyle).toBeFalse();
    expect(component.density).toBe('half');
    expect(component.groupSameCard).toBeFalse();
    expect(component.filters.sort).toBe('name');
    expect(component.filters.sortDir).toBe('asc');
    expect(component.zoomLevel).toBe(1);
    expect(preferencesApi.save).toHaveBeenCalledOnceWith(
      jasmine.objectContaining({
        collectionLayout: 'visual',
        collectionGroup: 'none',
        collectionZoom: 1,
      }),
    );
  });

  it('leaves selection when Build replaces the binder grid', () => {
    component.moves.toggleSelectMode();
    component.moves.selectedIds.add('selected');
    component.toggleSwapMode();
    expect(component.moves.selectMode).toBeFalse();
    expect(component.moves.selectedIds.size).toBe(0);
    expect(component.swapMode).toBeTrue();
    expect(preferencesApi.save).toHaveBeenCalledOnceWith(
      jasmine.objectContaining({ collectionSwapMode: true }),
    );
    preferencesApi.save.calls.reset();
    component.toggleSwapMode();
    expect(component.moves.selectMode).toBeFalse();
    expect(preferencesApi.save).toHaveBeenCalledOnceWith(
      jasmine.objectContaining({ collectionSwapMode: false }),
    );
    component.toggleSwapMode();
    expect(component.moves.selectMode).toBeFalse();
  });

  it('persists the group mode so it survives a reload', () => {
    component.setGroupMode('rarity');
    expect(component.groupMode).toBe('rarity');
    expect(preferencesApi.save).toHaveBeenCalledWith(
      jasmine.objectContaining({ collectionGroup: 'rarity' }),
    );
  });

  it('persists the layout and drops text style when the layout changes', () => {
    component.setTextStyle(true);
    component.setLayout('list');

    expect(component.layout).toBe('list');
    // Otherwise asking for a different layout leaves the user looking at text rows.
    expect(component.textStyle).toBeFalse();
    expect(preferencesApi.save).toHaveBeenCalledWith(
      jasmine.objectContaining({ collectionLayout: 'list' }),
    );
  });

  it('choosing a density leaves text style', () => {
    component.setTextStyle(true);
    component.setDensity('name');
    expect(component.density).toBe('name');
    expect(component.textStyle).toBeFalse();
  });

  it('keeps a new selection visible if a delayed preference read returns Build', () => {
    show(TestBed.inject(MockStore), makeCollection([makeCollectionCard({ id: 'active' })]));
    const delayed = new Subject<{ collectionSwapMode: boolean }>();
    preferencesApi.load.and.returnValue(delayed);
    component.ngOnInit();
    component.moves.toggleSelectMode();
    component.moves.selectedIds.add('active');
    delayed.next({ collectionSwapMode: true });
    expect(component.swapMode).toBeFalse();
    expect(component.moves.selectedIds.has('active')).toBeTrue();
    expect(preferencesApi.save).not.toHaveBeenCalled();
  });

  it('restores the saved layout and group mode on init', () => {
    preferencesApi.load.and.returnValue(
      of({
        collectionLayout: 'list',
        collectionGroup: 'artist',
        collectionZoom: 1.5,
        collectionSwapMode: true,
      }),
    );
    component.ngOnInit();
    expect(component.layout).toBe('list');
    expect(component.groupMode).toBe('artist');
    expect(component.zoomLevel).toBe(1.5);
    expect(component.swapMode).toBeTrue();
    expect(component.showSearchPanel).toBeTrue();
    expect(preferencesApi.save).not.toHaveBeenCalled();
    component.onSearchPanelClose();
    expect(component.swapMode).toBeFalse();
    expect(preferencesApi.save).toHaveBeenCalledOnceWith(
      jasmine.objectContaining({ collectionSwapMode: false }),
    );
  });

  it('falls back to the ungrouped visual grid when nothing is stored', () => {
    preferencesApi.load.and.returnValue(of({}));
    component.ngOnInit();
    expect(component.layout).toBe('visual');
    // Grouping is opt-in: every other mode re-orders inside its sections, which would
    // override the Sort chips for anyone who never asked for sections.
    expect(component.groupMode).toBe('none');
  });

  it('draws no section heading when grouping is off', () => {
    const col = makeCollection([makeCollectionCard({ id: 'a' }), makeCollectionCard({ id: 'b' })]);
    const sections = component.getGroups(col);
    expect(sections.length).toBe(1);
    expect(sections[0].label).toBe('');
  });
});

// ── Load failure ─────────────────────────────────────────────────────────────

describe('CollectionDetailComponent — load failure', () => {
  afterEach(() => TestBed.resetTestingModule());

  async function failed(patch: object, build = false) {
    const { preferencesApi } = await setupTestBed();
    if (build)
      preferencesApi.load.and.returnValue(
        of({ collectionLayout: 'list', collectionSwapMode: true }),
      );
    const store = TestBed.inject(MockStore);
    store.setState({
      collection: { ...INITIAL_STATE.collection, activeCollection: null, ...patch },
    });
    spyOn(store, 'dispatch');
    const fixture = TestBed.createComponent(CollectionDetailComponent);
    fixture.detectChanges();
    (store.dispatch as jasmine.Spy).calls.reset();
    const el = fixture.nativeElement as HTMLElement;
    return { fixture, store, el, router: TestBed.inject(Router) };
  }

  it('shows the load error instead of a blank page when the collection fails to load', async () => {
    const { el } = await failed({ detailError: { id: 'col-1', status: 0 } });
    const panel = el.querySelector('app-load-error');
    expect(panel).not.toBeNull();
    expect(panel!.querySelector('.empty-title')!.textContent!.trim()).toBe(
      "This collection didn't load",
    );
    expect(el.querySelector('.loading-state')).toBeNull();
    expect(el.querySelector('.empty-state')).toBeNull();
    expect(el.querySelector('app-card-grid-filters')).toBeNull();
    expect(el.querySelector('app-collection-tools')).toBeNull();
  });

  it('says how long to wait after a 429', async () => {
    const detailError = {
      id: 'col-1',
      status: 429,
      message: 'Too many requests. Try again in 37 seconds.',
    };
    const { el } = await failed({ detailError });
    expect(el.querySelector('app-load-error .empty-sub')!.textContent!.trim()).toBe(
      'Too many requests. Try again in 37 seconds.',
    );
  });

  it('stops saying Loading in the header once the load has failed', async () => {
    const { el } = await failed({ detailError: { id: 'col-1', status: 0 } });
    expect(el.querySelector('.detail-header')!.textContent).not.toContain('Loading');
    expect(el.querySelector('.detail-header .back-btn')).not.toBeNull();
  });

  it('draws the list row of a binder on its way in the header, its controls unseen', async () => {
    const row = {
      id: 'col-1',
      name: 'Known Binder',
      description: 'Ask first.',
      coverUri: null,
      cardCount: 12,
      createdAt: '',
      updatedAt: '',
    };
    const { el } = await failed({ detailLoading: true, collections: [row] });
    const text = (selector: string) =>
      el.querySelector(selector)!.textContent!.replace(/\s+/g, ' ').trim();

    expect(text('.detail-header .header-name')).toBe('Known Binder');
    expect(text('.header-desc')).toBe('Ask first.');
    expect(text('.tools-meta .meta-part')).toBe('12 cards');
    expect(el.querySelector('.detail-header')!.classList).toContain('is-awaited');
    expect(el.querySelector('.header-cover')!.hasAttribute('inert')).toBeTrue();
  });

  it('gives the arrived binder name its own heading, never "Loading…" renamed', async () => {
    const { el, store, fixture } = await failed({ detailLoading: true });
    const loading = el.querySelector<HTMLElement>('h1')!;

    store.setState({
      collection: { ...INITIAL_STATE.collection, activeCollection: makeCollection() },
    });
    fixture.detectChanges();

    const named = el.querySelector<HTMLElement>('h1')!;
    expect(named.textContent!.trim()).toBe('Test');
    expect(named).not.toBe(loading);
    expect(loading.isConnected).toBeFalse();
  });

  it('says Loading in the header while the first load is in flight', async () => {
    const { el } = await failed({ detailLoading: true });
    expect(el.querySelector('.detail-header .header-name')!.textContent!.trim()).toBe('Loading…');
    expect(el.querySelector('app-load-error')).toBeNull();
  });

  it('Try again reloads this collection, and the panel goes busy while it does', async () => {
    const { el, store, fixture } = await failed({ detailError: { id: 'col-1', status: 0 } });
    el.querySelector<HTMLButtonElement>('app-load-error button')!.click();
    expect(store.dispatch).toHaveBeenCalledWith(CollectionActions.loadCollection({ id: 'col-1' }));

    store.setState({
      collection: {
        ...INITIAL_STATE.collection,
        activeCollection: null,
        detailError: { id: 'col-1', status: 0 },
        detailLoading: true,
      },
    });
    fixture.detectChanges();
    const button = el.querySelector<HTMLButtonElement>('app-load-error button')!;
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(el.querySelector('.detail-header')!.textContent).not.toContain('Loading');
  });

  it('says not found on a 404 and offers the way back instead of a retry', async () => {
    const { el, router, store } = await failed({ detailError: { id: 'col-1', status: 404 } });
    const panel = el.querySelector('app-load-error')!;
    expect(panel.querySelector('.empty-title')!.textContent!.trim()).toBe('Collection not found');
    const button = panel.querySelector<HTMLButtonElement>('button')!;
    expect(button.textContent!.trim()).toBe('Back to collections');
    button.click();
    expect(router.navigate).toHaveBeenCalledWith(['/collection']);
    expect(store.dispatch).not.toHaveBeenCalled();
  });

  it('shows the load error in swap mode too, where the grid area is otherwise not drawn', async () => {
    const { el } = await failed({ detailError: { id: 'col-1', status: 0 } }, true);
    expect(el.querySelector('app-load-error .empty-title')?.textContent?.trim()).toBe(
      "This collection didn't load",
    );
  });

  it('ignores an error recorded for a different collection', async () => {
    const { el } = await failed({ detailError: { id: 'other', status: 0 } });
    expect(el.querySelector('app-load-error')).toBeNull();
  });
});

// ── A query the server refused (#29 bounds it: 400 past a limit, 429 too many) ──────────

describe('CollectionDetailComponent — refused query', () => {
  const paged = (): CollectionDetailDto => ({
    ...makeCollection([makeCollectionCard()]),
    pageData: {
      page: 1,
      pageSize: 100,
      total: 1,
      totalRows: 1,
      valuation: { value: 0, priced: 0, copies: 1 },
      insights: [],
      setOptions: [],
      queryError: null,
    },
  });

  async function render(queryNotice: { id: string; message: string } | null) {
    await setupTestBed();
    const store = TestBed.inject(MockStore);
    store.setState({
      collection: { ...INITIAL_STATE.collection, activeCollection: paged(), queryNotice },
    });
    const fixture = TestBed.createComponent(CollectionDetailComponent);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it("shows the server's reason in the filter bar and keeps the cards on screen", async () => {
    const el = await render({ id: 'col-1', message: 'Too many requests — please wait a moment' });
    // Under the name box, not in the controls menu, which is closed unless opened.
    expect(el.querySelector('app-card-grid-filters .cgf-clusters [role="alert"]')).toBeNull();
    expect(el.querySelector('app-card-grid-filters [role="alert"]')?.textContent?.trim()).toBe(
      'Too many requests — please wait a moment',
    );
    expect(el.querySelector('app-load-error')).toBeNull();
  });

  it("does not show another collection's refused query", async () => {
    const el = await render({ id: 'other', message: 'Too many requests — please wait a moment' });
    expect(el.querySelector('app-card-grid-filters [role="alert"]')).toBeNull();
  });

  it('caps the search at the server limit', async () => {
    const el = await render(null);
    const input = (selector: string) =>
      el.querySelector<HTMLInputElement>(`app-card-grid-filters ${selector}`)!;
    expect(input('.filter-input').maxLength).toBe(200);
  });

  async function renderLanguage(language = '') {
    await setupTestBed();
    TestBed.inject(MockStore).setState({
      collection: { ...INITIAL_STATE.collection, activeCollection: paged() },
    });
    const fixture = TestBed.createComponent(CollectionDetailComponent);
    fixture.componentInstance.filters.language = language;
    fixture.detectChanges();
    const request = TestBed.inject(HttpTestingController).expectOne('/api/collections/languages');
    const menu = fixture.nativeElement.querySelector(
      '.owned-field [role="combobox"][aria-label^="Language:"]',
    ) as HTMLButtonElement;
    return { fixture, request, menu };
  }

  it('keeps a language clearable when fetching names fails', async () => {
    const { fixture, request, menu } = await renderLanguage('ja');
    expect(menu.textContent?.trim()).toBe('Language ja');
    fakeAsync(() => {
      request.flush('unavailable', { status: 503, statusText: 'Unavailable' });
      // Settle deferred RxJS errors in this spec, even if the fallback is broken.
      tick();
    })();
    fixture.detectChanges();
    expect(menu.textContent?.trim()).toBe('Language ja');
    menu.click();
    fixture.detectChanges();
    const reset = document.querySelector<HTMLElement>('[role="listbox"] [role="option"]')!;
    expect(reset.textContent?.trim()).toBe('Any');
    reset.click();
    expect(fixture.componentInstance.filters.language).toBe('');
  });

  it('filters by the API code behind a language name and clears it with Any language', async () => {
    const { fixture, request, menu } = await renderLanguage();
    request.flush([
      { code: 'ja', name: 'Japanese' },
      { code: 'tlh', name: 'Klingon' },
    ]);
    fixture.detectChanges();
    const pick = (i: number) => {
      menu.click();
      fixture.detectChanges();
      const options = Array.from(
        document.querySelectorAll<HTMLElement>('[role="listbox"] [role="option"]'),
      );
      expect(options.map((o) => o.textContent?.trim())).toEqual(['Any', 'Japanese', 'Klingon']);
      options[i].click();
      fixture.detectChanges();
    };
    pick(2);
    expect(fixture.componentInstance.filters.language).toBe('tlh');
    expect(menu.textContent?.trim()).toBe('Language Klingon');
    pick(0);
    expect(fixture.componentInstance.filters.language).toBe('');
    expect(menu.textContent?.trim()).toBe('Language Any');
  });
});

// ---- Keyboard and screen reader (#91) ----------------------------------------

describe('CollectionDetailComponent — keyboard and screen reader', () => {
  async function render(cards: CollectionCardDto[] = [], coverUri: string | null = null) {
    await setupTestBed();
    const store = TestBed.inject(MockStore);
    store.setState({
      collection: {
        collections: [],
        activeCollection: { ...makeCollection(cards), coverUri },
        loading: false,
        error: null,
      },
    });
    const fixture = TestBed.createComponent(CollectionDetailComponent);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  afterEach(() => TestBed.resetTestingModule());

  const ART = 'https://example.test/art.jpg';

  it('the header cover is a named button that opens the cover picker', async () => {
    const { fixture, el } = await render([], ART);
    const cover = el.querySelector<HTMLElement>('.header-cover')!;
    expect(cover.tagName).toBe('BUTTON');
    expect(cover.getAttribute('aria-label')).toBe('Change cover image');
    cover.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.showDetailCoverPicker).toBeTrue();
  });

  it('draws the cover 48 px square with a mouse, 44 px on touch or a phone (MtgEngine#1022)', async () => {
    const { fixture, el } = await render([], ART);
    document.body.appendChild(el);
    // Asked with the styles' own queries: CI's headless Chrome has no mouse.
    const small = matchMedia('(hover: none), (max-width: 639.98px)').matches;
    const size = small ? 44 : 48;
    const box = el.querySelector('.header-cover')!.getBoundingClientRect();
    expect([Math.round(box.width), Math.round(box.height)]).toEqual([size, size]);
    fixture.destroy();
    el.remove();
  });

  it('the view toggles are named and say which one is on', async () => {
    // The toolbar only draws for a collection with cards in it.
    const { el } = await render([makeCollectionCard()]);
    // Layout is one of two, so a radio group (MtgEngine#588).
    const layouts = radios(radioGroup(el, 'Layout'));
    expect(layouts.map((button) => button.textContent?.trim())).toEqual(['List', 'Grid']);
    expect(layouts.map((button) => button.getAttribute('aria-checked'))).toEqual(['false', 'true']);
    // Build is a mode, not a third layout: its own toggle, off while the grid is drawn.
    const build = el.querySelector('app-collection-view app-build-toggle button')!;
    expect(build.textContent?.trim()).toBe('Build');
    expect(build.getAttribute('aria-pressed')).toBe('false');
  });

  it('each button of a tile’s bar names the finish and the card it changes', async () => {
    const card = makeCollectionCard({
      quantity: 2,
      quantityFoil: 1,
      cardDetails: { name: 'Lightning Bolt' } as CollectionCardDto['cardDetails'],
    });
    const { el } = await render([card]);
    // Two finishes held, one bar: the printing picker is in its menu too (MtgEngine#741).
    const counter = el.querySelector<HTMLElement>('.card-bottom app-finish-counter')!;
    counter.style.width = '180px';
    const labels = Array.from(counter.querySelectorAll('button')).map(
      (b) => b.getAttribute('aria-label') ?? b.querySelector<HTMLElement>('.sr-only')!.innerText,
    );
    expect(labels).toEqual([
      'Remove a regular copy of Lightning Bolt',
      'Regular, 2 copies of Lightning Bolt. Change finish or printing',
      'Add a regular copy of Lightning Bolt',
    ]);
  });

  it('offline, the header writes and the bar’s − and + say why they are off (MtgEngine#475)', async () => {
    const { fixture, el } = await render([makeCollectionCard()], ART);
    TestBed.inject(ToastService).setStatus('You’re offline.');
    fixture.detectChanges();
    const off = Array.from(
      el.querySelectorAll<HTMLButtonElement>(
        '.header-cover, .scan-btn-header, .add-btn, .card-bottom .fc-btn',
      ),
    );
    // Three header writes, then the tile's − and +.
    expect(off.length).toBe(5);
    for (const b of off) {
      expect(b.disabled).withContext(b.className).toBeTrue();
      expect(b.title).withContext(b.className).toBe(NEEDS_CONNECTION);
      expect(b.getAttribute('aria-describedby')).withContext(b.className).toBe(NEEDS_CONNECTION_ID);
    }
    // Select only leaves select mode once it is on, which needs no server.
    const select = el.querySelector<HTMLButtonElement>('.collection-select')!;
    expect(select.disabled).toBeTrue();
    fixture.componentInstance.moves.toggleSelectMode();
    fixture.detectChanges();
    expect(select.disabled).toBeFalse();
    expect(select.getAttribute('aria-describedby')).toBeNull();
    // A selection made before the connection dropped still cannot be moved or edited.
    el.querySelector<HTMLButtonElement>('.select-all')!.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.moves.selectedIds.size).toBe(1);
    for (const selector of ['.select-move-btn', '.select-edit-btn']) {
      const b = el.querySelector<HTMLButtonElement>(selector)!;
      expect(b.disabled).withContext(selector).toBeTrue();
      expect(b.title).withContext(selector).toBe(NEEDS_CONNECTION);
    }
    // Back online, they write again and keep their own names.
    TestBed.inject(ToastService).setStatus(null);
    fixture.detectChanges();
    expect(el.querySelector<HTMLButtonElement>('.select-edit-btn')!.disabled).toBeFalse();
    expect(el.querySelector<HTMLButtonElement>('.select-edit-btn')!.title).toBe(
      'Edit or remove the selected cards',
    );
  });
});

describe('CollectionDetailComponent — touch quantity sheet', () => {
  const bolt = () =>
    makeCollectionCard({
      id: 'bolt',
      quantity: 2,
      quantityFoil: 1,
      cardDetails: {
        name: 'Lightning Bolt',
        cardTypes: ['Instant'],
      } as unknown as CollectionCardDto['cardDetails'],
    });

  async function render(
    cards: CollectionCardDto[],
    opts: { touchDevice?: boolean } = {},
    events?: Actions,
  ) {
    await setupTestBed(events);
    TestBed.overrideProvider(BreakpointsService, {
      useValue: {
        isPhone: () => true,
        isNavCollapsed: () => true,
        isShortViewport: () => false,
        isShortLandscape: () => false,
        isTouch: () => opts.touchDevice ?? false,
      },
    });
    const store = TestBed.inject(MockStore);
    withCards(store, cards);
    const fixture = TestBed.createComponent(CollectionDetailComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const tap = (event: Event, cardId = 'bolt') => {
      el.querySelector(`.card-wrap[data-card-id="${cardId}"] .ct-art`)!.dispatchEvent(event);
      fixture.detectChanges();
    };
    // The sheet re-parents itself to <body>, out of the component's element.
    const sheet = () => document.querySelector<HTMLElement>('.qty-sheet[role=dialog]');
    return { fixture, el, store, tap, sheet };
  }

  const pointerClick = (pointerType: string) =>
    new PointerEvent('click', { pointerType, bubbles: true });

  afterEach(() => TestBed.resetTestingModule());

  for (const touchDevice of [true, false]) {
    it(
      'follows a fold with selection and ' +
        (touchDevice ? 'the quantity sheet' : 'keyboard focus'),
      async () => {
        const old = bolt();
        const other = { ...old, id: 'other', scryfallId: 'second' };
        const card = { ...other, quantity: 4, quantityFoil: 2 };
        const { fixture, tap, sheet, store, el } = await render([old, other], { touchDevice });
        const page = fixture.componentInstance;
        const opener = (id: string) =>
          el.querySelector<HTMLElement>('[data-card-id="' + id + '"] .card-open')!;
        if (touchDevice) tap(pointerClick('touch'));
        else opener(old.id).focus();
        page.moves.selectedIds.add(old.id);
        const state = collectionReducer(
          undefined,
          CollectionActions.loadCollectionSuccess({
            collection: pagedCollection([old, other]),
          }),
        );
        const success = CollectionActions.updateCardSuccess({
          collectionId: 'col-1',
          card,
          summary: null,
          removedIds: [old.id],
        });
        store.setState({ collection: collectionReducer(state, success) });
        fixture.detectChanges();
        expect([...page.moves.selectedIds]).toEqual(['other']);
        if (touchDevice) {
          expect(sheet()?.querySelector('.fc-num')?.textContent).toBe('4');
          sheet()?.querySelector<HTMLButtonElement>('.qty-sheet-close')?.click();
          fixture.detectChanges();
        }
        expect(document.activeElement).toBe(opener('other'));
      },
    );
  }

  it('returns from an open card window to the surviving text row', async () => {
    const old = { ...bolt(), cardDetails: null };
    const card = { ...old, id: 'other', scryfallId: 'second' };
    const events = new Subject<Action>();
    const { fixture, store, el } = await render([old, card], {}, new Actions(events));
    const page = fixture.componentInstance;
    page.setTextStyle(true);
    fixture.detectChanges();
    const opener = el.querySelector<HTMLElement>('.col-text-row')!;
    opener.focus();
    opener.click();
    fixture.detectChanges();
    expect(page.cardModal.selectedCard?.id).toBe(old.id);
    const success = CollectionActions.updateCardSuccess({
      collectionId: 'col-1',
      card,
      summary: null,
      removedIds: [old.id],
    });
    show(store, makeCollection([card]));
    events.next(success);
    fixture.detectChanges();
    expect(page.cardModal.selectedCard?.id).toBe(card.id);
    page.cardModal.close();
    fixture.detectChanges();
    expect(el.querySelectorAll('.col-text-row').length).toBe(1);
    expect(document.activeElement).toBe(el.querySelector('.col-text-row'));
  });

  it('one touch tap on a tile raises a sheet with that card’s quantity controls', async () => {
    const { el, tap, sheet } = await render([bolt()]);
    tap(pointerClick('touch'));
    expect(sheet()?.querySelector('.qty-sheet-title')?.textContent?.trim()).toBe('Lightning Bolt');
    // The same finish counter as the tile's strip, at full density (MtgEngine#637).
    const counter = sheet()!.querySelector('app-finish-counter')!;
    expect(counter.classList).not.toContain('fc-strip');
    const labels = Array.from(counter.querySelectorAll('.fc-row button')).map((b) =>
      b.getAttribute('aria-label'),
    );
    expect(labels).toEqual([
      'Remove a regular copy of Lightning Bolt',
      'Add a regular copy of Lightning Bolt',
      'Remove a foil copy of Lightning Bolt',
      'Add a foil copy of Lightning Bolt',
    ]);
    expect(Array.from(counter.querySelectorAll('.fc-num')).map((l) => l.textContent?.trim()))
      .withContext('the sheet shows the counts it changes')
      .toEqual(['2', '1']);
    expect(el.querySelector('.card-info-panel')).toBeNull();
  });

  it('the sheet holds the tapped card, not the first one on the page', async () => {
    const counterspell = makeCollectionCard({
      id: 'counterspell',
      cardDetails: {
        name: 'Counterspell',
        cardTypes: ['Instant'],
      } as unknown as CollectionCardDto['cardDetails'],
    });
    const { tap, sheet } = await render([counterspell, bolt()]);
    tap(pointerClick('touch'));
    expect(sheet()?.querySelector('.qty-sheet-title')?.textContent?.trim()).toBe('Lightning Bolt');
  });

  for (const touchDevice of [false, true]) {
    it(`opens details on the first mouse click (touch screen: ${touchDevice})`, async () => {
      const card = bolt();
      const { fixture, el, tap, sheet } = await render([card], { touchDevice });
      const open = spyOn(fixture.componentInstance, 'openCard');
      tap(pointerClick('mouse'));
      expect(open).toHaveBeenCalledOnceWith(card);
      expect(sheet()).toBeNull();
      expect(el.querySelector('.card-info-panel')).toBeNull();
    });
  }

  it('a click that names no pointer asks whether the device can hover', async () => {
    const touchDevice = await render([bolt()], { touchDevice: true });
    touchDevice.tap(new MouseEvent('click', { bubbles: true }));
    expect(touchDevice.sheet()).not.toBeNull();
    TestBed.resetTestingModule();

    const mouseDevice = await render([bolt()], { touchDevice: false });
    const open = spyOn(mouseDevice.fixture.componentInstance, 'openCard');
    mouseDevice.tap(new MouseEvent('click', { bubbles: true }));
    expect(mouseDevice.sheet()).toBeNull();
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('toggles the same row once per press in Select without exposing the open control', async () => {
    const card = bolt();
    const { fixture, el, tap, sheet } = await render([card]);
    const { moves } = fixture.componentInstance;
    const open = spyOn(fixture.componentInstance, 'openCard');
    moves.toggleSelectMode();
    fixture.detectChanges();
    expect(el.querySelector('.card-open')?.closest('[inert]')).toBeTruthy();
    const checkbox = el.querySelector<HTMLButtonElement>('.tile-select')!;
    expect(checkbox.getAttribute('aria-label')).toContain('Lightning Bolt');
    tap(pointerClick('touch'));
    expect(moves.isSelected(card)).toBeTrue();
    tap(pointerClick('mouse'));
    expect(moves.isSelected(card)).toBeFalse();
    checkbox.click();
    expect(moves.isSelected(card)).toBeTrue();
    expect(sheet()).toBeNull();
    expect(open).not.toHaveBeenCalled();
  });

  it('a touch tap in select mode raises no sheet over the selection', async () => {
    const { fixture, tap, sheet } = await render([bolt()]);
    fixture.componentInstance.moves.toggleSelectMode();
    fixture.detectChanges();
    tap(pointerClick('touch'));
    expect(sheet()).toBeNull();
    // The same tap outside select mode does raise it, so the guard is what held it back.
    fixture.componentInstance.moves.toggleSelectMode();
    fixture.detectChanges();
    tap(pointerClick('touch'));
    expect(sheet()).not.toBeNull();
  });

  it('the sheet’s + adds a regular copy of the tapped card', async () => {
    const { store, tap, sheet } = await render([bolt()]);
    const dispatch = spyOn(store, 'dispatch').and.callThrough();
    tap(pointerClick('touch'));
    sheet()!
      .querySelector<HTMLButtonElement>('[aria-label="Add a regular copy of Lightning Bolt"]')!
      .click();
    expect(dispatch).toHaveBeenCalledWith(
      CollectionActions.updateCard({
        row: bolt(),
        collectionId: 'col-1',
        cardId: 'bolt',
        request: { quantity: 3, quantityFoil: 1 },
      }),
    );
  });

  it('the counts follow the store while the sheet is open', async () => {
    const { fixture, store, tap, sheet } = await render([bolt()]);
    tap(pointerClick('touch'));
    withCards(store, [{ ...bolt(), quantity: 5 }]);
    fixture.detectChanges();
    expect(sheet()!.querySelector('.fc-num')!.textContent!.trim()).toBe('5');
  });

  it('removing the last copy closes the sheet, and an undo does not reopen it', async () => {
    const { fixture, store, tap, sheet } = await render([bolt()]);
    tap(pointerClick('touch'));
    expect(sheet()).withContext('open before the removal').not.toBeNull();
    // Another card stays on the page: the sheet's own card is the one that matters.
    const other = { ...bolt(), id: 'other' };
    withCards(store, [other, bolt()]);
    expect(fixture.componentInstance.qtySheetId).toBe('bolt');
    store.setState({ collection: { ...INITIAL_STATE.collection, activeCollection: null } });
    expect(fixture.componentInstance.qtySheetId).withContext('waiting for rows').toBe('bolt');
    withCards(store, [other]);
    fixture.detectChanges();
    expect(sheet()).toBeNull();
    expect(fixture.componentInstance.qtySheetId).withContext('the card is forgotten').toBeNull();
    withCards(store, [other, bolt()]);
    fixture.detectChanges();
    expect(sheet()).toBeNull();
  });

  // MtgEngine#248: the template calls this on every pass. It must not write state, and it
  // must not scan the page again while nothing has changed.
  it('looks the sheet’s card up without changing anything, once per page', async () => {
    const { fixture, tap } = await render([bolt()]);
    tap(pointerClick('touch'));
    const c = fixture.componentInstance;
    const page = [{ cards: [bolt()] }] as unknown as Parameters<typeof c.qtySheetCard>[0];
    const scans = spyOn(page, 'flatMap').and.callThrough();

    expect(c.qtySheetCard(page)?.id).toBe('bolt');
    expect(c.qtySheetCard(page)?.id).toBe('bolt');
    expect(scans).withContext('the second call is the memo').toHaveBeenCalledTimes(1);

    const empty = [] as unknown as typeof page;
    expect(c.qtySheetCard(empty)).toBeNull();
    expect(c.qtySheetId).withContext('a read leaves the open sheet alone').toBe('bolt');
    expect(c.qtySheetCard(page)?.id).withContext('a new page is a new lookup').toBe('bolt');
  });

  // The store drops the collection (leaving the page, a reload): nothing to check the sheet
  // against yet, so it waits for the next page instead of failing.
  it('keeps the sheet’s card while the store holds no collection', async () => {
    const { fixture, store, tap } = await render([bolt()]);
    tap(pointerClick('touch'));
    const empty = { ...INITIAL_STATE.collection, activeCollection: null };
    expect(() => store.setState({ ...INITIAL_STATE, collection: empty })).not.toThrow();
    expect(fixture.componentInstance.qtySheetId).toBe('bolt');
  });

  it('looks again when the sheet moves to another card on the same page', async () => {
    const { fixture } = await render([bolt()]);
    const c = fixture.componentInstance;
    const other = { ...bolt(), id: 'other' };
    const page = [{ cards: [bolt(), other] }] as unknown as Parameters<typeof c.qtySheetCard>[0];
    c.qtySheetId = 'bolt';
    expect(c.qtySheetCard(page)?.id).toBe('bolt');
    c.qtySheetId = 'other';
    expect(c.qtySheetCard(page)?.id).toBe('other');
    c.qtySheetId = null;
    expect(c.qtySheetCard(page)).toBeNull();
  });

  it('keeps the sheet open while its card is still on the page', async () => {
    const { fixture, store, tap, sheet } = await render([bolt()]);
    tap(pointerClick('touch'));
    withCards(store, [{ ...bolt(), quantity: 1 }]);
    fixture.detectChanges();
    expect(fixture.componentInstance.qtySheetId).toBe('bolt');
    expect(sheet()).not.toBeNull();
  });

  it('Close and Escape each close the sheet', async () => {
    const { fixture, tap, sheet } = await render([bolt()]);
    const reopen = () => tap(pointerClick('touch'));

    reopen();
    sheet()!.querySelector<HTMLButtonElement>('.qty-sheet-close')!.click();
    fixture.detectChanges();
    expect(sheet()).withContext('Close').toBeNull();

    reopen();
    sheet()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(sheet()).withContext('Escape').toBeNull();
  });

  describe('with the clock held', () => {
    const opened = new Date(2026, 11, 14, 12, 0, 0, 0);
    beforeEach(() => {
      jasmine.clock().install();
      jasmine.clock().mockDate(opened);
    });
    afterEach(() => jasmine.clock().uninstall());

    // MtgEngine#248: the second tap of a quick double tap lands on the new scrim.
    it('the backdrop closes the sheet, but not the second tap of a double tap', async () => {
      const { fixture, tap, sheet } = await render([bolt()]);
      tap(pointerClick('touch'));
      jasmine.clock().mockDate(new Date(opened.getTime() + 60));
      document.querySelector<HTMLElement>('.qty-sheet-scrim')!.click();
      fixture.detectChanges();
      expect(sheet()).withContext('60 ms after the opening tap').not.toBeNull();

      jasmine.clock().mockDate(new Date(opened.getTime() + SCRIM_GUARD_MS));
      document.querySelector<HTMLElement>('.qty-sheet-scrim')!.click();
      fixture.detectChanges();
      expect(sheet()).withContext('backdrop').toBeNull();
    });
  });

  // The same stop a key reaches, named by the card, as on the deck and search tiles; not
  // the unnamed tile wrapper.
  it('closing the sheet returns focus to the tapped card’s named open button', async () => {
    const { fixture, el, tap, sheet } = await render([bolt()]);
    const tile = el.querySelector<HTMLElement>('.card-wrap[data-card-id="bolt"] .card-open')!;
    expect(tile.getAttribute('aria-label')).toBe('Lightning Bolt');

    tap(pointerClick('touch'));
    sheet()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(document.activeElement).withContext('Escape').toBe(tile);

    tap(pointerClick('touch'));
    sheet()!.querySelector<HTMLButtonElement>('.qty-sheet-close')!.click();
    fixture.detectChanges();
    expect(document.activeElement).withContext('Close').toBe(tile);
  });

  it('a tap inside the sheet does not close it', async () => {
    const { fixture, tap, sheet } = await render([bolt()]);
    tap(pointerClick('touch'));
    sheet()!.querySelector<HTMLElement>('.qty-sheet-title')!.click();
    fixture.detectChanges();
    expect(sheet()).not.toBeNull();
  });

  // MtgEngine#258: a key on the tile opens the card, with no sheet and no description.
  it('Enter on a tile opens that card’s details', async () => {
    const { fixture, el } = await render([bolt()]);
    const open = el.querySelector<HTMLButtonElement>('.card-wrap[data-card-id="bolt"] .card-open')!;
    expect(open.getAttribute('aria-label')).toBe('Lightning Bolt');
    open.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
    // Not rendered further: the modal's links need a real Router, which this bed stubs.
    const c = fixture.componentInstance;
    expect(c.cardModal?.selectedCard?.id).toBe('bolt');
    expect(c.qtySheetId).withContext('no sheet').toBeNull();
    expect(el.querySelector('.card-info-panel')).toBeNull();
  });

  it('Card details swaps the sheet for the card modal', async () => {
    const { fixture, tap, sheet } = await render([bolt()]);
    tap(pointerClick('touch'));
    sheet()!.querySelector<HTMLButtonElement>('.qty-sheet-details')!.click();
    // Not rendered further: the modal's links need a real Router, which this bed stubs.
    expect(fixture.componentInstance.qtySheetId).toBeNull();
    expect(fixture.componentInstance.cardModal?.selectedCard?.id).toBe('bolt');
  });

  it('closing the card from the page closes the modal', async () => {
    const { fixture, el } = await render([bolt()]);
    el.querySelector<HTMLButtonElement>(
      '.card-wrap[data-card-id="bolt"] .card-open',
    )!.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
    const c = fixture.componentInstance;
    expect(c.cardModal.selectedCard?.id).toBe('bolt');

    c.closeCard();

    expect(c.cardModal.selectedCard).toBeNull();
  });
});

// ── Template reads change nothing (MtgEngine#56) ─────────────────────────────
// The template calls these on every change-detection pass. A call that writes state makes
// what the page shows, and what it asks the server for, depend on how often and in what
// order Angular happens to evaluate the template.

describe('CollectionDetailComponent — template reads', () => {
  let component: CollectionDetailComponent;
  let store: MockStore;
  let preferencesApi: jasmine.SpyObj<PreferencesApiService>;

  const refreshes = () =>
    (store.dispatch as jasmine.Spy).calls
      .allArgs()
      .filter(([a]) => a.type === CollectionActions.refreshCollection.type);

  beforeEach(async () => {
    ({ preferencesApi } = await setupTestBed());
    store = TestBed.inject(MockStore);
    spyOn(store, 'dispatch');
  });

  afterEach(() => TestBed.resetTestingModule());

  /** Created without a render, so no template call can stand in for the code under test. */
  function create(): void {
    component = TestBed.createComponent(CollectionDetailComponent).componentInstance;
    component.ngOnInit();
  }

  it('reading the grid of a server-paged collection asks the server for nothing', fakeAsync(() => {
    show(store, pagedCollection([makeCollectionCard()]));
    create();
    component.filters.query = 'bolt';

    component.getGroups(pagedCollection([makeCollectionCard()]));
    tick(1000);

    expect(refreshes()).toEqual([]);
  }));

  it('a filter change asks the server for the matching page once', fakeAsync(() => {
    show(store, pagedCollection([makeCollectionCard()]));
    create();
    component.filters.query = 'bolt';

    component.onFiltersChanged();
    tick(1000);

    expect(refreshes()).toEqual([[CollectionActions.refreshCollection({ id: 'col-1' })]]);
  }));

  it('a saved group mode asks the server for the grouped page once', fakeAsync(() => {
    preferencesApi.load.and.returnValue(of({ collectionGroup: 'cmc' }));
    show(store, pagedCollection([makeCollectionCard()]));
    create();
    tick(1000);

    expect(component.groupMode).toBe('cmc');
    expect(refreshes().length).toBe(1);
  }));

  it('the grid in swap mode waits to ask for its page until it is on screen', fakeAsync(() => {
    preferencesApi.load.and.returnValue(of({ collectionGroup: 'cmc', collectionSwapMode: true }));
    show(store, pagedCollection([makeCollectionCard()]));
    create();
    tick(1000);
    expect(refreshes()).toEqual([]);

    component.toggleSwapMode();
    tick(1000);
    expect(refreshes().length).toBe(1);
  }));

  it('the pager counts the pages of the shown collection without a render, and follows the store', () => {
    const paged = (total: number): CollectionDetailDto => {
      const col = pagedCollection([makeCollectionCard()]);
      return { ...col, pageData: { ...col.pageData!, total } };
    };
    // Preferences still in flight: only the store's collection can tell the pager its size.
    preferencesApi.load.and.returnValue(NEVER);
    show(store, paged(250));
    create();
    expect(component.paging.pages).toBe(3);

    show(store, paged(450));
    expect(component.paging.pages).toBe(5);
  });
});

// ── One control system (MtgEngine#369) ───────────────────────────────────────
// Measured against the real cascade: angular.json puts global.scss (the --ctl-* tokens) in
// the Karma harness, and the component's own stylesheet includes styles/controls. Computed
// values are read rather than boxes, because below 1440 px the toolbar folds into a closed
// menu and its controls have no box to measure.

describe('CollectionDetailComponent — one control system', () => {
  let fixture: ComponentFixture<CollectionDetailComponent>;
  let component: CollectionDetailComponent;
  const root = document.documentElement;

  /** The controls this page puts on the system: toolbar, header and selection bar. */
  const CONTROLS = [
    '.collection-select',
    '.view-trigger',
    // Not the eye beside the value: it is a bare icon in the line of text (MtgEngine#1022).
    'app-collection-tools .header-actions > button',
    '.ctl-switch',
    '.display-toggle',
    'app-select-menu.ctl-select-menu .asm-btn',
    '.scan-btn-header',
    '.add-btn',
    '.back-btn',
    '.select-link',
    '.select-move-btn',
  ];

  function render(): void {
    fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
    fixture.detectChanges();
  }

  function controls(): HTMLElement[] {
    return CONTROLS.flatMap((sel) =>
      Array.from(fixture.nativeElement.querySelectorAll(sel) as NodeListOf<HTMLElement>),
    );
  }

  beforeEach(async () => {
    await setupTestBed();
    fixture = TestBed.createComponent(CollectionDetailComponent);
    component = fixture.componentInstance;
    show(TestBed.inject(MockStore), makeCollection([makeCollectionCard()]));
    component.moves.selectMode = true;
    render();
  });

  afterEach(() => {
    root.style.removeProperty('--ctl-h');
    TestBed.resetTestingModule();
  });

  it('renders every kind of control the page owns', () => {
    for (const sel of CONTROLS) {
      expect(fixture.nativeElement.querySelector(sel)).withContext(sel).not.toBeNull();
    }
  });

  it('sets --ctl-h to 36 px, and to the 44 px tap target on a phone or a touch screen', () => {
    // The Karma window picks which: either way, the token must match the device.
    const big = window.matchMedia(`${PHONE_QUERY}, (hover: none)`).matches;
    expect(getComputedStyle(root).getPropertyValue('--ctl-h').trim()).toBe(big ? '44px' : '36px');
  });

  it('makes every control --ctl-h tall', () => {
    const ctl = getComputedStyle(root).getPropertyValue('--ctl-h').trim();
    for (const el of controls()) {
      expect(getComputedStyle(el).minHeight).withContext(el.className).toBe(ctl);
    }
  });

  it('reads the height from the token, not a literal', () => {
    root.style.setProperty('--ctl-h', '52px');
    for (const el of controls()) {
      expect(getComputedStyle(el).minHeight).withContext(el.className).toBe('52px');
    }
  });

  it('gives every control the shared radius and border', () => {
    for (const el of controls().filter((e) => !e.classList.contains('ctl-switch'))) {
      const s = getComputedStyle(el);
      expect(s.borderTopLeftRadius).withContext(el.className).toBe('8px');
      expect(s.borderTopWidth).withContext(el.className).toBe('1px');
    }
  });

  it('fills primary actions with the accent and keeps the rest on the raised surface', () => {
    const bg = (sel: string): string =>
      getComputedStyle(fixture.nativeElement.querySelector(sel)).backgroundColor;
    expect(bg('.select-done')).toBe('rgb(184, 0, 224)');
    expect(bg('.select-move-btn')).toBe('rgb(27, 27, 31)');
    expect(bg('.add-btn')).toBe('rgb(184, 0, 224)');
    expect(bg('.select-link')).toBe('rgb(27, 27, 31)');
  });

  it('puts every control in the filter panel on --ctl-h, and follows the token', () => {
    const all = (sel: string): HTMLElement[] =>
      Array.from(fixture.nativeElement.querySelectorAll(sel) as NodeListOf<HTMLElement>);
    // [selector, the property that carries the height, the minimum count rendered]
    const panel: [string, 'minHeight' | 'height', number][] = [
      ['.filters-trigger', 'minHeight', 1],
      ['.binder-panel [data-chips="cmc"] .text-chip', 'minHeight', 7],
      ['.binder-panel .rarity-badge', 'height', 4],
      ['.size-line .zoom-btn', 'minHeight', 2],
      ['app-select-menu.set-filter-menu .asm-btn', 'minHeight', 1],
      ['.owned-field .asm-btn', 'minHeight', 3],
      ['.binder-panel .ctl-switch', 'minHeight', 3],
      ['.binder-panel .duplicates', 'minHeight', 1],
    ];
    for (const size of [getComputedStyle(root).getPropertyValue('--ctl-h').trim(), '52px']) {
      root.style.setProperty('--ctl-h', size);
      for (const [sel, prop, count] of panel) {
        const els = all(sel);
        expect(els.length).withContext(sel).toBeGreaterThanOrEqual(count);
        for (const el of els) {
          expect(getComputedStyle(el)[prop])
            .withContext(`${sel} ${el.textContent?.trim()}`)
            .toBe(size);
        }
      }
    }
  });

  // Karma's pointer differs from machine to machine (CI's headless Chrome reports no hover), so
  // each kind is set on a copy of the page (setPointer). A text field takes 16 px on touch.
  for (const pointer of ['mouse', 'touch'] as const) {
    it(`sets View, Select, header tools, chips and fields in the control type, ${pointer}`, async () => {
      const f = await styledFrame(1280, 900);
      try {
        setPointer(f, pointer);
        f.doc.body.innerHTML = fixture.nativeElement.outerHTML;
        const colors = f.doc.querySelectorAll('.binder-panel .color-chip');
        expect(colors.length).toBe(7);
        for (const color of Array.from(colors)) {
          const style = f.win.getComputedStyle(color);
          const size = pointer === 'mouse' ? '36px' : '44px';
          expect([style.width, style.height]).toEqual([size, size]);
        }
        const type = (el: Element): string[] => {
          const s = f.win.getComputedStyle(el);
          return [s.fontSize, s.fontWeight, s.textTransform];
        };
        const select = type(f.doc.querySelector('app-select-menu.ctl-select-menu .asm-btn')!);
        const els = Array.from(
          f.doc.querySelectorAll(
            '.cgf-clusters .text-chip, .binder-panel .text-chip, .filters-trigger, app-select-menu.set-filter-menu .asm-btn, .owned-field :is(select, input, .asm-btn)',
          ),
        );
        const tools = f.doc.querySelectorAll(
          '.view-trigger, .collection-select, app-collection-tools .header-actions > button, .scan-btn-header',
        );
        expect(tools.length).toBeGreaterThan(5);
        const group = f.win.getComputedStyle(
          f.doc.querySelector('app-select-menu.ctl-select-menu .asm-btn')!,
        );
        expect(group.textTransform).toBe('none');
        for (const tool of Array.from(tools)) {
          const style = f.win.getComputedStyle(tool);
          expect([
            style.fontFamily,
            style.fontSize,
            style.fontWeight,
            style.textTransform,
            style.letterSpacing,
          ])
            .withContext(tool.textContent?.trim() || tool.className)
            .toEqual([
              group.fontFamily,
              '13px',
              group.fontWeight,
              group.textTransform,
              group.letterSpacing,
            ]);
        }
        // Ten types, eight costs, three finishes, five conditions, trigger and four menus.
        expect(els.length).toBe(31);
        for (const el of els) {
          const [size, weight, transform] = select;
          expect(type(el))
            .withContext(el.textContent?.trim() || el.className)
            .toEqual(
              pointer === 'touch' && !el.matches('input, .asm-btn')
                ? ['13px', weight, transform]
                : select,
            );
          expect(size).toBe(pointer === 'touch' ? '16px' : '13px');
        }
      } finally {
        f.frame.remove();
      }
    });
  }

  it('draws the zoom stepper glyphs at the glyph size, larger than the control label', () => {
    const glyph = getComputedStyle(root).getPropertyValue('--ctl-glyph-size').trim();
    const label = parseFloat(getComputedStyle(root).getPropertyValue('--ctl-font-size'));
    expect(parseFloat(glyph)).toBeGreaterThan(label);
    for (const el of Array.from(
      fixture.nativeElement.querySelectorAll('.size-line .zoom-btn') as NodeListOf<HTMLElement>,
    )) {
      expect(getComputedStyle(el).fontSize).toBe(glyph);
    }
  });

  it('keeps the chosen sort live in the menu and its summary', () => {
    component.filters.setSort('quantity');
    component.filters.toggleSortDir();
    render();
    const view = fixture.nativeElement.querySelector('app-collection-view');
    const sort = () => view.querySelector('.sort-line .asm-btn');
    expect(sort().getAttribute('aria-label')).toBe('Sort by: Quantity');
    expect(view.querySelector('.view-trigger').textContent).toContain('Grid · Quantity ↓');
    component.setGroupMode('color');
    render();
    expect(view.querySelector('.view-trigger').textContent).toContain('Grid · by Color');
    expect(sort().disabled).toBeTrue();
  });

  it('draws the segmented options inside its one frame, not as framed buttons', () => {
    const options = fixture.nativeElement.querySelectorAll('.display-toggle > button');
    expect(options.length).toBeGreaterThan(1);
    for (const el of Array.from(options) as HTMLElement[]) {
      expect(getComputedStyle(el).borderTopWidth).toBe('0px');
    }
  });

  it('slides the segmented thumb to the chosen display', () => {
    const toggle = (): HTMLElement =>
      fixture.nativeElement.querySelector('.display-toggle[aria-label="Show"]');
    component.layout = 'visual';
    component.textStyle = false;
    const expected: [CollectionDensity, string][] = [
      ['full', '0'],
      ['half', '1'],
      ['name', '2'],
    ];
    for (const [density, index] of expected) {
      component.density = density;
      render();
      expect(toggle().style.getPropertyValue('--seg-index')).withContext(density).toBe(index);
      expect(toggle().style.getPropertyValue('--seg-count')).toBe('4');
    }
    component.textStyle = true;
    render();
    expect(toggle().style.getPropertyValue('--seg-index')).toBe('3');

    component.layout = 'list';
    render();
    expect(toggle().style.getPropertyValue('--seg-index')).toBe('1');
    expect(toggle().style.getPropertyValue('--seg-count')).toBe('2');
    component.textStyle = false;
    render();
    expect(toggle().style.getPropertyValue('--seg-index')).toBe('0');
  });

  it('turns the group-same-card switch on and off, and says so', () => {
    const sw = (): HTMLElement =>
      fixture.nativeElement.querySelector('app-collection-view .ctl-switch');
    expect(sw().getAttribute('role')).toBe('switch');
    expect(sw().getAttribute('aria-checked')).toBe('false');
    sw().click();
    render();
    expect(component.groupSameCard).toBeTrue();
    expect(sw().getAttribute('aria-checked')).toBe('true');
    sw().click();
    render();
    expect(component.groupSameCard).toBeFalse();
    expect(sw().getAttribute('aria-checked')).toBe('false');
  });
});

// ── Leaving Build (MtgEngine#446) ────────────────────────────────────────────

describe('CollectionDetailComponent — leaving Build', () => {
  let fixture: ComponentFixture<CollectionDetailComponent>;

  beforeEach(async () => {
    await setupTestBed();
    // A binder with cards: its bar, and the View control in it, show only then.
    show(TestBed.inject(MockStore), pagedCollection([makeCollectionCard()]));
    fixture = TestBed.createComponent(CollectionDetailComponent);
    // On the page, so focus and layout are real.
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    fixture.componentInstance.toggleSwapMode();
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.nativeElement.remove();
    TestBed.resetTestingModule();
  });

  const exit = () =>
    fixture.nativeElement.querySelector('.side-list-header button') as HTMLButtonElement;

  it('leaves through the shared Build toggle, pressed and at the control height', () => {
    expect(exit().textContent!.trim()).toBe('Build');
    expect(exit().getAttribute('aria-pressed')).toBe('true');
    const ctlH = parseFloat(getComputedStyle(exit()).getPropertyValue('--ctl-h'));
    expect(exit().getBoundingClientRect().height).toBe(ctlH);
  });

  it('returns focus to the View trigger that opened Build', () => {
    exit().focus();
    // Render the way the app does: the grid is drawn again first, then the after-render
    // work runs, where focus moves. (A DOM click would tick the application before this
    // fixture, which is not attached to it, had redrawn.)
    fixture.debugElement
      .query(By.css('.side-list-header app-build-toggle'))
      .triggerEventHandler('toggled');
    fixture.detectChanges();
    TestBed.inject(ApplicationRef).tick();

    expect(fixture.componentInstance.swapMode).toBeFalse();
    const trigger = fixture.nativeElement.querySelector('app-collection-view .view-trigger');
    expect(trigger).not.toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('leaves Build quietly when the binder has emptied and its View control is gone', () => {
    const errors = spyOn(TestBed.inject(ErrorHandler), 'handleError');
    show(TestBed.inject(MockStore), pagedCollection([]));
    fixture.detectChanges();
    fixture.debugElement
      .query(By.css('.side-list-header app-build-toggle'))
      .triggerEventHandler('toggled');
    fixture.detectChanges();
    TestBed.inject(ApplicationRef).tick();

    expect(fixture.componentInstance.swapMode).toBeFalse();
    expect(fixture.nativeElement.querySelector('app-collection-view')).toBeNull();
    expect(errors).not.toHaveBeenCalled();
  });
});

// ── the filter bar on a short landscape screen (MtgEngine#573) ──────────────────────────

describe('CollectionDetailComponent — filter bar on a short landscape screen', () => {
  let fixture: ComponentFixture<CollectionDetailComponent>;
  let el: HTMLElement;
  let isShortLandscape: ReturnType<typeof signal<boolean>>;

  /** The page with a binder of cards, the short-landscape question held by the test. */
  async function render(shortLandscape: boolean) {
    await setupTestBed();
    isShortLandscape = signal(shortLandscape);
    TestBed.overrideProvider(BreakpointsService, {
      useValue: {
        isPhone: () => false,
        isNavCollapsed: () => false,
        isShortViewport: () => false,
        isTouch: () => false,
        isShortLandscape,
      },
    });
    show(TestBed.inject(MockStore), pagedCollection([makeCollectionCard()]));
    fixture = TestBed.createComponent(CollectionDetailComponent);
    el = fixture.nativeElement as HTMLElement;
    // On the page, so focus is real.
    document.body.appendChild(el);
    fixture.detectChanges();
  }

  afterEach(() => {
    el.remove();
    TestBed.resetTestingModule();
  });

  /** The filter bars inside `scope`. */
  const bars = (scope: string) => el.querySelectorAll(`${scope} app-card-grid-filters`);

  /** Turns the screen, then renders as the app does: the page, then the after-render work. */
  function turn(on: boolean) {
    isShortLandscape.set(on);
    fixture.detectChanges();
    TestBed.inject(ApplicationRef).tick();
  }

  /** One frame: what the page waits before it forgets a control focus left by itself. */
  const frame = () => new Promise((done) => requestAnimationFrame(done));

  const searchField = (scope: string) =>
    el.querySelector<HTMLInputElement>(`${scope} app-card-grid-filters input.filter-input`);

  it('keeps the filter bar above the cards on any other screen', async () => {
    await render(false);
    expect(bars('.grid-area').length).toBe(1);
    expect(bars('.detail-header').length).toBe(0);
  });

  it('moves the filter bar into the header rail under the name on a short landscape screen', async () => {
    await render(true);
    expect(bars('.grid-area').length).toBe(0);
    // Straight after the block (the name and its line, MtgEngine#1022), before the actions, so
    // search is on screen as the page opens.
    const bar = el.querySelector('.detail-header app-card-grid-filters')!;
    expect(bar.previousElementSibling!.classList).toContain('tools-lead');
    expect(searchField('.detail-header')!.getAttribute('aria-label')).toBe(
      'Search this collection by name',
    );
  });

  it('leaves the bar out of the rail in Build, where the grid and its bar are put away', async () => {
    await render(true);
    fixture.componentInstance.toggleSwapMode();
    fixture.detectChanges();
    expect(bars('.detail-shell').length).toBe(0);
  });

  it('follows the screen when it turns, both ways', async () => {
    await render(false);
    turn(true);
    expect(bars('.detail-header').length).toBe(1);
    expect(bars('.grid-area').length).toBe(0);
    turn(false);
    expect(bars('.grid-area').length).toBe(1);
    expect(bars('.detail-header').length).toBe(0);
  });

  it('keeps focus on the focused bar control as it moves, both ways', async () => {
    await render(false);
    searchField('.grid-area')!.focus();
    turn(true);
    expect(document.activeElement).toBe(searchField('.detail-header'));
    // From the field to Select, and a frame later: the move is remembered, not forgotten.
    el.querySelector<HTMLElement>('.detail-header .collection-select')!.focus();
    await frame();
    turn(false);
    expect(document.activeElement).toBe(el.querySelector('.grid-area .collection-select'));
  });

  it('gives focus in the open Filters panel to the Filters button as the bar moves', async () => {
    await render(false);
    el.querySelector<HTMLElement>('.grid-area .filters-trigger')!.click();
    fixture.detectChanges();
    el.querySelector<HTMLElement>('.grid-area .binder-panel header button')!.focus();
    turn(true);
    expect(document.activeElement).toBe(el.querySelector('.detail-header .filters-trigger'));
  });

  it('does not pull focus back to a bar control the user had left', async () => {
    await render(false);
    const field = searchField('.grid-area')!;
    field.focus();
    field.blur();
    await frame();
    turn(true);
    expect(document.activeElement).toBe(document.body);
  });

  it('leaves focus where the page put it while the bar moved', async () => {
    await render(false);
    searchField('.grid-area')!.focus();
    // The back button takes focus in the same pass as the turn.
    const back = el.querySelector<HTMLElement>('.detail-header .back-btn')!;
    isShortLandscape.set(true);
    fixture.detectChanges();
    back.focus();
    TestBed.inject(ApplicationRef).tick();
    expect(document.activeElement).toBe(back);
  });
});

// ── Merge printings: a tile stands for every row behind it (MtgEngine#1033) ──────────────

describe('CollectionDetailComponent — selecting a merged tile', () => {
  const details = { name: 'Lightning Bolt' } as CollectionCardDto['cardDetails'];
  /** Two printings of one card: 1 regular, and 1 regular + 1 etched, so the tile shows 3. */
  const first = makeCollectionCard({ id: 'first', cardDetails: details });
  const second = makeCollectionCard({
    id: 'second',
    scryfallId: 'scry-2',
    quantityEtched: 1,
    cardDetails: details,
  });
  const lone = makeCollectionCard({
    id: 'lone',
    oracleId: 'oracle-2',
    cardDetails: { name: 'Counterspell' } as CollectionCardDto['cardDetails'],
  });
  const seenFirst = { board: 'main' as const, quantity: 1, quantityFoil: 0, quantityEtched: 0 };
  const seenSecond = { ...seenFirst, quantityEtched: 1 };

  let fixture: ComponentFixture<CollectionDetailComponent>;
  let page: CollectionDetailComponent;
  let store: MockStore;
  let actions: Subject<Action>;

  afterEach(() => TestBed.resetTestingModule());

  /** The page asked for is read: after the debounce, as the server's answer. */
  async function arrive(cards: CollectionCardDto[]) {
    await new Promise((done) => setTimeout(done, 200));
    show2(cards);
    actions.next(CollectionActions.loadCollectionSuccess({ collection: pagedCollection(cards) }));
    fixture.detectChanges();
  }
  const off = () =>
    ['.select-move-btn', '.select-edit-btn'].map(
      (s) => document.querySelector<HTMLButtonElement>(s)!.disabled,
    );

  async function open(cards: CollectionCardDto[] = [first, second], merged = true) {
    actions = new Subject<Action>();
    await setupTestBed(new Actions(actions));
    store = TestBed.inject(MockStore);
    store.setState({
      collection: {
        ...INITIAL_STATE.collection,
        collections: [{ id: 'col-2', name: 'Trade', cardCount: 0 }] as never,
        activeCollection: pagedCollection(cards),
      },
    });
    fixture = TestBed.createComponent(CollectionDetailComponent);
    page = fixture.componentInstance;
    fixture.detectChanges();
    if (merged) page.toggleGroupSameCard();
    fixture.detectChanges();
    if (merged) await arrive(cards);
    click('.collection-select');
  }
  const targets = [{ id: 'col-2', name: 'Trade', cardCount: 0 }] as never;
  function show2(cards: CollectionCardDto[]) {
    store.setState({
      collection: {
        ...INITIAL_STATE.collection,
        collections: targets,
        activeCollection: pagedCollection(cards),
      },
    });
    fixture.detectChanges();
  }
  function click(selector: string) {
    document.querySelector<HTMLButtonElement>(selector)!.click();
    fixture.detectChanges();
  }
  const text = (selector: string) => document.querySelector(selector)?.textContent?.trim();
  const ids = () => [...page.moves.selectedIds].sort();
  async function openEdit() {
    click('.select-edit-btn');
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it('selects both printings from one tile and counts it as one card', async () => {
    await open();
    click('.tile-select');
    expect(ids()).toEqual(['first', 'second']);
    expect(text('.select-count')).toBe('1 selected');
    expect(text('.select-all')).toBe('Deselect all');
    click('.tile-select');
    expect(ids()).toEqual([]);
  });

  it('selects every row behind every tile with Select all', async () => {
    await open([first, second, lone]);
    expect(text('.select-all')).toBe('Select all 2 on this page');
    click('.select-all');
    expect(ids()).toEqual(['first', 'lone', 'second']);
    expect(text('.select-count')).toBe('2 selected');
    expect(text('.select-all')).toBe('Deselect all');
  });

  it('removes every row of the tile, naming the copies, with each row as it was seen', async () => {
    await open();
    click('.tile-select');
    await openEdit();
    expect(text('#bulk-title')).toBe('Edit 1 selected card');
    expect(text('.bulk-remove')).toBe('Remove 3 copies');
    const bulk = spyOn(TestBed.inject(CollectionMetadataApiService), 'bulk').and.callThrough();
    click('.bulk-remove');
    expect(text('app-confirm-dialog h2')).toBe('Remove 3 copies of 1 card?');
    expect(text('app-confirm-dialog')).toContain('All copies of the selected cards');
    click('app-confirm-dialog .confirm-ok');
    expect(bulk).toHaveBeenCalledOnceWith(
      'col-1',
      ['first', 'second'],
      'remove',
      null,
      null,
      null,
      [seenFirst, seenSecond],
    );
  });

  it('tags every row of the tile', async () => {
    await open();
    click('.tile-select');
    await openEdit();
    const bulk = spyOn(TestBed.inject(CollectionMetadataApiService), 'bulk').and.callThrough();
    const input = document.querySelector<HTMLInputElement>('input[name="tag"]')!;
    input.value = 'Trade';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    click('.bulk-apply');
    expect(bulk).toHaveBeenCalledOnceWith(
      'col-1',
      ['first', 'second'],
      'tag',
      'Trade',
      null,
      null,
      undefined,
    );
  });

  it('moves every row of the tile and says how many copies', async () => {
    await open();
    click('.tile-select');
    click('.select-move-btn');
    expect(text('.picker-modal h2')).toBe('Move 3 copies of 1 card');
    const dispatch = spyOn(store, 'dispatch').and.callThrough();
    page.moves.confirmBulkMove('col-2');
    expect(dispatch.calls.mostRecent().args[0] as unknown).toEqual({
      type: CollectionActions.moveCards.type,
      collectionId: 'col-1',
      cardIds: ['first', 'second'],
      targetCollectionId: 'col-2',
      targetName: 'Trade',
      seen: [seenFirst, seenSecond],
      what: '3 copies of 1 card',
    });
  });

  it('takes in a printing that arrives while the tile is selected', async () => {
    await open();
    click('.tile-select');
    show2([first, second, makeCollectionCard({ id: 'third', cardDetails: details })]);
    expect(ids()).toEqual(['first', 'second', 'third']);
  });

  it('leaves a printing that arrives behind an open window out of that window', async () => {
    await open();
    click('.tile-select');
    await openEdit();
    show2([first, second, makeCollectionCard({ id: 'third', cardDetails: details })]);
    expect(ids()).toEqual(['first', 'second']);
    expect(text('.bulk-remove')).toBe('Remove 3 copies');
    click('.bulk-cancel');
    expect(ids()).toEqual(['first', 'second', 'third']);
  });

  it('takes in the other printing when Merge printings is switched on', async () => {
    await open([first, second], false);
    click('.tile-select');
    expect(ids()).toEqual(['first']);
    page.toggleGroupSameCard();
    fixture.detectChanges();
    expect(ids()).toEqual(['first', 'second']);
  });

  it('drops the printing a filter hides, and offers to remove only the shown finish', async () => {
    await open();
    click('.tile-select');
    // The server answers a finish filter with the matching row alone.
    page.filters.finish = 'etched';
    page.onFiltersChanged();
    await arrive([second]);
    expect(ids()).toEqual(['second']);
    await openEdit();
    click('.bulk-remove');
    expect(text('app-confirm-dialog h2')).toBe('Remove 1 etched copy?');
    expect(text('app-confirm-dialog')).toContain(
      'Only Etched copies are removed. Other finishes of these cards stay. You can undo',
    );
    expect(text('app-confirm-dialog')).not.toContain('hidden by');
  });

  it('says in the move window that hidden copies stay', async () => {
    await open();
    page.filters.finish = 'etched';
    page.onFiltersChanged();
    await arrive([second]);
    click('.tile-select');
    click('.select-move-btn');
    expect(text('.picker-lead')).toContain('printings hidden by filters stay here.');
  });

  it('will not move more rows than one request takes', async () => {
    const many = Array.from({ length: 501 }, (_, i) =>
      makeCollectionCard({ id: `row-${i}`, scryfallId: `scry-${i}`, cardDetails: details }),
    );
    await open(many);
    click('.tile-select');
    click('.select-move-btn');
    expect(text('.picker-error')).toBe('Too many to change at once. Select fewer cards.');
    click('.picker-target input');
    expect(document.querySelector<HTMLButtonElement>('.picker-confirm')!.disabled).toBeTrue();
  });

  it('takes the foil, sideboard and maybe rows of a tile, each as it was seen', async () => {
    const row = (id: string, more: Partial<CollectionCardDto>) =>
      makeCollectionCard({ id, scryfallId: 'scry-' + id, cardDetails: details, ...more });
    await open([
      first,
      row('foil', { quantity: 0, quantityFoil: 2 }),
      row('side', { board: 'side' }),
      row('maybe', { board: 'maybe' }),
    ]);
    click('.tile-select');
    expect(ids()).toEqual(['first', 'foil', 'maybe', 'side']);
    await openEdit();
    const bulk = spyOn(TestBed.inject(CollectionMetadataApiService), 'bulk').and.callThrough();
    click('.bulk-remove');
    expect(text('app-confirm-dialog h2')).toBe('Remove 5 copies of 1 card?');
    click('app-confirm-dialog .confirm-ok');
    const [, sent, , , , , seen] = bulk.calls.mostRecent().args;
    expect(Object.fromEntries(sent.map((id, i) => [id, seen![i]]))).toEqual({
      first: seenFirst,
      foil: { ...seenFirst, quantity: 0, quantityFoil: 2 },
      side: { ...seenFirst, board: 'side' },
      maybe: { ...seenFirst, board: 'maybe' },
    });
  });

  it('keeps every row selected when Merge printings is switched off', async () => {
    await open();
    click('.tile-select');
    page.toggleGroupSameCard();
    await arrive([first, second]);
    expect(ids()).toEqual(['first', 'second']);
    expect(text('.select-count')).toBe('2 selected');
    expect(off()).toEqual([false, false]);
  });

  it('keeps Move and Edit off while the merged page is still on its way', async () => {
    await open([first], false);
    click('.tile-select');
    page.toggleGroupSameCard();
    fixture.detectChanges();
    expect(off()).toEqual([true, true]);
    // The line waits, so a quick answer does not make the bar jump.
    await new Promise((done) => setTimeout(done, 650));
    fixture.detectChanges();
    expect(text('.select-hold [role="status"]')).toBe(
      'Move and Edit are off while the list loads.',
    );
    await arrive([first, second]);
    expect(ids()).toEqual(['first', 'second']);
    expect(off()).toEqual([false, false]);
    expect(text('.select-hold [role="status"]')).toBe('');
  });

  it('offers Try again after the merged page fails, and an edit in place does not lift it', async () => {
    await open([first], false);
    click('.tile-select');
    page.toggleGroupSameCard();
    await new Promise((done) => setTimeout(done, 200));
    actions.next(
      CollectionActions.refreshCollectionFailure({ id: 'col-1', status: 500, queryNotice: null }),
    );
    fixture.detectChanges();
    expect(off()).toEqual([true, true]);
    expect(text('.select-hold [role="status"]')).toBe(
      'Move and Edit are off. The list did not load.',
    );
    // A count changed on a tile rebuilds the page data from the same old rows.
    show2([first]);
    expect(off()).toEqual([true, true]);
    const retry = spyOn(page.paging, 'retry').and.callThrough();
    click('.select-retry');
    expect(retry).toHaveBeenCalledTimes(1);
    expect(off()).toEqual([true, true]);
    await arrive([first, second]);
    expect(off()).toEqual([false, false]);
  });

  it('says why the merged page failed and holds Try again for the wait it names', async () => {
    await open([first], false);
    click('.tile-select');
    page.toggleGroupSameCard();
    await new Promise((done) => setTimeout(done, 200));
    const message = 'Too many requests. Try again in 37 seconds.';
    actions.next(
      CollectionActions.refreshCollectionFailure({
        id: 'col-1',
        status: 429,
        message,
        queryNotice: null,
      }),
    );
    fixture.detectChanges();
    expect(text('.select-hold [role="status"]')).toBe(
      'Move and Edit are off. The list did not load. ' + message,
    );
    const retry = spyOn(page.paging, 'retry');
    expect(document.querySelector('.select-retry')!.getAttribute('aria-disabled')).toBe('true');
    click('.select-retry');
    expect(retry).not.toHaveBeenCalled();
    // The line and the chart strip read one failure, also after an edit in place.
    show2([first]);
    expect(page.paging.failed).toBe(message);
    expect(text('.select-hold [role="status"]')).toContain(message);
  });

  it('keeps Move and Edit off while a filter switched off is still loading', async () => {
    await open();
    page.filters.finish = 'etched';
    page.onFiltersChanged();
    await arrive([second]);
    click('.tile-select');
    page.filters.finish = '';
    page.onFiltersChanged();
    fixture.detectChanges();
    expect(off()).toEqual([true, true]);
    await arrive([first, second]);
    expect(ids()).toEqual(['first', 'second']);
    expect(off()).toEqual([false, false]);
  });

  it('keeps Edit open while its Remove is being sent, so a refusal is read', async () => {
    await open();
    click('.tile-select');
    await openEdit();
    const answer = new Subject<never>();
    spyOn(TestBed.inject(CollectionMetadataApiService), 'bulk').and.returnValue(answer);
    click('.bulk-remove');
    click('app-confirm-dialog .confirm-ok');
    actions.next(CollectionActions.refreshCollection({ id: 'col-1' }));
    fixture.detectChanges();
    await fixture.whenStable();
    expect(document.querySelector('.bulk-panel')).not.toBeNull();
    answer.error(
      new HttpErrorResponse({
        status: 409,
        error: { detail: 'Some cards changed. Reload and try again.' },
      }),
    );
    fixture.detectChanges();
    expect(text('.bulk-body [role="alert"]')).toBe('Some cards changed. Reload and try again.');
  });

  it('closes an open window when its rows are being read again', async () => {
    await open();
    click('.tile-select');
    await openEdit();
    actions.next(CollectionActions.refreshCollection({ id: 'col-1' }));
    fixture.detectChanges();
    await fixture.whenStable();
    expect(document.querySelector('.bulk-panel')).toBeNull();
    await arrive([first, second]);
    click('.select-move-btn');
    actions.next(CollectionActions.refreshCollection({ id: 'col-1' }));
    fixture.detectChanges();
    await fixture.whenStable();
    expect(document.querySelector('.picker-modal')).toBeNull();
  });

  for (const [name, filter] of [
    ['colour', (f: CollectionDetailComponent['filters']) => f.colors.add('R')],
    ['type', (f: CollectionDetailComponent['filters']) => f.types.add('Instant')],
    ['mana value', (f: CollectionDetailComponent['filters']) => (f.cmc = '1')],
  ] as const)
    it(`says all copies under a ${name} filter, which every printing answers alike`, async () => {
      await open();
      filter(page.filters);
      page.onFiltersChanged();
      await arrive([first, second]);
      click('.tile-select');
      await openEdit();
      click('.bulk-remove');
      expect(text('app-confirm-dialog')).toContain('All copies of the selected cards');
    });

  it('says hidden copies stay under a rarity filter, which printings can differ in', async () => {
    await open();
    page.filters.rarities.add('rare');
    page.onFiltersChanged();
    await arrive([second]);
    click('.tile-select');
    await openEdit();
    click('.bulk-remove');
    expect(text('app-confirm-dialog')).toContain('Copies hidden by filters stay.');
  });

  // A Finish filter shows one finish of a row, and the API removes and moves whole rows
  // (MtgEngine#1046): the windows name the other finishes that go with it.
  const copies = (id: string, quantity: number, quantityFoil: number, quantityEtched: number) =>
    makeCollectionCard({
      id,
      oracleId: 'oracle-' + id,
      scryfallId: 'scry-' + id,
      cardDetails: { name: id } as CollectionCardDto['cardDetails'],
      quantity,
      quantityFoil,
      quantityEtched,
    });
  const regular = copies('regular', 2, 0, 0);
  const foil = copies('foil', 0, 1, 0);
  const etched = copies('etched', 0, 0, 3);
  const mixed = copies('mixed', 2, 1, 1);
  const every = 'All copies of the selected cards will be removed from this collection.';
  const taken = (others: string) =>
    `Every copy is removed, including ${others} copies your filters leave out.`;

  const only = (label: string) =>
    `Only ${label} copies are removed. Other finishes of these cards stay.`;
  const WORD = { '': '', nonfoil: 'regular', foil: 'foil', etched: 'etched' };
  const FIELD = {
    nonfoil: 'quantity',
    foil: 'quantityFoil',
    etched: 'quantityEtched',
  } as const;

  for (const [rows, finish, merged, says] of [
    [[regular], '', false, every],
    [[foil], '', false, every],
    [[etched], '', true, every],
    [[mixed], '', false, every],
    [[regular], 'nonfoil', false, only('Regular')],
    [[foil], 'foil', false, only('Foil')],
    [[etched], 'etched', false, only('Etched')],
    [[mixed], 'etched', false, only('Etched')],
    [[mixed], 'foil', false, only('Foil')],
    [[mixed], 'nonfoil', false, only('Regular')],
    [[regular, foil, etched, mixed], '', false, every],
    [[foil, mixed], 'foil', false, only('Foil')],
    [[etched, mixed], 'etched', false, only('Etched')],
  ] as const)
    it(`removes what the “${finish}” finish filter shows of ${rows.map((r) => r.id).join(' and ')}, and says so`, async () => {
      await open([...rows], merged);
      page.filters.finish = finish;
      page.onFiltersChanged();
      await arrive([...rows]);
      click('.select-all');
      await openEdit();
      const total = rows.reduce(
        (n, r) =>
          n + (finish ? r[FIELD[finish]]! : r.quantity + r.quantityFoil + r.quantityEtched!),
        0,
      );
      const noun = total === 1 ? 'copy' : 'copies';
      // One copy each reads as a card, not a copy.
      expect(text('.bulk-remove')).toBe(
        finish
          ? `Remove ${total} ${WORD[finish]} ${noun}`
          : total === 1
            ? 'Remove 1 card'
            : `Remove ${total} copies`,
      );
      const bulk = spyOn(TestBed.inject(CollectionMetadataApiService), 'bulk').and.callThrough();
      click('.bulk-remove');
      expect(text('app-confirm-dialog')).toContain(says + ' You can undo this for 5 seconds.');
      click('app-confirm-dialog .confirm-ok');
      expect(bulk).toHaveBeenCalledOnceWith(
        'col-1',
        rows.map((r) => r.id),
        'remove',
        null,
        null,
        null,
        rows.map((r) => ({
          board: 'main' as const,
          quantity: r.quantity,
          quantityFoil: r.quantityFoil,
          quantityEtched: r.quantityEtched!,
        })),
        ...(finish ? [finish] : []),
      );
    });

  /** Two printings merged, one of them hidden by the Etched filter. */
  async function filtered() {
    await open();
    page.filters.finish = 'etched';
    page.onFiltersChanged();
    await arrive([second]);
    click('.tile-select');
  }

  it('says both what goes and what stays for a merged tile under a Condition filter', async () => {
    const graded = {
      ...second,
      finishData: { nonfoil: held('NM', []), etched: held('LP', []) },
    };
    await open([first, graded]);
    page.filters.condition = 'NM';
    page.onFiltersChanged();
    await arrive([graded]);
    click('.tile-select');
    await openEdit();
    click('.bulk-remove');
    expect(text('app-confirm-dialog')).toContain(
      taken('Etched') + ' Other printings hidden by filters stay. You can undo this for 5 seconds.',
    );
  });

  it('names the foil copies another filter hides beside the Finish filter', async () => {
    await open();
    Object.assign(page.filters, { finish: 'etched', set: 'lea' });
    page.onFiltersChanged();
    await arrive([second]);
    click('.tile-select');
    await openEdit();
    click('.bulk-remove');
    expect(text('app-confirm-dialog')).toContain('Etched copies hidden by other filters stay too.');
  });

  // Condition and Tag work per finish too, as the API's filter does (MtgEngine#1046).
  const held = (condition: string, tags: string[]) => ({
    condition,
    tags,
    addedAt: null,
    priceAtAdd: null,
  });
  const graded = {
    ...copies('graded', 1, 1, 0),
    finishData: { nonfoil: held('NM', ['trade']), foil: held('LP', []) },
  };
  for (const [name, set] of [
    ['a Condition filter', () => (page.filters.condition = 'NM')],
    ['a Tag filter', () => (page.filters.tag = 'Trade')],
    [
      'Finish, Condition and Tag together',
      () => Object.assign(page.filters, { finish: 'nonfoil', condition: 'NM', tag: 'trade' }),
    ],
  ] as const)
    it(`names the copies ${name} leaves out, in all three windows`, async () => {
      await open([graded], false);
      set();
      page.onFiltersChanged();
      await arrive([graded]);
      click('.select-all');
      click('.select-move-btn');
      expect(text('.picker-lead')).toBe(
        'Choose where these copies go. Every copy moves, including Foil copies your filters leave out.',
      );
      click('.picker-modal .modal-close-btn');
      await openEdit();
      // With a Finish filter, Remove takes that finish alone, so the note speaks of edits.
      const one = page.filters.finish;
      expect(text('.bulk-body > p')).toBe(
        one
          ? 'Tags, condition and location change on every copy, including the Foil copies your filters leave out.'
          : 'Every copy is changed, including Foil copies your filters leave out.',
      );
      click('.bulk-remove');
      expect(text('app-confirm-dialog')).toContain(one ? only('Regular') : taken('Foil'));
    });

  it('counts only the selected rows when it names the copies left out', async () => {
    await open([foil, mixed], false);
    page.filters.finish = 'foil';
    page.onFiltersChanged();
    await arrive([foil, mixed]);
    click('.tile-select');
    await openEdit();
    // The other row's foil copy is not selected, and is not counted.
    expect(text('.bulk-remove')).toBe('Remove 1 foil copy');
    click('.bulk-remove');
    expect(text('app-confirm-dialog')).toContain(only('Foil'));
  });

  it('keeps the failure on the page after Done, with Try again', async () => {
    await open([first], false);
    actions.next(CollectionActions.refreshCollection({ id: 'col-1' }));
    fixture.detectChanges();
    actions.next(
      CollectionActions.refreshCollectionFailure({
        id: 'col-1',
        status: 500,
        queryNotice: null,
      }),
    );
    fixture.detectChanges();
    click('.select-done');
    expect(text('.stale-rows .empty-title')).toBe("Cards didn't load");
    const dispatch = spyOn(store, 'dispatch').and.callThrough();
    click('.stale-rows .le-action');
    expect(document.querySelector('.stale-rows')).toBeNull();
    await new Promise((done) => setTimeout(done, 250));
    expect(dispatch).toHaveBeenCalledWith(CollectionActions.refreshCollection({ id: 'col-1' }));
  });

  // The chip is on but the rows on screen are not its answer: Remove would take them whole.
  it('holds Move and Edit while a Finish filter is read, unmerged, and after it fails', async () => {
    await open([first, second], false);
    click('.tile-select');
    page.filters.finish = 'etched';
    page.onFiltersChanged();
    fixture.detectChanges();
    expect(off()).toEqual([true, true]);
    await new Promise((done) => setTimeout(done, 250));
    actions.next(
      CollectionActions.refreshCollectionFailure({ id: 'col-1', status: 500, queryNotice: null }),
    );
    fixture.detectChanges();
    expect(off()).toEqual([true, true]);
    expect(text('.select-hold [role="status"]')).toContain('The list did not load.');
    // The bar says it, so the page does not say it again above the cards.
    expect(document.querySelector('.stale-rows')).toBeNull();
    click('.select-retry');
    await arrive([second]);
    click('.tile-select');
    expect(off()).toEqual([false, false]);
  });

  /** A toast raised before Select was pressed repeats what the bar then says (MtgEngine#1087). */
  async function selectAfterFailure(merged: boolean, finish: string) {
    await open([first, second], merged);
    click('.collection-select');
    page.filters.finish = finish;
    page.onFiltersChanged();
    actions.next(CollectionActions.refreshCollection({ id: 'col-1' }));
    await new Promise((done) => setTimeout(done, 250));
    actions.next(
      CollectionActions.refreshCollectionFailure({ id: 'col-1', status: 500, queryNotice: null }),
    );
    fixture.detectChanges();
    const toast = TestBed.inject(ToastService);
    toast.error(STALE_TOAST);
    toast.error(`${STALE_TOAST} Try again at the top of the list.`);
    toast.show('Card added.');
    click('.collection-select');
    return (await firstValueFrom(toast.toasts$)).map((t) => t.message);
  }
  for (const [name, merged, finish] of [
    ['merged', true, ''],
    ['not merged, under a Finish filter', false, 'etched'],
  ] as const)
    it(`takes the failed-refresh toast down when Select says it, printings ${name}`, async () => {
      expect(await selectAfterFailure(merged, finish)).toEqual(['Card added.']);
      click('.select-done');
      const left = await firstValueFrom(TestBed.inject(ToastService).toasts$);
      expect(left.map((t) => t.message)).not.toContain(STALE_TOAST);
    });

  it('leaves the failed-refresh toast up where the Select bar does not say it', async () => {
    expect(await selectAfterFailure(false, '')).toContain(STALE_TOAST);
  });

  it('leaves a refused query to the filter bar', async () => {
    await open([first], false);
    click('.select-done');
    store.setState({
      collection: {
        ...INITIAL_STATE.collection,
        collections: targets,
        activeCollection: pagedCollection([first]),
        queryNotice: { id: 'col-1', message: 'Bad search.' },
      },
    });
    actions.next(CollectionActions.refreshCollection({ id: 'col-1' }));
    actions.next(
      CollectionActions.refreshCollectionFailure({
        id: 'col-1',
        status: 400,
        queryNotice: 'Bad search.',
      }),
    );
    fixture.detectChanges();
    expect(document.querySelector('.stale-rows')).toBeNull();
  });

  it('puts focus on Done when a refused Move is closed while the list has failed', async () => {
    await open();
    click('.tile-select');
    click('.select-move-btn');
    page.moves.confirmBulkMove('col-2');
    actions.next(
      CollectionActions.moveCardsFailure({
        collectionId: 'col-1',
        targetCollectionId: 'col-2',
        error: 'Not moved.',
      }),
    );
    actions.next(CollectionActions.refreshCollection({ id: 'col-1' }));
    actions.next(
      CollectionActions.refreshCollectionFailure({
        id: 'col-1',
        status: 500,
        queryNotice: null,
      }),
    );
    fixture.detectChanges();
    (document.activeElement as HTMLElement).blur();
    click('.picker-modal .modal-close-btn');
    expect(document.activeElement).toBe(document.querySelector('.select-done'));
  });

  it('says in the Edit window that a change reaches every finish', async () => {
    await filtered();
    await openEdit();
    expect(text('.bulk-body > p')).toBe(
      'Tags, condition and location change on every copy, including the Regular copies your' +
        ' filters leave out. Other printings hidden by filters are not changed.',
    );
  });

  it('says in the move window that every finish moves', async () => {
    await filtered();
    click('.select-move-btn');
    expect(text('.picker-lead')).toBe(
      'Choose where these copies go. Every copy moves, including Regular copies your filters' +
        ' leave out. Other printings hidden by filters stay here.',
    );
  });

  it('keeps Edit open with its refusal when the list is read again and arrives', async () => {
    await open();
    click('.tile-select');
    await openEdit();
    spyOn(TestBed.inject(CollectionMetadataApiService), 'bulk').and.returnValue(
      throwError(() => new HttpErrorResponse({ status: 500, error: { detail: 'Not removed.' } })),
    );
    click('.bulk-remove');
    click('app-confirm-dialog .confirm-ok');
    actions.next(CollectionActions.refreshCollection({ id: 'col-1' }));
    fixture.detectChanges();
    await arrive([first, second]);
    expect(text('.bulk-body [role="alert"]')).toBe('Not removed.');
  });

  it('keeps the move window open with its refusal while the list is read again', async () => {
    await open();
    click('.tile-select');
    click('.select-move-btn');
    page.moves.confirmBulkMove('col-2');
    actions.next(
      CollectionActions.moveCardsFailure({
        collectionId: 'col-1',
        targetCollectionId: 'col-2',
        error: 'Not moved.',
      }),
    );
    actions.next(CollectionActions.refreshCollection({ id: 'col-1' }));
    fixture.detectChanges();
    await arrive([first, second]);
    expect(text('.picker-error')).toBe('Not moved.');
  });

  it('starts the 600 ms before the loading line again with each new request', async () => {
    await open([first], false);
    click('.tile-select');
    page.toggleGroupSameCard();
    fixture.detectChanges();
    await new Promise((done) => setTimeout(done, 450));
    actions.next(CollectionActions.refreshCollection({ id: 'col-1' }));
    fixture.detectChanges();
    await new Promise((done) => setTimeout(done, 450));
    fixture.detectChanges();
    expect(text('.select-hold [role="status"]')).toBe('');
    await new Promise((done) => setTimeout(done, 200));
    fixture.detectChanges();
    expect(text('.select-hold [role="status"]')).toBe(
      'Move and Edit are off while the list loads.',
    );
  });

  /** Whether the toast for a failed re-read is held back, as the effect asks. */
  const barSays = (id = 'col-1', refused = false) =>
    TestBed.inject(CollectionQueryState).pageSaysFailure?.(id, refused);

  it('leaves a refused query to the filter bar, and toasts it in Build where there is none', async () => {
    await open([first]);
    expect(barSays('col-1', true)).toBeTrue();
    page.toggleSwapMode();
    expect(barSays('col-1', true)).toBeFalse();
  });
  function failRead() {
    actions.next(CollectionActions.refreshCollection({ id: 'col-1' }));
    actions.next(
      CollectionActions.refreshCollectionFailure({ id: 'col-1', status: 500, queryNotice: null }),
    );
    fixture.detectChanges();
  }

  it('says a held binder’s failure in Build, with a Try again and no toast (MtgEngine#1110)', async () => {
    await open([first]);
    click('.select-done');
    page.toggleSwapMode();
    fixture.detectChanges();
    TestBed.inject(OfflineNoticeService).hold();
    actions.next(CollectionActions.refreshCollection({ id: 'col-1' }));
    actions.next(
      CollectionActions.refreshCollectionFailure({
        id: 'col-1',
        status: 500,
        message: 'The server had a fault.',
        queryNotice: null,
      }),
    );
    fixture.detectChanges();

    expect(barSays()).toBeTrue();
    const again = document.querySelector<HTMLButtonElement>('.side-list-header .stale-rows button');
    expect(again).not.toBeNull();
    // The short reason only: the side list has no room for the grid panel's two sentences.
    expect(
      document.querySelector('.side-list-header .stale-rows .empty-sub')!.textContent!.trim(),
    ).toBe('Showing what was last loaded.');
    const retry = spyOn(page['paging'], 'retry');
    again?.click();
    expect(retry).toHaveBeenCalled();
  });

  it('holds the toast only while the selection bar says the failure, and drops the line', async () => {
    await open([first]);
    failRead();
    expect(barSays()).toBeTrue();
    expect(barSays('col-2')).toBeFalse();
    expect(document.querySelector('.select-retry')).not.toBeNull();
    expect(document.querySelector('.stale-rows')).toBeNull();
    click('.select-done');
    expect(barSays()).toBeFalse();
    expect(document.querySelector('.stale-rows')).not.toBeNull();
    fixture.destroy();
    expect(TestBed.inject(CollectionQueryState).pageSaysFailure).toBeNull();
  });

  for (const [where, go] of [
    ['with the cards scrolled, outside Select', () => click('.select-done')],
    ['in Build, where there is no grid', () => page.toggleSwapMode()],
    ['with printings not merged, where the bar says nothing', () => page.toggleGroupSameCard()],
  ] as const)
    it(`leaves the toast on for a failed re-read ${where}`, async () => {
      await open([first]);
      go();
      fixture.detectChanges();
      actions.next(CollectionActions.refreshCollection({ id: 'col-1' }));
      expect(barSays()).toBeFalse();
    });

  it('brings the line into view when Done makes it appear', async () => {
    await open([first]);
    failRead();
    const scroll = spyOn(Element.prototype, 'scrollIntoView');
    click('.select-done');
    await new Promise((done) => setTimeout(done));
    expect(scroll.calls.mostRecent()?.object).toBe(document.querySelector('.stale-rows')!);
    expect(scroll.calls.mostRecent()?.args).toEqual([{ block: 'start' }]);
  });
});

// ── Kept filters (MtgEngine#1081) ────────────────────────────────────────────

describe('CollectionDetailComponent — kept filters', () => {
  let actions: Subject<Action>;
  let store: MockStore;
  let dispatch: jasmine.Spy;
  let stubs: Awaited<ReturnType<typeof setupTestBed>>;

  beforeEach(async () => {
    sessionStorage.clear();
    signedInAs('ann');
    actions = new Subject<Action>();
    stubs = await setupTestBed(new Actions(actions));
    store = TestBed.inject(MockStore);
    store.setState({ collection: { ...INITIAL_STATE.collection, activeCollection: null } });
    dispatch = spyOn(store, 'dispatch');
  });
  afterEach(() => sessionStorage.clear());

  function keep(change: (f: CardFilters) => void): void {
    const f = new CardFilters();
    change(f);
    keepFilters('ann', 'binder', 'col-1', f);
  }
  function kept(): CardFilters {
    const f = new CardFilters();
    restoreFilters('ann', 'binder', 'col-1', f);
    return f;
  }
  function open() {
    const fixture = TestBed.createComponent(CollectionDetailComponent);
    fixture.detectChanges();
    return { fixture, page: fixture.componentInstance };
  }
  const asked = () => TestBed.inject(CollectionQueryState).get('col-1');
  const reads = (type: string) => dispatch.calls.allArgs().filter(([a]) => a.type === type).length;
  const refresh = () => reads(CollectionActions.refreshCollection.type);

  it('asks for the filtered page first, and not a second time', fakeAsync(() => {
    keep((f) => {
      f.toggleType('Land');
      f.sort = 'cmc';
    });
    stubs.preferencesApi.cached.and.returnValue({ collectionGroup: 'type' });
    stubs.preferencesApi.load.and.returnValue(of({ collectionGroup: 'type' }));
    const { fixture, page } = open();
    expect(asked()).toEqual(
      jasmine.objectContaining({ types: ['Land'], sort: 'cmc', group: 'type', page: 1 }),
    );
    expect([...page.filters.types]).toEqual(['Land']);
    show(store, pagedCollection([makeCollectionCard()]));
    fixture.detectChanges();
    tick(180);
    expect(refresh()).toBe(0);
    fixture.destroy();
  }));

  it('asks for the whole binder in Build, then filters once Build is left', fakeAsync(() => {
    keep((f) => f.toggleType('Land'));
    stubs.preferencesApi.cached.and.returnValue({ collectionSwapMode: true });
    stubs.preferencesApi.load.and.returnValue(of({ collectionSwapMode: true }));
    const { fixture, page } = open();
    expect(asked().types).toEqual([]);
    show(store, pagedCollection([makeCollectionCard()]));
    page.toggleSwapMode();
    tick(180);
    expect(asked().types).toEqual(['Land']);
    expect(refresh()).toBe(1);
    fixture.destroy();
  }));

  it('keeps each change and forgets on Clear all', () => {
    show(store, pagedCollection());
    const { page } = open();
    page.filters.query = 'elf';
    page.onFiltersChanged();
    expect(kept().query).toBe('elf');
    page.filters.clearFilters();
    page.onFiltersChanged();
    expect(sessionStorage.length).toBe(1);
  });

  it('forgets a location deleted while the binder is open', () => {
    keep((f) => (f.location = 'box-1'));
    const { page } = open();
    page.locationRemoved('box-1');
    expect(kept().location).toBe('');
  });

  it('loads the location names a kept location chip needs', () => {
    keep((f) => (f.location = 'box-1'));
    const { fixture } = open();
    const locations = fixture.debugElement.injector.get(BinderLocations);
    const load = spyOn(locations, 'load');
    show(store, pagedCollection());
    fixture.detectChanges();
    expect(load).toHaveBeenCalled();
  });

  it('drops a set the binder no longer has and reads the page again', fakeAsync(() => {
    keep((f) => {
      f.selectSet('zen');
      f.toggleType('Land');
    });
    const choices = new Subject<CollectionChoices>();
    stubs.collectionApi.filterChoices.and.returnValue(choices);
    const { fixture, page } = open();
    expect(stubs.collectionApi.filterChoices).toHaveBeenCalledOnceWith('col-1', '');
    show(store, pagedCollection());
    choices.next({ types: [], tags: [], set: [{ code: 'm11', name: 'Magic 2011' }] });
    tick(180);
    expect(page.filters.set).toBeNull();
    expect(kept().set).toBeNull();
    expect(asked()).toEqual(jasmine.objectContaining({ set: null, types: ['Land'] }));
    expect(refresh()).toBe(1);
    fixture.destroy();
  }));

  it('leaves a set the binder has, and asks for no choices when none is named', () => {
    keep((f) => f.selectSet('m11'));
    stubs.collectionApi.filterChoices.and.returnValue(
      of({ types: [], tags: [], set: [{ code: 'm11', name: 'Magic 2011' }] }),
    );
    expect(open().page.filters.set).toBe('m11');
    stubs.collectionApi.filterChoices.calls.reset();
    keep((f) => f.toggleType('Land'));
    open();
    expect(stubs.collectionApi.filterChoices).not.toHaveBeenCalled();
  });

  const failed = (status: number, id = 'col-1') =>
    actions.next(CollectionActions.loadCollectionFailure({ id, status }));

  it('forgets what was kept when the server refuses the first read, and reads all', () => {
    keep((f) => (f.query = '('));
    const { page } = open();
    dispatch.calls.reset();
    failed(400);
    expect(page.filters.query).toBe('');
    expect(sessionStorage.length).toBe(1);
    expect(asked().query).toBeUndefined();
    expect(dispatch.calls.allArgs()).toContain([CollectionActions.loadCollection({ id: 'col-1' })]);
    // Nothing is left to drop: a second refusal stays an error, with no loop.
    dispatch.calls.reset();
    failed(400);
    expect(reads(CollectionActions.loadCollection.type)).toBe(0);
  });

  it('keeps the filters through a failure that is not a refusal of them', () => {
    keep((f) => (f.query = 'elf'));
    const { page } = open();
    dispatch.calls.reset();
    failed(500);
    failed(400, 'col-2');
    expect(page.filters.query).toBe('elf');
    expect(reads(CollectionActions.loadCollection.type)).toBe(0);
  });

  const answerLate = () => {
    const answer = new Subject<UserPreferences>();
    stubs.preferencesApi.load.and.returnValue(answer);
    return answer;
  };

  it('plans no filtered read while Build, known on this device, waits for the account', fakeAsync(() => {
    keep((f) => f.toggleType('Land'));
    stubs.preferencesApi.cached.and.returnValue({ collectionSwapMode: true });
    const answer = answerLate();
    const { fixture, page } = open();
    show(store, pagedCollection([makeCollectionCard()]));
    fixture.detectChanges();
    tick(180);
    answer.next({ collectionSwapMode: true });
    tick(180);
    expect(refresh()).toBe(0);
    expect(asked().types).toEqual([]);
    expect(page.swapMode).toBeTrue();
    fixture.destroy();
  }));

  it('cancels the waiting filtered read when the account turns Build on', fakeAsync(() => {
    keep((f) => f.toggleType('Land'));
    // Preferences that change the query, so a filtered read is waiting when Build turns on.
    stubs.preferencesApi.cached.and.returnValue({ collectionGroup: 'type' });
    const answer = answerLate();
    const { fixture } = open();
    show(store, pagedCollection([makeCollectionCard()]));
    fixture.detectChanges();
    answer.next({ collectionSwapMode: true });
    tick(180);
    expect(asked().types).toEqual([]);
    expect(refresh()).toBe(1);
    fixture.destroy();
  }));

  it('replaces a filtered first read still in flight when the account turns Build on', fakeAsync(() => {
    keep((f) => f.toggleType('Land'));
    const answer = answerLate();
    const { fixture } = open();
    dispatch.calls.reset();
    answer.next({ collectionSwapMode: true });
    expect(asked().types).toEqual([]);
    expect(dispatch.calls.allArgs()).toContain([CollectionActions.loadCollection({ id: 'col-1' })]);
    fixture.destroy();
  }));

  it('closes Build’s search panel when the account says Build is off after all', fakeAsync(() => {
    keep((f) => f.toggleType('Land'));
    stubs.preferencesApi.cached.and.returnValue({ collectionSwapMode: true });
    const answer = answerLate();
    const { fixture, page } = open();
    expect(page.showSearchPanel).toBeTrue();
    show(store, pagedCollection([makeCollectionCard()]));
    answer.next({ collectionSwapMode: false });
    tick(180);
    expect(page.showSearchPanel).toBeFalse();
    expect(asked().types).toEqual(['Land']);
    expect(refresh()).toBe(1);
    fixture.destroy();
  }));

  const plain = () => pagedCollection([makeCollectionCard()]);
  const clearButton = (el: HTMLElement) =>
    el.querySelector<HTMLButtonElement>('app-load-error .le-second');

  const notice = () => TestBed.inject(OfflineNoticeService);
  /** What a page that arrives tells the component. */
  const arrived = () =>
    actions.next(CollectionActions.loadCollectionSuccess({ collection: plain() }));

  /** A first read with kept filters that failed, with the plain page saved on this device. */
  function failedOpen(status: number, cutOff = true, saved = plain()) {
    keep((f) => f.toggleType('Land'));
    stubs.collectionApi.savedFirstPage.and.returnValue(of(saved));
    const opened = open();
    dispatch.calls.reset();
    // As the store does, a dispatched page reaches the component before the dispatch returns.
    dispatch.and.callFake(((action: Action) => {
      if (action.type === CollectionActions.loadCollectionSuccess.type) actions.next(action);
    }) as never);
    if (cutOff) notice().serverUnreachable();
    actions.next(CollectionActions.loadCollectionFailure({ id: 'col-1', status }));
    return opened;
  }

  for (const [name, status] of [
    ['no connection', 0],
    ['a proxy in front of a stopped server', 502],
  ] as const) {
    it(`shows the saved plain page, said to be unfiltered, with ${name}`, () => {
      const { fixture, page } = failedOpen(status);
      expect(dispatch.calls.allArgs()).toEqual([
        [CollectionActions.loadCollectionSuccess({ collection: plain() })],
      ]);
      show(store, plain());
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;
      const line = el.querySelector('app-load-error.stale-rows')!;
      expect(line.querySelector('.empty-sub')!.textContent!.trim()).toContain(
        'Showing your saved copy, without your filters, search or sort.',
      );
      expect(line.querySelector('.le-action')!.textContent!.trim()).toBe('Try again');
      expect(clearButton(el)!.textContent!.trim()).toBe('Clear filters');
      // The choices are kept: only the reader takes them off.
      expect([...page.filters.types]).toEqual(['Land']);
      expect([...kept().types]).toEqual(['Land']);
    });
  }

  for (const [name, status, cutOff] of [
    ['429', 429, false],
    ['500', 500, false],
    ['a timeout while the server answers', 0, false],
    ['429 with the line still up', 429, true],
  ] as const) {
    it(`shows no saved copy after ${name}: the error offers Try again and Clear filters`, () => {
      const { fixture } = failedOpen(status, cutOff);
      expect(stubs.collectionApi.savedFirstPage).not.toHaveBeenCalled();
      expect(dispatch.calls.allArgs()).toEqual([]);
      store.setState({
        collection: {
          ...INITIAL_STATE.collection,
          activeCollection: null,
          detailError: { id: 'col-1', status },
        },
      });
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('app-load-error .le-action')!.textContent!.trim()).toBe('Try again');
      expect(clearButton(el)!.textContent!.trim()).toBe('Clear filters');
    });
  }

  it('keeps changes off on a saved copy until a page is really read', fakeAsync(() => {
    const { fixture, page } = failedOpen(0);
    show(store, plain());
    dispatch.calls.reset();
    // Something else is answered: the server is back, but these rows are still the old ones.
    notice().reachedServer();
    expect(page.offline()).toBeTrue();
    fixture.detectChanges();
    tick();
    // So the page is read again by itself.
    expect(refresh()).toBe(1);
    expect(page.offline()).toBeTrue();
    notice().reachedServer();
    arrived();
    expect(page.offline()).toBeFalse();
    fixture.destroy();
    flush();
  }));

  it('keeps changes off on a saved copy of the plain page, with nothing kept', () => {
    const { page } = open();
    notice().serverUnreachable();
    arrived();
    notice().reachedServer();
    expect(page.offline()).toBeTrue();
  });

  it('files the filters under the account the page shows, not one another tab signed in', () => {
    const token = sessionStorage.getItem('auth_token');
    store.setState({
      collection: { ...INITIAL_STATE.collection, activeCollection: null },
      auth: { token },
    });
    const { page } = open();
    signedInAs('bob');
    page.filters.query = 'elf';
    page.onFiltersChanged();
    const keys = Object.keys(sessionStorage).filter((k) => k.includes('.binder.'));
    expect(keys).toEqual(['compleat.filters.v1.ann.binder.col-1']);
  });

  it('puts no saved copy up once the server has answered while it was being read', () => {
    keep((f) => f.toggleType('Land'));
    const copy = new Subject<CollectionDetailDto>();
    stubs.collectionApi.savedFirstPage.and.returnValue(copy);
    const { fixture, page } = open();
    dispatch.calls.reset();
    notice().serverUnreachable();
    store.setState({
      collection: {
        ...INITIAL_STATE.collection,
        activeCollection: null,
        detailError: { id: 'col-1', status: 0 },
      },
    });
    failed(0);
    notice().reachedServer();
    copy.next(plain());
    fixture.detectChanges();
    expect(dispatch.calls.allArgs()).toEqual([]);
    expect(page.offline()).toBeFalse();
    // The failed read is still said, with its ways on.
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('app-load-error .le-action')!.textContent!.trim()).toBe('Try again');
    expect(clearButton(el)!.textContent!.trim()).toBe('Clear filters');
    fixture.destroy();
  });

  it('takes the hold off when the binder is left, and no more than that', () => {
    const first = failedOpen(0);
    first.fixture.destroy();
    expect(notice().offline()).withContext('nothing answered yet').toBeTrue();
    notice().reachedServer();
    expect(notice().offline()).toBeFalse();

    const second = failedOpen(0);
    // Lost again straight after a return: only the server check lowers the line now.
    notice().reachedServer(true);
    second.fixture.destroy();
    expect(notice().offline()).toBeFalse();
  });

  it('says in Build that the list is a saved copy, with its steppers off', fakeAsync(() => {
    stubs.preferencesApi.cached.and.returnValue({ collectionSwapMode: true });
    stubs.preferencesApi.load.and.returnValue(of({ collectionSwapMode: true }));
    const { fixture } = open();
    const el = fixture.nativeElement as HTMLElement;
    notice().serverUnreachable();
    show(store, plain());
    arrived();
    fixture.detectChanges();
    expect(el.querySelector('.side-saved')!.textContent!.trim()).toBe(
      'Saved copy. Changes won’t save.',
    );
    expect(el.querySelector<HTMLButtonElement>('.row-inc')!.disabled).toBeTrue();
    expect(el.querySelector<HTMLButtonElement>('.row-dec')!.disabled).toBeTrue();
    notice().reachedServer();
    arrived();
    fixture.detectChanges();
    expect(el.querySelector('.side-saved')).toBeNull();
    expect(el.querySelector<HTMLButtonElement>('.row-inc')!.disabled).toBeFalse();
    fixture.destroy();
    flush();
  }));

  it('takes the filters off from a saved copy of an empty binder, which has no filter bar', () => {
    const empty = pagedCollection();
    const { fixture, page } = failedOpen(0, true, empty);
    show(store, empty);
    fixture.detectChanges();
    expect(page.gridFilters).toBeUndefined();
    dispatch.calls.reset();
    clearButton(fixture.nativeElement)!.click();
    expect(page.filters.types.size).toBe(0);
    expect(dispatch.calls.allArgs()).toContain([CollectionActions.loadCollection({ id: 'col-1' })]);
    fixture.destroy();
  });

  it('says it dropped filters the server refused, and keeps the sort', async () => {
    keep((f) => {
      f.query = '(';
      f.sort = 'cmc';
      f.sortDir = 'desc';
    });
    const { page } = open();
    dispatch.calls.reset();
    failed(400);
    expect(page.filters.query).toBe('');
    expect([kept().sort, kept().sortDir]).toEqual(['cmc', 'desc']);
    expect(page.filters.sort).toBe('cmc');
    const shown = await firstValueFrom(TestBed.inject(ToastService).toasts$);
    expect(shown.map((t) => t.message)).toEqual(['Your filters didn’t work and were cleared.']);
  });

  it('goes on saying so after a failed Try again, and stops once a page is read', fakeAsync(() => {
    const { fixture, page } = failedOpen(0);
    show(store, plain());
    tick(180);
    page.paging.retry();
    tick(180);
    actions.next(
      CollectionActions.refreshCollectionFailure({ id: 'col-1', status: 500, queryNotice: null }),
    );
    expect(page.staleMessage).toContain('without your filters');
    arrived();
    expect(page.savedUnfiltered).toBeFalse();
    fixture.destroy();
  }));

  it('does not call the saved copy unfiltered once nothing is chosen', () => {
    const { page } = failedOpen(0);
    page.filters.clearFilters();
    expect(page.savedUnfiltered).toBeFalse();
    page.filters.sort = 'cmc';
    expect(page.savedUnfiltered).toBeTrue();
  });

  it('offers Clear filters on the error panel when nothing is saved, and reads all', () => {
    keep((f) => f.toggleType('Land'));
    const { fixture, page } = open();
    store.setState({
      collection: {
        ...INITIAL_STATE.collection,
        activeCollection: null,
        detailError: { id: 'col-1', status: 500 },
      },
    });
    failed(500);
    fixture.detectChanges();
    dispatch.calls.reset();
    clearButton(fixture.nativeElement)!.click();
    expect(page.filters.types.size).toBe(0);
    expect(sessionStorage.length).toBe(1);
    expect(asked().types).toBeUndefined();
    expect(dispatch.calls.allArgs()).toContain([CollectionActions.loadCollection({ id: 'col-1' })]);
    fixture.destroy();
  });

  it('looks for no saved copy when the binder is gone, or nothing was kept', () => {
    keep((f) => f.toggleType('Land'));
    open();
    failed(404);
    failed(500, 'col-2');
    expect(stubs.collectionApi.savedFirstPage).not.toHaveBeenCalled();
    sessionStorage.removeItem(Object.keys(sessionStorage).find((k) => k.includes('.binder.'))!);
    open();
    stubs.collectionApi.savedFirstPage.calls.reset();
    notice().serverUnreachable();
    failed(0);
    // The first page is still listening: it alone asks.
    expect(stubs.collectionApi.savedFirstPage).toHaveBeenCalledTimes(1);
  });
});
