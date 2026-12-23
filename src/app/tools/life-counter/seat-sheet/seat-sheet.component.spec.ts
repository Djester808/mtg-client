import { REMOVE_STYLES_ON_COMPONENT_DESTROY } from '@angular/platform-browser';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { provideMockStore } from '@ngrx/store/testing';
import { SeatSheetComponent } from './seat-sheet.component';
import { LifeCounterService } from '../life-counter.service';
import { Seat, commanderKey } from '../../../models/life-counter.models';
import { PlayerRecord } from '../../../services/match-api.service';
import { AuthService } from '../../../services/auth.service';
import { makeSeatAccount } from '../../../testing/test-factories';

/**
 * The controls that do not fit on a panel.
 *
 * Two things here are worth pinning: that commander damage lists one row per *commander*
 * rather than per player (CR 702.124d), and that signing a seat in is a per-seat act which
 * refuses an account already sitting at the table.
 */
describe('SeatSheetComponent', () => {
  let fixture: ComponentFixture<SeatSheetComponent>;
  let component: SeatSheetComponent;
  let counter: LifeCounterService;
  let http: HttpTestingController;

  const seats = (): Seat[] => counter.seats();

  function render(index = 0): void {
    fixture.componentRef.setInput('seat', seats()[index]);
    fixture.componentRef.setInput('allSeats', seats());
    fixture.detectChanges();
  }

  const record = (over: Partial<PlayerRecord> = {}): PlayerRecord => ({
    played: 0,
    wins: 0,
    losses: 0,
    winRate: 0,
    recent: [],
    ...over,
  });

  const seatSignIn = (
    username = 'Nissa',
    token = 'seat-jwt',
    over: Partial<PlayerRecord> = {},
  ) => ({
    token,
    username,
    expiresAt: new Date(Date.now() + 12 * 3600_000).toISOString(),
    record: record(over),
  });

  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();

    await TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, SeatSheetComponent],
      providers: [
        { provide: REMOVE_STYLES_ON_COMPONENT_DESTROY, useValue: false },
        provideMockStore({ initialState: { auth: { token: null } } }),
      ],
    }).compileComponents();

    counter = TestBed.inject(LifeCounterService);
    http = TestBed.inject(HttpTestingController);
    counter.newGame(3, 40);

    fixture = TestBed.createComponent(SeatSheetComponent);
    component = fixture.componentInstance;
    render();
  });

  it('leaves a noninteractive side sheet until its exit ends', () => {
    fixture.destroy();
    const copy = document.querySelector('[data-leaving]:has(> .sheet)')!;
    expect(copy).toBeTruthy();
    expect(copy.hasAttribute('inert')).toBeTrue();
    expect(getComputedStyle(copy.querySelector('.sheet')!).animationName).toBe('layer-drawer-out');
  });

  afterEach(() => {
    http.verify();
    localStorage.clear();
    sessionStorage.clear();
  });

  // ---- Safe area ------------------------------------------------------------------------

  // The sheet sits above the bar from the top edge down. A desktop browser has no notch, so
  // the --safe-* tokens stand in for env(safe-area-inset-*), which is all they read on a phone.
  it('keeps its close button below the island and its foot above the home indicator', () => {
    const root = document.documentElement;
    root.style.setProperty('--safe-top', '59px');
    root.style.setProperty('--safe-bottom', '34px');
    document.body.appendChild(fixture.nativeElement);
    try {
      const close = fixture.nativeElement.querySelector('.sheet-close').getBoundingClientRect();
      expect(close.top).withContext('close button clears the inset').toBeGreaterThanOrEqual(59);
      const sheet = getComputedStyle(fixture.nativeElement.querySelector('.sheet'));
      expect(sheet.paddingBottom).toBe('34px');
    } finally {
      fixture.nativeElement.remove();
      root.style.removeProperty('--safe-top');
      root.style.removeProperty('--safe-bottom');
    }
  });

  // ---- Tabs: the shared keyboard model (TabKeysDirective) --------------------------------

  describe('tabs', () => {
    const el = (): HTMLElement => fixture.nativeElement;
    const tabs = (): HTMLButtonElement[] => Array.from(el().querySelectorAll('.sheet-tab'));
    const tab = (label: string): HTMLButtonElement =>
      tabs().find((t) => t.textContent!.trim() === label)!;
    const label = (node: Element | null): string => node?.textContent?.trim() ?? '';
    const selected = (): string => label(el().querySelector('.sheet-tab[aria-selected="true"]'));

    /** A real keydown on the focused tab, bubbling to the tablist the way a keyboard's does. */
    function press(key: string): void {
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
      );
      fixture.detectChanges();
    }

    beforeEach(() => {
      document.body.appendChild(el());
      tab('Counters').focus();
    });
    afterEach(() => el().remove());

    /** Something only that tab's panel draws. */
    const content: Record<string, string> = {
      Counters: '.stepper',
      Commander: '.section-note',
      Seat: 'input[name="seatName"]',
    };

    it('moves to and selects the next and previous tab with Right and Left, wrapping', () => {
      const walk: string[] = [];
      for (const key of ['ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowLeft']) {
        press(key);
        expect(label(document.activeElement)).withContext(key).toBe(selected());
        expect(el().querySelector(`.sheet-body ${content[selected()]}`))
          .withContext(`${key}: the ${selected()} panel`)
          .not.toBeNull();
        walk.push(selected());
      }
      expect(walk).toEqual(['Commander', 'Seat', 'Counters', 'Seat']);
    });

    it('jumps to the last and first tab with End and Home', () => {
      press('End');
      expect(selected()).toBe('Seat');
      expect(document.activeElement).toBe(tab('Seat'));
      press('Home');
      expect(selected()).toBe('Counters');
      expect(document.activeElement).toBe(tab('Counters'));
    });

    it('keeps only the selected tab in the Tab order, in a named tablist', () => {
      expect(el().querySelector('[role="tablist"]')!.getAttribute('aria-label')).toBe(
        'Seat options',
      );
      expect(tabs().map((t) => t.tabIndex)).toEqual([0, -1, -1]);
      press('ArrowRight');
      expect(tabs().map((t) => t.tabIndex)).toEqual([-1, 0, -1]);
    });

    it('labels the panel by whichever tab is selected', () => {
      const panel = el().querySelector<HTMLElement>('[role="tabpanel"]')!;
      for (const t of tabs()) {
        // The ids have to resolve: matching blanks would satisfy a plain equality check.
        expect(document.getElementById(t.getAttribute('aria-controls')!)).toBe(panel);
        expect(document.getElementById(t.id)).toBe(t);
      }
      for (const key of ['ArrowRight', 'ArrowRight']) {
        press(key);
        const by = panel.getAttribute('aria-labelledby')!;
        expect(label(document.getElementById(by))).toBe(selected());
      }
    });
  });

  // Opening the sheet from the seat's button must put the keyboard inside it: a modal that
  // leaves focus on the page behind leaves its tabs unreachable from the keyboard.
  it('takes focus when it opens and gives it back to the opener when it closes', () => {
    fixture.destroy();
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    const sheet = TestBed.createComponent(SeatSheetComponent);
    document.body.appendChild(sheet.nativeElement);
    try {
      sheet.componentRef.setInput('seat', seats()[0]);
      sheet.componentRef.setInput('allSeats', seats());
      sheet.detectChanges();
      expect(document.activeElement).toBe(sheet.nativeElement.querySelector('.sheet-close'));
      sheet.destroy();
      expect(document.activeElement).toBe(opener);
    } finally {
      sheet.nativeElement.remove();
      opener.remove();
    }
  });

  // ---- Commander damage ----------------------------------------------------------------

  it('lists a row for every other player, not for itself', () => {
    expect(component.commanderSources.length).toBe(2);
    expect(component.commanderSources.map((s) => s.label)).toEqual(['Player 2', 'Player 3']);
  });

  it('lists two rows for a player with partners, labelled apart', () => {
    counter.setCommanderCount(seats()[1].id, 2);
    render();

    const labels = component.commanderSources.map((s) => s.label);
    expect(labels).toEqual(['Player 2 · 1st', 'Player 2 · 2nd', 'Player 3']);
  });

  it('takes the life along with the tally', () => {
    const from = commanderKey(seats()[1].id, 0);
    component.adjustCommanderDamage(from, 5);

    expect(seats()[0].life).toBe(35);
    expect(LifeCounterService.damageFrom(seats()[0], seats()[1].id, 0)).toBe(5);
  });

  it('flags a tally that has reached 21', () => {
    const from = commanderKey(seats()[1].id, 0);
    component.adjustCommanderDamage(from, 21);
    render();

    expect(component.commanderSources[0].lethal).toBeTrue();
  });

  // ---- Counters -------------------------------------------------------------------------

  it('steps a counter and flags the one that is lethal', () => {
    component.adjustCounter('poison', 10);
    render();

    const poison = component.counterSpecs[0];
    expect(component.counterValue('poison')).toBe(10);
    expect(component.isLethal(poison)).toBeTrue();
  });

  it('does not flag a resource counter however high it goes', () => {
    component.adjustCounter('energy', 40);
    render();

    const energy = component.counterSpecs.find((s) => s.kind === 'energy')!;
    expect(component.isLethal(energy)).toBeFalse();
  });

  // MtgEngine#629: at large text "CR" ended one line and "702.90b" began the next. The layout is
  // proved in playwright/seat-sheet-rule-refs.spec.ts; this pins the no-break space it rests on.
  it('joins "CR" to its number with a no-break space in the poison note', () => {
    const notes = Array.from(
      fixture.nativeElement.querySelectorAll('.row-note') as NodeListOf<HTMLElement>,
      (note) => note.textContent!.trim(),
    );
    expect(notes[0]).toBe(
      'Ten and the player loses. Infect and toxic deal these instead of damage (CR\u00a0702.90b).',
    );
  });

  // ---- Leaving by hand --------------------------------------------------------------------

  it('offers to bring back a player who was taken out by hand', () => {
    component.declareOut('Conceded');
    render();
    expect(component.declaredOut).toBeTrue();

    component.rejoin();
    render();
    expect(component.out).toBeFalse();
  });

  it('does not offer to bring back a player the numbers took out', () => {
    counter.adjustLife(seats()[0].id, -40);
    render();

    // "Back in the game" against a 0 life total would be a button that undoes a rule.
    expect(component.out).toBeTrue();
    expect(component.declaredOut).toBeFalse();
  });

  // ---- Signing in --------------------------------------------------------------------------

  it('signs a seat in through the seat-token endpoint and never the app login', () => {
    // The app login sets the device's refresh cookie: a seat signing in through it made the
    // owner's next silent refresh sign the app in as the seat's player.
    const login = spyOn(TestBed.inject(AuthService), 'login').and.callThrough();
    localStorage.setItem('auth_token', 'owner-token');
    component.username = 'nissa';
    component.password = 'hunter2222';
    component.submitSignIn();

    http.expectOne('/api/auth/seat-token').flush(seatSignIn());

    expect(login).not.toHaveBeenCalled();
    expect(localStorage.getItem('auth_token')).toBe('owner-token');
  });

  it('signs a player in at this seat and keeps the seat sign-in there', () => {
    component.username = 'nissa@example.com';
    component.password = 'hunter2222';
    component.submitSignIn();

    const req = http.expectOne('/api/auth/seat-token');
    expect(req.request.body).toEqual({ username: 'nissa@example.com', password: 'hunter2222' });
    const response = seatSignIn('Nissa', 'seat-for-nissa', { played: 9, wins: 4, losses: 5 });
    req.flush(response);

    expect(seats()[0].account).toEqual(response);
    // The account's name, not the typed one: sign-in takes an email, and the record will
    // carry the username.
    expect(seats()[0].name).toBe('Nissa');
  });

  it('shows the record that came with the sign-in, without asking the server again', () => {
    component.username = 'nissa';
    component.password = 'hunter2222';
    component.submitSignIn();
    http
      .expectOne('/api/auth/seat-token')
      .flush(seatSignIn('Nissa', 'jwt', { played: 9, wins: 4 }));
    component.section = 'seat';
    render();

    // A seat token can file a game and nothing else, so there is no record request to make.
    http.expectNone('/api/matches/me');
    const cells = fixture.nativeElement.querySelectorAll('.record-cell dd');
    expect(cells[1].textContent.trim()).toBe('4');
  });

  it('refuses an account that is already sitting at the table, and withdraws its sign-in', () => {
    counter.signIn(seats()[1].id, makeSeatAccount('Nissa', 'jwt'));
    render();

    component.username = 'nissa@example.com';
    component.password = 'hunter2222';
    component.submitSignIn();
    http.expectOne('/api/auth/seat-token').flush(seatSignIn('Nissa', 'another-jwt'));

    expect(component.signInError).toContain('already sitting');
    expect(seats()[0].account).toBeNull();
    const revoke = http.expectOne('/api/auth/seat-token/revoke');
    expect(revoke.request.body).toEqual({ token: 'another-jwt' });
    revoke.flush(null);
  });

  it('says the password was wrong rather than "please sign in again"', () => {
    component.username = 'nissa';
    component.password = 'wrong';
    component.submitSignIn();

    http
      .expectOne('/api/auth/seat-token')
      .flush({ detail: 'Invalid credentials' }, { status: 401, statusText: 'Unauthorized' });

    expect(component.signInError).toBe('That username or password is not right.');
  });

  it('never keeps the typed password around after an attempt', () => {
    component.username = 'nissa';
    component.password = 'hunter2222';
    component.submitSignIn();
    http.expectOne('/api/auth/seat-token').flush(seatSignIn());

    expect(component.password).toBe('');
  });

  it('does not fire a second request while one is in flight', () => {
    component.username = 'nissa';
    component.password = 'hunter2222';
    component.submitSignIn();
    component.submitSignIn();

    http.expectOne('/api/auth/seat-token').flush(seatSignIn());
    expect(seats()[0].account).not.toBeNull();
  });

  it('drops the sign-in here and withdraws it on the server when the seat signs out', () => {
    counter.signIn(seats()[0].id, makeSeatAccount('Nissa', 'jwt'));
    render();

    component.signOut();

    expect(seats()[0].account).toBeNull();
    const revoke = http.expectOne('/api/auth/seat-token/revoke');
    expect(revoke.request.body).toEqual({ token: 'jwt' });
    // Best effort: a failed withdrawal must not surface as an error on the sheet.
    revoke.flush(null, { status: 500, statusText: 'Server Error' });
    expect(component.signInError).toBeNull();
  });

  it('opens on the sign-in when filing sent this seat back to sign in', () => {
    fixture.componentRef.setInput('signInPrompt', 'The sign-in for seat 1 is no longer valid.');
    fixture.detectChanges();

    expect(component.section).toBe('seat');
    expect(component.signInOpen).toBeTrue();
    expect(fixture.nativeElement.querySelector('.signin-form input[aria-label]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.form-error[role="alert"]').textContent).toContain(
      'The sign-in for seat 1 is no longer valid.',
    );
  });

  it('cancels seat sign-in when the sheet closes', () => {
    component.username = 'Nissa';
    component.password = 'secret';
    component.submitSignIn();
    const pending = http.expectOne('/api/auth/seat-token');
    fixture.destroy();
    expect(pending.cancelled).toBeTrue();
    expect(seats()[0].account).toBeNull();
  });
});
