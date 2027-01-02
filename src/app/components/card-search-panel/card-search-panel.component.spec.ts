import { HttpErrorResponse, HttpHeaders, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ChangeDetectorRef, Component, NgZone, signal } from '@angular/core';
import { provideMockStore } from '@ngrx/store/testing';
import { Action } from '@ngrx/store';
import { Actions } from '@ngrx/effects';
import { CollectionActions } from '../../store/collection/collection.actions';
import { BreakpointsService } from '../../shared/breakpoints.service';
import { TestBed, ComponentFixture, fakeAsync, flush, tick } from '@angular/core/testing';
import { CommonModule } from '@angular/common';
import { ReactiveFormsModule, FormsModule } from '@angular/forms';
import { NEVER, Observable, of, Subject, throwError } from 'rxjs';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { tap } from 'rxjs/operators';
import { CardSearchPanelComponent, setMenuPlacement } from './card-search-panel.component';
import { searchFailure } from './search-failure';
import { CardApiService } from '../../services/card-api.service';
import { PrintingsService } from '../../services/printings.service';
import { CardModalComponent } from '../card-modal/card-modal.component';
import { CollectionOwnershipService } from '../../services/collection-ownership.service';
import { mountStyled, setPointer, styledFrame } from '../../testing/styled-frame';
import { makeCard } from '../../testing/test-factories';
import { CardDto, CardType, CollectionCardDto } from '../../models/card.models';
import { PrintingDto } from '../../models/collection.models';

/**
 * A stateful PrintingsService double with the real cache semantics: `get` serves the
 * cache without touching `fetch`, so tests can assert what actually hit the network.
 */
class PrintingsStub {
  private cache = new Map<string, PrintingDto[]>();
  fetch = jasmine.createSpy('fetch').and.callFake(() => of([] as PrintingDto[]));

  seed(oracleId: string, printings: PrintingDto[]): void {
    this.cache.set(oracleId, printings);
  }

  cached(oracleId: string): PrintingDto[] | null {
    return this.cache.get(oracleId) ?? null;
  }

  has(oracleId: string): boolean {
    return this.cache.has(oracleId);
  }

  failure(): { message: string } | null {
    return null;
  }

  get(oracleId: string): Observable<PrintingDto[]> {
    const hit = this.cache.get(oracleId);
    if (hit) return of(hit);
    return (this.fetch(oracleId) as Observable<PrintingDto[]>).pipe(
      tap((p) => this.cache.set(oracleId, p)),
    );
  }
}

function makeCards(n: number): CardDto[] {
  return Array.from({ length: n }, (_, i) =>
    makeCard({ cardId: `card-${i}`, oracleId: `oracle-${i}`, name: `Card ${i}` }),
  );
}

function makePrinting(scryfallId: string, setCode = 'lea'): PrintingDto {
  return {
    scryfallId,
    setCode,
    setName: 'Alpha',
    collectorNumber: '1',
    imageUriSmall: null,
    imageUriNormal: null,
    imageUriLarge: null,
    imageUriNormalBack: null,
    oracleText: null,
    flavorText: null,
    artist: null,
    manaCost: null,
  };
}

// ── helpers ──────────────────────────────────────────────────────────────────

function buildModule(
  gameApi: jasmine.SpyObj<CardApiService>,
  printings: PrintingsStub,
  answers: Observable<Action> = NEVER,
) {
  return TestBed.configureTestingModule({
    imports: [CardSearchPanelComponent, CommonModule, ReactiveFormsModule, FormsModule],
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideNoopAnimations(),
      { provide: CardApiService, useValue: gameApi },
      { provide: PrintingsService, useValue: printings },
      // The store's answers to a collection's writes (MtgEngine#637).
      { provide: Actions, useValue: new Actions(answers) },
    ],
  })
    .overrideComponent(CardSearchPanelComponent, {
      remove: { imports: [CardModalComponent] },
    })
    .compileComponents();
}

function makeSpies() {
  const gameApi = jasmine.createSpyObj<CardApiService>('CardApiService', [
    'searchCards',
    'getSets',
  ]);
  gameApi.searchCards.and.returnValue(of([]));
  gameApi.getSets.and.returnValue(of([]));
  const printings = new PrintingsStub();
  return { gameApi, printings };
}

describe('Add Cards color mode', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CardSearchPanelComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideNoopAnimations(),
        provideMockStore(),
        { provide: PrintingsService, useValue: new PrintingsStub() },
      ],
    }).compileComponents();
  });

  for (const sets of [true, false]) {
    it(
      'retries Add Cards ' + (sets ? 'sets' : 'the next page') + ' with the same filters',
      fakeAsync(() => {
        const http = TestBed.inject(HttpTestingController);
        const fixture = TestBed.createComponent(CardSearchPanelComponent);
        const panel = fixture.componentInstance;
        panel.toggleColor('G');
        initComponent(fixture);
        const host: HTMLElement = fixture.nativeElement;
        const list = http.expectOne((r) => r.url.endsWith('/sets'));
        const page = () => http.expectOne((r) => r.url.endsWith('/search'));
        page().flush(sets ? [] : makeCards(panel.PAGE_SIZE));
        if (sets) host.querySelector<HTMLButtonElement>('.set-trigger')!.click();
        else {
          list.flush([]);
          panel.loadMore();
        }
        const failed = sets ? list : page();
        failed.flush('', { status: 503, statusText: 'Unavailable' });
        fixture.detectChanges();
        expect(host.textContent).toContain(sets ? "Sets didn't load" : "More cards didn't load");
        expect(host.textContent).not.toContain('No sets to show');
        host.querySelector<HTMLButtonElement>('app-load-error button')!.click();
        tick(400);
        http.expectOne(failed.request.urlWithParams).flush([]);
        fixture.detectChanges();
        expect(host.querySelector('app-load-error')).toBeNull();
        if (sets) expect(host.textContent).toContain('No sets to show');
        else {
          expect(panel.results.length).toBe(panel.PAGE_SIZE);
          expect(panel.hasMore).toBeFalse();
        }
        http.verify();
      }),
    );
  }

  it('refreshes sets and search on mode changes, carries it to more pages and keeps commander picks legacy', fakeAsync(() => {
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(CardSearchPanelComponent);
    fixture.componentInstance.toggleColor('G');
    initComponent(fixture);
    const check = (mode: string | null, more = false) => {
      for (const path of more ? ['search'] : ['sets', 'search']) {
        const req = http.expectOne((r) => r.url.endsWith('/cards/' + path));
        expect(req.request.params.get('q')).toContain('c:g');
        expect(req.request.params.get('colorMode')).toBe(mode);
        if (path === 'search')
          expect(req.request.params.get('offset')).toBe(
            more ? String(fixture.componentInstance.PAGE_SIZE) : '0',
          );
        req.flush([]);
      }
    };
    check('includes');
    fixture.detectChanges();
    const options = fixture.nativeElement.querySelectorAll('[aria-label="Color matching"] button');
    expect(options.length).toBe(3);
    options[2].click();
    tick(400);
    check('exactly');
    fixture.componentInstance.loadMore();
    check('exactly', true);
    fixture.componentRef.setInput('commanderFilter', true);
    fixture.detectChanges();
    tick(400);
    check(null);
    expect(fixture.nativeElement.querySelector('[aria-label="Color matching"]')).toBeNull();
    http.verify();
  }));
});

/** Init component inside fakeAsync, flush the initial empty-query debounce. */
function initComponent(fixture: ComponentFixture<CardSearchPanelComponent>): void {
  fixture.detectChanges(); // triggers ngOnInit inside fakeAsync zone
  tick(400); // flush the initial empty-query debounce (returns of(null))
}

