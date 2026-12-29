import { CollectionUndoService } from '../../services/collection-undo.service';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideMockActions } from '@ngrx/effects/testing';
import { provideMockStore, MockStore } from '@ngrx/store/testing';
import { NEVER } from 'rxjs';
import { BreakpointsService } from '../../shared/breakpoints.service';
import { makeCard } from '../../testing/test-factories';
import { DeckDetailDto } from '../../services/deck-api.service';
import { DeckActions } from '../../store/deck/deck.actions';
import { DeckBuildComponent } from './deck-build.component';
import { DeckCheckVoice } from '../deck-status/deck-check-voice.service';
import { ManaColor } from '../../models/enums';

describe('DeckBuildComponent', () => {
  const card = makeCard({ name: 'Island', cardId: 'oracle-1' });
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
  const touch = signal(true);

  beforeEach(() => {
    phone.set(true);
    touch.set(true);
    saved = history.state;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideNoopAnimations(),
        provideMockActions(() => NEVER),
        // The deck page's, which Build sits in.
        DeckCheckVoice,
        provideMockStore({
          initialState: { auth: { username: 'test' }, deck: { activeDeck: deck }, collection: {} },
        }),
        {
          provide: BreakpointsService,
          useValue: {
            ...new BreakpointsService(),
            isNavCollapsed: phone,
            isPhone: phone,
            isTouch: touch,
            isShortViewport: signal(false),
            isShortLandscape: signal(false),
          },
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

  function searchPage() {
    tick(351);
    return TestBed.inject(HttpTestingController).expectOne((r) => r.url.endsWith('/cards/search'));
  }

  it('requests every card on entry, one letter, clear and paging, retrying the same failed page', fakeAsync(() => {
    fixture.detectChanges();
    function page(query: string, offset = 0) {
      const req = searchPage();
      expect(req.request.params.get('q')).toBe(query);
      expect(req.request.params.get('offset')).toBe(String(offset));
      return req;
    }
    page('cmc>=0 f:modern').flush([card]);
    build.panel.searchText.setValue('Is');
    page('(name:"Is" or o:"Is")').flush([card]);
    build.panel.searchText.setValue('I');
    page('cmc>=0 f:modern').flush([card]);
    build.clear();
    page('cmc>=0 f:modern').flush(
      Array.from({ length: 20 }, (_, i) => ({ ...card, oracleId: String(i), cardId: String(i) })),
    );
    fixture.detectChanges();
    click('.results > button');
    page('cmc>=0 f:modern', 20).flush(null, { status: 503, statusText: 'Unavailable' });
    fixture.detectChanges();
    expect(host.querySelectorAll('.results app-deck-build-row').length).toBe(20);
    const failed = host.querySelector('.results app-load-error')!;
    expect(failed.querySelector('.empty-title')?.textContent).toBe("More cards didn't load");
    expect(host.querySelector('.results > button')).toBeNull();
    click('.results app-load-error button');
    page('cmc>=0 f:modern', 20).flush([card]);
    fixture.detectChanges();
    expect(host.querySelectorAll('.results app-deck-build-row').length).toBe(21);
    expect(host.querySelector('.results app-load-error')).toBeNull();
    expect(host.querySelector('.results > button')).toBeNull();
    flush();
  }));

  it('keeps a failed search and its button in place while the same search is retried', fakeAsync(() => {
    fixture.detectChanges();
    searchPage().flush(null, { status: 503, statusText: 'Unavailable' });
    fixture.detectChanges();
    const button = () => host.querySelector<HTMLButtonElement>('.results app-load-error button')!;
    const first = button();
    click('.results app-load-error button');
    const retried = TestBed.inject(HttpTestingController).expectOne((r) =>
      r.url.endsWith('/cards/search'),
    );
    expect(retried.request.params.get('q')).toBe('cmc>=0 f:modern');
    expect(button()).toBe(first);
    expect(button().getAttribute('aria-busy')).toBe('true');
    retried.flush([card]);
    fixture.detectChanges();
    expect(host.querySelector('.results app-load-error')).toBeNull();
    expect(host.querySelectorAll('.results app-deck-build-row').length).toBe(1);
    flush();
  }));

  it('says how long to wait when the search or its next page is refused with a 429', fakeAsync(() => {
    const refused = { status: 429, statusText: 'Too Many Requests' };
    const body = { detail: 'Too many requests. Try again in 37 seconds.' };
    const said = () =>
      host.querySelector('.results app-load-error .empty-sub')!.textContent!.trim();
    fixture.detectChanges();
    searchPage().flush(body, refused);
    fixture.detectChanges();
    expect(said()).toBe('Too many requests. Try again in 37 seconds.');
    tick(37000); // Try again is held for the wait.
    fixture.detectChanges();
    expect(said()).toBe('Too many requests. You can try again now.');
    click('.results app-load-error button');
    TestBed.inject(HttpTestingController)
      .expectOne((r) => r.url.endsWith('/cards/search'))
      .flush(
        Array.from({ length: 20 }, (_, i) => ({ ...card, oracleId: String(i), cardId: String(i) })),
      );
    fixture.detectChanges();
    click('.results > button');
    searchPage().flush(body, refused);
    fixture.detectChanges();
    expect(said()).toBe('Too many requests. Try again in 37 seconds.');
    flush();
  }));

  it('says the deck check inside Build on a phone, where the page behind is not heard', () => {
    fixture.detectChanges();
    const voices = () => host.querySelectorAll('.workspace app-deck-check-announcer').length;
    expect(voices()).toBe(1);
    // Beside Build on a wide screen the page says it, once.
    phone.set(false);
    fixture.detectChanges();
    expect(voices()).toBe(0);
  });

  function commanderDeck(format: string, colors: ManaColor[]): DeckDetailDto {
    const commander = {
      ...row,
      id: 'cmdr',
      oracleId: 'cmdr',
      cardDetails: { ...card, oracleId: 'cmdr', colorIdentity: colors },
    };
    return { ...deck, format, commanderOracleId: 'cmdr', cards: [commander] };
  }

  it('opens a commander deck on cards inside its colors, and searches everything once asked', fakeAsync(() => {
    fixture.componentRef.setInput(
      'deck',
      commanderDeck('commander', [ManaColor.Green, ManaColor.Black]),
    );
    fixture.detectChanges();
    // A color mode left over from the pips must not narrow the opening list.
    build.panel.setColorMode('exactly');
    function page(query: string, offset = 0) {
      const req = searchPage();
      expect(req.request.params.get('q')).toBe(query);
      expect(req.request.params.get('offset')).toBe(String(offset));
      return req;
    }
    const first = page('c:bgc f:commander');
    expect(first.request.params.has('colorMode')).toBeFalse();
    first.flush(
      Array.from({ length: 20 }, (_, i) => ({ ...card, oracleId: String(i), cardId: String(i) })),
    );
    fixture.detectChanges();
    click('.results > button');
    page('c:bgc f:commander', 20).flush([]);
    // A name finds any card, legal or not; its row carries the mark.
    build.panel.searchText.setValue('Is');
    page('(name:"Is" or o:"Is")').flush([card]);
    // One letter is not a search yet, so the start list stays.
    build.panel.searchText.setValue('I');
    page('c:bgc f:commander').flush([card]);
    // Filters with nothing typed are still browsing, inside the format.
    build.panel.toggleType('Land');
    page('t:land f:commander').flush([card]);
    build.panel.searchText.setValue('Is');
    page('(name:"Is" or o:"Is") t:land').flush([card]);
    build.panel.searchText.setValue('');
    page('t:land f:commander').flush([card]);
    // A set picked by hand lists that set, whatever it holds.
    build.panel.selectSet('UNF');
    page('t:land s:UNF').flush([card]);
    build.clear();
    page('c:bgc f:commander').flush([card]);
  }));

  describe('the order of the list', () => {
    const asked = () => searchPage().request.params.get('sortBy');
    function openSort() {
      click('.filters');
      return () =>
        host
          .querySelector<HTMLButtonElement>('[data-chips="sort"] .is-active')!
          .textContent!.trim();
    }
    function tap(label: string) {
      const chips = Array.from(
        host.querySelectorAll<HTMLButtonElement>('[data-chips="sort"] button'),
      );
      chips.find((c) => c.textContent!.trim() === label)!.click();
      fixture.detectChanges();
    }

    it('asks for widely played cards until a name is typed, and says which order it is', fakeAsync(() => {
      fixture.detectChanges();
      expect(asked()).toBe('popular');
      const active = openSort();
      expect(active()).toBe('Popular');
      build.panel.toggleType('Land');
      expect(asked()).toBe('popular');
      // One letter is not a search yet, so nothing new is asked and the order stays.
      build.panel.searchText.setValue('I');
      tick(351);
      TestBed.inject(HttpTestingController).expectNone((r) => r.url.endsWith('/cards/search'));
      build.panel.searchText.setValue('Is');
      expect(asked()).toBe('name');
      fixture.detectChanges();
      expect(active()).toBe('Name');
      build.panel.searchText.setValue('');
      expect(asked()).toBe('popular');
    }));

    it("keeps the reader's own Sort, typed or not, until Clear", fakeAsync(() => {
      fixture.detectChanges();
      searchPage();
      const active = openSort();
      tap('Name');
      expect(asked()).toBe('name');
      expect(active()).toBe('Name');
      expect(host.querySelector('.filters')!.getAttribute('aria-label')).toBe('Filters, active');
      tap('Mana value');
      expect(asked()).toBe('cmc');
      build.panel.searchText.setValue('Is');
      expect(asked()).toBe('cmc');
      tap('Popular');
      expect(asked()).toBe('popular');
      expect(host.querySelector('.filters')!.getAttribute('aria-label')).toBe('Filters');
      tap('Name');
      expect(asked()).toBe('name');
      // Clear all sits in the sheet's head, as in the binder's panel, and leaves focus on Done.
      click('.sheet header .clear');
      expect(document.activeElement?.textContent?.trim()).toBe('Done');
      expect(host.querySelector('.sheet header .clear')).toBeNull();
      expect(asked()).toBe('popular');
      expect(active()).toBe('Popular');
    }));

    it('lists cards by name when the API refuses the popular order, page after page', fakeAsync(() => {
      const refused = { status: 400, statusText: 'Bad Request' };
      const rows = Array.from({ length: 20 }, (_, i) => ({ ...card, oracleId: String(i) }));
      fixture.detectChanges();
      searchPage().flush({ detail: 'Sort cards by name or cmc.' }, refused);
      const http = TestBed.inject(HttpTestingController);
      const search = () => http.expectOne((r) => r.url.endsWith('/cards/search'));
      const retried = search();
      expect(retried.request.params.get('sortBy')).toBe('name');
      expect(retried.request.params.get('q')).toBe('cmc>=0 f:modern');
      retried.flush(rows);
      fixture.detectChanges();
      expect(host.querySelectorAll('.results app-deck-build-row').length).toBe(20);
      click('.results > button');
      searchPage().flush({}, refused);
      const next = search();
      expect(next.request.params.get('sortBy')).toBe('name');
      expect(next.request.params.get('offset')).toBe('20');
      next.flush([]);
      flush();
    }));

    it('shows a failure that is not a refusal of the order, without asking again', fakeAsync(() => {
      fixture.detectChanges();
      searchPage().flush(null, { status: 503, statusText: 'Unavailable' });
      TestBed.inject(HttpTestingController).expectNone((r) => r.url.endsWith('/cards/search'));
      fixture.detectChanges();
      expect(host.querySelector('.results app-load-error')).not.toBeNull();
      flush();
    }));

    it('does not ask again when the API refuses a search that had the reader’s own order', fakeAsync(() => {
      fixture.detectChanges();
      searchPage().flush([card]);
      build.panel.searchText.setValue('Is');
      searchPage().flush({}, { status: 400, statusText: 'Bad Request' });
      TestBed.inject(HttpTestingController).expectNone((r) => r.url.endsWith('/cards/search'));
      flush();
    }));
  });

  it('names the default card pool, typed and filtered results and destination board', fakeAsync(() => {
    const heading = () => {
      fixture.detectChanges();
      return host.querySelector('.results h2')?.textContent?.trim();
    };
    expect(heading()).toBe('Popular cards');
    fixture.componentRef.setInput('deck', commanderDeck('commander', []));
    expect(heading()).toBe('Popular in your colors');
    click('.filters');
    click('[data-chips="types"] button');
    expect(heading()).toBe('Results');
    click('[data-chips="types"] button');
    click('.sheet header button');
    const field = host.querySelector<HTMLInputElement>('.tools input')!;
    field.value = 'Is';
    field.dispatchEvent(new Event('input'));
    expect(heading()).toBe('Results');
    searchPage().flush([card]);
    for (const board of ['main', 'side', 'maybe'] as const) {
      build.state.board.set(board);
      fixture.detectChanges();
      expect(
        host.querySelector('.results .steps button:last-child')?.getAttribute('aria-label'),
      ).toBe('Add one Island to ' + build.boards[board]);
    }
    expect(host.textContent).not.toContain('New cards go');
  }));

  it('puts all six desktop orders in Sort and sends the selected field and direction', fakeAsync(() => {
    phone.set(false);
    fixture.detectChanges();
    searchPage();
    const menu = host.querySelector('.tools app-select-menu');
    expect(menu?.textContent?.trim()).toBe('Sort: Popular');
    if (!menu) return;
    click('.tools .asm-btn');
    const options = Array.from(document.querySelectorAll<HTMLElement>('.asm-menu [role=option]'));
    expect(options.map((o) => o.textContent?.trim())).toEqual([
      'Popular',
      'Least popular',
      'Name (A-Z)',
      'Name (Z-A)',
      'Mana value (low first)',
      'Mana value (high first)',
    ]);
    options[5].click();
    fixture.detectChanges();
    const params = searchPage().request.params;
    expect(params.get('sortBy')).toBe('cmc');
    expect(params.get('sortDir')).toBe('desc');
    expect(document.activeElement).toBe(menu.querySelector('button'));
    click('.filters');
    expect(host.querySelector('[data-chips=sort]')).toBeNull();
    expect(host.querySelector('.sheet')?.textContent).toContain('Mana value');
    flush();
  }));

  it('labels the match switches Search in the phone Filters and keeps them out of the desktop one', () => {
    const group = () => host.querySelector('.sheet [role=group][aria-label=Search]');
    fixture.detectChanges();
    click('.filters');
    expect(group()?.querySelector(':scope > span')?.textContent).toBe('Search');
    // The binder's worded switches, not the signs.
    const switches = Array.from(group()!.querySelectorAll<HTMLButtonElement>('[role=switch]'));
    expect(switches.map((s) => s.textContent!.trim())).toEqual([
      'Match case',
      'Whole word',
      'Regular expression',
    ]);
    switches[0].click();
    fixture.detectChanges();
    expect(build.panel.matchCase).toBeTrue();
    expect(switches[0].getAttribute('aria-checked')).toBe('true');
    click('.sheet header .done');
    phone.set(false);
    fixture.detectChanges();
    click('.filters');
    expect(group()).toBeNull();
  });

  it('shows a single missing card under the boards until it is owned', () => {
    phone.set(false);
    fixture.componentRef.setInput('owned', new Set(['other']));
    fixture.componentRef.setInput('deck', {
      ...deck,
      cards: [{ ...row, cardDetails: { ...card, prices: { usd: 1 } } }],
    });
    fixture.detectChanges();
    const summary = () => host.querySelector('app-board-switch + .context');
    expect(summary()?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      '1 card not owned $1.00 to buy',
    );
    fixture.componentRef.setInput('owned', new Set([row.oracleId]));
    fixture.detectChanges();
    expect(summary()).toBeNull();
  });

  it('leaves a deck with no format unfiltered', fakeAsync(() => {
    fixture.componentRef.setInput('deck', { ...deck, format: null });
    fixture.detectChanges();
    expect(searchPage().request.params.get('q')).toBe('cmc>=0');
    build.panel.toggleType('Land');
    expect(searchPage().request.params.get('q')).toBe('t:land');
  }));

  it('opens a brawl deck with a colorless commander on colorless cards', fakeAsync(() => {
    fixture.componentRef.setInput('deck', commanderDeck('brawl', []));
    fixture.detectChanges();
    expect(searchPage().request.params.get('q')).toBe('c:c f:brawl');
  }));

  it('uses no oracle id as a printing before and after failed printing lookup', fakeAsync(() => {
    const ids: unknown[] = [];
    TestBed.inject(MockStore).scannedActions$.subscribe((a) => {
      if (a.type === DeckActions.buildStep.type)
        ids.push((a as ReturnType<typeof DeckActions.buildStep>).row.scryfallId);
    });
    fixture.componentRef.setInput('deck', { ...deck, cards: [] });
    fixture.detectChanges();
    searchPage().flush([card]);
    fixture.detectChanges();
    click('.results .steps button');
    TestBed.inject(HttpTestingController)
      .expectOne('/api/cards/' + card.oracleId + '/printings')
      .flush(null, { status: 503, statusText: 'Unavailable' });
    click('.results .steps button');
    build.panel.openPreview(card);
    build.panel.addPreviewCard();
    build.searchEdit(card, 1, 'chosen');
    expect(ids).toEqual([null, null, 'chosen']);
  }));

  it('displays the selected printing price and image and keeps minus focused across printings', fakeAsync(() => {
    phone.set(false);
    fixture.componentRef.setInput('deck', {
      ...deck,
      cards: [row, { ...row, id: 'r2', scryfallId: 'b' }],
    });
    fixture.detectChanges();
    searchPage().flush([card]);
    TestBed.inject(HttpTestingController)
      .expectOne('/api/cards/' + card.oracleId + '/printings')
      .flush([
        { scryfallId: 'b', imageUriNormal: 'b.jpg', prices: { usd: 1 } },
        { scryfallId: 'a', imageUriNormal: 'a.jpg', prices: { usd: 2.25 } },
      ]);
    fixture.detectChanges();
    const minus = host.querySelector<HTMLButtonElement>('.results .steps button')!;
    minus.focus();
    minus.click();
    expect(document.activeElement).toBe(minus);
    expect(host.querySelector('.results .price')?.textContent).toBe('$2.25');
    expect(host.querySelector('.results img')?.getAttribute('src')).toBe('a.jpg');
    host.querySelector('.results img')!.dispatchEvent(new Event('load'));
  }));

  it('uses deck search only in the phone Deck tab and clears hidden text', () => {
    fixture.detectChanges();
    click('[aria-controls="build-deck"]');
    build.state.query.set('Swamp');
    fixture.detectChanges();
    expect(host.querySelector('.deck-list .row-name')).toBeNull();
    phone.set(false);
    fixture.detectChanges();
    expect(host.querySelector('.deck-list .row-name')?.textContent).toBe('Island');
    build.clear();
    expect(build.state.query()).toBe('');
  });

  it('keeps one local Undo inside the active phone dialog', () => {
    TestBed.inject(CollectionUndoService).show({
      token: 't',
      kind: 'edit',
      owner: 'test',
      collections: ['d'],
      expires: Date.now() + 5000,
    });
    fixture.detectChanges();
    for (const sheet of ['Filters', 'Rules'] as const) {
      click('.' + sheet.toLowerCase());
      expect(host.querySelector('.sheet .collection-undo-banner button')?.textContent?.trim()).toBe(
        'Undo',
      );
      click('.sheet header button');
    }
    click('[aria-controls="build-deck"]');
    click('.deck-list .details');
    expect(
      document.querySelector('.card-modal .collection-undo-banner button')?.textContent?.trim(),
    ).toBe('Undo');
    expect(host.querySelector('.workspace .collection-undo-banner')).toBeNull();
  });

  for (const pointer of ['touch', 'mouse'])
    it('disables preview removal for a printing held only on another board with ' + pointer, () => {
      touch.set(pointer === 'touch');
      phone.set(touch());
      fixture.componentRef.setInput('deck', {
        ...deck,
        cards: [row, { ...row, id: 'other', scryfallId: 'b', board: 'side' }],
      });
      fixture.detectChanges();
      for (const printing of ['b', 'a']) {
        build.panel.openPreview(card, printing);
        fixture.detectChanges();
        expect(
          document.querySelector<HTMLButtonElement>('.modal-action-btn--remove')!.disabled,
        ).toBe(printing === 'b');
      }
    });

  it('announces the result count once, including singular and empty searches', fakeAsync(() => {
    fixture.detectChanges();
    const status = () =>
      Array.from(host.querySelectorAll('#build-results [aria-live=polite]'), (el) =>
        el.textContent?.trim(),
      );
    searchPage().flush([card, { ...card, cardId: 'two', oracleId: 'two' }]);
    fixture.detectChanges();
    expect(status()).toEqual(['2 results']);
    build.panel.searchText.setValue('Island');
    searchPage().flush([card]);
    fixture.detectChanges();
    expect(status()).toEqual(['1 result']);
    build.panel.searchText.setValue('Swamp');
    searchPage().flush([]);
    fixture.detectChanges();
    expect(status()).toEqual(['No card matches']);
  }));

  it('shows how many missing copies have no price', () => {
    phone.set(false);
    fixture.componentRef.setInput('owned', new Set(['other']));
    fixture.componentRef.setInput('deck', {
      ...deck,
      cards: [
        { ...row, quantity: 2, quantityFoil: 3, cardDetails: { ...card, prices: { usd: 1.25 } } },
      ],
    });
    fixture.detectChanges();
    expect(
      host.querySelector('app-board-switch + .context')?.textContent?.replace(/\s+/g, ' ').trim(),
    ).toBe('5 cards not owned $2.50 to buy, 3 without a price');
  });

  it('marks active filters and explains empty results without filtering the desktop deck', fakeAsync(() => {
    phone.set(false);
    fixture.detectChanges();
    build.panel.toggleType('Land');
    searchPage().flush([]);
    fixture.detectChanges();
    expect(host.querySelector('.filters')?.getAttribute('aria-label')).toBe('Filters, active');
    expect(host.querySelector('.filters .active-dot')).not.toBeNull();
    expect(host.querySelector('.results p')?.textContent?.trim()).toBe(
      'No card matches these filters.',
    );
    expect(host.querySelector('.deck-list .row-name')?.textContent).toBe('Island');
    expect(host.querySelector('.rules')?.getAttribute('aria-label')).toBe('1 broken rule');
  }));

  it('picks a set in the shared select menu, and Escape closes that list before the sheet', () => {
    fixture.detectChanges();
    click('.filters');
    const trigger = () => host.querySelector<HTMLButtonElement>('.sheet .set-choice .asm-btn')!;
    expect(trigger().textContent?.trim()).toBe('All sets');
    build.panel.allSets = [{ code: 'm21', name: 'Core Set 2021', cardCount: 25 } as never];
    trigger().click();
    fixture.detectChanges();
    trigger().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    expect(build.sheet()).toBe('Filters');
    build.panel.chooseSet('m21');
    fixture.detectChanges();
    expect(build.panel.activeSet).toBe('m21');
    expect(trigger().textContent?.trim()).toBe('Core Set 2021');
  });

  it('counts a sort or a pressed switch as a changed filter on a phone only, and never renames the list', () => {
    fixture.detectChanges();
    const heading = () => host.querySelector('.results h2')!.textContent!.trim();
    const label = () => host.querySelector('.tools .filters')!.getAttribute('aria-label');
    const popular = heading();
    for (const change of [
      () => build.panel.chooseOrder('name-asc'),
      () => build.panel.toggleMatchCase(),
    ]) {
      phone.set(false);
      change();
      fixture.detectChanges();
      expect(label()).toBe('Filters');
      expect(heading()).toBe(popular);
      click('.filters');
      expect(host.querySelector('.sheet header .clear')).toBeNull();
      click('.sheet header .done');
      phone.set(true);
      fixture.detectChanges();
      expect(label()).toBe('Filters, active');
      expect(heading()).toBe(popular);
      click('.filters');
      click('.sheet header .clear');
      expect(label()).toBe('Filters');
      click('.sheet header .done');
    }
  });

  it('returns focus to Filters when its sheet closes', () => {
    fixture.detectChanges();
    click('.filters');
    const close = host.querySelector<HTMLButtonElement>('.sheet header button')!;
    expect(document.activeElement).toBe(close);
    click('.sheet header button');
    expect(document.activeElement).toBe(host.querySelector('.filters'));
  });

  it('uses Back for Board, the Set list, Filters, Rules, preview and finally Build', () => {
    fixture.detectChanges();
    function back() {
      history.replaceState({}, '');
      window.dispatchEvent(new PopStateEvent('popstate'));
      fixture.detectChanges();
    }
    host.querySelector<HTMLButtonElement>('.asm-btn')!.focus();
    click('.asm-btn');
    expect(host.querySelector('.asm-btn')?.getAttribute('aria-expanded')).toBe('true');
    back();
    expect(host.querySelector('.asm-btn')?.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(host.querySelector('.asm-btn'));
    expect(closes).toBe(0);
    click('.filters');
    click('.sheet .set-choice .asm-btn');
    back();
    expect(host.querySelector('.set-choice .asm-btn')?.getAttribute('aria-expanded')).toBe('false');
    expect(build.sheet()).toBe('Filters');
    back();
    expect(build.sheet()).toBeNull();
    click('.rules');
    back();
    expect(build.sheet()).toBeNull();
    build.panel.openPreview(card);
    back();
    expect(build.panel.previewCard).toBeNull();
    expect(closes).toBe(0);
    back();
    expect(closes).toBe(1);
  });

  it('leaves its own layers alone when Back only closes a child entry above Build', () => {
    fixture.detectChanges();
    click('.rules');
    window.dispatchEvent(new PopStateEvent('popstate', { state: { deckBuild: true } }));
    fixture.detectChanges();
    expect(build.sheet()).toBe('Rules');
    expect(closes).toBe(0);
  });

  it('opens a search result on the printing the deck holds, so it can be removed', fakeAsync(() => {
    fixture.detectChanges();
    searchPage().flush([card]);
    fixture.detectChanges();
    click('.results .details');
    expect(build.panel.previewScryfallId).toBe(row.scryfallId);
    expect(document.querySelector<HTMLButtonElement>('.modal-action-btn--remove')!.disabled).toBe(
      false,
    );
  }));

  it('lets the preview remove a row that names no printing', () => {
    fixture.componentRef.setInput('deck', { ...deck, cards: [{ ...row, scryfallId: null }] });
    fixture.detectChanges();
    build.panel.openPreview(card, 'a');
    fixture.detectChanges();
    expect(document.querySelector<HTMLButtonElement>('.modal-action-btn--remove')!.disabled).toBe(
      false,
    );
  });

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

  it('clears a filled search field on Escape before closing Build', () => {
    fixture.detectChanges();
    const field = host.querySelector<HTMLInputElement>('.tools input')!;
    field.focus();
    field.value = 'Island';
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    field.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    expect(build.panel.searchText.value).toBe('');
    expect(document.activeElement).toBe(field);
    expect(closes).toBe(0);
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
    expect(document.activeElement).toBe(host.querySelector('.rules'));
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

  it('keeps Search text on Deck clear and focuses the Deck tab after the final minus', () => {
    const actions: unknown[] = [];
    TestBed.inject(MockStore).scannedActions$.subscribe((a) => actions.push(a));
    fixture.detectChanges();
    click('[aria-controls="build-deck"]');
    const field = host.querySelector<HTMLInputElement>('.tools input')!;
    build.panel.searchText.setValue('Island');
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
    expect(document.activeElement).toBe(host.querySelector('[aria-controls="build-deck"]'));
    expect(build.panel.searchText.value).toBe('Island');
    expect(actions.at(-1)).toEqual(
      DeckActions.buildStep({ deckId: 'd', row: deck.cards[0], delta: -1 }),
    );
  });
});
