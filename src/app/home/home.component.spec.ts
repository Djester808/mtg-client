import { expectRadioCycle } from '../testing/radio-cycle.spec';
import { HttpErrorResponse } from '@angular/common/http';
import { TestBed, fakeAsync, tick, ComponentFixture } from '@angular/core/testing';
import { ReactiveFormsModule, FormsModule } from '@angular/forms';
import { CommonModule } from '@angular/common';
import { ElementRef, ChangeDetectorRef } from '@angular/core';
import { provideMockStore } from '@ngrx/store/testing';
import { of, Subject, throwError } from 'rxjs';
import { HomeComponent } from './home.component';
import { CardApiService } from '../services/card-api.service';
import { PrintingsService } from '../services/printings.service';
import { ManaCostComponent } from '../components/mana-cost/mana-cost.component';
import { CardModalComponent } from '../components/card-modal/card-modal.component';
import { makeCard } from '../testing/test-factories';
import { CardDto } from '../models/card.models';

function makeCards(n: number): CardDto[] {
  return Array.from({ length: n }, (_, i) =>
    makeCard({ cardId: `card-${i}`, oracleId: `oracle-${i}`, name: `Card ${i}` }),
  );
}

describe('HomeComponent — search flags', () => {
  let component: HomeComponent;
  let fixture: ComponentFixture<HomeComponent>;
  let gameApi: jasmine.SpyObj<CardApiService>;
  let searchSpy: jasmine.Spy;

  beforeEach(async () => {
    gameApi = jasmine.createSpyObj('CardApiService', ['searchCards', 'getSets']);
    gameApi.getSets.and.returnValue(of([]));
    gameApi.searchCards.and.returnValue(of([]));

    const printings = jasmine.createSpyObj('PrintingsService', ['cached', 'has', 'get']);
    printings.cached.and.returnValue(null);
    printings.has.and.returnValue(false);
    printings.get.and.returnValue(of([]));

    await TestBed.configureTestingModule({
      imports: [HomeComponent, CommonModule, ReactiveFormsModule, FormsModule],
      providers: [
        provideMockStore({ initialState: { game: { cards: {} } } }),
        { provide: CardApiService, useValue: gameApi },
        { provide: PrintingsService, useValue: printings },
        { provide: ElementRef, useValue: { nativeElement: document.createElement('div') } },
        ChangeDetectorRef,
      ],
    })
      .overrideComponent(HomeComponent, {
        remove: { imports: [ManaCostComponent, CardModalComponent] },
      })
      .compileComponents();
  });

  // Create the component inside fakeAsync so ngOnInit's debounce timers are
  // fake timers from the start, allowing tick() to control them reliably.
  beforeEach(fakeAsync(() => {
    fixture = TestBed.createComponent(HomeComponent);
    component = fixture.componentInstance;
    searchSpy = gameApi.searchCards;
    fixture.detectChanges();
    tick(400); // drain initial debounce (empty query → no searchCards call)
    searchSpy.calls.reset();
  }));

  afterEach(() => TestBed.resetTestingModule());

  it('opens the search printing both before and after the list is cached', () => {
    const service = TestBed.inject(PrintingsService) as jasmine.SpyObj<PrintingsService>;
    const card = { ...makeCard(), scryfallId: 'second' };
    const list = [
      { scryfallId: 'first' },
      { scryfallId: 'second' },
    ] as import('../models/card.models').PrintingDto[];
    const answer = new Subject<typeof list>();
    service.get.and.returnValue(answer);
    component.openCard(card);
    expect(component.modalViewScryfallId).toBe('second');
    answer.next(list);
    expect(component.modalViewScryfallId).toBe('second');
    service.cached.and.returnValue(list);
    component.openCard(card);
    expect(component.modalViewScryfallId).toBe('second');
  });

  it('cycles through sort fields without reversing direction', () => {
    const direction = component.sortDir;
    expectRadioCycle(fixture, 'Sort', 2);
    expect(component.sortDir).toBe(direction);
  });

  it('says the set button is current only while a set is chosen', () => {
    const button = (fixture.nativeElement as HTMLElement).querySelector('.set-trigger')!;
    expect(button.getAttribute('aria-current')).toBeNull();

    component.activeSet = 'blb';
    fixture.changeDetectorRef.markForCheck();
    fixture.detectChanges();

    expect(button.getAttribute('aria-current')).toBe('true');
  });

  // ---- Initial state ------------------------------------------

  it('All Sets closes on a tap on the blank part of its own wrapper', () => {
    const host: HTMLElement = fixture.nativeElement;
    host.querySelector<HTMLButtonElement>('.set-trigger')!.click();
    fixture.detectChanges();

    // At large text on a phone the wrapper is the picker's backdrop.
    host.querySelector<HTMLElement>('.set-dropdown-wrap')!.click();
    fixture.detectChanges();

    expect(host.querySelector('.set-dropdown')).toBeNull();
  });

  for (const sets of [false, true]) {
    it(
      'retries the identical Home ' +
        (sets ? 'sets' : 'card') +
        ' query before reporting no matches',
      fakeAsync(() => {
        const host: HTMLElement = fixture.nativeElement;
        const request: jasmine.Spy = sets ? gameApi.getSets : gameApi.searchCards;
        request.calls.reset();
        request.and.returnValues(
          throwError(
            () =>
              new HttpErrorResponse({
                status: 429,
                error: { detail: 'Too many requests. Try again in 37 seconds.' },
              }),
          ),
          of([]),
        );
        component.toggleColor('G');
        component.searchText.setValue('bolt');
        tick(400);
        if (sets) host.querySelector<HTMLButtonElement>('.set-trigger')!.click();
        fixture.detectChanges();
        const empty = sets ? 'No sets to show' : 'No cards found';
        expect(host.textContent).not.toContain(empty);
        expect(host.querySelector('.empty-sub')?.textContent).toBe(
          'Too many requests. Try again in 37 seconds.',
        );
        expect(host.textContent).toContain(sets ? "Sets didn't load" : "Search didn't work");
        tick(37000); // Try again is held for the wait.
        fixture.detectChanges();
        host.querySelector<HTMLButtonElement>('app-load-error button')!.click();
        tick(400);
        fixture.detectChanges();
        expect(request.calls.allArgs()).toEqual([
          request.calls.first().args,
          request.calls.first().args,
        ]);
        expect(host.textContent).toContain(empty);
        expect(host.querySelector('app-load-error')).toBeNull();
      }),
    );
  }

  it('keeps Home rows and retries the same offset', fakeAsync(() => {
    const rows = makeCards(60).map((card) => ({ ...card, manaCost: '' }));
    searchSpy.and.returnValues(
      of(rows),
      throwError(
        () =>
          new HttpErrorResponse({
            status: 429,
            error: { detail: 'Too many requests. Try again in 37 seconds.' },
          }),
      ),
      of([]),
    );
    component.searchText.setValue('elf');
    tick(400);
    component.loadMore();
    fixture.detectChanges();
    expect(component.results).toEqual(rows);
    expect(fixture.nativeElement.textContent).toContain(
      'Too many requests. Try again in 37 seconds.',
    );
    expect(fixture.nativeElement.textContent).toContain("More cards didn't load");
    tick(37000);
    fixture.detectChanges();
    fixture.nativeElement.querySelector('app-load-error button').click();
    fixture.detectChanges();
    expect(searchSpy.calls.argsFor(2)).toEqual(searchSpy.calls.argsFor(1));
    expect(searchSpy.calls.argsFor(2)[2]).toBe(60);
    expect(component.hasMore).toBeFalse();
    expect(component.results).toEqual(rows);
  }));

  it('distinguishes no sets from no matches', fakeAsync(() => {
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
    button.click();
    check(false);
    button.click();
    check(true);
    document.body.click();
    check(false);
  }));

  it('names the page in one heading, for screen readers and route-change focus', () => {
    const headings = fixture.nativeElement.querySelectorAll('h1');
    expect(headings.length).toBe(1);
    expect(headings[0].textContent.trim()).toBe('Card search');
  });

  it('cancels an old page when the query changes', fakeAsync(() => {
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

  it('defaults all flags to false', () => {
    expect(component.matchCase).toBeFalse();
    expect(component.matchWord).toBeFalse();
    expect(component.useRegex).toBeFalse();
  });

  // ---- Toggle methods -----------------------------------------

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

  it('Clear does not search the words it just emptied (MtgEngine#915)', fakeAsync(() => {
    component.toggleColor('R');
    component.searchText.setValue('bolt');
    tick(400);
    searchSpy.calls.reset();

    component.clearFilters();
    tick(400);

    expect(searchSpy).not.toHaveBeenCalled();
    expect(component.searched).toBeFalse();
    expect(component.results).toEqual([]);
  }));

  // ---- clearFilters resets flags ------------------------------

  it('clearFilters resets all flags to false', () => {
    component.matchCase = true;
    component.matchWord = true;
    component.useRegex = true;

    component.clearFilters();

    expect(component.matchCase).toBeFalse();
    expect(component.matchWord).toBeFalse();
    expect(component.useRegex).toBeFalse();
  });

  // ---- Flags passed to searchCards ----------------------------

  it('passes matchCase=true to searchCards when flag is active', fakeAsync(() => {
    component.matchCase = true;
    component.searchText.setValue('lightning');
    tick(400);

    const args = searchSpy.calls.mostRecent().args;
    expect(args[5]).toBeTrue(); // matchCase
    expect(args[6]).toBeFalse(); // matchWord
    expect(args[7]).toBeFalse(); // useRegex
  }));

  it('passes matchWord=true to searchCards when flag is active', fakeAsync(() => {
    component.matchWord = true;
    component.searchText.setValue('bolt');
    tick(400);

    const args = searchSpy.calls.mostRecent().args;
    expect(args[5]).toBeFalse(); // matchCase
    expect(args[6]).toBeTrue(); // matchWord
    expect(args[7]).toBeFalse(); // useRegex
  }));

  it('passes useRegex=true to searchCards when flag is active', fakeAsync(() => {
    component.useRegex = true;
    component.searchText.setValue('^Bolt');
    tick(400);

    const args = searchSpy.calls.mostRecent().args;
    expect(args[5]).toBeFalse(); // matchCase
    expect(args[6]).toBeFalse(); // matchWord
    expect(args[7]).toBeTrue(); // useRegex
  }));

  it('passes all three flags when all active', fakeAsync(() => {
    component.matchCase = true;
    component.matchWord = true;
    component.useRegex = true;
    component.searchText.setValue('Rat');
    tick(400);

    const args = searchSpy.calls.mostRecent().args;
    expect(args[5]).toBeTrue();
    expect(args[6]).toBeTrue();
    expect(args[7]).toBeTrue();
  }));

  it('passes all false when no flags active', fakeAsync(() => {
    component.searchText.setValue('rat');
    tick(400);

    const args = searchSpy.calls.mostRecent().args;
    expect(args[5]).toBeFalse();
    expect(args[6]).toBeFalse();
    expect(args[7]).toBeFalse();
  }));

  // ---- Toggling a flag re-triggers an active search -----------

  it('toggling matchCase re-runs the search', fakeAsync(() => {
    component.searchText.setValue('rat');
    tick(400);
    const callsBefore = searchSpy.calls.count();

    component.toggleMatchCase();
    tick(400);

    expect(searchSpy.calls.count()).toBeGreaterThan(callsBefore);
    const args = searchSpy.calls.mostRecent().args;
    expect(args[5]).toBeTrue();
  }));

  // ---- Load more passes current flags -------------------------

  it('loadMore passes current flags to searchCards', fakeAsync(() => {
    gameApi.searchCards.and.returnValue(of(makeCards(60))); // full page → hasMore
    component.matchCase = true;
    component.searchText.setValue('rat');
    tick(400);

    gameApi.searchCards.and.returnValue(of(makeCards(10)));
    component.loadMore();
    tick(10);

    const args = searchSpy.calls.mostRecent().args;
    expect(args[5]).toBeTrue(); // matchCase carried forward
  }));

  // ---- Controls in the field (MtgEngine#601) ----------------------

  const flagButtons = (): HTMLButtonElement[] =>
    Array.from(fixture.nativeElement.querySelectorAll('.search-flag-btn'));
  const clearButton = (): HTMLButtonElement | null =>
    fixture.nativeElement.querySelector('button.search-clear');

  it('draws the clear control only while the field has text, as a button named "Clear search"', () => {
    expect(clearButton()).toBeNull();

    component.searchText.setValue('bolt');
    fixture.detectChanges();

    const clear = clearButton()!;
    expect(clear.tagName).toBe('BUTTON');
    expect(clear.type).toBe('button');
    expect(clear.getAttribute('aria-label')).toBe('Clear search');
  });

  it('empties the field and puts the caret back in it when the clear button is pressed', () => {
    document.body.appendChild(fixture.nativeElement);
    const input: HTMLInputElement = fixture.nativeElement.querySelector('.search-input');
    component.searchText.setValue('bolt');
    fixture.detectChanges();

    clearButton()!.click();
    fixture.detectChanges();

    expect(component.searchText.value).toBe('');
    expect(document.activeElement).toBe(input);
    expect(clearButton()).toBeNull();
    fixture.nativeElement.remove();
  });

  it('names each flag and exposes whether it is on through aria-pressed', () => {
    const [matchCase, matchWord, useRegex] = flagButtons();
    expect(flagButtons().map((b) => b.getAttribute('aria-label'))).toEqual([
      'Match case',
      'Match whole word',
      'Use regular expression',
    ]);
    expect(flagButtons().map((b) => b.getAttribute('aria-pressed'))).toEqual([
      'false',
      'false',
      'false',
    ]);

    matchWord.click();
    fixture.detectChanges();
    expect(flagButtons().map((b) => b.getAttribute('aria-pressed'))).toEqual([
      'false',
      'true',
      'false',
    ]);

    // Independent toggles: turning one on never turns another off, and a second press is off.
    useRegex.click();
    matchCase.click();
    matchWord.click();
    fixture.detectChanges();
    expect(flagButtons().map((b) => b.getAttribute('aria-pressed'))).toEqual([
      'true',
      'false',
      'true',
    ]);
  });
});

// ── Home query builder ────────────────────────────────────────────────────────

describe('HomeComponent — query builder', () => {
  let component: HomeComponent;
  let fixture: ComponentFixture<HomeComponent>;
  let gameApi: jasmine.SpyObj<CardApiService>;

  beforeEach(async () => {
    gameApi = jasmine.createSpyObj('CardApiService', ['searchCards', 'getSets']);
    gameApi.getSets.and.returnValue(of([]));
    gameApi.searchCards.and.returnValue(of([]));
    const printings = jasmine.createSpyObj('PrintingsService', ['cached', 'has', 'get']);
    printings.cached.and.returnValue(null);
    printings.has.and.returnValue(false);
    printings.get.and.returnValue(of([]));

    await TestBed.configureTestingModule({
      imports: [HomeComponent, CommonModule, ReactiveFormsModule, FormsModule],
      providers: [
        provideMockStore({ initialState: { game: { cards: {} } } }),
        { provide: CardApiService, useValue: gameApi },
        { provide: PrintingsService, useValue: printings },
        { provide: ElementRef, useValue: { nativeElement: document.createElement('div') } },
        ChangeDetectorRef,
      ],
    })
      .overrideComponent(HomeComponent, {
        remove: { imports: [ManaCostComponent, CardModalComponent] },
      })
      .compileComponents();
  });

  beforeEach(fakeAsync(() => {
    fixture = TestBed.createComponent(HomeComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    tick(400);
    gameApi.searchCards.calls.reset();
    gameApi.getSets.calls.reset();
  }));

  afterEach(() => TestBed.resetTestingModule());

  it('sends name+oracle OR query for plain text', fakeAsync(() => {
    component.searchText.setValue('flying');
    tick(400);
    const query: string = gameApi.searchCards.calls.mostRecent().args[0];
    expect(query).toBe('(name:"flying" or o:"flying")');
  }));

  it('includes oracle text token in getSets call', fakeAsync(() => {
    component.searchText.setValue('flying');
    tick(400);
    const q: string | undefined = gameApi.getSets.calls.mostRecent().args[0];
    expect(q).toContain('o:"flying"');
  }));

  it('does not search when text is shorter than 2 characters', fakeAsync(() => {
    component.searchText.setValue('f');
    tick(400);
    expect(gameApi.searchCards).not.toHaveBeenCalled();
  }));

  it('appends set token to query when activeSet is set', fakeAsync(() => {
    component.activeSet = 'dom';
    component.searchText.setValue('flying');
    tick(400);
    const query: string = gameApi.searchCards.calls.mostRecent().args[0];
    expect(query).toContain('(name:"flying" or o:"flying")');
    expect(query).toContain('s:dom');
  }));

  it('sends only set token when there is no text', fakeAsync(() => {
    component.selectSetFromDrop('dom');
    tick(400);
    const query: string = gameApi.searchCards.calls.mostRecent().args[0];
    expect(query).toBe('s:dom');
  }));

  it('appends type token alongside oracle text query', fakeAsync(() => {
    component.toggleType('Creature');
    component.searchText.setValue('flying');
    tick(400);
    const query: string = gameApi.searchCards.calls.mostRecent().args[0];
    expect(query).toContain('(name:"flying" or o:"flying")');
    expect(query).toContain('t:creature');
  }));
});

// ── Home flip ─────────────────────────────────────────────────────────────────

describe('HomeComponent — flip', () => {
  let component: HomeComponent;
  let fixture: ComponentFixture<HomeComponent>;
  let gameApi: jasmine.SpyObj<CardApiService>;

  const DFC = makeCard({
    cardId: 'dfc-1',
    imageUriNormal: 'front.jpg',
    imageUriNormalBack: 'back.jpg',
  });
  const MONO = makeCard({
    cardId: 'mono-1',
    imageUriNormal: 'front.jpg',
    imageUriNormalBack: null,
  });

  beforeEach(async () => {
    gameApi = jasmine.createSpyObj('CardApiService', ['searchCards', 'getSets']);
    gameApi.getSets.and.returnValue(of([]));
    gameApi.searchCards.and.returnValue(of([]));
    const printings = jasmine.createSpyObj('PrintingsService', ['cached', 'has', 'get']);
    printings.cached.and.returnValue(null);
    printings.has.and.returnValue(false);
    printings.get.and.returnValue(of([]));

    await TestBed.configureTestingModule({
      imports: [HomeComponent, CommonModule, ReactiveFormsModule, FormsModule],
      providers: [
        provideMockStore({ initialState: { game: { cards: {} } } }),
        { provide: CardApiService, useValue: gameApi },
        { provide: PrintingsService, useValue: printings },
        { provide: ElementRef, useValue: { nativeElement: document.createElement('div') } },
        ChangeDetectorRef,
      ],
    })
      .overrideComponent(HomeComponent, {
        remove: { imports: [ManaCostComponent, CardModalComponent] },
      })
      .compileComponents();
  });

  beforeEach(fakeAsync(() => {
    fixture = TestBed.createComponent(HomeComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    tick(400);
  }));

  afterEach(() => TestBed.resetTestingModule());

  // ---- toggleFlip ------------------------------------------

  it('adds cardId to flippedIds on first toggle', () => {
    const ev = new MouseEvent('click');
    component.toggleFlip(DFC, ev);
    expect(component.flippedIds.has('dfc-1')).toBeTrue();
  });

  it('removes cardId from flippedIds on second toggle', () => {
    const ev = new MouseEvent('click');
    component.toggleFlip(DFC, ev);
    component.toggleFlip(DFC, ev);
    expect(component.flippedIds.has('dfc-1')).toBeFalse();
  });

  it('stops propagation so the card modal does not open', () => {
    const ev = jasmine.createSpyObj<MouseEvent>('MouseEvent', ['stopPropagation']);
    component.toggleFlip(DFC, ev);
    expect(ev.stopPropagation).toHaveBeenCalled();
  });

  // ---- cardImage -------------------------------------------

  it('returns imageUriNormal when card is not flipped', () => {
    expect(component.cardImage(DFC)).toBe('front.jpg');
  });

  it('returns imageUriNormalBack when card is flipped', () => {
    const ev = new MouseEvent('click');
    component.toggleFlip(DFC, ev);
    expect(component.cardImage(DFC)).toBe('back.jpg');
  });

  it('returns imageUriNormal even when flipped if card has no back face', () => {
    const ev = new MouseEvent('click');
    component.toggleFlip(MONO, ev);
    expect(component.cardImage(MONO)).toBe('front.jpg');
  });

  // ---- State resets ----------------------------------------

  it('clears flippedIds when new search results arrive', fakeAsync(() => {
    const ev = new MouseEvent('click');
    component.toggleFlip(DFC, ev);
    expect(component.flippedIds.size).toBe(1);

    gameApi.searchCards.and.returnValue(of([DFC]));
    component.searchText.setValue('rat');
    tick(400);

    expect(component.flippedIds.size).toBe(0);
  }));

  it('clears flippedIds when clearFilters is called', () => {
    const ev = new MouseEvent('click');
    component.toggleFlip(DFC, ev);
    component.clearFilters();
    expect(component.flippedIds.size).toBe(0);
  });

  it('preserves flippedIds across loadMore', fakeAsync(() => {
    gameApi.searchCards.and.returnValue(of([DFC]));
    component.searchText.setValue('rat');
    tick(400);

    const ev = new MouseEvent('click');
    component.toggleFlip(DFC, ev);

    gameApi.searchCards.and.returnValue(of([MONO]));
    component.loadMore();
    tick(10);

    expect(component.flippedIds.has('dfc-1')).toBeTrue();
  }));
});