describe('CardSearchPanelComponent — watching the page', () => {
  beforeEach(async () => {
    const { gameApi, printings } = makeSpies();
    await buildModule(gameApi, printings);
  });

  afterEach(() => TestBed.resetTestingModule());

  it('runs no change detection for a wheel, touch move or focus on the page', async () => {
    const fixture = TestBed.createComponent(CardSearchPanelComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const zone = TestBed.inject(NgZone);
    let turns = 0;
    const watching = zone.onUnstable.subscribe(() => turns++);
    const act = () =>
      zone.runOutsideAngular(() => {
        for (const type of ['wheel', 'touchmove', 'focusin'])
          document.body.dispatchEvent(new Event(type, { bubbles: true }));
      });

    act();
    expect(turns).toBe(0);

    // Nor while a typed search is waiting in binder Build.
    zone.run(() => {
      fixture.componentInstance.collectionId = 'col-1';
      fixture.componentInstance.boardMode = true;
      fixture.componentInstance.searchText.setValue('sol');
    });
    turns = 0;
    act();
    expect(turns).toBe(0);
    watching.unsubscribe();
  });
});

// ── Search flags (toggle state) ───────────────────────────────────────────────

describe('CardSearchPanelComponent — search flags (state)', () => {
  let component: CardSearchPanelComponent;

  beforeEach(async () => {
    const { gameApi, printings } = makeSpies();
    await buildModule(gameApi, printings);
    component = TestBed.createComponent(CardSearchPanelComponent).componentInstance;
  });

  afterEach(() => TestBed.resetTestingModule());

  it('keeps its room for an answer until the field is empty', () => {
    expect(component.hasAnswer).toBeFalse();
    component.searchText.setValue('t:landc:r');
    component.searched = true;
    expect(component.hasAnswer).toBeTrue();
    // The key after a refused search: no rows yet, but the panes must not move.
    component.searched = false;
    component.searchText.setValue('t:landc:');
    expect(component.hasAnswer).toBeTrue();
    component.searchText.setValue('  ');
    expect(component.hasAnswer).toBeFalse();
    // Emptied after a refusal: the next words get no room before their search.
    component.searched = false;
    component.searchText.setValue('x');
    expect(component.hasAnswer).toBeFalse();
  });

  it('preserves etched finish and language when adding from search', () => {
    component.searchSelectedScryfallId.set('o', 'p');
    component.addLanguage = 'ja';
    const emit = spyOn(component.cardAdd, 'emit');
    component.addCard(makeCard({ oracleId: 'o' }), undefined, 'etched');
    expect(emit).toHaveBeenCalledWith(
      jasmine.objectContaining({ etched: true, foil: false, language: 'ja', scryfallId: 'p' }),
    );
  });
  it('shows quantities and adds copies in the selected language', () => {
    component.ownedCards = [
      {
        id: 'english',
        oracleId: 'o',
        scryfallId: 'p',
        language: 'en',
        quantity: 2,
        quantityFoil: 0,
        notes: null,
        addedAt: '',
        cardDetails: null,
      },
      {
        id: 'japanese',
        oracleId: 'o',
        scryfallId: 'p',
        language: 'ja',
        quantity: 4,
        quantityFoil: 0,
        notes: null,
        addedAt: '',
        cardDetails: null,
      },
    ] as CollectionCardDto[];
    component.addLanguage = 'ja';
    component.searchSelectedScryfallId.set('o', 'p');
    expect(component.ownedEntry('o')?.id).toBe('japanese');
    const emit = spyOn(component.cardAdd, 'emit');
    component.addCard(makeCard({ oracleId: 'o' }));
    expect(emit).toHaveBeenCalledWith(jasmine.objectContaining({ language: 'ja' }));
  });
  it('defaults matchCase, matchWord, useRegex to false', () => {
    expect(component.matchCase).toBeFalse();
    expect(component.matchWord).toBeFalse();
    expect(component.useRegex).toBeFalse();
  });

  it('toggleMatchCase flips matchCase', () => {
    component.toggleMatchCase();
    expect(component.matchCase).toBeTrue();
    component.toggleMatchCase();
    expect(component.matchCase).toBeFalse();
  });

  it('toggleMatchWord flips matchWord', () => {
    component.toggleMatchWord();
    expect(component.matchWord).toBeTrue();
    component.toggleMatchWord();
    expect(component.matchWord).toBeFalse();
  });

  it('toggleUseRegex flips useRegex', () => {
    component.toggleUseRegex();
    expect(component.useRegex).toBeTrue();
    component.toggleUseRegex();
    expect(component.useRegex).toBeFalse();
  });
});

// ── Search flags (passed to API) ──────────────────────────────────────────────

describe('CardSearchPanelComponent — search flags (API args)', () => {
  let fixture: ComponentFixture<CardSearchPanelComponent>;
  let component: CardSearchPanelComponent;
  let gameApi: jasmine.SpyObj<CardApiService>;

  beforeEach(async () => {
    const spies = makeSpies();
    gameApi = spies.gameApi;
    await buildModule(gameApi, spies.printings);
    fixture = TestBed.createComponent(CardSearchPanelComponent);
    component = fixture.componentInstance;
  });

  afterEach(() => TestBed.resetTestingModule());

  it('requests sets once per distinct color mode after the debounce', fakeAsync(() => {
    component.toggleColor('G');
    initComponent(fixture);
    expect(gameApi.getSets.calls.allArgs()).toEqual([['c:g', 'includes']]);

    component.setColorMode('only');
    tick(349);
    expect(gameApi.getSets.calls.count()).toBe(1);
    tick(1);
    expect(gameApi.getSets.calls.allArgs()).toEqual([
      ['c:g', 'includes'],
      ['c:g', 'only'],
    ]);
    component.setColorMode('only');
    tick(400);
    expect(gameApi.getSets.calls.count()).toBe(2);
    component.clearFilters();
    tick(400);
    expect(gameApi.getSets.calls.mostRecent().args).toEqual([undefined, undefined]);
  }));

  it('requests all sets without a query on an empty search and after a reset', fakeAsync(() => {
    initComponent(fixture);
    expect(gameApi.getSets.calls.allArgs()).toEqual([[undefined, undefined]]);
    component.searchText.setValue('rat');
    tick(400);
    component.searchText.reset();
    tick(400);
    expect(gameApi.getSets.calls.allArgs()).toEqual([
      [undefined, undefined],
      ['(name:"rat" or o:"rat")', undefined],
      [undefined, undefined],
    ]);
  }));

  it('replaces stale sets with a retry on failure and repopulates on a new query', fakeAsync(() => {
    const alpha = { code: 'lea', name: 'Alpha', cardCount: 1, releasedAt: null };
    const beta = { ...alpha, code: 'leb', name: 'Beta' };
    gameApi.getSets.and.returnValues(
      of([alpha]),
      throwError(() => new Error('Offline')),
      of([beta]),
    );
    initComponent(fixture);
    component.openSetDrop();
    const options = () => {
      fixture.detectChanges();
      const root: HTMLElement = fixture.nativeElement;
      return Array.from(root.querySelectorAll('.set-opt-name'), (el) => el.textContent);
    };
    expect(options()).toEqual(['Alpha']);
    component.searchText.setValue('rat');
    tick(400);
    expect(options()).toEqual([]);
    expect(fixture.nativeElement.querySelector('.set-no-results')).toBeNull();
    expect(fixture.nativeElement.querySelector('.set-list').textContent).toContain(
      "Sets didn't load",
    );
    component.searchText.setValue('elf');
    tick(400);
    expect(options()).toEqual(['Beta']);
  }));

  it('passes matchCase=true to searchCards when flag is active', fakeAsync(() => {
    initComponent(fixture);
    component.matchCase = true;
    component.searchText.setValue('rat');
    tick(400);

    const args = gameApi.searchCards.calls.mostRecent().args;
    expect(args[5]).toBeTrue(); // matchCase
    expect(args[6]).toBeFalse(); // matchWord
    expect(args[7]).toBeFalse(); // useRegex
  }));

  it('passes matchWord=true to searchCards when flag is active', fakeAsync(() => {
    initComponent(fixture);
    component.matchWord = true;
    component.searchText.setValue('rat');
    tick(400);

    const args = gameApi.searchCards.calls.mostRecent().args;
    expect(args[5]).toBeFalse();
    expect(args[6]).toBeTrue();
    expect(args[7]).toBeFalse();
  }));

  it('passes useRegex=true to searchCards when flag is active', fakeAsync(() => {
    initComponent(fixture);
    component.useRegex = true;
    component.searchText.setValue('^Rat');
    tick(400);

    const args = gameApi.searchCards.calls.mostRecent().args;
    expect(args[5]).toBeFalse();
    expect(args[6]).toBeFalse();
    expect(args[7]).toBeTrue();
  }));

  it('passes all flags false when none active', fakeAsync(() => {
    initComponent(fixture);
    component.searchText.setValue('bolt');
    tick(400);

    const args = gameApi.searchCards.calls.mostRecent().args;
    expect(args[5]).toBeFalse();
    expect(args[6]).toBeFalse();
    expect(args[7]).toBeFalse();
  }));
});

// ── Pagination ────────────────────────────────────────────────────────────────

describe('Find Commander', () => {
  let component: CardSearchPanelComponent;
  let fixture: ComponentFixture<CardSearchPanelComponent>;
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideNoopAnimations()],
    });
    fixture = TestBed.createComponent(CardSearchPanelComponent);
    component = fixture.componentInstance;
    component.isDeckContext = true;
    http = TestBed.inject(HttpTestingController);
  });

  it('shows Brawl copy and pool warnings in the Add cards result', fakeAsync(() => {
    const card = makeCard({ legalities: { standardbrawl: 'not_legal' } });
    component.deckFormat = 'brawl';
    component.isOpen = true;
    component.deckCards = [
      {
        oracleId: card.oracleId,
        quantity: 1,
        quantityFoil: 0,
        cardDetails: card,
      } as CollectionCardDto,
    ];
    component.ruleDeck = { cards: component.deckCards, format: 'brawl', commanderOracleId: null };
    initComponent(fixture);
    component.results = [card];
    fixture.detectChanges();
    const badges = fixture.nativeElement.querySelectorAll(
      '.violation-badge app-rule-words span',
    ) as NodeListOf<HTMLElement>;
    expect(Array.from(badges, (b) => b.textContent?.trim())).toEqual([
      'Not legal',
      'Limit reached',
    ]);
    expect(Array.from(badges, (b) => b.classList.contains('is-limit'))).toEqual([false, true]);
    // Two reasons read as two, never run together.
    expect(
      fixture.nativeElement.querySelector('.violation-badge').textContent.replace(/\s+/g, ' '),
    ).toContain('Not legal · Limit reached');
    // Laid out on its own, so the width of the line is the only thing that changes.
    const words = badges[0].parentElement!.cloneNode(true) as HTMLElement;
    document.body.appendChild(words);
    words.style.cssText = 'display:block;width:max-content';
    const spans = Array.from(words.querySelectorAll('span'));
    const one = spans[1].offsetHeight;
    const wide = Math.ceil(spans[1].getBoundingClientRect().width);
    // Room for the longer reason alone: the line breaks between the two, inside neither.
    words.style.width = `${wide + 1}px`;
    expect(spans.map((span) => span.offsetHeight)).toEqual([one, one]);
    expect(spans[1].offsetTop).toBeGreaterThan(spans[0].offsetTop);
    // Narrower than the reason itself: it breaks inside rather than run out of its tile.
    const narrow = Math.ceil(wide * 0.75);
    words.style.width = `${narrow}px`;
    expect(spans[1].offsetWidth).toBeLessThanOrEqual(narrow);
    expect(spans[1].offsetHeight).toBeGreaterThan(one);
    words.remove();
    flush();
  }));
  function search(format: string) {
    component.deckFormat = format;
    component.isOpen = true;
    component.commanderFilter = true;
    initComponent(fixture);
    http.expectOne((r) => r.url.endsWith('/cards/sets')).flush([]);
    return (offset: number) => {
      const req = http.expectOne((r) => r.url === '/api/cards/search');
      expect(req.request.params.get('q')).toBe('t:legendary f:' + format);
      expect(req.request.params.get('limit')).toBe('20');
      expect(req.request.params.get('offset')).toBe(String(offset));
      return req;
    };
  }

  for (const format of ['commander', 'brawl']) {
    it(
      'fills sparse pages with marked ' + format + ' cards and keeps older answers usable',
      fakeAsync(() => {
        const legendary = { supertypes: ['Legendary'] };
        const walker = {
          ...makeCard({ ...legendary, oracleId: 'walker', cardTypes: [CardType.Planeswalker] }),
          commanderFormats: ['brawl'],
        };
        const vehicle = {
          ...makeCard({
            ...legendary,
            oracleId: 'ship',
            cardTypes: [CardType.Artifact],
            subtypes: ['Vehicle'],
          }),
          commanderFormats: ['commander', 'brawl'],
        };
        const legacy = makeCard({
          ...legendary,
          oracleId: 'older',
          cardTypes: [CardType.Creature],
        });
        const denied = makeCards(19).map((card) => ({
          ...card,
          ...legendary,
          commanderFormats: [],
        }));
        const page = search(format);
        page(0).flush([walker, ...denied]);
        expect(component.results).toEqual([]);
        page(20).flush([vehicle, legacy]);
        expect(component.results).toEqual(
          format === 'brawl' ? [walker, vehicle, legacy] : [vehicle, legacy],
        );
        expect(component.hasMore).toBeFalse();
        for (const card of component.results)
          http
            .expectOne('/api/cards/' + card.oracleId + '/printings')
            .flush([makePrinting('print-' + card.oracleId)]);
        http.verify();
        const sent: boolean[] = [];
        component.cardAdd.subscribe((event) => sent.push(event.isCommanderEligible));
        component.addCard(vehicle);
        expect(sent).toEqual([true]);
        const transfer = new DataTransfer();
        const button = document.createElement('button');
        button.ondragstart = (e) => component.onDragStart(vehicle, e);
        button.dispatchEvent(new DragEvent('dragstart', { dataTransfer: transfer }));
        expect(transfer.getData('application/x-commander-card')).toBe('1');
      }),
    );
  }

  it('aligns the visible Sort button with the right edge of the commander search field on a phone', fakeAsync(() => {
    search('commander')(0).flush([]);
    fixture.detectChanges();
    styledFrame(375, 667).then((frame) => {
      try {
        setPointer(frame, 'touch');
        const html = frame.doc.documentElement;
        html.style.cssText = '--font-body: "DejaVu Sans"; --font-display: "DejaVu Sans"';
        const pane = mountStyled(frame, 'app-card-search-panel', fixture.nativeElement.innerHTML);
        pane.classList.add('is-open', 'find-commander');
        pane.style.transition = 'none';
        const rect = (selector: string) => pane.querySelector(selector)!.getBoundingClientRect();
        for (const width of [375, 320]) {
          frame.frame.style.width = width + 'px';
          for (const scale of [1, 2]) {
            html.toggleAttribute('data-large-text', scale === 2);
            html.style.setProperty('--text-scale', String(scale));
            const field = rect('.tools input'),
              sort = rect('.tools .sort button');
            expect(field.width).toBeGreaterThan(200);
            expect(sort.right)
              .withContext(width + ' at ' + scale)
              .toBeCloseTo(field.right, 0);
            expect(rect('.tools .filters').left).toBeCloseTo(field.left, 0);
          }
        }
      } finally {
        frame.frame.remove();
      }
    });
    flush();
  }));
  it('names only eligible commanders in the count and offers commander types', fakeAsync(() => {
    search('commander')(0).flush([]);
    component.results = [makeCard()];
    component.hasMore = false;
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const count = () => root.querySelector('.results-count')?.textContent?.trim();
    expect(count()).toBe('1 commander');
    component.results = [makeCard(), makeCard({ oracleId: 'another' })];
    component.hasMore = true;
    fixture.debugElement.injector.get(ChangeDetectorRef).markForCheck();
    fixture.detectChanges();
    expect(count()).toBe('2 commanders shown');
    component.hasMore = false;
    fixture.debugElement.injector.get(ChangeDetectorRef).markForCheck();
    fixture.detectChanges();
    expect(count()).toBe('2 commanders');
    expect(root.querySelector('.tools .filters')).toBeTruthy();
    expect(root.querySelector('.panel-filters')).toBeNull();
    tick();
  }));
  it('stops when a server repeats an unmarked page', fakeAsync(() => {
    const page = makeCards(20).map((card) => ({ ...card, commanderFormats: [] }));
    const read = search('commander');
    read(0).flush(page);
    read(20).flush(page);
    http.verify();
    expect(component.results).toEqual([]);
    expect(component.hasMore).toBeFalse();
    expect(component.loading).toBeFalse();
  }));
});

