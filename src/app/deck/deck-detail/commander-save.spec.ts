import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, RouteReuseStrategy } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { EffectsRunner, provideEffects } from '@ngrx/effects';
import { provideStore, Store } from '@ngrx/store';
import { AuthActions } from '../../store/auth/auth.actions';
import { DeckDetailComponent } from './deck-detail.component';
import { DetailRouteReuseStrategy } from '../../shared/detail-route-reuse.strategy';
import { appReducers } from '../../store';
import { DeckEffects } from '../../store/deck/deck.effects';
import { ToastService } from '../../services/toast.service';
import { makeCard } from '../../testing/test-factories';

describe('Commander saves', () => {
  const leader = '0000cccc-0000-4000-8000-000000000001';
  const pal = '0000cccc-0000-4000-8000-000000000002';
  const partner = makeCard({ oracleId: pal, cardId: pal, name: 'Raised by Giants' });
  const added = { id: 'row', oracleId: pal, quantity: 1, board: 'main', cardDetails: partner };
  const deck = {
    id: 'one',
    name: 'One',
    format: 'commander',
    commanderOracleId: leader,
    tags: [],
    cards: [
      {
        id: 'other',
        quantity: 1,
        oracleId: 'other',
        cardDetails: makeCard({ oracleId: 'other', commanderFormats: ['commander'] }),
      },
    ],
  };
  const message = 'Raised by Giants was added to the deck, but not made commander.';
  let http: HttpTestingController;
  let harness: RouterTestingHarness;
  let page: DeckDetailComponent;
  let messages: string[];
  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'deck/:id', component: DeckDetailComponent }]),
        { provide: RouteReuseStrategy, useClass: DetailRouteReuseStrategy },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideStore(appReducers),
        provideEffects(DeckEffects),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
    page = await harness.navigateByUrl('/deck/one', DeckDetailComponent);
    http.expectOne('/api/decks/one').flush(deck);
    harness.detectChanges();
    TestBed.inject(ToastService).toasts$.subscribe(
      (items) => (messages = items.map((item) => item.message)),
    );
  });
  // Unsubscribe the repeating session effects before TestBed completes their action stream.
  afterEach(() => TestBed.inject(EffectsRunner).ngOnDestroy());

  function pick(target = page, id = 'one') {
    target.choosePartner(partner);
    const post = http.expectOne({ method: 'POST', url: '/api/decks/' + id + '/cards' });
    expect(post.request.body).toEqual({ oracleId: pal, quantity: 1, board: 'main' });
    return post;
  }
  const noSave = () => http.expectNone((req) => req.method === 'PUT');
  /** A reload: a new page for another deck on whatever entry history holds. */
  async function reload() {
    await harness.navigateByUrl('/deck/two', DeckDetailComponent);
    http.expectOne('/api/decks/two').flush({ ...deck, id: 'two' });
    harness.detectChanges();
    TestBed.inject(ApplicationRef).tick();
    await Promise.resolve();
    harness.detectChanges();
  }
  const drawer = () => harness.routeNativeElement!.querySelector('.side-panel.is-open .cp-panel');
  it('opens the commander drawer again after a reload on its entry', async () => {
    spyOnProperty(history, 'state').and.returnValue({ deckCommander: true });
    await reload();
    expect(drawer()).not.toBeNull();
  });
  it('steps off a dropdown entry left by a reload, then opens the drawer', async () => {
    let state: object = { deckCommander: true, dropdown: 'sort' };
    spyOnProperty(history, 'state').and.callFake(() => state);
    const back = spyOn(history, 'back');
    await reload();
    expect(back).toHaveBeenCalledTimes(1);
    expect(drawer()).toBeNull();
    state = { deckCommander: true };
    dispatchEvent(new PopStateEvent('popstate'));
    harness.detectChanges();
    expect(drawer()).not.toBeNull();
  });
  it('opens the drawer on a popstate onto its entry and closes it on one off it', () => {
    let state = { deckCommander: true };
    spyOnProperty(history, 'state').and.callFake(() => state);
    spyOn(history, 'pushState');
    dispatchEvent(new PopStateEvent('popstate'));
    harness.detectChanges();
    expect(
      harness.routeNativeElement!.querySelector('.side-panel.is-open .cp-panel'),
    ).not.toBeNull();
    state = { deckCommander: false };
    dispatchEvent(new PopStateEvent('popstate'));
    harness.detectChanges();
    expect(harness.routeNativeElement!.querySelector('.side-panel.is-open')).toBeNull();
    expect(history.pushState).not.toHaveBeenCalled();
  });
  it('gives the waiting entry back when the deck does not load', async () => {
    spyOnProperty(history, 'state').and.returnValue({ deckCommander: true });
    const back = spyOn(history, 'back');
    await harness.navigateByUrl('/deck/two', DeckDetailComponent);
    http.expectOne('/api/decks/two').flush(null, { status: 500, statusText: 'Server Error' });
    harness.detectChanges();
    // The after-render hooks run with the application's own pass.
    TestBed.inject(ApplicationRef).tick();
    expect(back).toHaveBeenCalledTimes(1);
    dispatchEvent(new PopStateEvent('popstate'));
  });
  for (const field of ['format', 'commander'] as const) {
    it('explains the added partner when the ' + field + ' changes', () => {
      const post = pick();
      if (field === 'format') page.setFormat('brawl');
      else page.setCommander('other');
      const patch = field === 'format' ? { format: 'brawl' } : { commanderOracleId: 'other' };
      const update = http.expectOne({ method: 'PUT', url: '/api/decks/one' });
      expect(update.request.body).toEqual(patch);
      update.flush({ ...deck, ...patch });
      post.flush(added);
      expect(page.currentDeck?.cards.at(-1)?.oracleId).toBe(pal);
      expect(page.commanderBusy).toBeFalse();
      noSave();
      expect(messages).toEqual([message]);
    });
  }
  for (const failure of ['refused', 'unreachable'] as const) {
    it('refuses a deck drag during an add and releases it after ' + failure, () => {
      const post = pick();
      const active = page.currentDeck!;
      page.dragCardId = 'other';
      const drag = new DragEvent('dragover', {
        cancelable: true,
        dataTransfer: new DataTransfer(),
      });
      page.onCpSlotDragOver(drag, active);
      expect(page.cpSlotDragOver).toBeFalse();
      expect(drag.defaultPrevented).toBeFalse();
      page.onCpSlotDrop(active, new DragEvent('drop'));
      noSave();
      if (failure === 'refused')
        post.flush({ detail: 'Deck changed.' }, { status: 409, statusText: 'Conflict' });
      else post.error(new ProgressEvent('error'));
      expect(messages).toEqual([
        failure === 'refused' ? 'Deck changed.' : 'Cannot reach the server',
      ]);
      expect(page.commanderBusy).toBeFalse();
      page.dragCardId = 'other';
      page.onCpSlotDragOver(drag, active);
      expect(page.cpSlotDragOver).toBeTrue();
      page.onCpSlotDrop(active, new DragEvent('drop'));
      expect(http.expectOne({ url: '/api/decks/one', method: 'PUT' }).request.body).toEqual({
        commanderOracleId: 'other',
      });
    });
  }
  for (const success of [true, false]) {
    it(
      'keeps the second deck independent when the first add ' +
        (success ? 'lands' : 'fails') +
        ' after leaving',
      async () => {
        const post = pick();
        const next = await harness.navigateByUrl('/deck/two', DeckDetailComponent);
        http.expectOne('/api/decks/two').flush({ ...deck, id: 'two' });
        const second = pick(next, 'two');
        expect(post.cancelled).toBeFalse();
        if (post.cancelled) return;
        if (success) post.flush(added);
        else post.error(new ProgressEvent('error'));
        noSave();
        // Another deck is on screen, so the sentence names the one that got the card.
        expect(messages).toEqual([
          success
            ? 'Raised by Giants was added to One, but not made commander.'
            : 'Cannot reach the server',
        ]);
        expect(next.commanderBusy).toBeTrue();
        expect(next.currentDeck?.cards.map((card) => card.oracleId)).toEqual(['other']);
        second.flush(added);
        const save = http.expectOne({ method: 'PUT', url: '/api/decks/two' });
        expect(save.request.body).toEqual({ secondaryCommanderOracleId: pal });
        save.flush({ detail: 'Pair refused.' }, { status: 409, statusText: 'Conflict' });
        expect(messages.at(-1)).toBe(
          'Raised by Giants was added to the deck, but not made second commander: Pair refused.',
        );
      },
    );
  }
  it('cancels an add and says nothing when the reader signs out during it', () => {
    const post = pick();
    TestBed.inject(Store).dispatch(AuthActions.logout());
    expect(post.cancelled).toBeTrue();
    noSave();
    expect(messages).toEqual([]);
  });
});
