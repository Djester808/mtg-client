import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { AiDeckBuilderComponent } from './ai-deck-builder.component';
import { ToastService } from '../../services/toast.service';
import { AiBuildPlan, CommanderSuggestion, PlannedCard } from '../../models/ai-builder.models';
import { Subject, throwError } from 'rxjs';
import { ChangeDetectorRef } from '@angular/core';
import { AiBuilderApiService, BuildStreamEvent } from '../../services/ai-builder-api.service';
import { DeckApiService } from '../../services/deck-api.service';

function commander(overrides: Partial<CommanderSuggestion> = {}): CommanderSuggestion {
  return {
    oracleId: 'oracle-1',
    name: 'Test Commander',
    manaCost: '{2}{G}',
    typeLine: 'Legendary Creature — Elf',
    oracleText: 'Does a thing.',
    imageUriArtCrop: null,
    imageUriNormal: null,
    colorIdentity: ['G'],
    reason: 'Its attack trigger makes a token every combat.',
    archetype: 'tokens',
    plan: 'Go wide, then overrun.',
    owned: false,
    ...overrides,
  };
}

function emptyAssessment() {
  return {
    verdict: 'It works.',
    findings: [{ area: 'Mana', severity: 'improve', finding: '0 lands', fix: 'add lands' }],
    facts: {
      cards: 1,
      lands: 0,
      ramp: 0,
      draw: 0,
      interaction: 0,
      interactionOnCreatures: 0,
      other: 1,
      creatures: 1,
      creaturePercentOfNonland: 100,
      manaSources: 0,
      averageManaValue: 1,
      colorSources: [{ color: 'G', count: 0 }],
    },
  };
}

function planFor(_deckId: string): AiBuildPlan {
  return {
    commanderOracleId: 'oracle-1',
    commanderName: 'Test Commander',
    cards: [card('Forest', 'Basic Land — Forest')],
    mainTarget: 99,
    mainShortfall: 98,
    cardsSkipped: 0,
    skippedByReason: {},
    assessment: emptyAssessment(),
  };
}

function card(name: string, typeLine: string): PlannedCard {
  return {
    oracleId: 'o-' + name,
    name,
    scryfallId: 's-' + name,
    manaCost: '{G}',
    typeLine,
    imageUriArtCrop: null,
    board: 'main',
    quantity: 1,
  };
}

