import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideMockActions } from '@ngrx/effects/testing';
import { provideMockStore, MockStore } from '@ngrx/store/testing';
import { NEVER } from 'rxjs';
import { BreakpointsService } from '../../shared/breakpoints.service';
import { makeCard } from '../../testing/test-factories';
import { DeckDetailDto } from '../../services/deck-api.service';
import { DeckActions } from '../../store/deck/deck.actions';
import { DeckBuildComponent } from './deck-build.component';

describe('DeckBuildComponent', () => {
  const card = makeCard({ name: 'Island' });
  const row = {
    id: 'r',
    oracleId: card.oracleId,
    scryfallId: 'a',
    quantity: 1,
    quantityFoil: 0,
    cardDetails: card,
    notes: null,
    addedAt: '',
  };
  const deck: DeckDetailDto = {
    id: 'd',
    coverUri: null,
    commanderOracleId: null,
    tags: [],
    notes: null,
    isPublished: false,
    createdAt: '',
    updatedAt: '',
    name: 'Water',
    cards: [row],
    format: 'modern',
    legality: { isLegal: false, cardCount: 1, issues: ['DeckSize'], cards: [] },
  };
  let fixture: ComponentFixture<DeckBuildComponent>;
  let build: DeckBuildComponent;
  let host: HTMLElement;
  let closes: number;
  let saved: unknown;
  const phone = signal(true);

  beforeEach(() => {
    phone.set(true);
    saved = history.state;
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideNoopAnimations(),
        provideMockActions(() => NEVER),
        provideMockStore({
          initialState: { auth: { username: 'test' }, deck: { activeDeck: deck }, collection: {} },
        }),
        {
          provide: BreakpointsService,
          useValue: { ...new BreakpointsService(), isNavCollapsed: phone },
        },
      ],
    });
    fixture = TestBed.createComponent(DeckBuildComponent);
    host = fixture.nativeElement;
    build = fixture.componentInstance;
    fixture.componentRef.setInput('deck', deck);
    fixture.componentRef.setInput('boardCounts', { main: 1, side: 2, maybe: 3 });
    closes = 0;
    build.closed.subscribe(() => closes++);
    // Keep navigation inside Karma's frame while exercising the real state and popstate listener.
    spyOn(history, 'pushState').and.callFake((state, title) => history.replaceState(state, title));
    spyOn(history, 'back');
    history.replaceState({ navigationId: 7 }, '');
  });
  afterEach(() => history.replaceState(saved, ''));

  function click(selector: string) {
    host.querySelector<HTMLButtonElement>(selector)!.click();
    fixture.detectChanges();
  }

  it('reuses the phone history entry on reload and closes once on Back', () => {
    history.replaceState({ deckBuild: true, navigationId: 7 }, '');
    fixture.detectChanges();
    window.dispatchEvent(new Event('resize'));
    expect(history.pushState).not.toHaveBeenCalled();
    window.dispatchEvent(new PopStateEvent('popstate'));
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(closes).toBe(1);
    expect(history.back).not.toHaveBeenCalled();
  });

  it('adds one entry when narrowing and Done consumes it without closing twice', () => {
    phone.set(false);
    fixture.detectChanges();
    expect(history.pushState).not.toHaveBeenCalled();
    phone.set(true);
    window.dispatchEvent(new Event('resize'));
    window.dispatchEvent(new Event('resize'));
    fixture.detectChanges();
    expect(history.pushState).toHaveBeenCalledOnceWith({ navigationId: 7, deckBuild: true }, '');
    click('.summary [data-undo-focus]');
    expect(history.back).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(closes).toBe(1);
  });

  it('lets an inner control consume Escape, then dismisses Rules before Build', () => {
    fixture.detectChanges();
    click('.rules');
    expect(host.querySelector('.sheet p')?.textContent).toBe('Main must have at least 60 cards.');
    const escape = () =>
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    const consumed = escape();
    consumed.preventDefault();
    const workspace = host.querySelector('.workspace')!;
    workspace.dispatchEvent(consumed);
    expect(build.sheet()).toBe('Rules');
    workspace.dispatchEvent(escape());
    fixture.detectChanges();
    expect(host.querySelector('.sheet')).toBeNull();
    expect(closes).toBe(0);
    workspace.dispatchEvent(escape());
    expect(closes).toBe(1);
    expect(history.back).toHaveBeenCalledTimes(1);
  });

  it('shows destinations on Search and board counts on Deck, suppressing empty ownership badges', () => {
    fixture.componentRef.setInput('owned', new Set());
    fixture.detectChanges();
    expect(build.options()).toEqual([
      { value: 'main', label: 'Main (1)', buttonLabel: 'Main', buttonPrefix: 'To' },
      { value: 'side', label: 'Side (2)', buttonLabel: 'Side', buttonPrefix: 'To' },
      { value: 'maybe', label: 'Maybe (3)', buttonLabel: 'Maybe', buttonPrefix: 'To' },
    ]);
    click('[aria-controls="build-deck"]');
    expect(build.options()).toEqual([
      { value: 'main', label: 'Main (1)' },
      { value: 'side', label: 'Side (2)' },
      { value: 'maybe', label: 'Maybe (3)' },
    ]);
    expect(host.querySelector('.deck-list .row-name')?.textContent).toBe('Island');
    expect(host.querySelector('.unowned')).toBeNull();
    fixture.componentRef.setInput('owned', new Set(['other']));
    fixture.detectChanges();
    expect(host.querySelector('.unowned')?.textContent).toBe('Not owned');
  });

  it('keeps search focus on plus after the last minus and gives an explicit printing priority', fakeAsync(() => {
    const historyKey = 'mtg-search-history';
    const previous = localStorage.getItem(historyKey);
    const actions: unknown[] = [];
    TestBed.inject(MockStore).scannedActions$.subscribe((a) => {
      if (a.type === DeckActions.buildStep.type) actions.push(a);
    });
    fixture.detectChanges();
    tick(351);
    TestBed.inject(HttpTestingController)
      .expectOne((r) => r.url.endsWith('/cards/search'))
      .flush([card]);
    build.panel.searchSelectedScryfallId.set(card.oracleId, 'selected');
    fixture.detectChanges();
    const minus = host.querySelector<HTMLButtonElement>('.results .steps button')!;
    minus.focus();
    minus.click();
    expect(document.activeElement).toBe(host.querySelector('.results .steps button:last-child'));
    try {
      build.searchEdit(card, 1, 'preview');
      expect(build.panel.searchHistory[0]).toBe('Island');
      expect(actions).toEqual([
        DeckActions.buildStep({ deckId: 'd', row: deck.cards[0], delta: -1 }),
        jasmine.objectContaining({
          deckId: 'd',
          delta: 1,
          row: jasmine.objectContaining({ scryfallId: 'preview' }),
        }),
      ]);
    } finally {
      if (previous == null) localStorage.removeItem(historyKey);
      else localStorage.setItem(historyKey, previous);
    }
  }));

  it('filters the deck, clears back to the field and focuses it when removing its last row', () => {
    const actions: unknown[] = [];
    TestBed.inject(MockStore).scannedActions$.subscribe((a) => actions.push(a));
    fixture.detectChanges();
    click('[aria-controls="build-deck"]');
    const field = host.querySelector<HTMLInputElement>('.tools input')!;
    field.value = 'Swamp';
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(host.querySelector('.deck-list .empty')?.textContent).toContain(
      'No card matches "Swamp"',
    );
    click('.deck-list .empty button');
    expect(build.state.query()).toBe('');
    expect(document.activeElement).toBe(field);
    host.querySelector<HTMLButtonElement>('.deck-list .steps button')!.focus();
    click('.deck-list .steps button');
    expect(document.activeElement).toBe(field);
    expect(actions.at(-1)).toEqual(
      DeckActions.buildStep({ deckId: 'd', row: deck.cards[0], delta: -1 }),
    );
  });
});