describe('CardSearchPanelComponent — pagination', () => {
  let fixture: ComponentFixture<CardSearchPanelComponent>;
  let component: CardSearchPanelComponent;
  let gameApi: jasmine.SpyObj<CardApiService>;

  beforeEach(async () => {
    const spies = makeSpies();
    gameApi = spies.gameApi;
    // A collection's panel listens to the store for the answers to its adds.
    TestBed.configureTestingModule({ providers: [provideMockStore()] });
    await buildModule(gameApi, spies.printings);
    fixture = TestBed.createComponent(CardSearchPanelComponent);
    component = fixture.componentInstance;
  });

  afterEach(() => TestBed.resetTestingModule());

  it('cancels a pending first page on close and pages the reopened search', fakeAsync(() => {
    component.isOpen = true;
    initComponent(fixture);
    const pending = new Subject<ReturnType<typeof makeCards>>();
    const page = makeCards(component.PAGE_SIZE);
    const last = makeCard({ oracleId: 'last' });
    gameApi.searchCards.and.returnValues(pending, of(page), of([last]));
    component.searchText.setValue('old');
    tick(350);
    expect(pending.observed).toBeTrue();
    component.isOpen = false;
    expect(pending.observed).toBeFalse();
    pending.next(page);
    expect(component.results).toEqual([]);
    expect(component.hasMore).toBeFalse();
    expect(component.loading).toBeFalse();

    component.isOpen = true;
    component.searchText.setValue('new');
    tick(350);
    expect(component.results).toEqual(page);
    expect(component.hasMore).toBeTrue();
    component.loadMore();
    expect(gameApi.searchCards.calls.mostRecent().args.slice(0, 3)).toEqual([
      '(name:"new" or o:"new")',
      20,
      20,
    ]);
    expect(component.results).toEqual([...page, last]);
    expect(component.hasMore).toBeFalse();
  }));

  it('runs the same search again when reopened within the debounce', fakeAsync(() => {
    component.isOpen = true;
    initComponent(fixture);
    const fresh = makeCard({ oracleId: 'fresh' });
    gameApi.searchCards.and.returnValues(of(makeCards(20)), of([fresh]));
    component.searchText.setValue('bolt');
    tick(350);
    component.isOpen = false;
    expect(component.hasMore).toBeFalse();
    component.isOpen = true;
    component.searchText.setValue('bolt');
    tick(349);
    expect(component.results).toEqual([]);
    tick(1);
    expect(gameApi.searchCards.calls.count()).toBe(2);
    expect(gameApi.searchCards.calls.mostRecent().args).toEqual(
      gameApi.searchCards.calls.first().args,
    );
    expect(component.results).toEqual([fresh]);
  }));

  it('asks for nothing after a close with a filter on and words typed, and searches once when reopened (MtgEngine#915)', fakeAsync(() => {
    const printings = TestBed.inject(PrintingsService) as unknown as PrintingsStub;
    component.collectionId = 'col-1';
    component.isOpen = true;
    component.toggleColor('R');
    initComponent(fixture);
    gameApi.searchCards.and.returnValue(of(makeCards(2)));
    component.searchText.setValue('bolt');
    tick(350);
    TestBed.inject(HttpTestingController)
      .match(() => true)
      .forEach((r) => r.flush([]));
    gameApi.searchCards.calls.reset();
    gameApi.getSets.calls.reset();
    printings.fetch.calls.reset();

    component.isOpen = false;
    tick(350);
    expect(gameApi.searchCards).not.toHaveBeenCalled();
    expect(gameApi.getSets).not.toHaveBeenCalled();
    expect(printings.fetch).not.toHaveBeenCalled();
    TestBed.inject(HttpTestingController).expectNone(() => true);

    component.isOpen = true;
    component.searchText.setValue('bolt');
    tick(350);
    expect(gameApi.searchCards.calls.count()).toBe(1);
    expect(component.results.length).toBe(2);
    flush();
  }));

  it('still searches for a commander filter set just before a closed panel opens (MtgEngine#915)', fakeAsync(() => {
    component.isOpen = false;
    initComponent(fixture);
    component.commanderFilter = true;
    tick(350);
    expect(gameApi.searchCards.calls.count()).withContext('never opened').toBe(1);
    component.isOpen = true;
    component.isOpen = false;
    component.commanderFilter = false;
    tick(350);
    gameApi.searchCards.calls.reset();

    component.commanderFilter = true;
    tick(300);
    component.isOpen = true;
    tick(50);
    expect(gameApi.searchCards.calls.count()).withContext('reopened').toBe(1);
    expect(gameApi.searchCards.calls.mostRecent().args[0]).toContain('t:legendary');
  }));

  it('Clear does not search the words it just emptied (MtgEngine#915)', fakeAsync(() => {
    component.isOpen = true;
    initComponent(fixture);
    component.toggleColor('R');
    component.searchText.setValue('bolt');
    tick(350);
    gameApi.searchCards.calls.reset();

    component.clearFilters();
    tick(350);

    expect(gameApi.searchCards).not.toHaveBeenCalled();
    expect(component.searched).toBeFalse();
  }));

  it('cancels an old page when the query changes', fakeAsync(() => {
    initComponent(fixture);
    gameApi.searchCards.and.returnValue(of(makeCards(component.PAGE_SIZE)));
    component.searchText.setValue('old');
    tick(400);
    const oldPage = new Subject<ReturnType<typeof makeCards>>();
    gameApi.searchCards.and.returnValue(oldPage);
    component.loadMore();
    expect(oldPage.observed).toBeTrue();
    const replacement = [makeCard({ name: 'Replacement', oracleId: 'replacement' })];
    gameApi.searchCards.and.returnValue(of(replacement));
    component.searchText.setValue('new');
    tick(400);
    expect(oldPage.observed).toBeFalse();
    oldPage.next(makeCards(10));
    expect(component.results).toEqual(replacement);
    expect(component.loadingMore).toBeFalse();
  }));

  it('hasMore is false initially', fakeAsync(() => {
    initComponent(fixture);
    expect(component.hasMore).toBeFalse();
  }));

  it('hasMore is true when first page is full (PAGE_SIZE results)', fakeAsync(() => {
    initComponent(fixture);
    gameApi.searchCards.and.returnValue(of(makeCards(component.PAGE_SIZE)));
    component.searchText.setValue('rat');
    tick(400);

    expect(component.hasMore).toBeTrue();
  }));

  it('hasMore is false when results fewer than page size', fakeAsync(() => {
    initComponent(fixture);
    gameApi.searchCards.and.returnValue(of(makeCards(7)));
    component.searchText.setValue('rat');
    tick(400);

    expect(component.hasMore).toBeFalse();
  }));

  it('loadMore appends results to the existing list', fakeAsync(() => {
    initComponent(fixture);
    gameApi.searchCards.and.returnValue(of(makeCards(component.PAGE_SIZE)));
    component.searchText.setValue('rat');
    tick(400);
    expect(component.results).toHaveSize(component.PAGE_SIZE);

    gameApi.searchCards.and.returnValue(of(makeCards(10)));
    component.loadMore();
    tick(10);

    expect(component.results).toHaveSize(component.PAGE_SIZE + 10);
  }));

  it('loadMore passes current offset to searchCards', fakeAsync(() => {
    initComponent(fixture);
    gameApi.searchCards.and.returnValue(of(makeCards(component.PAGE_SIZE)));
    component.searchText.setValue('rat');
    tick(400);

    gameApi.searchCards.and.returnValue(of(makeCards(5)));
    component.loadMore();
    tick(10);

    const args = gameApi.searchCards.calls.mostRecent().args;
    expect(args[2]).toBe(component.PAGE_SIZE); // offset = first page size
  }));
});

// ── Eager printing load & auto-select ────────────────────────────────────────

