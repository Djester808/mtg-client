import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { DeckViewState } from '../../deck/deck-detail/deck-view-state';
import { unjudged } from './deck-check';
import { HttpErrorResponse } from '@angular/common/http';
import { provideMockActions } from '@ngrx/effects/testing';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { Subject, of, throwError } from 'rxjs';
import { deckReducer, DeckState } from './deck.reducer';
import { DeckActions } from './deck.actions';
import { DeckEffects } from './deck.effects';
import { selectActiveDeck } from './deck.selectors';
import { DeckApiService, DeckDetailDto, DeckLegalityDto } from '../../services/deck-api.service';
import { ToastService } from '../../services/toast.service';
import { CollectionCardDto } from '../../models/card.models';
import { deckStatus } from '../../deck/deck-status/deck-status';
import { DeckStatusPanelComponent } from '../../deck/deck-status/deck-status-panel.component';
import { DeckBuildService } from '../../deck/deck-build/deck-build.service';
import { makeCard } from '../../testing/test-factories';

const card: CollectionCardDto = {
  id: 'c1',
  oracleId: 'o1',
  scryfallId: 's1',
  quantity: 1,
  quantityFoil: 0,
  notes: null,
  board: 'main',
  addedAt: '',
  cardDetails: makeCard(),
};

const verdict = (over: Partial<DeckLegalityDto> = {}): DeckLegalityDto => ({
  isLegal: true,
  isComplete: true,
  cardCount: 100,
  issues: [],
  cards: [],
  minCards: 100,
  maxCards: 100,
  ...over,
});

const detail = (over: Partial<DeckDetailDto> = {}): DeckDetailDto => ({
  id: 'd',
  name: 'D',
  coverUri: null,
  format: 'commander',
  commanderOracleId: 'o1',
  tags: [],
  notes: null,
  isPublished: false,
  createdAt: '',
  updatedAt: '',
  cards: [card],
  legality: verdict(),
  ...over,
});

const state = (deck: DeckDetailDto | null = detail()): DeckState => ({
  decks: [],
  activeDeck: deck,
  loading: false,
  error: null,
  pendingCardUpdates: {},
});

const run = (
  start: DeckState,
  ...actions: ReturnType<(typeof DeckActions)[keyof typeof DeckActions]>[]
) => actions.reduce((next, action) => deckReducer(next, action), start);

const active = (s: DeckState) => selectActiveDeck.projector(s)!;
const status = (s: DeckState) => deckStatus(active(s))!;

const update = DeckActions.updateCard({
  deckId: 'd',
  cardId: 'c1',
  request: { quantity: 2, quantityFoil: 0 },
});
const updated = DeckActions.updateCardSuccess({ deckId: 'd', card: { ...card, quantity: 2 } });
const answer = (legality = verdict()) =>
  DeckActions.refreshLegalitySuccess({ deckId: 'd', legality });
const failed = DeckActions.refreshLegalityFailure({ deckId: 'd', error: 'Server fault.' });
const toModern = DeckActions.updateDeckMeta({ id: 'd', format: 'modern' });