describe('AiDeckBuilderComponent', () => {
  let http: HttpTestingController;
  let toasts: string[];

  beforeEach(() => {
    toasts = [];
    TestBed.configureTestingModule({
      imports: [AiDeckBuilderComponent, HttpClientTestingModule],
      providers: [
        provideRouter([]),
        // DeckApiService reaches for the store; the builder never dispatches through it.
        provideMockStore({ initialState: { deck: { decks: [] } } }),
        {
          provide: ToastService,
          useValue: {
            show: (m: string) => toasts.push(m),
            error: (m: string) => toasts.push(`error:${m}`),
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    // Global, so it is cleared whatever the spec did. Clearing it in the body only happens
    // when nothing above threw, and a leaked token outlives the spec that set it.
    localStorage.removeItem('auth_token');
    http.verify();
  });

  function create() {
    const fixture = TestBed.createComponent(AiDeckBuilderComponent);
    fixture.detectChanges();
    return fixture;
  }

  it('deletes a newly created draft if its creation completes after leaving', () => {
    const fixture = create();
    fixture.componentInstance.buildAround(commander());
    const request = http.expectOne('/api/decks');
    fixture.destroy();
    request.flush({ id: 'late-draft', name: 'Draft' });
    const cleanup = http.expectOne('/api/decks/late-draft');
    expect(cleanup.request.method).toBe('DELETE');
    cleanup.flush(null);
    http.expectNone((r) => r.url.includes('ai-build'));
  });

  it('cancels the previous card load and never reopens a closed modal', () => {
    const page = create().componentInstance;
    page.openCard('first');
    const first = http.expectOne('/api/cards/first');
    const firstPrintings = http.expectOne('/api/cards/first/printings');
    page.openCard('second');
    expect(first.cancelled).toBeTrue();
    firstPrintings.flush([]);
    const second = http.expectOne('/api/cards/second');
    const secondPrintings = http.expectOne('/api/cards/second/printings');
    page.closeCard();
    expect(second.cancelled).toBeTrue();
    secondPrintings.flush([]);
    expect(page.modalCard).toBeNull();
    expect(page.modalLoading).toBeFalse();
  });

  for (const [kind, why] of [
    ['a 500', 'The server had a fault. Try again in a moment.'],
    ['offline', 'You are offline. Reconnect, then try again.'],
  ] as const) {
    it(`says why a card did not open after ${kind}`, () => {
      const page = create().componentInstance;
      page.openCard('first');
      const card = http.expectOne('/api/cards/first');
      http.expectOne('/api/cards/first/printings').flush([]);
      if (kind === 'offline') {
        spyOnProperty(navigator, 'onLine').and.returnValue(false);
        card.error(new ProgressEvent('error'));
      } else card.flush({}, { status: 500, statusText: 'Server Error' });
      expect(toasts).toEqual([`error:Could not load that card. ${why}`]);
    });
  }

  it('restores a complete proposal without generating another paid plan', () => {
    localStorage.setItem('auth_token', 'x.' + btoa(JSON.stringify({ sub: 'plan-owner' })) + '.x');
    const first = create();
    first.componentInstance.plan = planFor('old');
    first.componentInstance.step = 'plan';
    first.componentInstance.picked = commander();
    first.destroy();
    const second = create();
    expect(second.componentInstance.plan?.commanderName).toBe('Test Commander');
    expect(second.componentInstance.step).toBe('plan');
    expect(second.componentInstance.deckId).toBeNull();
    second.destroy();
    localStorage.removeItem('compleat.draft.v1.plan-owner.builder.current');
  });
  it('restores an owner-scoped brief after leaving and returning', () => {
    localStorage.setItem('auth_token', 'x.' + btoa(JSON.stringify({ sub: 'draft-owner' })) + '.x');
    const first = create();
    first.componentInstance.brief = 'Keep this draft';
    first.destroy();
    const second = create();
    expect(second.componentInstance.brief).toBe('Keep this draft');
    second.destroy();
    localStorage.removeItem('compleat.draft.v1.draft-owner.builder.current');
  });
  function suggest(fixture: ReturnType<typeof create>, commanders: CommanderSuggestion[]) {
    fixture.componentInstance.suggestCommanders();
    http.expectOne('/api/decks/commander-suggestions').flush({
      commanders,
      discarded: 0,
      skippedByReason: {},
    });
    fixture.detectChanges();
  }

  it('sends the brief, colours and bracket the player chose', () => {
    const fixture = create();
    const page = fixture.componentInstance;

    page.brief = '  lots of tokens  ';
    page.toggleColor('G');
    page.toggleColor('W');
    page.bracket = 4;
    page.ownedOnly = true;
    page.suggestCommanders();

    const req = http.expectOne('/api/decks/commander-suggestions');
    expect(req.request.body.brief).toBe('lots of tokens');
    expect(req.request.body.colors).toEqual(['G', 'W']);
    expect(req.request.body.bracket).toBe(4);
    expect(req.request.body.ownedOnly).toBeTrue();

    req.flush({ commanders: [commander()], discarded: 0, skippedByReason: {} });
    expect(page.step).toBe('commanders');
  });

  it('sends a null brief rather than an empty string', () => {
    const fixture = create();
    fixture.componentInstance.suggestCommanders();

    const req = http.expectOne('/api/decks/commander-suggestions');
    expect(req.request.body.brief).toBeNull();
    req.flush({ commanders: [commander()], discarded: 0, skippedByReason: {} });
  });

  it('explains an empty result instead of showing a blank step', () => {
    // Colours plus owned-only can legitimately match nothing, and that is not an error.
    const fixture = create();
    fixture.componentInstance.suggestCommanders();
    http
      .expectOne('/api/decks/commander-suggestions')
      .flush({ commanders: [], discarded: 0, skippedByReason: { 'empty-pool': 1 } });
    fixture.detectChanges();

    expect(fixture.componentInstance.step).toBe('brief');
    expect(fixture.componentInstance.error).toContain('No commanders matched');
  });

  it('creates the deck, then streams the build into it, writing nothing yet', () => {
    const fixture = create();
    suggest(fixture, [commander()]);

    // The build runs over SSE via fetch, so it is stubbed at the service rather than
    // through HttpTestingController, which only sees HttpClient.
    const events = new Subject<BuildStreamEvent>();
    const api = TestBed.inject(AiBuilderApiService);
    const stream = spyOn(api, 'planBuildStream').and.returnValue(events.asObservable());

    fixture.componentInstance.buildAround(commander());

    const created = http.expectOne((r) => r.url === '/api/decks' && r.method === 'POST');
    expect(created.request.body.commanderOracleId).toBe('oracle-1');
    created.flush({ id: 'deck-9', name: 'Test Commander', cards: [] });

    expect(stream).toHaveBeenCalled();

    // Stages move the indicator without ending the wait.
    events.next({ type: 'stage', label: 'Choosing ninety-nine cards', step: 2, total: 4 });
    fixture.detectChanges();
    expect(fixture.componentInstance.stageLabel).toBe('Choosing ninety-nine cards');

    // Nothing measurable yet: the model emits no output for the first ~160s, so the bar
    // sweeps rather than claiming a percentage it cannot know.
    expect(fixture.componentInstance.indeterminate).toBeTrue();
    expect(fixture.componentInstance.progress).toBe(0);

    // Once names arrive it becomes a real measure.
    events.next({
      type: 'stage',
      label: 'Choosing cards — 33 named',
      step: 2,
      total: 4,
      named: 33,
    });
    fixture.detectChanges();
    expect(fixture.componentInstance.indeterminate).toBeFalse();
    expect(fixture.componentInstance.progress).toBe(33);

    // The deck arrives before the verdict, and is shown straight away.
    events.next({ type: 'plan', plan: planFor('deck-9') });
    fixture.detectChanges();
    expect(fixture.componentInstance.step).toBe('plan');
    expect(fixture.componentInstance.assessing).withContext('verdict still pending').toBeTrue();

    events.next({ type: 'final', plan: planFor('deck-9') });
    fixture.detectChanges();
    expect(fixture.componentInstance.assessing).toBeFalse();

    // Still nothing written.
    http.expectNone((r) => r.url.includes('ai-build/apply'));

    // The screen still owns this deck, so tearing it down deletes it — that is the feature,
    // not a stray request. Consumed explicitly, because leaving it to the automatic teardown
    // races the suite's http.verify(): whichever runs first decides whether this spec passes,
    // and Jasmine shuffles spec order on every run.
    fixture.destroy();
    http.expectOne((r) => r.url === '/api/decks/deck-9' && r.method === 'DELETE').flush(null);
  });

  it('shows only the commander being built once one is chosen', () => {
    const fixture = create();
    const other = commander({ oracleId: 'oracle-2', name: 'Other Commander' });
    suggest(fixture, [commander(), other]);

    expect(fixture.componentInstance.visibleCommanders.length).toBe(2);

    const events = new Subject<BuildStreamEvent>();
    spyOn(TestBed.inject(AiBuilderApiService), 'planBuildStream').and.returnValue(
      events.asObservable(),
    );
    fixture.componentInstance.buildAround(other);
    http.expectOne((r) => r.url === '/api/decks').flush({ id: 'd', name: 'x', cards: [] });
    fixture.detectChanges();

    // The others are no longer choices; leaving them on screen invites a dead click.
    const visible = fixture.componentInstance.visibleCommanders;
    expect(visible.length).toBe(1);
    expect(visible[0].oracleId).toBe('oracle-2');

    // The screen still owns this deck, so tearing it down deletes it — that is the feature,
    // not a stray request. Consumed explicitly, because leaving it to the automatic teardown
    // races the suite's http.verify(): whichever runs first decides whether this spec passes,
    // and Jasmine shuffles spec order on every run.
    fixture.destroy();
    http.expectOne((r) => r.url === '/api/decks/d' && r.method === 'DELETE').flush(null);
  });

  it('writes only once the player accepts, then opens the deck', () => {
    const fixture = create();
    const page = fixture.componentInstance;
    page.deckId = 'deck-9';
    page.plan = {
      priceRange: 'budget',
      commanderOracleId: 'oracle-1',
      commanderName: 'Test Commander',
      cards: [card('Forest', 'Basic Land — Forest')],
      mainTarget: 99,
      mainShortfall: 98,
      cardsSkipped: 0,
      skippedByReason: {},
      assessment: emptyAssessment(),
    };

    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    page.acceptPlan();

    const applied = http.expectOne('/api/decks/deck-9/ai-build/apply');
    expect(applied.request.body.priceRange).toBe('budget');
    expect(applied.request.body.cards.length).toBe(1);
    applied.flush({
      cardsAdded: 1,
      sideboardAdded: 0,
      maybeboardAdded: 0,
      cardsSkipped: 0,
      mainTarget: 99,
      mainShortfall: 98,
      skippedByReason: {},
    });

    expect(toasts).toContain('Added 1 cards');
    expect(navigate).toHaveBeenCalledWith(['/deck', 'deck-9']);
  });

  it('discards a plan for a deck it did not create without calling the server', () => {
    // No deck was created by this screen here, so there is nothing of its own to clean up
    // and the discard stays local. The case where it did create one is below.
    const fixture = create();
    const page = fixture.componentInstance;
    page.step = 'plan';
    page.plan = {
      commanderOracleId: 'oracle-1',
      commanderName: 'Test Commander',
      cards: [card('Forest', 'Basic Land — Forest')],
      mainTarget: 99,
      mainShortfall: 0,
      cardsSkipped: 0,
      skippedByReason: {},
      assessment: emptyAssessment(),
    };

    page.discardPlan();

    expect(page.plan).toBeNull();
    expect(page.step).toBe('commanders');
    http.expectNone(() => true);
  });

  /** Drives the screen to a finished plan on a deck it created itself. */
  function buildToPlan(fixture: ComponentFixture<AiDeckBuilderComponent>) {
    suggest(fixture, [commander()]);
    const events = new Subject<BuildStreamEvent>();
    spyOn(TestBed.inject(AiBuilderApiService), 'planBuildStream').and.returnValue(
      events.asObservable(),
    );

    fixture.componentInstance.buildAround(commander());
    http
      .expectOne((r) => r.url === '/api/decks' && r.method === 'POST')
      .flush({ id: 'deck-9', name: 'Test Commander', cards: [] });

    events.next({ type: 'final', plan: planFor('deck-9') });
    fixture.detectChanges();
    return events;
  }

  it('deletes the deck it created when the plan is discarded', () => {
    // The build needs somewhere to write before the player has agreed to anything, so the
    // deck is created up front. Discarding has to take it away again: left alone, every
    // abandoned build put an empty deck named after a commander in the player's list, and
    // 47 of one account's 69 decks were exactly that.
    const fixture = create();
    buildToPlan(fixture);

    fixture.componentInstance.discardPlan();

    const deleted = http.expectOne((r) => r.url === '/api/decks/deck-9' && r.method === 'DELETE');
    deleted.flush(null);
    expect(fixture.componentInstance.step).toBe('commanders');
  });

  it('deletes the deck it created when the player leaves the page', () => {
    // Navigating away is the commoner way to abandon a build, and it left the same orphan.
    const fixture = create();
    buildToPlan(fixture);

    fixture.destroy();

    const cleanup = http.expectOne((r) => r.url === '/api/decks/deck-9' && r.method === 'DELETE');
    expect(cleanup.request.method).withContext('the abandoned deck is deleted').toBe('DELETE');
    cleanup.flush(null);
  });

  it('cleans up on a hard unload, which ngOnDestroy never sees', () => {
    // Closing the tab or reloading tears the page down without running ngOnDestroy, and a
    // request started there dies with the context. Measured against the running app:
    // discard and in-app navigation both cleaned up, a hard unload left the deck every
    // time. keepalive is what survives it.
    const fixture = create();
    buildToPlan(fixture);
    localStorage.setItem('auth_token', 'jwt-1');
    const fetchSpy = spyOn(window, 'fetch').and.resolveTo(new Response(null, { status: 204 }));

    fixture.componentInstance.onPageHide();

    expect(fetchSpy).toHaveBeenCalled();
    const [url, init] = fetchSpy.calls.mostRecent().args as [string, RequestInit];
    expect(url).toBe('/api/decks/deck-9');
    expect(init.method).toBe('DELETE');
    expect(init.keepalive).withContext('must outlive the page').toBeTrue();
    expect((init.headers as Record<string, string>)['Authorization']).toBe('Bearer jwt-1');

    // And it must not go a second time when the component is then destroyed.
    fixture.destroy();
    http.expectNone((r) => r.method === 'DELETE');
  });

  it('sends no unload request when there is no deck of its own', () => {
    const fixture = create();
    const fetchSpy = spyOn(window, 'fetch');

    fixture.componentInstance.onPageHide();

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('keeps the deck once the plan has been accepted', () => {
    const fixture = create();
    buildToPlan(fixture);
    spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);

    fixture.componentInstance.acceptPlan();
    http.expectOne('/api/decks/deck-9/ai-build/apply').flush({
      cardsAdded: 1,
      sideboardAdded: 0,
      maybeboardAdded: 0,
      cardsSkipped: 0,
      mainTarget: 99,
      mainShortfall: 98,
      skippedByReason: {},
    });

    // From here the deck is the player's, so leaving must not delete it.
    fixture.destroy();
    http.expectNone((r) => r.method === 'DELETE');
    expect(http.match((r) => r.method === 'DELETE').length)
      .withContext('an accepted deck is never cleaned up')
      .toBe(0);
  });

  it('can still clean up after a failed save', () => {
    // The claim is handed over before the write so a mid-write navigation cannot delete
    // the deck. If the write fails it has to come back, or the orphan returns by a
    // different route.
    const fixture = create();
    buildToPlan(fixture);

    fixture.componentInstance.acceptPlan();
    http
      .expectOne('/api/decks/deck-9/ai-build/apply')
      .flush({ detail: 'nope' }, { status: 500, statusText: 'Server Error' });

    fixture.componentInstance.discardPlan();
    const cleanup = http.expectOne((r) => r.url === '/api/decks/deck-9' && r.method === 'DELETE');
    expect(cleanup.request.method).withContext('the orphan is still deleted').toBe('DELETE');
    cleanup.flush(null);
  });

  it('groups the plan into lands, creatures and spells', () => {
    const fixture = create();
    fixture.componentInstance.plan = {
      commanderOracleId: 'oracle-1',
      commanderName: 'Test Commander',
      cards: [
        card('Forest', 'Basic Land — Forest'),
        card('Elf', 'Creature — Elf'),
        card('Growth', 'Sorcery'),
      ],
      mainTarget: 99,
      mainShortfall: 96,
      cardsSkipped: 0,
      skippedByReason: {},
      assessment: emptyAssessment(),
    };

    const groups = fixture.componentInstance.planByRole;

    expect(groups.map((g) => g.role)).toEqual(['Lands', 'Creatures', 'Spells']);
    expect(groups[0].cards[0].name).toBe('Forest');
  });

  it('keeps the assessment findings closed until asked', () => {
    // Measured at 375x667: a 925-character verdict and eleven findings ran about 2,200px,
    // so the deck the player asked for sat below the critique of it. The verdict stays
    // visible; the findings are one tap away.
    const fixture = create();
    const page = fixture.componentInstance;

    expect(page.findingsOpen).toBeFalse();

    page.toggleFindings();
    expect(page.findingsOpen).toBeTrue();

    page.toggleFindings();
    expect(page.findingsOpen).toBeFalse();
  });

  it('stacks repeated cards instead of printing a row each', () => {
    // A 99-card deck is mostly basics. Printed one per row, the Lands tab was thirty-six
    // identical lines of "Forest" — unreadable, and impossible to check against the count.
    const fixture = create();
    const forests = Array.from({ length: 36 }, () => card('Forest', 'Basic Land — Forest'));
    fixture.componentInstance.plan = {
      commanderOracleId: 'oracle-1',
      commanderName: 'Test Commander',
      cards: [...forests, card('Swamp', 'Basic Land — Swamp')],
      mainTarget: 99,
      mainShortfall: 62,
      cardsSkipped: 0,
      skippedByReason: {},
      assessment: emptyAssessment(),
    };

    const lands = fixture.componentInstance.planByRole[0];

    // Two rows drawn, thirty-seven cards counted: the tab must still report what the deck
    // actually holds.
    expect(lands.rows.length).toBe(2);
    expect(lands.rows[0].card.name).toBe('Forest');
    expect(lands.rows[0].count).toBe(36);
    expect(lands.rows[1].count).toBe(1);
    expect(lands.cards.length).toBe(37);
  });

  it('keeps two different cards apart even when they stack elsewhere', () => {
    const fixture = create();
    fixture.componentInstance.plan = {
      commanderOracleId: 'oracle-1',
      commanderName: 'Test Commander',
      cards: [card('Forest', 'Basic Land — Forest'), card('Island', 'Basic Land — Island')],
      mainTarget: 99,
      mainShortfall: 97,
      cardsSkipped: 0,
      skippedByReason: {},
      assessment: emptyAssessment(),
    };

    const rows = fixture.componentInstance.planByRole[0].rows;

    expect(rows.map((r) => r.count)).toEqual([1, 1]);
  });

  it('returns the same grouping instance until the plan changes', () => {
    // The template binds this getter, so it runs on every change-detection pass and would
    // otherwise re-bucket ninety-nine cards each time.
    const fixture = create();
    fixture.componentInstance.plan = {
      commanderOracleId: 'oracle-1',
      commanderName: 'Test Commander',
      cards: [card('Forest', 'Basic Land — Forest')],
      mainTarget: 99,
      mainShortfall: 98,
      cardsSkipped: 0,
      skippedByReason: {},
      assessment: emptyAssessment(),
    };

    const first = fixture.componentInstance.planByRole;
    expect(fixture.componentInstance.planByRole).toBe(first);
  });

  it('reports a failed suggestion without leaving the step', () => {
    const fixture = create();
    fixture.componentInstance.suggestCommanders();
    http
      .expectOne('/api/decks/commander-suggestions')
      .flush({ detail: 'The AI provider timed out.' }, { status: 504, statusText: 'Timeout' });
    fixture.detectChanges();

    expect(fixture.componentInstance.step).toBe('brief');
    expect(fixture.componentInstance.error).toBe('The AI provider timed out.');
    expect(fixture.componentInstance.suggesting).toBeFalse();
  });

  // ── Keyboard and screen readers (MtgEngine#92) ─────────────────────────────

  describe('keyboard and screen readers', () => {
    const el = (fixture: ComponentFixture<AiDeckBuilderComponent>) =>
      fixture.nativeElement as HTMLElement;
    const status = (fixture: ComponentFixture<AiDeckBuilderComponent>) =>
      el(fixture).querySelector('[role="status"]')!.textContent!.trim();

    it('marks the step the player is on as the current one', () => {
      const fixture = create();
      const current = () =>
        Array.from(el(fixture).querySelectorAll('.ab-step')).map((s) =>
          s.getAttribute('aria-current'),
        );
      expect(current()).toEqual(['step', null, null]);
      suggest(fixture, [commander()]);
      expect(current()).toEqual([null, 'step', null]);
    });

    it('reads an error out as soon as it appears', () => {
      const fixture = create();
      fixture.componentInstance.suggestCommanders();
      http
        .expectOne('/api/decks/commander-suggestions')
        .flush({ detail: 'The AI provider timed out.' }, { status: 504, statusText: 'Timeout' });
      fixture.detectChanges();
      const error = el(fixture).querySelector('.ab-error')!;
      expect(error.getAttribute('role')).toBe('alert');
      expect(error.textContent!.trim()).toBe('The AI provider timed out.');
    });

    it('announces the wait for commanders once, not every second', () => {
      const fixture = create();
      expect(status(fixture)).toBe('');
      fixture.componentInstance.suggestCommanders();
      fixture.detectChanges();
      expect(status(fixture)).toBe('Suggesting commanders. Usually under a minute.');
      const live = el(fixture).querySelector('[role="status"]')!;
      expect(live.getAttribute('aria-atomic')).toBe('true');
      // The ticking seconds are hidden from screen readers, and are not in the live line.
      fixture.componentInstance.elapsed = 12;
      fixture.detectChanges();
      expect(el(fixture).querySelector('.ab-stage-count')!.getAttribute('aria-hidden')).toBe(
        'true',
      );
      expect(status(fixture)).not.toContain('12');
      expect(el(fixture).querySelector('.ab-track')!.getAttribute('role')).toBe('progressbar');

      http
        .expectOne('/api/decks/commander-suggestions')
        .flush({ commanders: [commander()], discarded: 0, skippedByReason: {} });
      fixture.detectChanges();
      expect(status(fixture)).toBe('');
    });

    it('moves focus to the commander step when suggestions arrive', () => {
      const fixture = create();
      suggest(fixture, [commander()]);
      const heading = el(fixture).querySelector<HTMLElement>('#ab-commanders-title')!;
      expect(heading.textContent!.trim()).toBe('Choose a commander');
      expect(document.activeElement).toBe(heading);
    });

    // The server sends "Choosing cards — {n} named" once per card (AiBuildService
    // .PlanDeckStreamAsync). A status region reads every change, so a count in the line
    // would be spoken about a hundred times.
    it('announces a step once, not once per card the server names', () => {
      const fixture = create();
      suggest(fixture, [commander()]);
      const events = new Subject<BuildStreamEvent>();
      spyOn(TestBed.inject(AiBuilderApiService), 'planBuildStream').and.returnValue(
        events.asObservable(),
      );
      fixture.componentInstance.buildAround(commander());
      http
        .expectOne((r) => r.url === '/api/decks' && r.method === 'POST')
        .flush({ id: 'deck-9', name: 'Test Commander', cards: [] });
      const region = el(fixture).querySelector('[role="status"]')!;
      // Every DOM change to the region is something a screen reader may speak.
      const observer = new MutationObserver(() => undefined);
      observer.observe(region, { childList: true, characterData: true, subtree: true });

      events.next({
        type: 'stage',
        label: 'Choosing cards — 1 named',
        step: 2,
        total: 4,
        named: 1,
      });
      fixture.detectChanges();
      const announced = status(fixture);
      events.next({
        type: 'stage',
        label: 'Choosing cards — 2 named',
        step: 2,
        total: 4,
        named: 2,
      });
      fixture.detectChanges();
      events.next({ type: 'stage', label: 'Working out the deck', step: 2, total: 4 });
      fixture.detectChanges();
      const changes = observer.takeRecords();
      observer.disconnect();

      expect(announced).toBe('Choosing the cards, step 2 of 4');
      expect(status(fixture)).toBe(announced);
      // One change: "Starting" to step 2. The two later events changed nothing.
      expect(changes.length).toBe(1);
      // The screen still shows the live count.
      expect(el(fixture).querySelector('.ab-stage')!.textContent).toContain('Working out the deck');
      fixture.destroy();
      http.expectOne((r) => r.url === '/api/decks/deck-9' && r.method === 'DELETE').flush(null);
    });

    it('keeps focus on the build readout, and announces each stage with its step', () => {
      const fixture = create();
      suggest(fixture, [commander()]);
      const events = new Subject<BuildStreamEvent>();
      spyOn(TestBed.inject(AiBuilderApiService), 'planBuildStream').and.returnValue(
        events.asObservable(),
      );

      const build = el(fixture).querySelector<HTMLButtonElement>('.ab-cmd .ab-btn-primary')!;
      build.focus();
      build.click();
      // The pressed button is gone; focus went to what replaced it rather than <body>.
      expect(document.activeElement).toBe(el(fixture).querySelector('.ab-cmd-progress'));
      expect(status(fixture)).toBe('Starting');

      http
        .expectOne((r) => r.url === '/api/decks' && r.method === 'POST')
        .flush({ id: 'deck-9', name: 'Test Commander', cards: [] });
      events.next({ type: 'stage', label: 'Choosing ninety-nine cards', step: 2, total: 4 });
      fixture.detectChanges();
      expect(status(fixture)).toBe('Choosing the cards, step 2 of 4');

      const bar = el(fixture).querySelector('.ab-cmd-progress [role="progressbar"]')!;
      expect(bar.getAttribute('aria-label')).toBe('Building Test Commander');
      expect(bar.hasAttribute('aria-valuenow')).withContext('nothing to measure yet').toBeFalse();
      events.next({ type: 'stage', label: 'Choosing cards', step: 2, total: 4, named: 33 });
      fixture.detectChanges();
      expect(bar.getAttribute('aria-valuenow')).toBe('33');

      events.next({ type: 'final', plan: planFor('deck-9') });
      fixture.detectChanges();
      const heading = el(fixture).querySelector('.ab-summary h2')!;
      expect(document.activeElement).toBe(heading);
      expect(heading.textContent!.trim()).toBe('Test Commander');

      fixture.destroy();
      http.expectOne((r) => r.url === '/api/decks/deck-9' && r.method === 'DELETE').flush(null);
    });

    /** Suggests, starts a build on a stubbed stream, and returns the stream. */
    function startBuild(fixture: ComponentFixture<AiDeckBuilderComponent>) {
      suggest(fixture, [commander()]);
      const events = new Subject<BuildStreamEvent>();
      spyOn(TestBed.inject(AiBuilderApiService), 'planBuildStream').and.returnValue(
        events.asObservable(),
      );
      fixture.componentInstance.buildAround(commander());
      http
        .expectOne((r) => r.url === '/api/decks' && r.method === 'POST')
        .flush({ id: 'deck-9', name: 'Test Commander', cards: [] });
      return events;
    }
    function cleanUp(fixture: ComponentFixture<AiDeckBuilderComponent>) {
      fixture.destroy();
      http.expectOne((r) => r.url === '/api/decks/deck-9' && r.method === 'DELETE').flush(null);
    }

    it('focuses the deck when it first arrives, and leaves focus alone when the verdict follows', () => {
      const fixture = create();
      const events = startBuild(fixture);
      events.next({ type: 'plan', plan: planFor('deck-9') });
      fixture.detectChanges();
      expect(document.activeElement).toBe(el(fixture).querySelector('.ab-summary h2'));

      // The player moves on while the deck is judged; the verdict must not pull them back.
      const tab = el(fixture).querySelector<HTMLButtonElement>('[role="tab"]')!;
      tab.focus();
      expect(document.activeElement).toBe(tab);
      events.next({ type: 'final', plan: planFor('deck-9') });
      fixture.detectChanges();
      expect(document.activeElement).toBe(tab);
      expect(fixture.componentInstance.planning).toBeFalse();
      cleanUp(fixture);
    });

    // Both calls are signed by hand, so neither may take another tab's token (MtgEngine#1208).
    it('plans and cleans up as the page’s account, not the one another tab stored', () => {
      const jwt = (sub: string) => 'x.' + btoa(JSON.stringify({ sub })) + '.x';
      TestBed.inject(MockStore).setState({
        auth: { token: jwt('ann'), username: 'Ann' },
        deck: { decks: [] },
      });
      localStorage.setItem('auth_token', jwt('bob'));
      const fixture = create();
      startBuild(fixture);
      const plan = TestBed.inject(AiBuilderApiService).planBuildStream as jasmine.Spy;
      expect(plan.calls.mostRecent().args[4]).toBe(jwt('ann'));

      const sent = spyOn(window, 'fetch').and.resolveTo(new Response(null, { status: 204 }));
      fixture.componentInstance.onPageHide();
      const headers = sent.calls.mostRecent().args[1]!.headers as Record<string, string>;
      expect(headers['Authorization']).toBe('Bearer ' + jwt('ann'));
      fixture.destroy();
    });

    it('saves the deck as a draft as soon as it arrives, before the verdict', () => {
      localStorage.setItem(
        'auth_token',
        'x.' + btoa(JSON.stringify({ sub: 'early-owner' })) + '.x',
      );
      const key = 'compleat.draft.v1.early-owner.builder.current';
      const fixture = create();
      const events = startBuild(fixture);
      localStorage.removeItem(key);
      events.next({ type: 'plan', plan: planFor('deck-9') });
      expect(localStorage.getItem(key) ?? '').toContain('"commanderName":"Test Commander"');
      cleanUp(fixture);
      localStorage.removeItem(key);
    });

    // ── A failed build (MtgEngine#298) ──────────────────────────────────────
    // The progress readout that held focus goes away, and the whole list comes back above
    // the picked card, so focus fell to <body> and the alert at the top was off screen.

    const three = [
      commander({ oracleId: 'oracle-1', name: 'First' }),
      commander({ oracleId: 'oracle-2', name: 'Second' }),
      commander({ oracleId: 'oracle-3', name: 'Third' }),
    ];
    const cards = (fixture: ComponentFixture<AiDeckBuilderComponent>) =>
      Array.from(el(fixture).querySelectorAll<HTMLElement>('.ab-cmd'));
    const buildButton = (card: HTMLElement) =>
      card.querySelector<HTMLButtonElement>('.ab-btn-primary')!;

    /** Offers three commanders and presses the third one's build button, from the keyboard. */
    function pressBuildOnThird(fixture: ComponentFixture<AiDeckBuilderComponent>) {
      suggest(fixture, three);
      const events = new Subject<BuildStreamEvent>();
      spyOn(TestBed.inject(AiBuilderApiService), 'planBuildStream').and.returnValue(
        events.asObservable(),
      );
      const build = buildButton(cards(fixture)[2]);
      build.focus();
      build.click();
      return events;
    }
    function createDeck(id = 'deck-9') {
      http
        .expectOne((r) => r.url === '/api/decks' && r.method === 'POST')
        .flush({ id, name: 'Third', cards: [] });
    }

    /** Where a failed build left focus and its reason. */
    function failureState(fixture: ComponentFixture<AiDeckBuilderComponent>) {
      const all = cards(fixture);
      const picked = all[2];
      const reason = picked.querySelector<HTMLElement>('.ab-cmd-error');
      return {
        cards: all.length,
        reason: reason?.textContent!.trim(),
        reasonCount: el(fixture).querySelectorAll('.ab-error').length,
        focusIsReason: !!reason && document.activeElement === reason,
        // Tab from the reason reaches the button that retries this commander.
        nextIsRetry: reason?.nextElementSibling === buildButton(picked),
        alerts: el(fixture).querySelectorAll('[role="alert"]').length,
      };
    }

    it('a failed build says why in the picked card and moves focus there', () => {
      const fixture = create();
      const events = pressBuildOnThird(fixture);
      createDeck();
      events.next({ type: 'error', message: 'The model gave up.' });
      fixture.detectChanges();

      expect(fixture.componentInstance.step).toBe('commanders');
      expect(failureState(fixture)).toEqual({
        cards: 3,
        reason: 'The model gave up.',
        reasonCount: 1,
        focusIsReason: true,
        nextIsRetry: true,
        // The focus move is what a screen reader reads; an alert as well would say it twice.
        alerts: 0,
      });
      expect(status(fixture)).toBe('');
      cleanUp(fixture);
    });

    it('a dropped build stream fails the same way, with a reason of its own', () => {
      const fixture = create();
      const events = pressBuildOnThird(fixture);
      createDeck();
      events.error(new TypeError('network error'));
      fixture.detectChanges();

      expect(failureState(fixture)).toEqual({
        cards: 3,
        reason: 'Could not build a deck for that commander.',
        reasonCount: 1,
        focusIsReason: true,
        nextIsRetry: true,
        alerts: 0,
      });
      cleanUp(fixture);
    });

    it('a deck that cannot be created fails the build in the card, and stops the clock', () => {
      jasmine.clock().install();
      try {
        const fixture = create();
        pressBuildOnThird(fixture);
        jasmine.clock().tick(2000);
        http
          .expectOne((r) => r.url === '/api/decks' && r.method === 'POST')
          .flush({ detail: 'Deck limit reached.' }, { status: 409, statusText: 'Conflict' });
        fixture.detectChanges();

        expect(failureState(fixture)).toEqual({
          cards: 3,
          reason: 'Deck limit reached.',
          reasonCount: 1,
          focusIsReason: true,
          nextIsRetry: true,
          alerts: 0,
        });
        const elapsed = fixture.componentInstance.elapsed;
        jasmine.clock().tick(5000);
        expect(fixture.componentInstance.elapsed).withContext('timer still running').toBe(elapsed);
      } finally {
        jasmine.clock().uninstall();
      }
    });

    it('a deck that fails to be created for no stated reason still says why', () => {
      const fixture = create();
      suggest(fixture, three);
      spyOn(TestBed.inject(DeckApiService), 'createDeck').and.returnValue(
        throwError(() => new Error('socket hang up')),
      );
      const build = buildButton(cards(fixture)[2]);
      build.focus();
      build.click();
      fixture.detectChanges();

      expect(failureState(fixture)).toEqual({
        cards: 3,
        reason: 'Could not create the deck.',
        reasonCount: 1,
        focusIsReason: true,
        nextIsRetry: true,
        alerts: 0,
      });
    });

    // The server sends the deck ('plan') before it assesses it, so a build can still fail
    // with the review on screen, where there is no commander card to say it in.
    it('a build that fails after the deck arrived says why in the review, with focus', () => {
      const fixture = create();
      const events = pressBuildOnThird(fixture);
      createDeck();
      events.next({ type: 'plan', plan: planFor('deck-9') });
      fixture.detectChanges();
      events.next({ type: 'error', message: 'The assessment timed out.' });
      fixture.detectChanges();

      const page = fixture.componentInstance;
      expect(page.step).toBe('plan');
      expect(page.planning).toBeFalse();
      const reason = el(fixture).querySelector<HTMLElement>('.ab-build-error');
      expect(reason?.textContent!.trim()).toBe('The assessment timed out.');
      expect(document.activeElement).toBe(reason);
      expect(el(fixture).querySelectorAll('.ab-error').length).toBe(1);
      expect(el(fixture).querySelectorAll('[role="alert"]').length).toBe(0);
      cleanUp(fixture);
    });

    it('a retry that ends without a failure does not bring back the old reason', () => {
      const fixture = create();
      const events = pressBuildOnThird(fixture);
      createDeck();
      events.next({ type: 'error', message: 'The model gave up.' });
      fixture.detectChanges();

      buildButton(cards(fixture)[2]).click();
      createDeck('deck-10');
      // A stream can end with no verdict and no error; the card is offered again, as it was.
      events.complete();
      fixture.detectChanges();

      expect(fixture.componentInstance.planning).toBeFalse();
      expect(buildButton(cards(fixture)[2])).not.toBeNull();
      expect(el(fixture).querySelector('.ab-cmd-error')).toBeNull();
      fixture.destroy();
      http.match((r) => r.method === 'DELETE').forEach((r) => r.flush(null));
    });

    it('a new list of commanders does not carry the old reason', () => {
      const fixture = create();
      const events = pressBuildOnThird(fixture);
      createDeck();
      events.next({ type: 'error', message: 'The model gave up.' });
      fixture.detectChanges();
      expect(el(fixture).querySelector('.ab-cmd-error')).not.toBeNull();

      // The same commander comes back in the new list; its old reason must not.
      suggest(fixture, three);
      expect(cards(fixture).length).toBe(3);
      expect(el(fixture).querySelector('.ab-cmd-error')).toBeNull();
      cleanUp(fixture);
    });

    it('a plan with no cards has no tabs and an empty list, and does not break', () => {
      const fixture = create();
      const page = fixture.componentInstance;
      page.step = 'plan';
      page.plan = { ...planFor('d'), cards: [] };
      fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
      fixture.detectChanges();
      expect(page.activeReviewTab).toBe('Lands');
      expect(page.reviewRows).toEqual([]);
      expect(el(fixture).querySelectorAll('[role="tab"]').length).toBe(0);
    });

    it('the review groups are tabs: one in the Tab order, arrows move and select', () => {
      const fixture = create();
      const page = fixture.componentInstance;
      page.step = 'plan';
      page.plan = {
        ...planFor('d'),
        cards: [card('Elf', 'Creature — Elf'), card('Growth', 'Sorcery')],
      };
      fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
      fixture.detectChanges();

      const tabs = () =>
        Array.from(el(fixture).querySelectorAll<HTMLElement>('[role="tablist"] [role="tab"]'));
      // No lands in this plan, so the first group is the open one, and it is the Tab stop.
      expect(tabs().map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false']);
      expect(tabs().map((t) => t.getAttribute('tabindex'))).toEqual(['0', '-1']);
      const panel = el(fixture).querySelector('[role="tabpanel"]')!;
      expect(panel.getAttribute('aria-labelledby')).toBe(tabs()[0].id);
      expect(panel.textContent).toContain('Elf');

      tabs()[0].focus();
      tabs()[0].dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }),
      );
      fixture.detectChanges();
      expect(document.activeElement).toBe(tabs()[1]);
      expect(tabs().map((t) => t.getAttribute('aria-selected'))).toEqual(['false', 'true']);
      expect(panel.textContent).toContain('Growth');
      expect(panel.textContent).not.toContain('Elf');
    });

    it('Change the brief returns focus to the brief', () => {
      const fixture = create();
      suggest(fixture, [commander()]);
      el(fixture).querySelector<HTMLButtonElement>('.ab-toolbar button')!.click();
      expect(document.activeElement).toBe(el(fixture).querySelector('.ab-textarea'));
    });

    it('names the colour toggles and hides their symbols', () => {
      const fixture = create();
      const colour = el(fixture).querySelector('.ab-color')!;
      expect(colour.getAttribute('aria-label')).toBe('White');
      expect(colour.querySelector('i')!.getAttribute('aria-hidden')).toBe('true');
    });
  });
});