describe('CardSearchPanelComponent — eager printing load & auto-select', () => {
  let fixture: ComponentFixture<CardSearchPanelComponent>;
  let component: CardSearchPanelComponent;
  let gameApi: jasmine.SpyObj<CardApiService>;
  let printings: PrintingsStub;

  beforeEach(async () => {
    const spies = makeSpies();
    gameApi = spies.gameApi;
    printings = spies.printings;
    gameApi.searchCards.and.returnValue(of(makeCards(3)));
    await buildModule(gameApi, printings);
    fixture = TestBed.createComponent(CardSearchPanelComponent);
    component = fixture.componentInstance;
  });

  afterEach(() => TestBed.resetTestingModule());

  it('fetches printings for each new search result', fakeAsync(() => {
    initComponent(fixture);
    component.searchText.setValue('rat');
    tick(400);

    expect(printings.fetch.calls.count()).toBe(3);
  }));

  it('fetches printings with each result oracle id', fakeAsync(() => {
    initComponent(fixture);
    component.searchText.setValue('rat');
    tick(400);

    const ids = printings.fetch.calls.allArgs().map((a) => a[0] as string);
    expect(ids).toContain('oracle-0');
    expect(ids).toContain('oracle-1');
    expect(ids).toContain('oracle-2');
  }));

  it('skips the network for cards already in the shared cache', fakeAsync(() => {
    initComponent(fixture);
    printings.seed('oracle-0', [makePrinting('cached-scry')]);

    component.searchText.setValue('rat');
    tick(400);

    expect(printings.fetch.calls.count()).toBe(2);
    const ids = printings.fetch.calls.allArgs().map((a) => a[0] as string);
    expect(ids).not.toContain('oracle-0');
  }));

  it('auto-selects scryfallId when card has exactly one printing', fakeAsync(() => {
    initComponent(fixture);
    printings.fetch.and.returnValue(of([makePrinting('scry-only')]));

    component.searchText.setValue('rat');
    tick(400);

    expect(component.searchSelectedScryfallId.get('oracle-0')).toBe('scry-only');
    expect(component.searchSelectedScryfallId.get('oracle-1')).toBe('scry-only');
    expect(component.searchSelectedScryfallId.get('oracle-2')).toBe('scry-only');
  }));

  it('auto-selects the correct scryfallId per card', fakeAsync(() => {
    initComponent(fixture);
    printings.fetch.and.callFake((oracleId: string) => of([makePrinting(`scry-for-${oracleId}`)]));

    component.searchText.setValue('rat');
    tick(400);

    expect(component.searchSelectedScryfallId.get('oracle-0')).toBe('scry-for-oracle-0');
    expect(component.searchSelectedScryfallId.get('oracle-1')).toBe('scry-for-oracle-1');
    expect(component.searchSelectedScryfallId.get('oracle-2')).toBe('scry-for-oracle-2');
  }));

  const usual = { ...makePrinting('usual', 'm3c'), imageUriSmall: 'usual.jpg' };
  const match = {
    ...makePrinting('match', 'sld'),
    imageUriSmall: 'match.jpg',
    imageUriNormal: 'large.jpg',
    prices: { usd: 2.5 } as PrintingDto['prices'],
  };
  const result = { ...makeCard(), ...match, manaCost: '{2}', oracleText: '', oracleId: 'signet' };

  function search(query: string, card: CardDto = result) {
    gameApi.searchCards.and.returnValue(of([card]));
    component.searchText.setValue(query);
    tick(400);
  }

  it('keeps the second printing on the row, tile and preview without sorting the picker', fakeAsync(() => {
    initComponent(fixture);
    printings.seed('signet', [usual, match]);
    search('signet');
    expect(component.cardImage(result)).toBe('match.jpg');
    expect(component.tileImage(result)).toBe('large.jpg');
    expect(component.selectedPrinting('signet')?.prices?.usd).toBe(2.5);
    expect(component.printingOptions('signet').map((p) => p.value)).toEqual(['usual', 'match']);
    component.openPreview(result);
    expect(component.previewScryfallId).toBe('match');
  }));

  it('takes the new set for the same card even with cached printings', fakeAsync(() => {
    initComponent(fixture);
    printings.seed('signet', [usual, match]);
    const prior = { ...result, ...usual, manaCost: '{2}', oracleText: '' };
    search('signet s:m3c', prior);
    expect(component.cardImage(component.results[0])).toBe('usual.jpg');
    search('signet s:sld');
    expect(component.cardImage(component.results[0])).toBe('match.jpg');
  }));

  it('keeps a picked printing through Load more and opens it from the sheet', fakeAsync(() => {
    initComponent(fixture);
    const picked = makePrinting('picked');
    printings.seed('signet', [usual, match, picked]);
    const more = { ...result, oracleId: 'more' };
    printings.seed('more', [usual, match]);
    gameApi.searchCards.and.returnValues(
      of([result, ...makeCards(component.PAGE_SIZE - 1)]),
      of([more]),
    );
    component.searchText.setValue('s:sld or s:m3c');
    tick(400);
    component.onSetChange('signet', 'picked');
    component.loadMore();
    tick(10);
    expect(component.results.length).toBe(component.PAGE_SIZE + 1);
    expect(component.selectedPrinting('signet')).toBe(picked);
    expect(component.selectedPrinting('more')).toBe(match);
    component.openPreviewFromSheet(result);
    expect(component.previewScryfallId).toBe('picked');
  }));

  it('uses the row for Add, drag and the open window until a list missing it supplies a fallback', fakeAsync(() => {
    initComponent(fixture);
    const answer = new Subject<PrintingDto[]>();
    printings.fetch.and.returnValue(answer);
    const add = spyOn(component.cardAdd, 'emit');
    search('signet r:rare');
    component.addCard(result);
    expect(add).toHaveBeenCalledWith(jasmine.objectContaining({ scryfallId: 'match' }));
    const dataTransfer = new DataTransfer();
    const source = document.createElement('div');
    source.ondragstart = (e) => component.onDragStart(result, e);
    source.dispatchEvent(new DragEvent('dragstart', { dataTransfer }));
    expect(dataTransfer.getData('application/x-search-card')).toContain('"scryfallId":"match"');
    component.openPreview(result);
    expect(component.previewScryfallId).toBe('match');
    component.addPreviewCard();
    expect(add.calls.count()).toBe(2);
    answer.next([usual, makePrinting('third')]);
    expect(component.previewScryfallId).toBe('usual');
    expect(component.cardImage(result)).toBe('usual.jpg');
    component.addCard(result);
    expect(add.calls.mostRecent().args[0]?.scryfallId).toBe('usual');
  }));

  it('counts and adds only the foil printing before and after the list arrives', fakeAsync(() => {
    initComponent(fixture);
    const foil = { ...result, finishes: ['foil'] as ['foil'] };
    const answer = new Subject<PrintingDto[]>();
    printings.fetch.and.returnValue(answer);
    const add = spyOn(component.cardAdd, 'emit');
    component.ownedCards = [usual, match].map(
      (p, i) =>
        ({
          oracleId: 'signet',
          scryfallId: p.scryfallId,
          quantity: 0,
          quantityFoil: i + 1,
          language: 'en',
        }) as CollectionCardDto,
    );
    search('s:sld', foil);
    for (const loaded of [false, true]) {
      if (loaded) answer.next([usual, { ...match, finishes: ['foil'] }]);
      expect(component.counterFinishes('signet')).toEqual(['foil']);
      expect(component.counterRow('signet')?.quantityFoil).toBe(2);
      component.addCard(foil);
      expect(add).toHaveBeenCalledWith(
        jasmine.objectContaining({ scryfallId: 'match', foil: true }),
      );
      add.calls.reset();
    }
  }));

  it('flies the row art of an older response whose own printing is added', fakeAsync(() => {
    initComponent(fixture);
    printings.seed('signet', [usual, match]);
    const old = makeCard({
      oracleId: 'signet',
      setCode: 'sld',
      collectorNumber: '1',
      imageUriArtCrop: 'crop.jpg',
    });
    search('signet', old);
    const add = spyOn(component.cardAdd, 'emit');
    const row = document.createElement('div');
    row.className = 'result-row';
    row.innerHTML = '<div class="result-art"></div>';
    component.addCard(old, { currentTarget: row } as unknown as Event);
    expect(add.calls.mostRecent().args[0]?.flight?.imageUrl).toBe('crop.jpg');
    component.onSetChange('signet', 'usual');
    component.addCard(old, { currentTarget: row } as unknown as Event);
    expect(add.calls.mostRecent().args[0]?.flight?.imageUrl).toBe('usual.jpg');
  }));

  it('files nothing and marks the picker until a response without an id has its list', fakeAsync(() => {
    initComponent(fixture);
    const answer = new Subject<PrintingDto[]>();
    printings.fetch.and.returnValue(answer);
    const add = spyOn(component.cardAdd, 'emit');
    const old = makeCard({ oracleId: 'signet', setCode: 'sld', collectorNumber: '1' });
    search('signet', old);
    component.addCard(old);
    expect(add).not.toHaveBeenCalled();
    expect(component.addErrors.has('signet')).toBeTrue();
    answer.next([usual, match]);
    component.addCard(old);
    expect(add).toHaveBeenCalledOnceWith(jasmine.objectContaining({ scryfallId: 'match' }));
    expect(component.addErrors.has('signet')).toBeFalse();
  }));

  it('adds an etched-only printing as etched', fakeAsync(() => {
    initComponent(fixture);
    const etched = { ...result, finishes: ['etched'] as ['etched'] };
    printings.seed('signet', [usual, { ...match, finishes: ['etched'] }]);
    const add = spyOn(component.cardAdd, 'emit');
    search('signet', etched);
    component.addCard(etched);
    expect(add).toHaveBeenCalledWith(
      jasmine.objectContaining({ scryfallId: 'match', foil: false, etched: true }),
    );
  }));

  it('shows on a commander result the printing Choose adds', fakeAsync(() => {
    fixture.componentRef.setInput('commanderFilter', true);
    initComponent(fixture);
    printings.seed('signet', [usual]);
    const add = spyOn(component.cardAdd, 'emit');
    search('signet', { ...result, imageUriNormal: 'gone.jpg', commanderFormats: ['commander'] });
    fixture.detectChanges();
    const shown = fixture.nativeElement.querySelector('.commander-result img') as HTMLImageElement;
    fixture.nativeElement.querySelector('.commander-result .add-result-btn').click();
    expect(add).toHaveBeenCalledWith(jasmine.objectContaining({ scryfallId: 'usual' }));
    expect(shown.getAttribute('src')).toBe('usual.jpg');
    shown.dispatchEvent(new Event('load'));
    flush();
  }));

  it('matches the set and number for older search responses without a printing id', fakeAsync(() => {
    initComponent(fixture);
    printings.seed('signet', [usual, match]);
    search('signet', makeCard({ oracleId: 'signet', setCode: 'sld', collectorNumber: '1' }));
    expect(component.selectedPrinting('signet')).toBe(match);
  }));
});

// ── Flip ─────────────────────────────────────────────────────────────────────

describe('CardSearchPanelComponent — flip', () => {
  let fixture: ComponentFixture<CardSearchPanelComponent>;
  let component: CardSearchPanelComponent;

  const DFC = makeCard({
    cardId: 'dfc-1',
    oracleId: 'oracle-dfc',
    imageUriSmall: 'front-small.jpg',
    imageUriNormalBack: 'back-normal.jpg',
  });
  const NORMAL = makeCard({
    cardId: 'normal-1',
    oracleId: 'oracle-normal',
    imageUriSmall: 'front-small.jpg',
    imageUriNormalBack: null,
  });

  beforeEach(async () => {
    const { gameApi, printings } = makeSpies();
    await buildModule(gameApi, printings);
    fixture = TestBed.createComponent(CardSearchPanelComponent);
    component = fixture.componentInstance;
  });

  afterEach(() => TestBed.resetTestingModule());

  it('toggleFlip adds oracleId to flippedIds on first toggle', () => {
    component.toggleFlip('oracle-dfc', new MouseEvent('click'));
    expect(component.flippedIds.has('oracle-dfc')).toBeTrue();
  });

  it('toggleFlip removes oracleId on second toggle', () => {
    component.toggleFlip('oracle-dfc', new MouseEvent('click'));
    component.toggleFlip('oracle-dfc', new MouseEvent('click'));
    expect(component.flippedIds.has('oracle-dfc')).toBeFalse();
  });

  it('toggleFlip stops event propagation', () => {
    const event = jasmine.createSpyObj<MouseEvent>('MouseEvent', ['stopPropagation']);
    component.toggleFlip('oracle-dfc', event);
    expect(event.stopPropagation).toHaveBeenCalled();
  });

  it('cardImage returns imageUriSmall when not flipped', () => {
    expect(component.cardImage(DFC)).toBe('front-small.jpg');
  });

  it('cardImage returns imageUriNormalBack when flipped', () => {
    component.toggleFlip('oracle-dfc', new MouseEvent('click'));
    expect(component.cardImage(DFC)).toBe('back-normal.jpg');
  });

  it('cardImage returns imageUriSmall when flipped but no back face', () => {
    component.toggleFlip('oracle-normal', new MouseEvent('click'));
    expect(component.cardImage(NORMAL)).toBe('front-small.jpg');
  });

  it('clears flippedIds when a new search fires', fakeAsync(() => {
    initComponent(fixture);
    component.toggleFlip('oracle-dfc', new MouseEvent('click'));
    expect(component.flippedIds.size).toBe(1);

    component.searchText.setValue('rat');
    tick(400);

    expect(component.flippedIds.size).toBe(0);
  }));
});

// ── addCard event ─────────────────────────────────────────────────────────────

describe('CardSearchPanelComponent — addCard', () => {
  let component: CardSearchPanelComponent;

  beforeEach(async () => {
    const { gameApi, printings } = makeSpies();
    await buildModule(gameApi, printings);
    component = TestBed.createComponent(CardSearchPanelComponent).componentInstance;
  });

  afterEach(() => TestBed.resetTestingModule());

  it('emits cardAdd with oracleId and scryfallId when printing is selected', () => {
    const card = makeCard({ oracleId: 'oracle-x' });
    component.searchSelectedScryfallId.set('oracle-x', 'scry-x');

    const emitted: { oracleId: string; scryfallId: string }[] = [];
    component.cardAdd.subscribe((e) => emitted.push(e));

    component.addCard(card);

    expect(emitted.length).toBe(1);
    expect(emitted[0].oracleId).toBe('oracle-x');
    expect(emitted[0].scryfallId).toBe('scry-x');
  });

  it('sets addError and does NOT emit when no printing selected', () => {
    const card = makeCard({ oracleId: 'oracle-y' });

    let emitted = false;
    component.cardAdd.subscribe(() => (emitted = true));

    component.addCard(card);

    expect(emitted).toBeFalse();
    expect(component.addErrors.has('oracle-y')).toBeTrue();
  });

  it('clears addError after a printing is selected and added', () => {
    const card = makeCard({ oracleId: 'oracle-z' });
    component.addErrors.add('oracle-z');
    component.searchSelectedScryfallId.set('oracle-z', 'scry-z');

    component.addCard(card);

    expect(component.addErrors.has('oracle-z')).toBeFalse();
  });
});

// ── Preview modal — add / decrement ─────────────────────────────────────────