describe('deck legality check: the store', () => {
  it('says Checking, with no tick and no count, while a card edit is judged', () => {
    for (const edit of [
      update,
      DeckActions.removeCard({ deckId: 'd', cardId: 'c1' }),
      DeckActions.addCardSuccess({ deckId: 'd', card }),
      DeckActions.buildStep({ deckId: 'd', row: card, delta: 1 }),
      DeckActions.refreshDeck({ id: 'd' }),
    ]) {
      const next = status(run(state(), edit));
      expect(next.state).withContext(edit.type).toBe('checking');
      expect(next.label).toBe('Checking…');
      expect(next.count).toBe(0);
      expect(next.problems).toEqual([]);
      expect(next.checks.map((c) => c.ok)).toEqual([null, null, null, null, null]);
    }
  });

  it('keeps the size bounds while the same format is checked', () => {
    const next = active(run(state(), update));
    expect(next.legality?.minCards).toBe(100);
    expect(next.legality?.maxCards).toBe(100);
  });

  it('drops the old commander verdict when the commander changes', () => {
    for (const patch of [{ commanderOracleId: 'o2' }, { secondaryCommanderOracleId: 'o3' }]) {
      const next = run(state(), DeckActions.updateDeckMeta({ id: 'd', ...patch }));
      expect(status(next).state).toBe('checking');
    }
    const renamed = run(state(), DeckActions.updateDeckMeta({ id: 'd', name: 'N' }));
    expect(status(renamed).state).toBe('legal');
  });

  it('says Checking for a new format that had no status button before', () => {
    const next = run(state(detail({ format: 'standard', legality: null })), toModern);
    expect(status(next).state).toBe('checking');
    expect(status(next).checks.map((c) => c.label)).toEqual([
      'Card count',
      'Sideboard',
      'Copies',
      'Legality',
    ]);
  });

  it('restores the old format and its verdict when the save fails', () => {
    const next = run(state(), toModern, DeckActions.updateDeckMetaFailure({ error: 'no' }));
    expect(active(next).format).toBe('commander');
    expect(status(next).state).toBe('legal');
  });

  it('shows the answer the save carries', () => {
    const deck = detail({ format: 'modern', legality: verdict({ maxCards: null }) });
    const next = run(state(), toModern, DeckActions.updateDeckMetaSuccess({ deck }));
    expect(status(next).state).toBe('legal');
  });

  it('ignores a late answer for the format left behind', () => {
    const next = run(state(), toModern, answer(), failed);
    expect(status(next).state).toBe('checking');
  });

  it('ignores an answer while another card write is still on its way', () => {
    const next = run(state(), update, update, updated, answer(), failed);
    expect(status(next).state).toBe('checking');
    expect(status(run(next, updated, answer())).state).toBe('legal');
  });

  it('ignores an answer while a removal is still on its way', () => {
    const gone = DeckActions.removeCard({ deckId: 'd', cardId: 'c1' });
    expect(status(run(state(), gone, answer())).state).toBe('checking');
    const landed = DeckActions.removeCardSuccess({ deckId: 'd', cardId: 'c1' });
    expect(status(run(state(), gone, landed, answer())).state).toBe('legal');
  });

  it('ignores an answer while a Build press is queued', () => {
    const press = DeckActions.buildStep({ deckId: 'd', row: card, delta: 1 });
    expect(status(run(state(), press, answer())).state).toBe('checking');
    const landed = DeckActions.buildSettled({ deckId: 'd', card: { ...card, quantity: 2 } });
    expect(status(run(state(), press, landed, answer())).state).toBe('legal');
  });

  it('ignores an answer and a failure for another deck', () => {
    const start = run(state(), update, updated);
    expect(
      run(start, DeckActions.refreshLegalitySuccess({ deckId: 'x', legality: verdict() })),
    ).toBe(start);
    expect(run(start, DeckActions.refreshLegalityFailure({ deckId: 'x', error: 'e' }))).toBe(start);
    expect(run(start, DeckActions.recheckLegality({ deckId: 'x' }))).toBe(start);
  });

  it('says the check failed, with no tick, and checks again on request', () => {
    const next = run(state(), update, updated, failed);
    expect(status(next).state).toBe('failed');
    expect(status(next).label).toBe('Not checked');
    expect(status(next).uncheckedNote).toBe('Server fault.');
    expect(status(next).checks.every((c) => c.ok === null)).toBeTrue();
    const again = run(next, DeckActions.recheckLegality({ deckId: 'd' }));
    expect(status(again).state).toBe('checking');
    expect(active(again).legalityError).toBeUndefined();
  });

  it('says the check failed when the reread after an edit does not arrive', () => {
    const reread = run(state(), DeckActions.refreshDeck({ id: 'd' }));
    const next = run(
      reread,
      DeckActions.loadDeckFailure({ id: 'd', status: 0, error: 'Offline.', kind: 'offline' }),
    );
    expect(status(next).state).toBe('failed');
    expect(active(next).legalityError).toBe('Offline.');
  });

  it('can still be checked after a card write and the reread after it both fail', () => {
    const next = run(
      state(),
      update,
      DeckActions.updateCardFailure({ deckId: 'd', error: 'e' }),
      DeckActions.refreshDeck({ id: 'd' }),
      DeckActions.loadDeckFailure({ id: 'd', status: 0, error: 'Offline.', kind: 'offline' }),
    );
    expect(status(next).state).toBe('failed');
    const again = run(next, DeckActions.recheckLegality({ deckId: 'd' }), answer());
    expect(status(again).state).toBe('legal');
  });

  it('says the check failed when a Build press cannot be recovered', () => {
    const press = DeckActions.buildStep({ deckId: 'd', row: card, delta: 1 });
    const next = run(state(), press, DeckActions.buildRecoveryFailed({ deckId: 'd', error: 'e' }));
    expect(status(next).state).toBe('failed');
  });

  it('does not take back a verdict from before a card edit made during a save', () => {
    for (const settle of [
      DeckActions.updateDeckMetaFailure({ error: 'no' }),
      DeckActions.updateDeckMetaSuccess({ deck: detail({ format: 'modern' }) }),
    ]) {
      const next = run(
        state(),
        toModern,
        DeckActions.addCardSuccess({ deckId: 'd', card }),
        settle,
      );
      expect(status(next).state).withContext(settle.type).toBe('checking');
    }
  });

  it('keeps Checking through the first of two format saves', () => {
    const toPauper = DeckActions.updateDeckMeta({ id: 'd', format: 'pauper' });
    const first = DeckActions.updateDeckMetaSuccess({ deck: detail({ format: 'modern' }) });
    const next = run(state(), toModern, toPauper, first);
    expect(active(next).format).toBe('pauper');
    expect(status(next).state).toBe('checking');
  });

  it('marks the list row while its new format is judged, and puts it back', () => {
    const row = {
      id: 'd',
      name: 'D',
      coverUri: null,
      format: 'commander',
      commanderOracleId: null,
      cardCount: 1,
      isPublished: false,
      createdAt: '',
      updatedAt: '',
      brokenRuleCount: 0,
    };
    const start = { ...state(null), decks: [row] };
    const saving = run(start, toModern);
    expect(saving.decks[0].legalityChecking).toBeTrue();
    expect(saving.decks[0].brokenRuleCount).toBeNull();
    const back = run(saving, DeckActions.updateDeckMetaFailure({ error: 'no' }));
    expect(back.decks[0].legalityChecking).toBeFalsy();
    expect(back.decks[0].brokenRuleCount).toBe(0);
    const saved = run(
      saving,
      DeckActions.updateDeckMetaSuccess({ deck: detail({ format: 'modern' }) }),
    );
    expect(saved.decks[0].legalityChecking).toBeFalsy();
  });
});

