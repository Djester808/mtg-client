import { CollectionUndoService } from '../../services/collection-undo.service';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideStore, Store, ScannedActionsSubject } from '@ngrx/store';
import { deckReducer } from '../../store/deck/deck.reducer';
import { selectActiveDeck } from '../../store/deck/deck.selectors';
import { authReducer } from '../../store/auth/auth.reducer';
import { AuthActions } from '../../store/auth/auth.actions';
import { collectionReducer } from '../../store/collection/collection.reducer';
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
  let entry: unknown;
  let previous: unknown[];
  const phone = signal(true);
  const touch = signal(true);

  beforeEach(() => {
    phone.set(true);
    touch.set(true);
    entry = { navigationId: 7 };
    previous = [];
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideNoopAnimations(),
        // The deck page's, which Build sits in.
        DeckCheckVoice,
        provideStore({ auth: authReducer, deck: deckReducer, collection: collectionReducer }),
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
    const store = TestBed.inject(Store);
    store.dispatch(AuthActions.loginSuccess({ username: 'test', token: 'token' }));
    store.dispatch(DeckActions.loadDeckSuccess({ deck }));
    fixture = TestBed.createComponent(DeckBuildComponent);
    host = fixture.nativeElement;
    build = fixture.componentInstance;
    fixture.componentRef.setInput('deck', deck);
    fixture.componentRef.setInput('boardCounts', { main: 1, side: 2, maybe: 3 });
    closes = 0;
    build.closed.subscribe(() => closes++);
    // Keep navigation in this fixture. Chrome throttles rapid History writes in Karma's shared frame.
    spyOnProperty(history, 'state', 'get').and.callFake(() => entry);
    spyOn(history, 'pushState').and.callFake((state) => {
      previous.push(entry);
      entry = state;
    });
    spyOn(history, 'back').and.callFake(() => {
      entry = previous.pop();
    });
  });

  function click(selector: string) {
    host.querySelector<HTMLButtonElement>(selector)!.click();
    fixture.detectChanges();
  }

  it('opens on the requested board and returns from its empty list to card search', () => {
    fixture.componentRef.setInput('initialBoard', 'side');
    fixture.detectChanges();
    click('[aria-controls="build-deck"]');
    expect(host.querySelector('.deck-list .empty p')?.textContent).toBe('Side is empty.');
    click('.deck-list .empty button');
    expect(
      host.querySelector('[aria-controls="build-results"]')?.getAttribute('aria-selected'),
    ).toBe('true');
    expect(document.activeElement).toBe(host.querySelector('.tools input'));
  });

  // Twelve sets, so the shared menu shows its Find box.
  function openSets() {
    build.panel.allSets = Array.from({ length: 12 }, (_, i) => ({
      code: 's' + (i + 10),
      name: 'Set number ' + i,
      cardCount: 1,
    })) as never;
    click('.filters');
    click('.sheet .set-choice .asm-btn');
    return document.querySelector<HTMLElement>('.asm-menu')!;
  }

  it('keeps Filters at its scroll position when Back closes the Set list', () => {
    fixture.detectChanges();
    const menu = openSets();
    const sheet = host.querySelector<HTMLElement>('.sheet')!;
    const trigger = host.querySelector<HTMLElement>('.sheet .set-choice .asm-btn')!;
    expect(menu).not.toBeNull();
    sheet.style.cssText = 'max-height:60px;height:60px;overflow:auto';
    sheet.scrollTop = 0;
    expect(trigger.getBoundingClientRect().top).toBeGreaterThan(
      sheet.getBoundingClientRect().bottom,
    );
    entry = {};
    window.dispatchEvent(new PopStateEvent('popstate'));
    fixture.detectChanges();
    expect(document.activeElement).toBe(trigger);
    expect(sheet.scrollTop).toBe(0);
  });

  it('finds a set by its code', async () => {
    fixture.detectChanges();
    const menu = openSets();
    const find = menu.querySelector('input')!;
    find.value = 's17';
    find.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    const options = Array.from(menu.querySelectorAll('[role=option]'));
    expect(options.map((o) => o.textContent!.replace(/\s+/g, ' ').trim())).toEqual([
      jasmine.stringContaining('S17 · Set number 7'),
    ]);
    (options[0] as HTMLElement).click();
    // On a phone the menu steps back out of its own History entry before it reports the choice.
    window.dispatchEvent(new PopStateEvent('popstate', { state: { deckBuild: true } }));
    await new Promise((done) => setTimeout(done, 10));
    fixture.detectChanges();
    expect(host.querySelector('.sheet .set-choice .asm-label')?.textContent?.trim()).toBe('S17');
  });

  it('tracks the visual viewport inset until Build is destroyed', () => {
    const view = window.visualViewport!;
    // Karma has no on-screen keyboard: the browser's viewport height is what gets faked.
    let covered = 130;
    spyOnProperty(view, 'height').and.callFake(() => innerHeight - covered);
    spyOnProperty(view, 'scale').and.returnValue(1);
    fixture.detectChanges();
    const area = host.querySelector<HTMLElement>('.workspace')!;
    view.dispatchEvent(new Event('resize'));
    fixture.detectChanges();
    expect(area.style.getPropertyValue('--keyboard-height')).toBe('130px');
    expect(area.classList.contains('typing')).toBeTrue();
    fixture.destroy();
    covered = 0;
    view.dispatchEvent(new Event('resize'));
    expect(build.keyboard()).toBe(130);
  });

  it('creates the phone Back entry even when navigation state is null', () => {
    entry = null;
    fixture.detectChanges();
    expect(history.state).toEqual({ deckBuild: true });
  });

  it('keeps desktop resizing out of phone navigation history', () => {
    phone.set(false);
    fixture.detectChanges();
    build.resize();
    expect(history.state).toEqual({ navigationId: 7 });
  });

  it('opens Rules as a native modal and dismisses it on desktop Escape without a board menu', () => {
    phone.set(false);
    fixture.detectChanges();
    click('.rules');
    const dialog = host.querySelector('dialog')!;
    expect(dialog.matches(':modal')).toBeTrue();
    dialog.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    fixture.detectChanges();
    expect(host.querySelector('dialog')).toBeNull();
    expect(closes).toBe(0);
  });

  it('consumes Escape to clear only the deck filter, then closes on an empty field', fakeAsync(() => {
    fixture.detectChanges();
    build.panel.searchText.setValue('Forest');
    click('[aria-controls="build-deck"]');
    const field = host.querySelector<HTMLInputElement>('.tools input')!;
    field.focus();
    field.value = 'Swamp';
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(host.querySelector('.deck-list .empty')).not.toBeNull();
    const escape = () =>
      field.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
    expect(escape()).toBeFalse();
    fixture.detectChanges();
    tick(351);
    expect(field.value).toBe('');
    expect(host.querySelector('.deck-list .row-name')?.textContent).toBe('Island');
    expect(build.panel.searchText.value).toBe('Forest');
    expect(closes).toBe(0);
    escape();
    expect(closes).toBe(1);
    flush();
  }));

  function deckRows() {
    const cards = ['Forest', 'Island', 'Swamp'].map((name, i) => ({
      ...row,
      id: name,
      oracleId: name,
      scryfallId: name + '-print',
      cardDetails: { ...card, name, oracleId: name, cardId: name },
      quantity: i === 0 ? 2 : 1,
    }));
    TestBed.inject(Store).dispatch(DeckActions.loadDeckSuccess({ deck: { ...deck, cards } }));
    followStore();
    click('[aria-controls="build-deck"]');
    return Array.from(host.querySelectorAll<HTMLElement>('.deck-list app-deck-build-row'));
  }

  // The deck page hands Build the store's deck again after every step.
  function followStore() {
    const active = TestBed.inject(Store).selectSignal(selectActiveDeck);
    fixture.componentRef.setInput('deck', active());
    fixture.detectChanges();
  }

  const listed = () =>
    Array.from(host.querySelectorAll('.deck-list .row-name'), (name) => name.textContent?.trim());

  function pressStep(item: HTMLElement, step: 'first' | 'last' = 'first') {
    const button = item.querySelector<HTMLButtonElement>('.steps button:' + step + '-child')!;
    button.focus({ preventScroll: true });
    button.click();
    fixture.detectChanges();
    return button;
  }

  for (const [index, target, direction] of [
    [1, 2, 'next'],
    [2, 1, 'previous'],
  ] as const) {
    it('moves focus to the ' + direction + ' card when the last copy disappears', () => {
      const rows = deckRows();
      const list = host.querySelector<HTMLElement>('.deck-list')!;
      list.style.height = '40px';
      list.style.overflow = 'auto';
      list.scrollTop = rows[index].getBoundingClientRect().top - list.getBoundingClientRect().top;
      const before = list.scrollTop;
      expect(before).toBeGreaterThan(0);
      pressStep(rows[index]);
      expect(list.scrollTop).toBe(before);
      const focused = rows[target].querySelector('.details');
      followStore();
      expect(listed()).toEqual(['Forest', index === 1 ? 'Swamp' : 'Island']);
      expect(document.activeElement).toBe(focused);
    });
  }

  it('returns focus to search when the desktop list loses its only card', () => {
    phone.set(false);
    fixture.detectChanges();
    const workspace = host.querySelector<HTMLElement>('.workspace')!;
    workspace.style.cssText = 'display:block;height:60px;overflow:auto';
    workspace.scrollTop = workspace.scrollHeight;
    const before = workspace.scrollTop;
    expect(before).toBeGreaterThan(0);
    pressStep(host.querySelector('.deck-list app-deck-build-row')!);
    expect(workspace.scrollTop).toBe(before);
    followStore();
    expect(listed()).toEqual([]);
    expect(document.activeElement).toBe(host.querySelector('.tools input'));
  });

  it('leaves focus on the step while a copy remains or a copy is added', () => {
    const rows = deckRows();
    for (const [index, step] of [
      [0, 'first'],
      [1, 'last'],
    ] as const) {
      const button = pressStep(rows[index], step);
      expect(document.activeElement).toBe(button);
    }
  });

  it('closes without going back over a phone entry that has already gone', () => {
    fixture.detectChanges();
    entry = null;
    build.done();
    expect(closes).toBe(1);
    expect(history.state).toBeNull();
  });

  for (const [width, next, firstPrompt, nextPrompt] of [
    [359, 360, 'Search', 'Search cards'],
    [360, 359, 'Search cards', 'Search'],
  ] as const) {
    it(
      'uses the right search prompt on entry at ' + width + 'px and across the 360px boundary',
      () => {
        // Resize Karma's actual browsing context so the constructor sees the new width.
        const frame = window.frameElement as HTMLElement;
        const old = frame.style.cssText;
        try {
          frame.style.setProperty('width', width + 'px', 'important');
          expect(innerWidth).toBe(width);
          fixture.destroy();
          fixture = TestBed.createComponent(DeckBuildComponent);
          fixture.componentRef.setInput('deck', deck);
          fixture.detectChanges();
          const input = fixture.nativeElement.querySelector('.tools input') as HTMLInputElement;
          expect(input.placeholder).toBe(firstPrompt);
          frame.style.setProperty('width', next + 'px', 'important');
          window.dispatchEvent(new Event('resize'));
          fixture.detectChanges();
          expect(input.placeholder).toBe(nextPrompt);
        } finally {
          frame.style.cssText = old;
        }
      },
    );
  }

  it('updates the browse request when the commander changes with no new typing', fakeAsync(() => {
    fixture.detectChanges();
    expect(searchPage().request.params.get('q')).toBe('cmc>=0 f:modern');
    fixture.componentRef.setInput('deck', commanderDeck('commander', [ManaColor.Green]));
    fixture.detectChanges();
    expect(searchPage().request.params.get('q')).toBe('c:gc f:commander');
  }));

  it('keeps the commander pool when the search field contains only spaces', fakeAsync(() => {
    fixture.componentRef.setInput('deck', commanderDeck('commander', [ManaColor.Green]));
    fixture.detectChanges();
    build.panel.searchText.setValue('   ');
    expect(searchPage().request.params.get('q')).toBe('c:gc f:commander');
  }));

  it('restores the format pool when the search control resets to null', fakeAsync(() => {
    fixture.detectChanges();
    build.panel.searchText.setValue('Is');
    expect(searchPage().request.params.get('q')).toBe('(name:"Is" or o:"Is")');
    build.panel.searchText.reset();
    expect(searchPage().request.params.get('q')).toBe('cmc>=0 f:modern');
  }));

  it('keeps Remove disabled for a different printing even beside another unpinned card', () => {
    const other = makeCard({ name: 'Forest', oracleId: 'forest', cardId: 'forest' });
    fixture.componentRef.setInput('deck', {
      ...deck,
      cards: [
        { ...row, id: 'other', oracleId: other.oracleId, cardDetails: other, scryfallId: null },
        row,
      ],
    });
    fixture.detectChanges();
    for (const printing of ['b', 'a']) {
      build.panel.openPreview(card, printing);
      fixture.detectChanges();
      expect(!document.querySelector('.card-modal .fc-dec:enabled')).toBe(printing === 'b');
    }
  });

  it('puts mana and ownership beside compact mouse rows but inside the name on touch', () => {
    phone.set(false);
    touch.set(false);
    fixture.componentRef.setInput('owned', new Set(['other']));
    fixture.detectChanges();
    const item = host.querySelector<HTMLElement>('.deck-list app-deck-build-row')!;
    expect(item.querySelector('.cost app-mana-cost')).not.toBeNull();
    expect(item.querySelector('.cost .unowned')?.textContent).toBe('Not owned');
    expect(item.querySelector('.details .unowned')).toBeNull();
    touch.set(true);
    fixture.detectChanges();
    expect(item.querySelector('.cost')).toBeNull();
    expect(item.querySelector('.details .unowned')?.textContent).toBe('Not owned');
  });

  it('shows mana once and leaves the type off a full deck row', () => {
    fixture.detectChanges();
    click('[aria-controls="build-deck"]');
    const item = host.querySelector<HTMLElement>('.deck-list app-deck-build-row')!;
    expect(item.querySelectorAll('app-mana-cost')).toHaveSize(1);
    expect(item.querySelector('.meta app-mana-cost')).not.toBeNull();
    expect(item.querySelector('.meta')?.textContent).not.toContain('Creature');
    expect(item.querySelector('.cost')).toBeNull();
  });

  it('keeps a child history entry when Done closes Build under it', () => {
    fixture.detectChanges();
    entry = { child: true };
    build.done();
    expect(closes).toBe(1);
    expect(history.state).toEqual({ child: true });
  });

  it('uses the newest cached printing unless the reader chose another', () => {
    const id = 'c718911c-96f4-4c69-9cc9-1f5f852de111';
    const land = makeCard({ name: 'Forest', oracleId: id, cardId: id });
    const newest = 'b549aa71-1204-4267-bb14-9c20baf07ab5';
    const older = '89647ada-a03c-41fa-90b1-2fcfe2326901';
    fixture.detectChanges();
    build.panel.openPreview(land);
    TestBed.inject(HttpTestingController)
      .expectOne({ method: 'GET', url: '/api/cards/' + id + '/printings' })
      .flush([{ scryfallId: newest }, { scryfallId: older }]);
    build.panel.closePreview();
    build.panel.openPreview(land, older);
    expect(build.panel.previewScryfallId).toBe(older);
    build.panel.closePreview();
    build.panel.openPreview(land);
    expect(build.panel.previewScryfallId).toBe(newest);
    build.panel.addPreviewCard();
    expect(
      TestBed.inject(Store)
        .selectSignal(selectActiveDeck)()
        ?.cards.map((c) => c.scryfallId),
    ).toEqual(['a', newest]);
  });

  it('offers zero counts before the page supplies its totals', () => {
    fixture.destroy();
    fixture = TestBed.createComponent(DeckBuildComponent);
    fixture.componentRef.setInput('deck', { ...deck, cards: [] });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.summary .count').textContent.trim()).toBe(
      '0 cards',
    );
    expect(fixture.componentInstance.options().map((o) => o.label)).toEqual([
      'Main (0)',
      'Side (0)',
      'Maybe (0)',
    ]);
  });

  it('keeps an empty printing lookup unselected on reopening and cannot add it', () => {
    const id = '82a8b4bf-c239-48e8-afb8-13590c673f52';
    const missing = makeCard({ oracleId: id, cardId: id });
    fixture.detectChanges();
    build.panel.openPreview(missing);
    TestBed.inject(HttpTestingController)
      .expectOne({ method: 'GET', url: '/api/cards/' + id + '/printings' })
      .flush([]);
    build.panel.closePreview();
    build.panel.openPreview(missing);
    expect(build.panel.previewScryfallId).toBeNull();
    const added: string[] = [];
    build.panel.cardAdd.subscribe((event) => added.push(event.scryfallId));
    build.panel.addPreviewCard();
    expect(added).toEqual([]);
  });

  it('places Fit in the title and its answer in the details, keeping the board below the scan', () => {
    fixture.componentRef.setInput('commander', card);
    fixture.componentRef.setInput('initialBoard', 'side');
    fixture.detectChanges();
    build.panel.openPreview(card, 'a');
    fixture.detectChanges();
    const preview = document.querySelector('.card-modal')!;
    const fit = preview.querySelector<HTMLButtonElement>('.modal-title-actions .modal-title-btn');
    expect(fit?.textContent?.trim()).toBe('Does it fit?');
    expect(
      preview.querySelector('.modal-art + app-card-actions .fc-add')?.textContent?.trim(),
    ).toBe('Add to Side');
    const asked: string[] = [];
    build.fit.subscribe((e) => asked.push(e.card.oracleId));
    fit?.focus();
    fit?.click();
    fixture.detectChanges();
    expect(asked).toEqual([card.oracleId]);
    expect(
      preview.querySelector('.modal-info-col .fit-result[role=status]')?.textContent?.trim(),
    ).toBe('Checking fit…');
    build.panel.setSynergyScore(card.oracleId, { score: 0, reason: 'Off color' });
    fixture.detectChanges();
    expect(
      preview.querySelector('.modal-info-col .fit-result[role=status]')?.textContent?.trim(),
    ).toBe('0% Off color');
    expect(document.activeElement).toBe(fit);
  });

  it('removes only the foil in a two-finish preview and keeps its regular copy', () => {
    const mixed = { ...deck, cards: [{ ...row, quantityFoil: 1 }] };
    const store = TestBed.inject(Store);
    store.dispatch(DeckActions.loadDeckSuccess({ deck: mixed }));
    fixture.componentRef.setInput('deck', mixed);
    fixture.detectChanges();
    build.panel.openPreview(card, 'a');
    fixture.detectChanges();
    const preview = document.querySelector('.card-modal')!;
    expect(Array.from(preview.querySelectorAll('.fc-label'), (e) => e.textContent?.trim())).toEqual(
      ['Regular', '✦Foil'],
    );
    preview.querySelector<HTMLButtonElement>('[data-finish=foil] .fc-dec')?.click();
    expect(store.selectSignal(selectActiveDeck)()?.cards).toEqual([row]);
  });

  it('adds a foil from the main button when only a foil is held', () => {
    const foil = { ...row, quantity: 0, quantityFoil: 1 };
    const held = { ...deck, cards: [foil] };
    const store = TestBed.inject(Store);
    store.dispatch(DeckActions.loadDeckSuccess({ deck: held }));
    fixture.componentRef.setInput('deck', held);
    fixture.detectChanges();
    build.panel.openPreview(card, 'a');
    fixture.detectChanges();
    document.querySelector<HTMLButtonElement>('.card-modal app-card-actions > .fc-add')!.click();
    expect(store.selectSignal(selectActiveDeck)()?.cards).toEqual([{ ...foil, quantityFoil: 2 }]);
  });

  it('removes the last copy from the preview, where there is no row step to focus', () => {
    fixture.detectChanges();
    click('[aria-controls="build-deck"]');
    click('.deck-list .details');
    const remove = document.querySelector<HTMLButtonElement>('.card-modal .fc-dec')!;
    remove.focus();
    const active = TestBed.inject(Store).selectSignal(selectActiveDeck);
    expect(active()?.cards).toEqual([row]);
    remove.click();
    expect(active()?.cards).toEqual([]);
  });

  it('takes a pinch zoom for zoom, not for a raised keyboard', () => {
    const view = window.visualViewport!;
    let scale = 1;
    spyOnProperty(view, 'height').and.returnValue(innerHeight - 300);
    spyOnProperty(view, 'scale').and.callFake(() => scale);
    fixture.detectChanges();
    const area = host.querySelector<HTMLElement>('.workspace')!;
    function measure() {
      view.dispatchEvent(new Event('resize'));
      fixture.detectChanges();
    }
    measure();
    expect(area.classList.contains('typing')).toBeTrue();
    scale = 2;
    measure();
    expect(area.classList.contains('typing')).toBeFalse();
  });

  it('opens the Set list where the browser has no popover', () => {
    const show = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'showPopover')!;
    // Older phones have no popover. The list then stays a plain box.
    Object.defineProperty(HTMLElement.prototype, 'showPopover', {
      configurable: true,
      value: undefined,
    });
    try {
      fixture.detectChanges();
      expect(openSets().getBoundingClientRect().height).toBeGreaterThan(0);
    } finally {
      Object.defineProperty(HTMLElement.prototype, 'showPopover', show);
    }
  });

  function searchPage() {
    tick(351);
    return TestBed.inject(HttpTestingController).expectOne((r) => r.url.endsWith('/cards/search'));
  }

  it('opens a new search at the top of the rows and keeps the place on Load more', fakeAsync(() => {
    const rows = (from: number) =>
      Array.from({ length: 20 }, (_, i) => ({
        ...card,
        cardId: String(from + i),
        oracleId: String(from + i),
      }));
    fixture.detectChanges();
    searchPage().flush(rows(0));
    fixture.detectChanges();
    const scroller = host.querySelector<HTMLElement>('.results')!;
    scroller.style.cssText = 'display: block; height: 100px; overflow: auto';
    scroller.scrollTop = 200;
    expect(scroller.scrollTop).toBe(200);
    click('.results > button');
    searchPage().flush(rows(20));
    fixture.detectChanges();
    expect(scroller.scrollTop).toBe(200);
    build.panel.searchText.setValue('land');
    searchPage().flush(rows(40));
    fixture.detectChanges();
    expect(scroller.scrollTop).toBe(0);
    flush();
  }));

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
    expect(
      host.querySelector('app-card-search-panel')!.classList.contains('workspace-panel'),
    ).toBeTrue();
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

    it('keeps the last cards while typing and never retries a refused Popular page', fakeAsync(() => {
      const detail = 'This pattern is too slow. Try a simpler one.';
      const refused = { status: 400, statusText: 'Bad Request' };
      const rows = () => host.querySelectorAll('.results app-deck-build-row');
      fixture.detectChanges();
      searchPage().flush([card]);
      build.panel.setSortBy('popular');
      build.panel.searchText.setValue('[a');
      searchPage().flush({ detail }, refused);
      tick(349);
      fixture.detectChanges();
      expect(rows().length).toBe(1);
      expect(host.querySelector('.results app-load-error')).toBeNull();
      // The wait is still said, above the rows that stay.
      expect(host.querySelector('.results [role=status]')?.textContent?.trim()).toBe('Searching…');
      build.panel.searchText.setValue('[abc]');
      searchPage().flush(
        Array.from({ length: 20 }, (_, i) => ({ ...card, cardId: String(i), oracleId: String(i) })),
      );
      fixture.detectChanges();
      click('.results > button');
      const more = searchPage();
      expect(more.request.params.get('sortBy')).toBe('popular');
      expect(more.request.params.get('offset')).toBe('20');
      more.flush({ detail }, refused);
      tick(350);
      fixture.detectChanges();
      expect(rows().length).toBe(20);
      expect(host.querySelector('.results .le-text')?.textContent?.trim()).toBe(detail);
      expect(host.querySelector('.results app-load-error button')).toBeNull();
      TestBed.inject(HttpTestingController).expectNone((r) => r.url.endsWith('/cards/search'));
      build.panel.searchText.setValue('land');
      fixture.detectChanges();
      expect(host.querySelector('.results app-load-error')).toBeNull();
      searchPage().flush({ detail: '   ' }, refused);
      fixture.detectChanges();
      expect(host.querySelector('.results .le-action')?.textContent?.trim()).toBe('Try again');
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

  it('shows and adds the foil search printing even when another set is in the deck', fakeAsync(() => {
    const steps: ReturnType<typeof DeckActions.buildStep>[] = [];
    TestBed.inject(ScannedActionsSubject).subscribe((a) => {
      if (a.type === DeckActions.buildStep.type)
        steps.push(a as ReturnType<typeof DeckActions.buildStep>);
    });
    fixture.componentRef.setInput('deck', deck);
    fixture.detectChanges();
    const found = {
      ...card,
      scryfallId: 'b',
      imageUriNormal: 'b.jpg',
      prices: { usd: null, usdFoil: 2.25 },
      finishes: ['foil'],
    };
    searchPage().flush([found]);
    fixture.detectChanges();
    const add = () => {
      expect(host.querySelector('.results img')?.getAttribute('src')).toBe('b.jpg');
      expect(host.querySelector('.results .price')?.textContent).toBe('$2.25');
      click('.results .steps button:last-child');
    };
    add();
    TestBed.inject(HttpTestingController)
      .expectOne('/api/cards/' + card.oracleId + '/printings')
      .flush([{ scryfallId: 'a', imageUriNormal: 'a.jpg' }, found]);
    fixture.detectChanges();
    add();
    expect(steps.map((s) => [s.row.scryfallId, s.finish])).toEqual([
      ['b', 'foil'],
      ['b', 'foil'],
    ]);
    host.querySelector('.results img')!.dispatchEvent(new Event('load'));
  }));

  function buildSteps() {
    const steps: ReturnType<typeof DeckActions.buildStep>[] = [];
    TestBed.inject(ScannedActionsSubject).subscribe((a) => {
      if (a.type === DeckActions.buildStep.type)
        steps.push(a as ReturnType<typeof DeckActions.buildStep>);
    });
    return steps;
  }

  const printed = () => ({
    ...card,
    setCode: 'slc',
    collectorNumber: '114',
    imageUriNormal: 'b.jpg',
  });

  it('counts the held copy of another printing and removes it', fakeAsync(() => {
    const steps = buildSteps();
    fixture.detectChanges();
    searchPage().flush([{ ...printed(), scryfallId: 'b' }]);
    fixture.detectChanges();
    expect(host.querySelector('.results .quantity b')?.textContent).toBe('1');
    click('.results [aria-label="Remove one Island"]');
    expect(steps.map((s) => [s.row.scryfallId, s.delta])).toEqual([['a', -1]]);
    TestBed.inject(HttpTestingController)
      .expectOne('/api/cards/' + card.oracleId + '/printings')
      .flush([]);
    host.querySelector('.results img')!.dispatchEvent(new Event('load'));
  }));

  it('works on the held row until a result without a printing id has its list', fakeAsync(() => {
    const steps = buildSteps();
    fixture.detectChanges();
    searchPage().flush([printed()]);
    fixture.detectChanges();
    click('.results .steps button:last-child');
    TestBed.inject(HttpTestingController)
      .expectOne('/api/cards/' + card.oracleId + '/printings')
      .flush([{ scryfallId: 'b', setCode: 'slc', collectorNumber: '114' }]);
    fixture.detectChanges();
    click('.results [aria-label="Remove one Island"]');
    click('.results .steps button:last-child');
    expect(steps.map((s) => [s.row.scryfallId, s.delta])).toEqual([
      ['a', 1],
      ['a', -1],
      ['b', 1],
    ]);
    host.querySelector('.results img')?.dispatchEvent(new Event('load'));
  }));

  const printingsRequest = () =>
    TestBed.inject(HttpTestingController).expectOne('/api/cards/' + card.oracleId + '/printings');

  /** Opens the card window from the deck list's one row, holding `held`. */
  function openHeld(held: Record<string, unknown>) {
    phone.set(false);
    fixture.componentRef.setInput('deck', { ...deck, cards: [{ ...row, ...held }] });
    fixture.detectChanges();
  }

  it('keeps the window on a saved copy that the list leaves out', fakeAsync(() => {
    const steps = buildSteps();
    openHeld({ scryfallId: 'digital', cardDetails: { ...card, scryfallId: 'digital' } });
    searchPage().flush([]);
    click('.deck-list .details');
    printingsRequest().flush([{ scryfallId: 'paper', setCode: 'm21', collectorNumber: '1' }]);
    fixture.detectChanges();
    expect(build.panel.previewScryfallId).toBe('digital');
    build.panel.addPreviewCard();
    expect(steps.map((s) => s.row.scryfallId)).toEqual(['digital']);
    build.panel.closePreview();
    flush();
  }));

  it('opens a held row without a printing on its own picture, not the searched one', fakeAsync(() => {
    openHeld({
      scryfallId: null,
      cardDetails: { ...card, setCode: 'm21', collectorNumber: '1' },
    });
    searchPage().flush([{ ...card, scryfallId: 'searched' }]);
    printingsRequest().flush([
      { scryfallId: 'searched', setCode: 'slc', collectorNumber: '114' },
      { scryfallId: 'shown', setCode: 'm21', collectorNumber: '1' },
    ]);
    fixture.detectChanges();
    click('.deck-list .details');
    expect(build.panel.previewScryfallId).toBe('shown');
    build.panel.closePreview();
    flush();
  }));

  for (const answer of ['late', 'failed'])
    it(
      'adds a regular copy to a held printing when the list is ' + answer,
      fakeAsync(() => {
        const steps = buildSteps();
        fixture.detectChanges();
        searchPage().flush([{ ...printed(), finishes: ['foil'] }]);
        fixture.detectChanges();
        if (answer === 'failed')
          printingsRequest().flush(null, { status: 503, statusText: 'Unavailable' });
        click('.results .steps button:last-child');
        expect(steps.map((s) => [s.row.scryfallId, s.finish])).toEqual([['a', undefined]]);
        if (answer === 'late') printingsRequest().flush([]);
        host.querySelector('.results img')?.dispatchEvent(new Event('load'));
        flush();
      }),
    );

  for (const finish of ['foil', 'etched'])
    it(
      'adds the ' + finish + '-only finish from the deck list',
      fakeAsync(() => {
        const steps = buildSteps();
        openHeld({ cardDetails: { ...card, scryfallId: 'a', finishes: [finish] } });
        searchPage().flush([]);
        fixture.detectChanges();
        click('.deck-list [aria-label="Add one Island to Main"]');
        expect(steps.map((s) => [s.row.scryfallId, s.finish])).toEqual([['a', finish]]);
        flush();
      }),
    );

  it('uses no oracle id as a printing before and after failed printing lookup', fakeAsync(() => {
    const ids: unknown[] = [];
    TestBed.inject(ScannedActionsSubject).subscribe((a) => {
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
        expect(!document.querySelector('.card-modal .fc-dec:enabled')).toBe(printing === 'b');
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
    expect(trigger().textContent?.trim()).toBe('M21');
  });

  it('counts a sort or a pressed switch as a changed filter on a phone only, and names the list by its order', () => {
    fixture.detectChanges();
    const heading = () => host.querySelector('.results h2')!.textContent!.trim();
    const label = () => host.querySelector('.tools .filters')!.getAttribute('aria-label');
    const popular = heading();
    for (const [change, renamed] of [
      [() => build.panel.chooseOrder('name-asc'), 'Cards'],
      [() => build.panel.toggleMatchCase(), popular],
    ] as const) {
      phone.set(false);
      change();
      fixture.detectChanges();
      expect(label()).toBe('Filters');
      expect(heading()).toBe(renamed);
      click('.filters');
      expect(host.querySelector('.sheet header .clear')).toBeNull();
      click('.sheet header .done');
      phone.set(true);
      fixture.detectChanges();
      expect(label()).toBe('Filters, active');
      expect(heading()).toBe(renamed);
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
      entry = {};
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
    expect(!document.querySelector('.card-modal .fc-dec:enabled')).toBe(false);
  }));

  it('lets the preview remove a row that names no printing', () => {
    fixture.componentRef.setInput('deck', { ...deck, cards: [{ ...row, scryfallId: null }] });
    fixture.detectChanges();
    build.panel.openPreview(card, 'a');
    fixture.detectChanges();
    expect(!document.querySelector('.card-modal .fc-dec:enabled')).toBe(false);
  });

  it('reuses the phone history entry on reload and closes once on Back', () => {
    entry = { deckBuild: true, navigationId: 7 };
    fixture.detectChanges();
    window.dispatchEvent(new Event('resize'));
    expect(previous).toEqual([]);
    window.dispatchEvent(new PopStateEvent('popstate'));
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(closes).toBe(1);
    expect(history.state).toEqual({ deckBuild: true, navigationId: 7 });
  });

  it('adds one entry when narrowing and Done consumes it without closing twice', () => {
    phone.set(false);
    fixture.detectChanges();
    expect(previous).toEqual([]);
    phone.set(true);
    window.dispatchEvent(new Event('resize'));
    window.dispatchEvent(new Event('resize'));
    fixture.detectChanges();
    expect(previous).toEqual([{ navigationId: 7 }]);
    expect(history.state).toEqual({ navigationId: 7, deckBuild: true });
    click('.summary [data-undo-focus]');
    expect(history.state).toEqual({ navigationId: 7 });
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
    expect(history.state).toEqual({ navigationId: 7 });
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
    const savedTerms = localStorage.getItem(historyKey);
    localStorage.setItem(historyKey, JSON.stringify(['Forest']));
    const actions: unknown[] = [];
    TestBed.inject(ScannedActionsSubject).subscribe((a) => {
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
    const results = host.querySelector<HTMLElement>('.results')!;
    results.style.cssText = 'height:32px;overflow:auto;padding-top:0';
    minus.parentElement!.style.marginTop = '120px';
    minus.focus({ preventScroll: true });
    expect(minus.getBoundingClientRect().top).toBeGreaterThan(
      results.getBoundingClientRect().bottom,
    );
    minus.click();
    expect(results.scrollTop).toBe(0);
    expect(document.activeElement).toBe(host.querySelector('.results .steps button:last-child'));
    try {
      expect(build.panel.searchHistory).toEqual(['Forest']);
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
      if (savedTerms == null) localStorage.removeItem(historyKey);
      else localStorage.setItem(historyKey, savedTerms);
    }
  }));

  it('keeps Search text on Deck clear and focuses the Deck tab after the final minus', () => {
    const active = TestBed.inject(Store).selectSignal(selectActiveDeck);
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
    const workspace = host.querySelector<HTMLElement>('.workspace')!;
    workspace.style.cssText = 'display:block;height:60px;overflow:auto';
    host
      .querySelector<HTMLButtonElement>('.deck-list .steps button')!
      .focus({ preventScroll: true });
    expect(
      host.querySelector('[aria-controls="build-deck"]')!.getBoundingClientRect().top,
    ).toBeGreaterThan(workspace.getBoundingClientRect().bottom);
    click('.deck-list .steps button');
    expect(workspace.scrollTop).toBe(0);
    expect(document.activeElement).toBe(host.querySelector('[aria-controls="build-deck"]'));
    expect(build.panel.searchText.value).toBe('Island');
    expect(active()?.cards).toEqual([]);
  });
});
