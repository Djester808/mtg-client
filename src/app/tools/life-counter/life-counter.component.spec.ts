import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { By } from '@angular/platform-browser';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { LifeCounterComponent } from './life-counter.component';
import { LifeCounterService } from './life-counter.service';
import { PlayerPanelComponent } from './player-panel/player-panel.component';
import { BreakpointsService } from '../../shared/breakpoints.service';
import { selectIsLoggedIn } from '../../store/auth/auth.selectors';
import { RecordMatchRequest } from '../../services/match-api.service';
import { signal } from '@angular/core';
import { makeSeatAccount } from '../../testing/test-factories';

/**
 * The table, and what happens when the game ends.
 *
 * The test that carries the feature is the one on the recorded payload: a seat is attributed
 * to an account only by that account's own token, and a guest's seat must go up carrying a
 * name and nothing else.
 */
describe('LifeCounterComponent', () => {
  let fixture: ComponentFixture<LifeCounterComponent>;
  let component: LifeCounterComponent;
  let counter: LifeCounterService;
  let http: HttpTestingController;
  let store: MockStore;

  const narrow = signal(true);

  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();

    await TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, LifeCounterComponent],
      providers: [
        provideRouter([]),
        provideMockStore({ selectors: [{ selector: selectIsLoggedIn, value: true }] }),
        {
          provide: BreakpointsService,
          // Driven by the spec rather than inherited from whatever width Karma opened at.
          useValue: { isPhone: narrow, isNavCollapsed: narrow },
        },
      ],
    }).compileComponents();

    counter = TestBed.inject(LifeCounterService);
    http = TestBed.inject(HttpTestingController);
    store = TestBed.inject(MockStore);

    fixture = TestBed.createComponent(LifeCounterComponent);
    component = fixture.componentInstance;
    narrow.set(true);
    fixture.detectChanges();
  });

  afterEach(() => {
    http.verify();
    localStorage.clear();
    sessionStorage.clear();
    // The override sticks to the shared memoized selector; left in place it signs in every
    // later spec that reads the session.
    store.resetSelectors();
  });

  function startTable(count = 4): void {
    component.setupCount = count;
    component.setupLife = 40;
    component.startGame();
    fixture.detectChanges();
  }

  // ---- Setup -----------------------------------------------------------------------------

  it('opens on the setup form when there is no table', () => {
    expect(component.showSetup()).toBeTrue();
    expect(fixture.nativeElement.querySelector('.setup')).not.toBeNull();
  });

  it('offers every player count from two to eight', () => {
    expect(component.playerCounts).toEqual([2, 3, 4, 5, 6, 7, 8]);
  });

  it('deals the table and shows a panel each', () => {
    startTable(6);

    expect(fixture.nativeElement.querySelectorAll('app-player-panel').length).toBe(6);
    expect(component.showSetup()).toBeFalse();
  });

  // ---- Arrangement -------------------------------------------------------------------------

  it('gives a duel one column on a phone and everything else two', () => {
    startTable(2);
    expect(component.columns()).toBe(1);

    startTable(8);
    expect(component.columns()).toBe(2);
  });

  it('spreads wider when there is room for it', () => {
    startTable(8);
    narrow.set(false);
    expect(component.columns()).toBe(4);
  });

  it('turns the top half of the table to face the players sitting there', () => {
    startTable(4);

    // Two columns, two rows: the top row is upside down and the bottom row is not.
    expect([0, 1, 2, 3].map((i) => component.isFlipped(i))).toEqual([true, true, false, false]);
  });

  it('turns nothing on a screen that stands up', () => {
    startTable(4);
    narrow.set(false);

    expect([0, 1, 2, 3].map((i) => component.isFlipped(i))).toEqual([false, false, false, false]);
  });

  it('turns nothing when the switch is off', () => {
    startTable(4);
    component.flipAcross.set(false);

    expect(component.isFlipped(0)).toBeFalse();
  });

  it('keeps the same panel component across a life change', () => {
    startTable(2);

    const panelsBefore = fixture.debugElement
      .queryAll(By.directive(PlayerPanelComponent))
      .map((d) => d.componentInstance as PlayerPanelComponent);

    counter.adjustLife(counter.seats()[0].id, -1);
    fixture.detectChanges();

    const panelsAfter = fixture.debugElement
      .queryAll(By.directive(PlayerPanelComponent))
      .map((d) => d.componentInstance as PlayerPanelComponent);

    // Without trackBy this fails, and everything the panel holds itself goes with the
    // rebuild: the running delta, the gain/loss flash, and the hold-to-repeat timer. The
    // life total keeps working either way, which is what hid it.
    expect(panelsAfter[0]).toBe(panelsBefore[0]);
    expect(panelsAfter[1]).toBe(panelsBefore[1]);
  });

  it('shrinks the numbers once six seats share the screen', () => {
    startTable(5);
    expect(component.dense()).toBeFalse();

    startTable(6);
    expect(component.dense()).toBeTrue();
  });

  // ---- Ending the game -----------------------------------------------------------------------

  it('shows nothing about a result until the game is over', () => {
    startTable(2);
    expect(fixture.nativeElement.querySelector('.lc-result')).toBeNull();
  });

  it('names the winner when one player is left', () => {
    startTable(2);
    counter.adjustLife(counter.seats()[1].id, -40);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.result-name').textContent).toContain('Player 1');
  });

  it('says nobody can be credited when the whole table is guests', () => {
    startTable(2);
    counter.adjustLife(counter.seats()[1].id, -40);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.lc-result').textContent).toContain(
      'no record to write',
    );
    expect(fixture.nativeElement.textContent).not.toContain('Record result');
  });

  // ---- Filing the result ----------------------------------------------------------------------

  it('sends each signed-in seat its own token, and a guest none', () => {
    startTable(3);
    const seats = counter.seats();
    counter.signIn(seats[0].id, makeSeatAccount('Nissa', 'jwt-nissa'));
    counter.signIn(seats[1].id, makeSeatAccount('Jace', 'jwt-jace'));

    counter.adjustLife(seats[1].id, -40);
    counter.adjustCounter(seats[2].id, 'poison', 10);
    fixture.detectChanges();

    component.recordResult();

    const req = http.expectOne('/api/matches');
    const body = req.request.body as RecordMatchRequest;

    expect(body.startingLife).toBe(40);
    expect(body.clientMatchId).toBe(counter.snapshot().clientMatchId);
    expect(body.seats.map((s) => s.token)).toEqual(['jwt-nissa', 'jwt-jace', undefined]);
    expect(body.seats.map((s) => s.won)).toEqual([true, false, false]);
    // The reason comes from the numbers, not from a guess.
    expect(body.seats.map((s) => s.lossReason)).toEqual(['Unspecified', 'LifeTotal', 'Poison']);
    expect(body.seats[1].finalLife).toBe(0);

    req.flush({ matchId: 'm1', attributedUsernames: ['Nissa', 'Jace'] });
    expect(component.recorded()).toBeTrue();
    // Filing spends the seat sign-ins on the server, so they go here too.
    expect(counter.seats().map((s) => s.account)).toEqual([null, null, null]);
    // Spent sign-ins are not "nobody signed in": the footer must not contradict the filing.
    fixture.detectChanges();
    const footer = fixture.nativeElement.querySelector('.lc-result').textContent;
    expect(footer).toContain('Recorded.');
    expect(footer).not.toContain('no record to write');
  });

  it('does not offer to file the same game twice', () => {
    startTable(2);
    counter.signIn(counter.seats()[0].id, makeSeatAccount('Nissa', 'jwt'));
    counter.adjustLife(counter.seats()[1].id, -40);
    fixture.detectChanges();

    component.recordResult();
    http.expectOne('/api/matches').flush({ matchId: 'm1', attributedUsernames: ['Nissa'] });

    component.recordResult();
    http.expectNone('/api/matches');
  });

  it('files on a seat sign-in alone, with no app session', () => {
    // The case the whole per-seat sign-in exists for: somebody's phone on the table, its
    // owner signed out, two players signed in at their own seats.
    store.overrideSelector(selectIsLoggedIn, false);
    store.refreshState();
    startTable(2);
    counter.signIn(counter.seats()[0].id, makeSeatAccount('Nissa', 'jwt-nissa'));
    counter.adjustLife(counter.seats()[1].id, -40);
    fixture.detectChanges();

    component.recordResult();

    const req = http.expectOne('/api/matches');
    // A seat token proves the seat and nothing else: it never goes up as the caller, so it
    // can never stand in for, or displace, the device's own session.
    expect(req.request.headers.has('Authorization')).toBeFalse();
    expect(req.request.body.seats[0].token).toBe('jwt-nissa');
    req.flush({ matchId: 'm1', attributedUsernames: ['Nissa'] });

    expect(component.recorded()).toBeTrue();
  });

  it('leaves the game unfiled and shows the server’s reason when it refuses', () => {
    startTable(2);
    counter.signIn(counter.seats()[0].id, makeSeatAccount('Nissa', 'stale'));
    counter.adjustLife(counter.seats()[1].id, -40);
    fixture.detectChanges();

    component.recordResult();
    http.expectOne('/api/matches').flush(
      {
        detail: 'The sign-in for seat 1 is no longer valid. Have that player sign in again.',
        seat: 0,
      },
      { status: 400, statusText: 'Bad Request' },
    );

    expect(component.filing()).toBeFalse();
    expect(component.recorded()).toBeFalse();
    // That seat goes back through the sign-in; the game is still on the table.
    expect(counter.seats()[0].account).toBeNull();
    expect(counter.seats()[1].life).toBe(0);
    expect(component.openSeatId()).toBe(counter.seats()[0].id);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-seat-sheet .signin-form')).not.toBeNull();
    // The sheet covers the toast, so the reason has to be on the sheet itself.
    expect(
      fixture.nativeElement.querySelector('app-seat-sheet .form-error[role="alert"]')?.textContent,
    ).toContain('The sign-in for seat 1 is no longer valid');
  });

  it('opens a seat normally once the sign-in prompt has been answered', () => {
    startTable(2);
    component.signInPrompt.set({ seatId: counter.seats()[0].id, reason: 'Sign in again.' });

    component.openSheet(counter.seats()[1].id);

    expect(component.signInPrompt()).toBeNull();
    expect(component.openSeatId()).toBe(counter.seats()[1].id);
  });

  // ---- Between games ----------------------------------------------------------------------------

  it('plays again with the same people at full life', () => {
    startTable(3);
    counter.signIn(counter.seats()[0].id, makeSeatAccount('Nissa', 'jwt'));
    counter.adjustLife(counter.seats()[1].id, -40);

    component.rematch();
    fixture.detectChanges();

    expect(component.seats().length).toBe(3);
    expect(component.seats().every((s) => s.life === 40)).toBeTrue();
    expect(component.seats()[0].account?.username).toBe('Nissa');
    expect(component.over()).toBeFalse();
  });

  it('opens a seat’s sheet and closes it again', () => {
    startTable(2);

    component.openSeatId.set(counter.seats()[0].id);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-seat-sheet')).not.toBeNull();

    component.openSeatId.set(null);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-seat-sheet')).toBeNull();
  });
  it('does not mark a new table recorded when an earlier filing completes', () => {
    startTable(2);
    counter.adjustLife(counter.seats()[1].id, -40);
    component.recordResult();
    const pending = http.expectOne('/api/matches');
    const oldGame = counter.snapshot().clientMatchId;
    component.rematch();
    expect(counter.snapshot().clientMatchId).not.toBe(oldGame);
    pending.flush({ matchId: 'old', attributedUsernames: [] });
    expect(counter.recorded()).toBeFalse();
  });
});