describe('deck legality check: Build and the rules drawer', () => {
  const broken = verdict({ isLegal: false, issues: ['DeckSize'] });
  let build: DeckBuildService;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [DeckBuildService, provideMockStore()] });
    build = TestBed.inject(DeckBuildService);
  });

  it('lists no broken rule while checking, and keeps the place of the button', () => {
    build.deck.set(detail({ legality: broken }));
    expect(build.rulesShown()).toBe(1);
    build.deck.set(detail({ format: 'modern', legality: null, legalityCheck: 'pending' }));
    expect(build.rules()).toEqual([]);
    expect(build.check()).toBe('pending');
    expect(build.rulesShown()).toBe(1);
    build.deck.set(detail());
    expect(build.rulesShown()).toBe(0);
  });

  it('asks for the check again', () => {
    build.deck.set(detail({ legalityCheck: 'failed' }));
    const dispatch = spyOn(TestBed.inject(MockStore), 'dispatch');
    build.recheck();
    expect(dispatch).toHaveBeenCalledOnceWith(DeckActions.recheckLegality({ deckId: 'd' }));
  });

  it('draws no tick for a failed check and offers it again', () => {
    const fixture = TestBed.createComponent(DeckStatusPanelComponent);
    fixture.componentRef.setInput(
      'status',
      deckStatus(detail({ legalityCheck: 'failed', legalityError: 'Server fault.' })),
    );
    let retries = 0;
    fixture.componentInstance.retry.subscribe(() => retries++);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelectorAll('.bi-check-circle-fill, .bi-x-circle-fill').length).toBe(0);
    expect(el.querySelectorAll('.status-check.is-open .bi-dash-circle').length).toBe(5);
    expect(el.textContent).toContain('Server fault.');
    expect(el.textContent).toContain(': not checked');
    el.querySelector<HTMLButtonElement>('app-load-error button')!.click();
    expect(retries).toBe(1);
  });
});