describe('CardSearchPanelComponent — the preview modal’s finish counter (MtgEngine#637)', () => {
  let component: CardSearchPanelComponent;

  beforeEach(async () => {
    const { gameApi, printings } = makeSpies();
    await buildModule(gameApi, printings);
    component = TestBed.createComponent(CardSearchPanelComponent).componentInstance;
    component.collectionId = 'col-1';
    component.previewCard = makeCard({ oracleId: 'oracle-p' });
    component.previewScryfallId = 'scry-p';
  });

  afterEach(() => TestBed.resetTestingModule());

  type Add = { oracleId: string; scryfallId: string; foil?: boolean; etched?: boolean };

  it('a + adds one copy of that finish of the printing on view', () => {
    const emitted: Add[] = [];
    component.cardAdd.subscribe((e) => emitted.push(e));
    component.changePreviewFinish({ finish: 'nonfoil', delta: 1 });
    component.changePreviewFinish({ finish: 'foil', delta: 1 });
    component.changePreviewFinish({ finish: 'etched', delta: 1 });
    expect(
      emitted.map(({ oracleId, scryfallId, foil, etched }) => ({
        oracleId,
        scryfallId,
        foil,
        etched,
      })),
    ).toEqual([
      { oracleId: 'oracle-p', scryfallId: 'scry-p', foil: false, etched: undefined },
      { oracleId: 'oracle-p', scryfallId: 'scry-p', foil: true, etched: undefined },
      { oracleId: 'oracle-p', scryfallId: 'scry-p', foil: false, etched: true },
    ]);
  });

  it('a − takes one copy of that finish of the printing and language on view', () => {
    const emitted: unknown[] = [];
    component.copyDecrement.subscribe((e) => emitted.push(e));
    component.addLanguage = 'ja';
    component.changePreviewFinish({ finish: 'etched', delta: -1 });
    expect(emitted).toEqual([
      { oracleId: 'oracle-p', scryfallId: 'scry-p', language: 'ja', finish: 'etched' },
    ]);
  });

  it('does nothing with no card on view', () => {
    component.previewCard = null;
    let emitted = 0;
    component.cardAdd.subscribe(() => emitted++);
    component.copyDecrement.subscribe(() => emitted++);
    component.changePreviewFinish({ finish: 'foil', delta: 1 });
    component.changePreviewFinish({ finish: 'foil', delta: -1 });
    expect(emitted).toBe(0);
  });

  it('adds nothing while no printing is known', () => {
    component.previewScryfallId = null;
    let emitted = false;
    component.cardAdd.subscribe(() => (emitted = true));
    component.changePreviewFinish({ finish: 'foil', delta: 1 });
    expect(emitted).toBeFalse();
  });

  it('a collection’s add, with no finish named, waits busy on a regular copy', () => {
    component.addPreviewCard();
    expect(component.counterBusy('oracle-p', 'scry-p')).toEqual(['nonfoil']);
  });

  it('the deck’s add still adds a regular copy', () => {
    component.collectionId = null;
    const emitted: Add[] = [];
    component.cardAdd.subscribe((e) => emitted.push(e));
    component.addPreviewCard();
    expect(emitted.map((e) => [e.foil, e.etched])).toEqual([[false, undefined]]);
  });
});

// ── Search history ────────────────────────────────────────────────────────────