describe('deck legality check: the request', () => {
  let actions$: Subject<unknown>;
  let api: jasmine.SpyObj<DeckApiService>;
  let received: unknown[];

  beforeEach(() => {
    actions$ = new Subject();
    received = [];
    api = jasmine.createSpyObj<DeckApiService>('DeckApiService', ['getDeckLegality', 'getDeck']);
    TestBed.configureTestingModule({
      providers: [
        DeckEffects,
        provideMockActions(() => actions$),
        provideMockStore({ initialState: { deck: state() } }),
        { provide: DeckApiService, useValue: api },
        { provide: ToastService, useValue: {} },
      ],
    });
    TestBed.inject(DeckEffects).refreshLegality$.subscribe((a) => received.push(a));
  });

  it('drops a refresh of the old format even when it arrives after the new format saves', () => {
    const late = new Subject<DeckDetailDto>();
    api.getDeck.and.returnValue(late);
    TestBed.inject(DeckEffects).refreshDeck$.subscribe((a) => received.push(a));
    actions$.next(DeckActions.refreshDeck({ id: 'd' }));
    actions$.next(toModern);
    actions$.next(DeckActions.updateDeckMetaSuccess({ deck: detail({ format: 'modern' }) }));
    late.next(detail());
    late.complete();
    expect(received).toEqual([]);
  });
  it('reports a failed check with its reason', () => {
    api.getDeckLegality.and.returnValue(throwError(() => new HttpErrorResponse({ status: 0 })));
    actions$.next(DeckActions.recheckLegality({ deckId: 'd' }));
    expect(received).toEqual([
      DeckActions.refreshLegalityFailure({
        deckId: 'd',
        error: 'Cannot reach the server. Check your connection.',
      }),
    ]);
  });

  it('drops a check in flight when the format changes or the deck is opened again', () => {
    for (const leaving of [toModern, DeckActions.loadDeck({ id: 'd' })]) {
      const late = new Subject<DeckLegalityDto>();
      api.getDeckLegality.and.returnValue(late);
      actions$.next(updated);
      actions$.next(leaving);
      late.next(verdict());
    }
    expect(received).toEqual([]);
  });

  it('keeps a check in flight through a rename', () => {
    const late = new Subject<DeckLegalityDto>();
    api.getDeckLegality.and.returnValue(late);
    actions$.next(updated);
    actions$.next(DeckActions.updateDeckMeta({ id: 'd', name: 'N' }));
    late.next(verdict());
    expect(received.length).toBe(1);
  });

  it('asks again after a save only when the deck still waits for a verdict', () => {
    api.getDeckLegality.and.returnValue(of(verdict()));
    actions$.next(DeckActions.updateDeckMetaFailure({ error: 'no' }));
    expect(api.getDeckLegality).not.toHaveBeenCalled();
    TestBed.inject(MockStore).setState({
      deck: state(detail({ legalityCheck: 'pending' })),
    });
    actions$.next(DeckActions.updateDeckMetaFailure({ error: 'no' }));
    actions$.next(DeckActions.updateDeckMetaSuccess({ deck: detail() }));
    expect(api.getDeckLegality.calls.allArgs()).toEqual([['d'], ['d']]);
  });

  it('drops a check in flight when a reread or Undo brings a newer deck', () => {
    const late = new Subject<DeckLegalityDto>();
    api.getDeckLegality.and.returnValue(late);
    actions$.next(DeckActions.recheckLegality({ deckId: 'd' }));
    actions$.next(DeckActions.loadDeckSuccess({ deck: detail() }));
    late.next(verdict({ isLegal: false }));
    expect(received).toEqual([]);
  });

  it('says the check failed when no answer comes', fakeAsync(() => {
    api.getDeckLegality.and.returnValue(new Subject<DeckLegalityDto>());
    actions$.next(DeckActions.recheckLegality({ deckId: 'd' }));
    tick(19_999);
    expect(received).withContext('just before 20 seconds').toEqual([]);
    tick(2);
    expect(received)
      .withContext('just after 20 seconds')
      .toEqual([
        DeckActions.refreshLegalityFailure({
          deckId: 'd',
          error: 'The server took too long. Try again in a moment.',
        }),
      ]);
  }));
});

describe('deck legality check: quick format changes', () => {
  let actions$: Subject<unknown>;
  let current: DeckState;
  let saves: Subject<DeckDetailDto>[];
  let checks: Subject<DeckLegalityDto>[];

  const dispatch = (action: Parameters<typeof deckReducer>[1]) => {
    current = deckReducer(current, action);
    TestBed.inject(MockStore).setState({ deck: current });
    actions$.next(action);
  };
  const choose = (format: string) => dispatch(DeckActions.updateDeckMeta({ id: 'd', format }));
  /** The server's answer to the oldest save still out. */
  const saved = (format: string, isLegal: boolean) => {
    const save = saves.shift()!;
    save.next(detail({ format, legality: verdict({ isLegal }) }));
    // As HttpClient does: the next queued save is sent only then.
    save.complete();
  };

  beforeEach(() => {
    actions$ = new Subject();
    current = state();
    saves = [];
    checks = [];
    const later = <T>(queue: Subject<T>[]) => {
      const next = new Subject<T>();
      queue.push(next);
      return next;
    };
    TestBed.configureTestingModule({
      providers: [
        DeckEffects,
        provideMockActions(() => actions$),
        provideMockStore({ initialState: { deck: current } }),
        {
          provide: DeckApiService,
          useValue: {
            updateDeck: () => later(saves),
            getDeckLegality: () => later(checks),
          },
        },
        { provide: ToastService, useValue: {} },
      ],
    });
    const effects = TestBed.inject(DeckEffects);
    effects.refreshLegality$.subscribe(dispatch);
    effects.updateDeckMeta$.subscribe(dispatch);
  });

  for (const late of [false, true]) {
    it(`never shows Modern's "legal" on a Pauper deck (old answer ${late ? 'last' : 'first'})`, () => {
      choose('commander-x');
      choose('modern');
      choose('pauper');
      saved('commander-x', false);
      saved('modern', true);
      const asked = checks.length;
      if (!late) checks.forEach((c) => c.next(verdict({ isLegal: true })));
      saved('pauper', false);
      if (late) checks.forEach((c) => c.next(verdict({ isLegal: true })));
      expect(active(current).format).toBe('pauper');
      expect(status(current).state).toBe('fix');
      expect(asked).withContext('asked with a save still queued').toBe(0);
    });
  }

  it('ends on the second format when the first save fails', () => {
    choose('modern');
    choose('pauper');
    saves.shift()!.error(new HttpErrorResponse({ status: 500 }));
    expect(checks.length).toBe(0);
    expect(status(current).state).toBe('checking');
    saved('pauper', false);
    expect(active(current).format).toBe('pauper');
    expect(status(current).state).toBe('fix');
  });
});

describe('deck legality check: a deck with no format', () => {
  it('never becomes failed', () => {
    const next = run(state(detail({ format: null, legality: null })), update, updated, failed);
    expect(active(next).legalityCheck).toBeUndefined();
  });

  it('does not bring back a verdict from before a card, when taking the format off fails', () => {
    const next = run(
      state(),
      DeckActions.updateDeckMeta({ id: 'd', format: '' }),
      DeckActions.addCardSuccess({ deckId: 'd', card: { ...card, id: 'c2' } }),
      DeckActions.updateDeckMetaFailure({ error: 'no' }),
    );
    expect(active(next).format).toBe('commander');
    expect(status(next).state).toBe('checking');
  });
});