describe('CardSearchPanelComponent — search history', () => {
  let component: CardSearchPanelComponent;

  beforeEach(async () => {
    localStorage.clear();
    const { gameApi, printings } = makeSpies();
    await buildModule(gameApi, printings);
    component = TestBed.createComponent(CardSearchPanelComponent).componentInstance;
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  it('searchHistory is empty when localStorage has no entry', () => {
    component.ngOnInit();
    expect(component.searchHistory).toEqual([]);
  });

  it('ngOnInit loads searchHistory from localStorage', () => {
    localStorage.setItem('mtg-search-history', JSON.stringify(['Lightning Bolt', 'Counterspell']));
    component.ngOnInit();
    expect(component.searchHistory).toEqual(['Lightning Bolt', 'Counterspell']);
  });

  it('addCard saves card name to searchHistory', () => {
    const card = makeCard({ oracleId: 'oracle-bolt', name: 'Lightning Bolt' });
    component.searchSelectedScryfallId.set('oracle-bolt', 'scry-bolt');
    component.addCard(card);
    expect(component.searchHistory[0]).toBe('Lightning Bolt');
    expect(JSON.parse(localStorage.getItem('mtg-search-history') || '[]')[0]).toBe(
      'Lightning Bolt',
    );
  });

  it('addCard prepends new term so most recent appears first', () => {
    localStorage.setItem('mtg-search-history', JSON.stringify(['Counterspell']));
    component.ngOnInit();
    const card = makeCard({ oracleId: 'oracle-bolt', name: 'Lightning Bolt' });
    component.searchSelectedScryfallId.set('oracle-bolt', 'scry-bolt');
    component.addCard(card);
    expect(component.searchHistory[0]).toBe('Lightning Bolt');
    expect(component.searchHistory[1]).toBe('Counterspell');
  });

  it('addCard deduplicates: re-adding moves term to front', () => {
    localStorage.setItem('mtg-search-history', JSON.stringify(['Lightning Bolt', 'Counterspell']));
    component.ngOnInit();
    const card = makeCard({ oracleId: 'oracle-cs', name: 'Counterspell' });
    component.searchSelectedScryfallId.set('oracle-cs', 'scry-cs');
    component.addCard(card);
    expect(component.searchHistory[0]).toBe('Counterspell');
    expect(component.searchHistory.filter((t) => t === 'Counterspell')).toHaveSize(1);
  });

  it('addCard does not emit and does not save when no printing is selected', () => {
    const card = makeCard({ oracleId: 'oracle-x', name: 'Mystery Card' });
    component.addCard(card);
    expect(component.searchHistory).toEqual([]);
    expect(localStorage.getItem('mtg-search-history')).toBeNull();
  });

  it('searchHistory survives a corrupt localStorage gracefully', () => {
    localStorage.setItem('mtg-search-history', 'not-json');
    component.ngOnInit();
    expect(component.searchHistory).toEqual([]);
  });
});

describe('CardSearchPanelComponent — a result’s finish counter (MtgEngine#637)', () => {
  let component: CardSearchPanelComponent;
  let printings: PrintingsStub;
  const answers = new Subject<Action>();
  const SIGNET = 'oracle-signet';
  const signet = makeCard({ oracleId: SIGNET, name: 'Arcane Signet' });
  const row = (over: Partial<CollectionCardDto> = {}): CollectionCardDto => ({
    id: 'row-1',
    oracleId: SIGNET,
    scryfallId: 'sld-589',
    language: 'en',
    quantity: 2,
    quantityFoil: 0,
    quantityEtched: 1,
    notes: null,
    addedAt: '',
    cardDetails: null,
    ...over,
  });

  beforeEach(async () => {
    const spies = makeSpies();
    printings = spies.printings;
    await buildModule(spies.gameApi, printings, answers);
    component = TestBed.createComponent(CardSearchPanelComponent).componentInstance;
    component.collectionId = 'col-1';
    printings.seed(SIGNET, [
      { ...makePrinting('sld-589', 'sld'), finishes: ['nonfoil', 'foil', 'etched'] },
      { ...makePrinting('fdc-1', 'fdc'), finishes: ['nonfoil'] },
    ]);
    component.searchSelectedScryfallId.set(SIGNET, 'sld-589');
  });

  afterEach(() => TestBed.resetTestingModule());

  it('counts the copies of the printing on view, in the finishes it comes in', () => {
    component.ownedCards = [row(), row({ id: 'row-2', scryfallId: 'fdc-1', quantityEtched: 0 })];
    expect(component.counterRow(SIGNET)).toEqual(jasmine.objectContaining({ id: 'row-1' }));
    expect(component.counterFinishes(SIGNET)).toEqual(['nonfoil', 'foil', 'etched']);
    expect(component.counterFinishes(SIGNET, 'fdc-1')).toEqual(['nonfoil']);
    expect(component.counterBusy(SIGNET)).toEqual([]);
  });

  it('offers every finish while the printings have not loaded', () => {
    expect(component.counterFinishes('oracle-unknown')).toBeNull();
    expect(component.counterRow('oracle-unknown')).toBeNull();
    expect(component.counterFinishes(SIGNET, 'not-loaded')).toBeNull();
  });

  it('adds a regular copy by default and a foil copy when asked', () => {
    const adds: { foil?: boolean; etched?: boolean }[] = [];
    component.cardAdd.subscribe((e) => adds.push(e));
    component.addCard(signet);
    component.changeFinish(signet, { finish: 'foil', delta: 1 });
    expect(adds.map((a) => [a.foil, a.etched])).toEqual([
      [false, undefined],
      [true, undefined],
    ]);
    expect(component.counterBusy(SIGNET)).toEqual(['nonfoil', 'foil']);
  });

  it('adds a card’s only printing when none is picked, and none of many', () => {
    const adds: string[] = [];
    component.cardAdd.subscribe((e) => adds.push(e.scryfallId));
    printings.seed('oracle-one', [{ ...makePrinting('one-1', 'one'), finishes: ['foil'] }]);
    printings.seed('oracle-two', [makePrinting('two-1', 'two'), makePrinting('two-2', 'two')]);
    component.addCard(makeCard({ oracleId: 'oracle-one' }));
    component.addCard(makeCard({ oracleId: 'oracle-two' }));
    expect(adds).toEqual(['one-1']);
    expect(component.counterFinishes('oracle-one')).toEqual(['foil']);
  });

  it('hears each answer once when the collection is set again', () => {
    component.collectionId = 'col-1';
    component.changeFinish(signet, { finish: 'foil', delta: 1 });
    component.changeFinish(signet, { finish: 'etched', delta: 1 });
    answers.next(CollectionActions.addCardFailure({ collectionId: 'col-1', error: 'no' }));
    expect(component.counterBusy(SIGNET)).toEqual(['etched']);
  });

  it('adds an etched copy through the panel’s add and takes one through the host', () => {
    const adds: { foil?: boolean; etched?: boolean; scryfallId: string }[] = [];
    const takes: unknown[] = [];
    component.cardAdd.subscribe((e) => adds.push(e));
    component.copyDecrement.subscribe((e) => takes.push(e));
    component.changeFinish(signet, { finish: 'etched', delta: 1 });
    component.changeFinish(signet, { finish: 'etched', delta: -1 });
    expect(adds.map((a) => [a.scryfallId, a.foil, a.etched])).toEqual([['sld-589', false, true]]);
    expect(takes).toEqual([
      { oracleId: SIGNET, scryfallId: 'sld-589', language: 'en', finish: 'etched' },
    ]);
  });

  it('shows a first copy busy on a stand-in row until the server answers', () => {
    component.changeFinish(signet, { finish: 'foil', delta: 1 });
    expect(component.counterRow(SIGNET)).toEqual({
      quantity: 0,
      quantityFoil: 1,
      quantityEtched: 0,
    });
    expect(component.counterBusy(SIGNET)).toEqual(['foil']);
    // The same answer on every check, so the counter sees no change between them.
    expect(component.counterRow(SIGNET)).toBe(component.counterRow(SIGNET));
    expect(component.counterBusy(SIGNET)).toBe(component.counterBusy(SIGNET));
    // Another printing, another language, another card: none of them waits.
    expect(component.counterBusy(SIGNET, 'fdc-1')).toEqual([]);
    component.addLanguage = 'ja';
    expect(component.counterBusy(SIGNET)).toEqual([]);
    component.addLanguage = 'en';
    answers.next(
      CollectionActions.addCardSuccess({ collectionId: 'col-1', card: row(), summary: null }),
    );
    expect(component.counterBusy(SIGNET)).toEqual([]);
    expect(component.counterRow(SIGNET)).toBeNull();
  });

  it('keeps a busy row for an add the page already holds a row for no longer', () => {
    component.ownedCards = [row()];
    component.changeFinish(signet, { finish: 'foil', delta: 1 });
    expect(component.counterBusy(SIGNET)).toEqual([]);
    expect(component.counterRow(SIGNET)).toEqual(jasmine.objectContaining({ id: 'row-1' }));
  });

  it('ends the oldest wait when an add is refused, and waits on the rest', () => {
    component.changeFinish(signet, { finish: 'foil', delta: 1 });
    component.changeFinish(signet, { finish: 'etched', delta: 1 });
    expect(component.counterBusy(SIGNET)).toEqual(['foil', 'etched']);
    answers.next(CollectionActions.addCardFailure({ collectionId: 'col-1', error: 'no' }));
    expect(component.counterBusy(SIGNET)).toEqual(['etched']);
    expect(component.counterRow(SIGNET)).toEqual({
      quantity: 0,
      quantityFoil: 0,
      quantityEtched: 1,
    });
  });

  it('ends the wait of the add the answer is for', () => {
    component.searchSelectedScryfallId.set(SIGNET, 'fdc-1');
    component.changeFinish(signet, { finish: 'nonfoil', delta: 1 });
    component.searchSelectedScryfallId.set(SIGNET, 'sld-589');
    component.changeFinish(signet, { finish: 'etched', delta: 1 });
    answers.next(
      CollectionActions.addCardSuccess({ collectionId: 'col-1', card: row(), summary: null }),
    );
    expect(component.counterBusy(SIGNET)).toEqual([]);
    expect(component.counterBusy(SIGNET, 'fdc-1')).toEqual(['nonfoil']);
  });

  it('ignores another collection’s answers', () => {
    component.changeFinish(signet, { finish: 'foil', delta: 1 });
    answers.next(CollectionActions.addCardFailure({ collectionId: 'col-2', error: 'no' }));
    expect(component.counterBusy(SIGNET)).toEqual(['foil']);
  });

  it('sends no add and waits on nothing outside a collection', () => {
    component.collectionId = null;
    component.changeFinish(signet, { finish: 'foil', delta: 1 });
    expect(component.counterBusy(SIGNET)).toEqual([]);
  });

  it('takes the server’s word on a row the page does not hold', () => {
    const lookup = TestBed.inject(HttpTestingController);
    component.ownedCards = [];
    lookupReturns(lookup, [row()]);
    answers.next(
      CollectionActions.updateCardSuccess({
        collectionId: 'col-1',
        card: row({ quantityEtched: 0 }),
        summary: null,
      }),
    );
    expect(component.counterRow(SIGNET)).toEqual(jasmine.objectContaining({ quantityEtched: 0 }));
    answers.next(
      CollectionActions.removeCardSuccess({
        collectionId: 'col-1',
        cardId: 'row-1',
        summary: null,
      }),
    );
    expect(component.counterRow(SIGNET)).toBeNull();
  });

  it('leaves a row the page holds to the page', () => {
    const lookup = TestBed.inject(HttpTestingController);
    component.ownedCards = [row({ id: 'other', oracleId: 'oracle-other' })];
    lookupReturns(lookup, [row()]);
    component.ownedCards = [row({ id: 'other', oracleId: 'oracle-other' }), row()];
    answers.next(
      CollectionActions.updateCardSuccess({
        collectionId: 'col-1',
        card: row({ quantityEtched: 5 }),
        summary: null,
      }),
    );
    expect(component.counterRow(SIGNET)).toEqual(jasmine.objectContaining({ quantityEtched: 1 }));
  });

  /** The results' ownership read answers with `rows` (the panel reads rows from every page). */
  function lookupReturns(lookup: HttpTestingController, rows: CollectionCardDto[]): void {
    component.results = [signet];
    component.ownedCards = [...component.ownedCards];
    lookup.match(() => true).forEach((r) => r.flush(rows));
  }
});

// ── Custom dropdown data (printing options + history suggestions) ─────────────

describe('CardSearchPanelComponent — printing options & history suggestions', () => {
  let component: CardSearchPanelComponent;
  let printings: PrintingsStub;

  beforeEach(async () => {
    const spies = makeSpies();
    printings = spies.printings;
    await buildModule(spies.gameApi, printings);
    component = TestBed.createComponent(CardSearchPanelComponent).componentInstance;
  });

  afterEach(() => TestBed.resetTestingModule());

  it('printingOptions maps cached printings to labeled options', () => {
    printings.seed('oracle-0', [makePrinting('scry-1', 'psos'), makePrinting('scry-2', 'lea')]);

    const opts = component.printingOptions('oracle-0');

    expect(opts.map((o) => o.value)).toEqual(['scry-1', 'scry-2']);
    expect(opts[0].label).toBe('PSOS #1');
    expect(opts[0].title).toBe('Alpha');
  });

  it('printingOptions returns the same array for the same cached printings (memoized)', () => {
    printings.seed('oracle-0', [makePrinting('scry-1')]);

    const first = component.printingOptions('oracle-0');
    const second = component.printingOptions('oracle-0');
    expect(second).toBe(first);

    // A new printings array (reload) produces fresh options.
    printings.seed('oracle-0', [makePrinting('scry-9')]);
    const third = component.printingOptions('oracle-0');
    expect(third).not.toBe(first);
    expect(third[0].value).toBe('scry-9');
  });

  it('printingOptions is empty while printings are not cached yet', () => {
    expect(component.printingOptions('oracle-unknown')).toEqual([]);
  });

  it('histSuggestions filters history by the current query, capped at 8', () => {
    component.searchHistory = [
      'goblin king',
      'goblin warchief',
      'lightning bolt',
      'g1',
      'g2',
      'g3',
      'g4',
      'g5',
      'g6',
      'g7',
    ];

    component.searchText.setValue('gob');
    expect(component.histSuggestions).toEqual(['goblin king', 'goblin warchief']);

    component.searchText.setValue('');
    expect(component.histSuggestions.length).toBe(8);
  });

  it('pickHistory fills the search box and closes the menu', () => {
    component.histOpen = true;

    component.pickHistory('goblin king');

    expect(component.searchText.value).toBe('goblin king');
    expect(component.histOpen).toBeFalse();
  });
});

// ── Set menu placement ────────────────────────────────────────────────────────
//
// The panel clips its overflow, so the set menu only has the room the panel leaves it.
// Left-anchored and unbounded, it ran past the panel's right edge (losing the count
// column) and past its bottom (slicing the last row).

describe('CardSearchPanelComponent — set menu placement', () => {
  const panel = { top: 200, bottom: 750 };

  it('drops downward, capped at the room between the trigger and the panel floor', () => {
    expect(setMenuPlacement(panel, { top: 400, bottom: 424 })).toEqual({ up: false, max: 318 });
  });

  it('flips up when the room below is too small to hold a menu', () => {
    // A short window: 90px below the trigger, 192px above it.
    expect(setMenuPlacement({ top: 200, bottom: 550 }, { top: 400, bottom: 452 })).toEqual({
      up: true,
      max: 192,
    });
  });

  it('stays down when there is little room either way but more of it below', () => {
    const placement = setMenuPlacement({ top: 200, bottom: 400 }, { top: 250, bottom: 274 });
    expect(placement.up).toBeFalse();
    expect(placement.max).toBe(118);
  });

  it('never reports a negative height when the panel is collapsed around the trigger', () => {
    expect(setMenuPlacement({ top: 200, bottom: 300 }, { top: 205, bottom: 320 }).max).toBe(0);
  });
});

describe('CardSearchPanelComponent — set menu open', () => {
  let fixture: ComponentFixture<CardSearchPanelComponent>;
  let component: CardSearchPanelComponent;

  beforeEach(async () => {
    const { gameApi, printings } = makeSpies();
    await buildModule(gameApi, printings);
    fixture = TestBed.createComponent(CardSearchPanelComponent);
    component = fixture.componentInstance;
  });

  afterEach(() => TestBed.resetTestingModule());

  it('links each All Sets button to a distinct list in its own panel', fakeAsync(() => {
    const other = TestBed.createComponent(CardSearchPanelComponent);
    // TestBed removes earlier root elements when it creates another fixture.
    document.body.appendChild(fixture.nativeElement);
    initComponent(fixture);
    initComponent(other);

    const [first, second] = [fixture, other].map((panel) => {
      const host: HTMLElement = panel.nativeElement;
      const button = host.querySelector<HTMLButtonElement>('.set-trigger')!;
      button.click();
      panel.detectChanges();
      const id = button.getAttribute('aria-controls');
      expect(id).toMatch(/^set-dropdown--?\d+$/);
      expect(id).toBe(host.querySelector('.set-dropdown')!.id);
      return id;
    });
    expect(first).not.toBe(second);
  }));

  it('says the set button is current only while a set is chosen', fakeAsync(() => {
    initComponent(fixture);
    const button = (fixture.nativeElement as HTMLElement).querySelector('.set-trigger')!;
    expect(button.getAttribute('aria-current')).toBeNull();

    component.activeSet = 'blb';
    fixture.changeDetectorRef.markForCheck();
    fixture.detectChanges();

    expect(button.getAttribute('aria-current')).toBe('true');
    tick(1000);
  }));

  it('distinguishes no sets from no matches', fakeAsync(() => {
    initComponent(fixture);
    const host: HTMLElement = fixture.nativeElement;
    host.querySelector<HTMLButtonElement>('.set-trigger')!.click();
    fixture.detectChanges();
    const message = () => host.querySelector('.set-no-results')!.textContent!.trim();
    expect(message()).toBe('No sets to show');
    tick();
    const input = host.querySelector<HTMLInputElement>('.set-search-input')!;
    input.value = 'Ixalan';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(message()).toBe('No sets match "Ixalan"');
    tick(1000);
  }));

  it('All Sets toggles its list on a second click and closes outside', fakeAsync(() => {
    initComponent(fixture);
    const host: HTMLElement = fixture.nativeElement;
    const button = host.querySelector<HTMLButtonElement>('.set-trigger')!;
    const check = (open: boolean) => {
      fixture.detectChanges();
      const list = host.querySelector('.set-dropdown');
      expect(button.getAttribute('aria-expanded')).toBe(String(open));
      expect(!!list).toBe(open);
      expect(button.getAttribute('aria-controls')).toBe(open ? list!.id : null);
      if (open) expect(list!.id).toBeTruthy();
    };
    check(false);
    button.focus();
    button.click();
    check(true);
    expect(component.setDropMax).not.toBeNull();
    button.click();
    check(false);
    button.click();
    check(true);
    document.body.click();
    check(false);
  }));

  it('opening the menu records a height cap instead of leaving it unbounded', fakeAsync(() => {
    initComponent(fixture);

    component.openSetDrop();

    expect(component.setDropOpen).toBeTrue();
    expect(component.setDropMax).not.toBeNull();
  }));

  it('the open menu is bound to that cap and to its up/down side', fakeAsync(() => {
    initComponent(fixture);

    component.openSetDrop();
    component.setDropMax = 140;
    component.setDropUp = true;
    fixture.detectChanges();

    const menu = fixture.nativeElement.querySelector('.set-dropdown') as HTMLElement;
    expect(menu.style.maxHeight).toBe('140px');
    expect(menu.classList).toContain('is-up');
  }));
});

describe('Add Cards drawer results', () => {
  function drawer() {
    const { gameApi, printings } = makeSpies();
    buildModule(gameApi, printings);
    const fixture = TestBed.createComponent(CardSearchPanelComponent);
    const panel = fixture.componentInstance;
    panel.isOpen = true;
    initComponent(fixture);
    // A signed-in reader sees a line of ownership counts even for an unowned card.
    spyOn(TestBed.inject(CollectionOwnershipService), 'count').and.returnValue({
      normal: 0,
      foil: 0,
      etched: 0,
    });
    panel.results = makeCards(12);
    panel.searched = true;
    fixture.changeDetectorRef.detectChanges();
    return { panel, host: fixture.nativeElement as HTMLElement };
  }

  it('opens the named drawer result from its keyboard button', fakeAsync(() => {
    const { panel, host } = drawer();
    const button = host.querySelector<HTMLButtonElement>('.result-row button[aria-label="Card 1"]');
    expect(button).withContext('keyboard preview for the second result').not.toBeNull();
    button?.click();
    expect(panel.previewCard?.oracleId).toBe('oracle-1');
  }));

  for (const kind of ['mouse', 'touch'] as const) {
    it(
      'scrolls filters and rows together only in a short drawer with ' + kind,
      fakeAsync(() => {
        const { host } = drawer();
        styledFrame(1280, 800).then((frame) => {
          try {
            setPointer(frame, kind);
            const doc = frame.doc;
            doc.documentElement.style.cssText =
              '--font-body: "DejaVu Sans"; --font-display: "DejaVu Sans"';
            const pane = mountStyled(frame, 'app-card-search-panel', host.innerHTML);
            pane.classList.add('is-open');
            const list = pane.querySelector<HTMLElement>('.results-list')!;
            const search = pane.querySelector('.search-input')!;
            const filters = pane.querySelector('.panel-filters')!;
            const rows = pane.querySelectorAll('.result-row');
            const rect = (el: Element) => el.getBoundingClientRect();
            pane.style.transition = 'none';
            pane.style.height = '1000px';
            expect(list.scrollHeight).toBeGreaterThan(list.clientHeight);
            expect(pane.scrollHeight).toBe(pane.clientHeight);

            if (kind === 'touch') {
              pane.style.removeProperty('height');
              frame.frame.style.width = '667px';
              frame.frame.style.height = '375px';
            } else {
              pane.style.height = '320px';
              pane.style.width = '420px';
            }
            for (const scale of [1, 2]) {
              doc.documentElement.style.setProperty('--text-scale', String(scale));
              doc.documentElement.toggleAttribute('data-large-text', scale === 2);
              pane.scrollTop = 0;
              const top = rect(filters).top;
              rows[0].scrollIntoView({ block: 'start' });
              expect(rect(filters).top).toBeLessThan(top);
              expect(rect(search).top - rect(pane).top).toBeCloseTo(12, 1);
              expect(rect(rows[0]).top).toBeGreaterThanOrEqual(rect(search).bottom);
              expect(rect(rows[1]).bottom).toBeLessThanOrEqual(rect(pane).bottom);
              expect(list.scrollHeight).toBe(list.clientHeight);
            }

            // Either side of the room two rows need: below it the drawer scrolls as one,
            // above it the results keep their own scroll. Large text needs more room.
            const body = pane.querySelector('.panel-body')!;
            for (const [scale, room, asOne] of [
              [1, 230, true],
              [1, 280, false],
              [2, 320, true],
              [2, 380, false],
            ] as const) {
              doc.documentElement.style.setProperty('--text-scale', String(scale));
              doc.documentElement.toggleAttribute('data-large-text', scale === 2);
              pane.scrollTop = 0;
              pane.style.height = '900px';
              pane.style.height = 900 - rect(body).height + room + 'px';
              expect(rect(body).height).toBeCloseTo(room, 0);
              expect(list.scrollHeight === list.clientHeight)
                .withContext(`${room}px of results at ${scale}x text`)
                .toBe(asOne);
            }
          } finally {
            frame.frame.remove();
          }
        });
        tick();
      }),
    );
  }
});

describe('Card search build results at narrow widths', () => {
  it('keeps add controls in compact rows and restores tiles after resizing wide', fakeAsync(() => {
    const { gameApi, printings } = makeSpies();
    buildModule(gameApi, printings);
    const narrow = signal(true);
    TestBed.overrideProvider(BreakpointsService, {
      useValue: { isNavCollapsed: narrow, isPhone: () => false },
    });
    const fixture = TestBed.createComponent(CardSearchPanelComponent);
    fixture.componentInstance.boardMode = true;
    fixture.componentInstance.isOpen = true;
    initComponent(fixture);
    fixture.componentInstance.results = makeCards(2);
    fixture.changeDetectorRef.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.result-row').length).toBe(2);
    expect(fixture.nativeElement.querySelectorAll('.result-tile').length).toBe(0);
    narrow.set(false);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.result-tile').length).toBe(2);
    expect(fixture.nativeElement.querySelectorAll('.result-row').length).toBe(0);
  }));
});

// MtgEngine#244 (touch) and #258 (keyboard). Result tiles render from $bp-nav up, so the
// touch case is a tablet; the bed is wide.
describe('Card search result tiles by touch and by keyboard', () => {
  afterEach(() => TestBed.resetTestingModule());

  function render() {
    const { gameApi, printings } = makeSpies();
    buildModule(gameApi, printings);
    TestBed.overrideProvider(BreakpointsService, {
      useValue: { isNavCollapsed: signal(false), isTouch: () => false, isPhone: () => false },
    });
    const fixture = TestBed.createComponent(CardSearchPanelComponent);
    const c = fixture.componentInstance;
    c.boardMode = true;
    c.isOpen = true;
    c.isDeckContext = true;
    initComponent(fixture);
    c.results = makeCards(2);
    fixture.changeDetectorRef.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const tile = (i: number) => el.querySelectorAll<HTMLElement>('.result-tile .tile-art')[i];
    const fire = (target: Element, e: Event) => {
      target.dispatchEvent(e);
      fixture.changeDetectorRef.detectChanges();
    };
    const sheet = () => document.querySelector<HTMLElement>('.qty-sheet[role=dialog]');
    return { fixture, c, el, tile, fire, sheet };
  }

  it('keeps a named card in Add cards when the image has no address', fakeAsync(() => {
    const { tile } = render();
    expect(tile(0).querySelector('app-tile-art')?.textContent).toContain('Card 0');
  }));

  const touch = () => new PointerEvent('click', { pointerType: 'touch', bubbles: true });
  const mouse = () => new PointerEvent('click', { pointerType: 'mouse', bubbles: true, detail: 1 });

  it('one touch tap raises the tapped result’s controls in the sheet', fakeAsync(() => {
    const { c, tile, fire, sheet } = render();
    const add = spyOn(c, 'addCard');
    fire(tile(1), touch());
    expect(sheet()?.querySelector('.qty-sheet-title')?.textContent?.trim()).toBe('Card 1');
    expect(c.tileInfoId).withContext('no description overlay').toBeNull();
    const addBtn = sheet()!.querySelector<HTMLButtonElement>(
      '.result-sheet-controls .add-result-btn',
    )!;
    addBtn.click();
    expect(add).toHaveBeenCalledOnceWith(
      jasmine.objectContaining({ oracleId: 'oracle-1' }),
      jasmine.any(Event),
    );
    fire(sheet()!, new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(sheet()).toBeNull();
    expect(document.activeElement)
      .withContext('closing hands focus back to the tapped card')
      .toBe(tile(1).querySelector('.card-open'));
    flush();
  }));

  it('a mouse click still toggles the description, with no sheet', fakeAsync(() => {
    const { c, tile, fire, sheet } = render();
    fire(tile(0), mouse());
    expect(sheet()).toBeNull();
    expect(c.tileInfoId).toBe('oracle-0');
  }));

  it('Card details swaps the sheet for the preview', fakeAsync(() => {
    const { c, tile, fire, sheet } = render();
    const preview = spyOn(c, 'openPreview');
    fire(tile(1), touch());
    sheet()!.querySelector<HTMLButtonElement>('.qty-sheet-details')!.click();
    expect(c.qtySheetCard).toBeNull();
    expect(preview).toHaveBeenCalledOnceWith(jasmine.objectContaining({ oracleId: 'oracle-1' }));
  }));

  it('Close puts the sheet away, and so does closing the panel', fakeAsync(() => {
    const { c, fixture, tile, fire, sheet } = render();
    fire(tile(0), touch());
    sheet()!.querySelector<HTMLButtonElement>('.qty-sheet-close')!.click();
    fixture.changeDetectorRef.detectChanges();
    expect(sheet()).toBeNull();

    fire(tile(0), touch());
    c.isOpen = false;
    fixture.changeDetectorRef.detectChanges();
    expect(c.qtySheetCard).toBeNull();
  }));

  it('Enter on a result tile opens its preview; a click does not', fakeAsync(() => {
    const { c, tile, fire, sheet } = render();
    const preview = spyOn(c, 'openPreview');
    const button = tile(1).querySelector<HTMLButtonElement>('.card-open')!;
    expect(button.getAttribute('aria-label')).toBe('Card 1');
    expect(button.children.length).toBe(0);
    fire(button, new MouseEvent('click', { bubbles: true, detail: 0 }));
    expect(preview).toHaveBeenCalledOnceWith(jasmine.objectContaining({ oracleId: 'oracle-1' }));
    expect(sheet()).toBeNull();
    expect(c.tileInfoId).toBeNull();
  }));

  // Build mode drags a result into the deck with the browser's own drag, which a cancelled
  // press, or a press on a button inside the tile, never starts.
  it('a mouse press on a result lands on its draggable tile, uncancelled', fakeAsync(() => {
    const { tile } = render();
    const art = tile(0);
    art.scrollIntoView({ block: 'center' });
    const r = art.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)!;
    expect(hit.closest('button')).withContext('not the open button').toBeNull();
    expect(hit.closest('[draggable="true"]')).toBe(art.closest('.result-tile'));
    const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    hit.dispatchEvent(press);
    expect(press.defaultPrevented).toBeFalse();
  }));
});

describe("CardSearchPanelComponent — this collection's copies after a card change", () => {
  let c: CardSearchPanelComponent;
  let http: HttpTestingController;
  const row = (id: string, scryfallId: string, quantity: number): CollectionCardDto => ({
    id,
    oracleId: 'o',
    scryfallId,
    language: 'en',
    quantity,
    quantityFoil: 0,
    notes: null,
    addedAt: '2024-01-01',
    cardDetails: makeCard({ oracleId: 'o' }),
  });
  const rowReads = () => http.match('/api/collections/col/rows');

  beforeEach(async () => {
    const { gameApi, printings } = makeSpies();
    await buildModule(gameApi, printings);
    http = TestBed.inject(HttpTestingController);
    c = TestBed.createComponent(CardSearchPanelComponent).componentInstance;
    c.collectionId = 'col';
    c.results = [makeCard({ oracleId: 'o' })];
    c.ownedCards = [row('r1', 'p', 1)];
    // The results read also finds r9, a copy on another page of the collection.
    const read = rowReads();
    expect(read.length).toBe(1);
    expect(read[0].request.body).toEqual(['o']);
    read[0].flush([row('r1', 'p', 1), row('r9', 'z', 7)]);
  });
  afterEach(() => TestBed.resetTestingModule());

  it("takes an added or edited row from the page's answer instead of re-reading the results", () => {
    const first = c.ownedCards[0];
    c.ownedCards = [first, row('r2', 'q', 2)];
    expect(rowReads().length).toBe(0);
    expect(c.ownedEntry('o', 'q')?.quantity).toBe(2);
    c.ownedCards = [row('r1', 'p', 4), c.ownedCards[1]];
    expect(rowReads().length).toBe(0);
    expect(c.ownedEntry('o', 'p')?.quantity).toBe(4);
    expect(c.ownedEntry('o', 'q')?.quantity).toBe(2);
    expect(c.ownedEntry('o', 'z')?.quantity).toBe(7);
  });

  it('re-reads the results when a row left the page, which may be a remove or a new page', () => {
    c.ownedCards = [];
    const read = rowReads();
    expect(read.length).toBe(1);
    expect(read[0].request.body).toEqual(['o']);
  });

  it('re-reads when one of several rows left, even though the others stayed', () => {
    c.ownedCards = [c.ownedCards[0], row('r2', 'q', 2)];
    expect(rowReads().length).toBe(0);
    c.ownedCards = [c.ownedCards[1]];
    expect(rowReads().length).toBe(1);
  });

  it('re-reads when a row changes while a read is still out, which could answer stale', () => {
    c.ownedCards = [];
    expect(rowReads().length).toBe(1);
    c.ownedCards = [row('r1', 'p', 5)];
    expect(rowReads().length).toBe(1);
  });

  it('sends no second read when the same rows come in again while a read is out', () => {
    c.ownedCards = [];
    expect(rowReads().length).toBe(1);
    const same = c.ownedCards;
    c.ownedCards = same;
    expect(rowReads().length).toBe(0);
  });

  it('re-reads after a failed read instead of patching rows it never read', () => {
    c.ownedCards = [];
    rowReads()[0].flush('down', { status: 503, statusText: 'Unavailable' });
    c.ownedCards = [row('r2', 'q', 2)];
    expect(rowReads().length).toBe(1);
  });
});

// A deck has no collection to read (MtgEngine#115): the tiles count the deck's own rows, and
// an edit of one of them must not hide the others.
describe('CardSearchPanelComponent — deck copies after a card change', () => {
  const row = (id: string, oracleId: string, quantity: number): CollectionCardDto => ({
    id,
    oracleId,
    scryfallId: null,
    language: 'en',
    quantity,
    quantityFoil: 0,
    notes: null,
    addedAt: '2024-01-01',
    cardDetails: makeCard({ oracleId }),
  });

  it('keeps showing the copies of the rows that did not change', async () => {
    const { gameApi, printings } = makeSpies();
    await buildModule(gameApi, printings);
    const c = TestBed.createComponent(CardSearchPanelComponent).componentInstance;
    c.results = [makeCard({ oracleId: 'a' }), makeCard({ oracleId: 'b' })];
    const b = row('rb', 'b', 3);
    c.ownedCards = [row('ra', 'a', 1), b, row('rc', 'c', 1)];
    c.ownedCards = [c.ownedCards[0], b];
    c.ownedCards = [row('ra', 'a', 2), b];
    expect(c.ownedEntry('a')?.quantity).toBe(2);
    expect(c.ownedEntry('b')?.quantity).toBe(3);
    TestBed.inject(HttpTestingController).expectNone(() => true);
    TestBed.resetTestingModule();
  });

  // The count tab on a result (MtgEngine#635) counts the deck's copies per finish, across
  // boards, and the owned copies outside a deck.
  it("gives a result's count tab the deck's copies of each finish across its boards", async () => {
    const { gameApi, printings } = makeSpies();
    await buildModule(gameApi, printings);
    const c = TestBed.createComponent(CardSearchPanelComponent).componentInstance;
    c.isDeckContext = true;
    c.deckCards = [
      { ...row('m', 'a', 2), quantityFoil: 1, quantityEtched: 3, board: 'main' },
      { ...row('s', 'a', 1), quantityFoil: 4, board: 'side' },
      row('x', 'b', 9),
    ];
    expect(c.countRow('a')).toEqual({ quantity: 3, quantityFoil: 5, quantityEtched: 3 });
    expect(c.deckCount('a')).toBe(11);
    expect(c.countRow('z')).toEqual({ quantity: 0, quantityFoil: 0, quantityEtched: 0 });
    // One answer per card while the deck stands, so the tab is not handed a new row each check.
    expect(c.deckRow('a')).toBe(c.deckRow('a'));
    // A new deck is summed again.
    c.deckCards = [{ ...row('m', 'a', 6), board: 'main' }];
    expect(c.countRow('a')).toEqual({ quantity: 6, quantityFoil: 0, quantityEtched: 0 });
    // Picking a commander, the deck's count only crowds the row.
    c.commanderFilter = true;
    expect(c.countRow('a')).toBeNull();
    TestBed.resetTestingModule();
  });

  it("gives a result's count tab the owned row outside a deck, and none for a card not owned", async () => {
    const { gameApi, printings } = makeSpies();
    await buildModule(gameApi, printings);
    const c = TestBed.createComponent(CardSearchPanelComponent).componentInstance;
    c.deckCards = [row('m', 'a', 2)];
    c.ownedCards = [{ ...row('o', 'a', 7), quantityFoil: 1 }];
    expect(c.countRow('a')).toEqual(jasmine.objectContaining({ quantity: 7, quantityFoil: 1 }));
    expect(c.countRow('b')).toBeNull();
    TestBed.inject(HttpTestingController).expectNone(() => true);
    TestBed.resetTestingModule();
  });
});

// ── A search that failed is not an empty result (MtgEngine#443) ───────────────

describe('CardSearchPanelComponent — a search that failed', () => {
  let fixture: ComponentFixture<CardSearchPanelComponent>;
  let gameApi: jasmine.SpyObj<CardApiService>;
  const text = () =>
    (fixture.nativeElement as HTMLElement).querySelector('.panel-body')!.textContent!;

  beforeEach(async () => {
    const spies = makeSpies();
    gameApi = spies.gameApi;
    await buildModule(gameApi, spies.printings);
    fixture = TestBed.createComponent(CardSearchPanelComponent);
  });

  afterEach(() => TestBed.resetTestingModule());

  function search(query: string): void {
    fixture.componentInstance.searchText.setValue(query);
    tick(400);
    fixture.detectChanges();
  }

  it('says search needs a connection, never "No cards found", when it could not reach the server', fakeAsync(() => {
    gameApi.searchCards.and.returnValue(throwError(() => new HttpErrorResponse({ status: 0 })));
    initComponent(fixture);

    search('Lightning');

    expect(text()).toContain('Search needs a connection');
    expect(text()).toContain('Check your connection and try again.');
    expect(text()).not.toContain('No cards found');
  }));

  it('says the search failed, with the server’s reason, for any other failure', fakeAsync(() => {
    gameApi.searchCards.and.returnValue(
      throwError(
        () =>
          new HttpErrorResponse({
            status: 503,
            error: { detail: 'Card data is updating.' },
            headers: new HttpHeaders({ 'content-type': 'application/problem+json' }),
          }),
      ),
    );
    initComponent(fixture);

    search('Lightning');

    expect(text()).toContain("Search didn't work");
    expect(text()).toContain('Card data is updating.');
    expect(text()).not.toContain('No cards found');
  }));

  it('asks the user to try again when the failure carries no reason of its own', () => {
    expect(searchFailure(new Error('boom'))).toEqual({
      heading: "Search didn't work",
      message: 'Try again in a moment.',
    });
  });

  it('keeps a problem title, written for developers, off the screen', () => {
    const crash = new HttpErrorResponse({
      status: 500,
      error: { title: 'An error occurred while processing your request.' },
      headers: new HttpHeaders({ 'content-type': 'application/problem+json' }),
    });

    expect(searchFailure(crash).message).toBe('The server had a fault. Try again in a moment.');
  });

  it('says search needs a connection when a proxy answers for a stopped API', () => {
    const proxy = new HttpErrorResponse({
      status: 500,
      error: '',
      headers: new HttpHeaders({ 'content-type': 'text/plain' }),
    });

    expect(searchFailure(proxy).heading).toBe('Search needs a connection');
  });

  it('still says "No cards found" when the search worked and matched nothing', fakeAsync(() => {
    initComponent(fixture);

    search('Zzyzx');

    expect(text()).toContain('No cards found');
    expect(text()).not.toContain('Search needs a connection');
  }));

  it('sends the same search again from Try again, and shows what it finds', fakeAsync(() => {
    gameApi.searchCards.and.returnValue(throwError(() => new HttpErrorResponse({ status: 0 })));
    initComponent(fixture);
    search('Lightning');
    gameApi.searchCards.calls.reset();
    gameApi.searchCards.and.returnValue(
      of([makeCard({ oracleId: 'bolt', name: 'Lightning Bolt' })]),
    );

    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.le-action')!.click();
    tick(400);
    fixture.detectChanges();

    expect(gameApi.searchCards).toHaveBeenCalledTimes(1);
    expect(gameApi.searchCards.calls.mostRecent().args[0]).toContain('Lightning');
    expect(text()).not.toContain('Search needs a connection');
    expect(text()).toContain('1 result');
  }));

  it('drops the failure when the query is cleared', fakeAsync(() => {
    gameApi.searchCards.and.returnValue(throwError(() => new HttpErrorResponse({ status: 0 })));
    initComponent(fixture);
    search('Lightning');

    search('');

    expect(text()).not.toContain('Search needs a connection');
  }));
});

// ── The search box and its toggles at the control height (MtgEngine#457) ─────

@Component({
  standalone: true,
  imports: [CardSearchPanelComponent],
  template: `<app-card-search-panel
    class="is-open"
    [isOpen]="true"
    [boardMode]="true"
    collectionId="col"
  />`,
})
class PanelHostComponent {}

describe('Card search box at the control height', () => {
  let fixture: ComponentFixture<PanelHostComponent>;
  const el = () => fixture.nativeElement as HTMLElement;
  const ctlH = () =>
    parseFloat(getComputedStyle(el().querySelector('.search-input')!).getPropertyValue('--ctl-h'));

  beforeEach(fakeAsync(() => {
    const { gameApi, printings } = makeSpies();
    // A collection panel: its undo and owned-copy badges read the store.
    TestBed.configureTestingModule({ providers: [provideMockStore()] });
    buildModule(gameApi, printings);
    fixture = TestBed.createComponent(PanelHostComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.nativeElement.style.cssText = 'display:block;width:375px;height:640px';
    fixture.detectChanges();
    tick(400);
    fixture.detectChanges();
  }));

  afterEach(() => {
    fixture.nativeElement.remove();
    TestBed.resetTestingModule();
  });

  it('is as tall as every other control', () => {
    expect(ctlH()).toBeGreaterThan(0);
    expect(el().querySelector('.search-input')!.getBoundingClientRect().height).toBe(ctlH());
  });

  it('gives each match toggle a square target the height of the box, with its name and state', () => {
    const flags = Array.from(el().querySelectorAll<HTMLButtonElement>('.search-flag-btn'));
    expect(flags.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Match case',
      'Match whole word',
      'Use regular expression',
    ]);
    for (const b of flags) {
      const r = b.getBoundingClientRect();
      expect([r.width, r.height]).toEqual([ctlH(), ctlH()]);
      expect(parseFloat(getComputedStyle(b).fontSize)).toBeGreaterThanOrEqual(12);
      expect(b.getAttribute('aria-pressed')).toBe('false');
    }
    flags[0].click();
    fixture.detectChanges();
    expect(flags[0].getAttribute('aria-pressed')).toBe('true');
  });

  it('keeps typed text clear of the toggles', () => {
    const input = el().querySelector<HTMLInputElement>('.search-input')!;
    const flags = el().querySelector('.search-flags')!.getBoundingClientRect();
    const textRight =
      input.getBoundingClientRect().right - parseFloat(getComputedStyle(input).paddingRight);
    expect(textRight).toBeLessThanOrEqual(flags.left);
  });

  it('puts the copy-language row on the search box left edge', () => {
    const label = el().querySelector('.copy-language-label')!.getBoundingClientRect();
    const box = el().querySelector('.search-input')!.getBoundingClientRect();
    expect(label.left).toBe(box.left);
  });

  it('offers clear as a named button the height of the box once there is text', fakeAsync(() => {
    const panel = fixture.debugElement.children[0].componentInstance as CardSearchPanelComponent;
    panel.searchText.setValue('bolt');
    fixture.detectChanges();
    tick(400);
    fixture.detectChanges();
    const clear = el().querySelector<HTMLButtonElement>('button.search-clear')!;
    expect(clear.getAttribute('aria-label')).toBe('Clear search');
    expect(clear.getBoundingClientRect().height).toBe(ctlH());
    const input = el().querySelector<HTMLInputElement>('.search-input')!;
    const textRight =
      input.getBoundingClientRect().right - parseFloat(getComputedStyle(input).paddingRight);
    expect(textRight).toBeLessThanOrEqual(clear.getBoundingClientRect().left);
    clear.click();
    fixture.detectChanges();
    tick(400);
    expect(panel.searchText.value).toBe('');
  }));
});