describe('deck legality check: the "Breaks a rule" list', () => {
  let view: DeckViewState;
  const bad = detail({
    legality: verdict({
      isLegal: false,
      cards: [
        { oracleId: 'o1', name: 'x', copies: 2, issues: ['TooManyCopies'], outsideColors: [] },
      ],
    }),
    commanderOracleId: null,
  });
  const ids = (deck: DeckDetailDto) => view.filtered(deck).map((c) => c.id);

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [DeckViewState] });
    view = TestBed.inject(DeckViewState);
    view.filters.breaksRule = true;
  });

  it('never filters by catalogue data during a check or failure', () => {
    const cardDetails = makeCard({ legalities: { modern: 'banned' } });
    const modern = detail({
      format: 'modern',
      commanderOracleId: null,
      cards: [{ ...card, cardDetails }],
      legality: null,
    });
    expect(ids({ ...modern, legalityCheck: 'pending' })).toEqual([]);
    expect(ids({ ...modern, legalityCheck: 'failed', legalityError: 'e' })).toEqual([]);
  });

  const tooMany = verdict({
    isLegal: false,
    cards: [{ oracleId: 'o1', name: 'x', copies: 5, issues: ['TooManyCopies'], outsideColors: [] }],
  });

  it('lists the cards the server rules out in another format, as the header counts them', () => {
    const modern = detail({
      format: 'modern',
      commanderOracleId: null,
      cards: [card, { ...card, id: 'm1', board: 'maybe' }],
      legality: tooMany,
    });
    expect(ids(modern)).toEqual(['c1']);
    view.board = 'maybe';
    expect(ids(modern)).toEqual([]);
  });

  it('says a broken rule that has no card to list, in the drawer’s words', () => {
    const short = verdict({ isLegal: false, issues: ['DeckSize'], cardCount: 60, minCards: 75 });
    const modern = detail({ format: 'modern', commanderOracleId: null, legality: short });
    expect(ids(modern)).toEqual([]);
    expect(view.ruleNotes(modern)).toEqual(['Card count: 60 cards. Modern needs at least 75.']);
    expect(view.ruleNotes({ ...modern, legality: verdict() })).toEqual([]);
  });

  it('keeps its last list while checking, and drops it for another format or a failure', () => {
    expect(ids(bad)).toEqual(['c1']);
    const pending = { ...bad, ...unjudged(bad) };
    expect(ids(pending)).toEqual(['c1']);
    expect(ids({ ...bad, ...unjudged(bad, 'failed', 'e') })).toEqual([]);
    expect(ids({ ...pending, format: 'modern', legality: null })).toEqual([]);
  });

  it('keeps the server’s cards while another format is checked again, for that format only', () => {
    const modern = detail({ format: 'modern', commanderOracleId: null, legality: tooMany });
    expect(ids(modern)).toEqual(['c1']);
    const pending = { ...modern, ...unjudged(modern) };
    expect(ids(pending)).toEqual(['c1']);
    // An unjudged new card does not join the list.
    const cardDetails = makeCard({ legalities: { modern: 'banned' } });
    const added = { ...card, id: 'new', oracleId: 'o2', cardDetails };
    expect(ids({ ...pending, cards: [card, added] })).toEqual(['c1']);
    expect(ids({ ...pending, format: 'standard' })).toEqual([]);
    expect(ids({ ...modern, ...unjudged(modern, 'failed', 'e') })).toEqual([]);
  });

  it('lists no card of a legal Vintage deck for being restricted', () => {
    const cardDetails = makeCard({ legalities: { vintage: 'restricted' } });
    const vintage = detail({
      format: 'vintage',
      commanderOracleId: null,
      cards: [{ ...card, cardDetails }],
    });
    expect(ids(vintage)).toEqual([]);
    // A second copy is the server's to judge: nothing until it answers, then its card.
    const two = { ...vintage, cards: [{ ...card, cardDetails, quantity: 2 }] };
    expect(ids({ ...two, ...unjudged(two) })).toEqual([]);
    const restricted = verdict({
      isLegal: false,
      cards: [{ oracleId: 'o1', name: 'x', copies: 2, issues: ['Restricted'], outsideColors: [] }],
    });
    expect(ids({ ...two, legality: restricted })).toEqual(['c1']);
  });
});
