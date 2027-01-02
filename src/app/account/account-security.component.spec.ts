import { ComponentFixture, TestBed } from '@angular/core/testing';
import { SignOutService } from '../services/sign-out.service';
import { PublicCollectionApiService } from '../services/public-collection-api.service';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { Observable, of, Subject, throwError } from 'rxjs';
import { IntroState } from '../shared/intro-state';
import { ToastService } from '../services/toast.service';
import { AccountSecurityComponent } from './account-security.component';
import { AccountRecoveryComponent } from './account-recovery.component';
import { AccountApiService } from '../services/account-api.service';
import { SafetyApiService } from '../services/safety-api.service';
import { AuthActions } from '../store/auth/auth.actions';

describe('Account management screens', () => {
  let api: jasmine.SpyObj<AccountApiService>;
  beforeEach(() => {
    api = jasmine.createSpyObj('AccountApiService', [
      'deckPrivacy',
      'get',
      'sessions',
      'changePassword',
      'changeEmail',
      'revoke',
      'signOutAll',
      'delete',
      'forgot',
      'reset',
    ]);
    api.deckPrivacy.and.returnValue(of({ hideProfileDecks: false }));
    api.get.and.returnValue(
      of({
        id: 'user',
        username: 'Nissa',
        email: 'nissa@example.test',
        emailVerified: false,
        createdAt: '2026-01-01T00:00:00Z',
      }),
    );
    api.sessions.and.returnValue(of([]));
    for (const method of [
      'changePassword',
      'changeEmail',
      'revoke',
      'signOutAll',
      'delete',
      'forgot',
      'reset',
    ] as const)
      api[method].and.returnValue(of(undefined));
    TestBed.configureTestingModule({
      imports: [AccountSecurityComponent, AccountRecoveryComponent],
      providers: [
        provideRouter([]),
        provideMockStore({ initialState: { auth: { token: 'jwt' } } }),
        { provide: AccountApiService, useValue: api },
        {
          provide: PublicCollectionApiService,
          useValue: { visibility: () => of({ public: false }), setVisibility: () => of(undefined) },
        },
        // The "Hidden and blocked" section has its own spec; here it only needs to load.
        { provide: SafetyApiService, useValue: { blocks: () => of([]), hidden: () => of([]) } },
      ],
    });
  });
  describe('Account & security (MtgEngine#1200)', () => {
    let fixture: ComponentFixture<AccountSecurityComponent>;
    const q = <E extends HTMLElement = HTMLElement>(selector: string) =>
      (fixture.nativeElement as HTMLElement).querySelector<E>(selector)!;
    const text = () => (fixture.nativeElement as HTMLElement).textContent!.replace(/\s+/g, ' ');
    const press = (selector: string) => {
      q<HTMLButtonElement>(selector).click();
      fixture.detectChanges();
    };
    const session = (id: string, deviceLabel: string, current: boolean) => ({
      id,
      deviceLabel,
      current,
      createdAt: '2026-01-01T00:00:00Z',
      lastUsedAt: '2026-12-31T18:42:00Z',
      expiresAt: '2027-02-01T00:00:00Z',
    });
    const render = () => {
      fixture = TestBed.createComponent(AccountSecurityComponent);
      fixture.detectChanges();
    };

    beforeEach(() => spyOn(history, 'back'));
    afterEach(() => {
      fixture.destroy();
      TestBed.inject(SignOutService).take();
    });

    it('shows what is set, each with its action, and no field until one is asked for', () => {
      render();
      expect(text()).toContain('Nissa');
      expect(text()).toContain('nissa@example.test');
      expect(text()).toContain('Not verified');
      expect(fixture.nativeElement.querySelector('input')).toBeNull();
      for (const label of ['Change username', 'Change email', 'Change password', 'Delete account'])
        expect(q(`button[aria-label="${label}"]`))
          .withContext(label)
          .not.toBeNull();
    });

    it('opens the window of the row that was pressed, one at a time, and closes it', () => {
      render();
      for (const [button, dialog] of [
        ['.change-username', 'app-username-dialog'],
        ['.change-password', 'app-password-dialog'],
        ['.change-email', 'app-email-dialog'],
        ['.delete-account', 'app-delete-dialog'],
        ['.enter-code', 'app-code-dialog'],
      ]) {
        press(button);
        const windows = document.querySelectorAll('[role=dialog]');
        expect(windows.length).withContext(dialog).toBe(1);
        // The window itself is moved to the body: its host stays in the page.
        expect(q(dialog)).withContext(dialog).not.toBeNull();
        document.querySelector<HTMLButtonElement>('.account-cancel')!.click();
        fixture.detectChanges();
        expect(document.querySelector('[role=dialog]')).toBeNull();
      }
    });

    it('keeps the verification row after a good code, without its button, focused', () => {
      render();
      document.body.append(fixture.nativeElement);
      press('.enter-code');
      fixture.componentInstance.verified();
      fixture.detectChanges();
      expect(document.querySelector('[role=dialog]')).toBeNull();
      expect(q('#email-verification').textContent).toContain('Verified');
      expect(q('.enter-code')).toBeNull();
      expect(document.activeElement).toBe(q('#email-verification'));
      fixture.nativeElement.remove();
    });

    it('shows a verified address in its row, with no verification row', () => {
      api.get.and.returnValue(
        of({
          id: 'user',
          username: 'Nissa',
          email: 'nissa@example.test',
          emailVerified: true,
          createdAt: '2026-01-01T00:00:00Z',
        }),
      );
      render();
      expect(q('.account-value').textContent).toContain('Verified');
      expect(q('#email-verification')).toBeNull();
    });

    it("takes the banner link to the code button, once the intro's cover is gone", async () => {
      // The route focuses the heading first; the row takes it a task later.
      const tick = () => new Promise((resolve) => setTimeout(resolve));
      (TestBed.inject(ActivatedRoute) as { fragment: Observable<string> }).fragment =
        of('email-verification');
      const intro = TestBed.inject(IntroState);
      intro.playing.set(true);
      render();
      document.body.append(fixture.nativeElement);
      await tick();
      expect(document.activeElement).withContext('under the intro').not.toBe(q('.enter-code'));

      intro.playing.set(false);
      TestBed.flushEffects();
      await tick();
      expect(document.activeElement).toBe(q('.enter-code'));
      fixture.nativeElement.remove();
    });

    it('takes a signed-out device off the list at once, and focus goes to the next one', () => {
      const three = ['here', 'there', 'last'].map((id) => session(id, 'x', id === 'here'));
      api.sessions.and.returnValue(of(three));
      render();
      document.body.append(fixture.nativeElement);
      const buttons = () =>
        Array.from(
          (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>(
            '.account-session button',
          ),
        );
      const answer = new Subject<undefined>();
      // A request is one subscription: that is what reaches the server.
      let sent = 0;
      api.revoke.and.returnValue(
        new Observable<undefined>((subscriber) => {
          sent++;
          return answer.subscribe(subscriber);
        }),
      );
      // The read that follows never comes back: the list must not wait for it.
      api.sessions.and.returnValue(new Subject());

      const [, there, last] = buttons();
      there.click();
      fixture.detectChanges();
      there.click();
      expect(sent).toBe(1);
      answer.next(undefined);
      fixture.detectChanges();
      expect(buttons().length).toBe(2);
      expect(document.activeElement).toBe(last);

      last.click();
      answer.next(undefined);
      fixture.detectChanges();
      expect(buttons().length).toBe(1);
      expect(document.activeElement).toBe(q('#devices-title'));
      fixture.nativeElement.remove();
    });

    it('does not bring a second signed-out device back when an older read lands late', () => {
      const three = ['here', 'there', 'last'].map((id) => session(id, 'x', id === 'here'));
      api.sessions.and.returnValue(of(three));
      render();
      const buttons = () =>
        (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>(
          '.account-session button',
        );
      api.revoke.and.returnValue(of(undefined));
      const older = new Subject<typeof three>();
      api.sessions.and.returnValue(older);
      buttons()[1].click();
      fixture.detectChanges();
      api.sessions.and.returnValue(new Subject());
      buttons()[1].click();
      fixture.detectChanges();
      expect(buttons().length).toBe(1);
      // The read asked for after the first sign-out: it still names the second device.
      older.next([three[0], three[2]]);
      older.complete();
      fixture.detectChanges();
      expect(buttons().length).toBe(1);
    });

    it('switches every action off when the connection is lost, and says so in a window', () => {
      api.sessions.and.returnValue(of([session('here', 'x', true), session('there', 'x', false)]));
      render();
      const actions = () =>
        Array.from(
          (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>(
            'section button',
          ),
        );
      // Three rows, the code, two switches, two devices and all of them, and delete.
      expect(actions().length).toBe(10);
      press('.change-password');
      const toasts = TestBed.inject(ToastService);
      toasts.setStatus('You’re offline.');
      fixture.detectChanges();
      for (const button of actions())
        expect(button.disabled)
          .withContext(button.getAttribute('aria-label') ?? button.textContent!.trim())
          .toBeTrue();
      expect(document.querySelector('.account-panel-message')!.textContent).toContain(
        'No connection. What you typed is kept.',
      );
      expect(document.querySelector<HTMLButtonElement>('.account-submit')!.disabled).toBeTrue();
      toasts.setStatus(null);
    });

    it('names each device, says which is this one and signs one out', () => {
      api.sessions.and.returnValue(
        of([
          session('here', 'Mozilla/5.0 (Windows NT 10.0) Chrome/128.0 Safari/537.36', true),
          session('there', 'something else', false),
        ]),
      );
      render();
      const rows = fixture.nativeElement.querySelectorAll('.account-session');
      expect(rows[0].textContent).toContain('Chrome on Windows');
      expect(rows[0].textContent).toContain('This device · active');
      expect(rows[1].textContent).toContain('Unknown browser');
      expect(rows[1].textContent).not.toContain('This device');
      const dispatch = spyOn(TestBed.inject(MockStore), 'dispatch');
      press('button[aria-label="Sign out Unknown browser"]');
      expect(api.revoke).toHaveBeenCalledWith('there');
      expect(text()).toContain('Device signed out.');
      expect(api.sessions).toHaveBeenCalledTimes(2);
      expect(dispatch).not.toHaveBeenCalled();
    });

    it('signs out, saying why, when this device or every device is signed out', () => {
      api.sessions.and.returnValue(of([session('here', 'x', true)]));
      render();
      const dispatch = spyOn(TestBed.inject(MockStore), 'dispatch');
      press('button[aria-label="Sign out Unknown browser, this device"]');
      expect(dispatch).toHaveBeenCalledWith(AuthActions.logout());
      expect(TestBed.inject(SignOutService).take()).toBe('You signed out.');
      press('.account-everywhere');
      expect(api.signOutAll).toHaveBeenCalled();
      expect(TestBed.inject(SignOutService).take()).toBe('Signed out on every device.');
    });

    it('says a failed sign out beside the devices and signs nothing out', () => {
      api.signOutAll.and.returnValue(throwError(() => new Error('offline')));
      render();
      const dispatch = spyOn(TestBed.inject(MockStore), 'dispatch');
      press('.account-everywhere');
      expect(text()).toContain('That device could not be signed out.');
      expect(dispatch).not.toHaveBeenCalled();
    });

    it('says it is loading, and that the read failed, with a retry', () => {
      const answer = new Subject<never>();
      api.get.and.returnValue(answer);
      render();
      expect(text()).toContain('Loading your account…');
      answer.error(new Error('offline'));
      fixture.detectChanges();
      expect(text()).toContain("Account settings didn't load");
      expect(text()).not.toContain('Loading your account…');
      api.get.and.returnValue(
        of({
          id: 'user',
          username: 'Nissa',
          email: 'nissa@example.test',
          emailVerified: true,
          createdAt: '2026-01-01T00:00:00Z',
        }),
      );
      fixture.componentInstance.load(true);
      fixture.detectChanges();
      expect(text()).toContain('Sign-in details');
      expect(text()).not.toContain("didn't load");
      api.get.and.returnValue(throwError(() => new Error('offline')));
      fixture.componentInstance.load();
      fixture.detectChanges();
      expect(text()).toContain('Account settings could not load.');
      expect(text()).toContain('Sign-in details');
    });
  });

  const refused = (detail: string) =>
    throwError(() => new HttpErrorResponse({ status: 400, error: { detail } }));

  it('names the field each refused recovery step was about', () => {
    const fixture = TestBed.createComponent(AccountRecoveryComponent);
    const page = fixture.componentInstance;
    api.forgot.and.returnValue(refused('Enter a valid address.'));
    page.send();
    expect(page.faults.text('recovery-email')).toBe('Enter a valid address.');
    api.reset.and.returnValue(refused('That code is incorrect or expired.'));
    page.save();
    expect(page.faults.text('reset-code')).toBe('That code is incorrect or expired.');
    api.reset.and.returnValue(refused('The password is too common.'));
    page.save();
    expect(page.faults.text('reset-password')).toBe('The password is too common.');
    expect(page.faults.text('reset-code')).toBe('');
    fixture.destroy();
  });
  it('provides the non-enumerating recovery flow and clears the new password on success', () => {
    const fixture = TestBed.createComponent(AccountRecoveryComponent);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    page.email = 'nissa@example.test';
    page.send();
    fixture.detectChanges();
    expect(page.notice()).toContain('If that address has an account');
    page.code = '123456';
    page.password = 'ReplacementPassword!123';
    page.save();
    expect(api.reset).toHaveBeenCalledWith(page.email, '123456', 'ReplacementPassword!123');
    expect(page.done()).toBeTrue();
    expect(page.password).toBe('');
    fixture.destroy();
  });
  it('sends no recovery request for a missing field, says which and goes to it', async () => {
    const fixture = TestBed.createComponent(AccountRecoveryComponent);
    const host = fixture.nativeElement as HTMLElement;
    document.body.append(host);
    const press = async (id: string) => {
      fixture.detectChanges();
      await fixture.whenStable();
      host.querySelector<HTMLElement>(`#${id}`)!.closest('form')!.requestSubmit();
      fixture.detectChanges();
    };
    const said = (id: string) =>
      host.querySelector(`#${id}-note [role="alert"]`)!.textContent!.trim();

    await press('recovery-email');
    expect(api.forgot).not.toHaveBeenCalled();
    expect(said('recovery-email')).toBe('Enter an email like you@example.com.');
    expect(document.activeElement!.id).toBe('recovery-email');

    // Typed, not set on the component: it is OnPush and would not draw a value set from outside.
    const type = (id: string, value: string) => {
      const input = host.querySelector<HTMLInputElement>(`#${id}`)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };
    type('recovery-email', 'nissa@example.test');
    await press('recovery-email');
    expect(api.forgot).toHaveBeenCalled();

    await press('reset-code');
    expect(said('reset-code')).toBe('Enter all six digits.');
    expect(document.activeElement!.id).toBe('reset-code');

    type('reset-code', '123456');
    await press('reset-code');
    expect(said('reset-password')).toBe('Use at least 8 characters.');
    expect(document.activeElement!.id).toBe('reset-password');
    expect(api.reset).not.toHaveBeenCalled();
    host.remove();
    fixture.destroy();
  });

  it('says a lost connection over the button, not under the address', () => {
    api.forgot.and.returnValue(throwError(() => new HttpErrorResponse({ status: 0 })));
    const fixture = TestBed.createComponent(AccountRecoveryComponent);
    const host = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    fixture.componentInstance.send();
    fixture.detectChanges();
    expect(host.querySelector('#form-note')!.textContent!.trim()).toBe(
      'Cannot reach the server. Try again in a moment.',
    );
    expect(host.querySelector('#recovery-email-note')!.textContent!.trim()).toBe('');
  });

  it('marks the recovery button busy only while it sends', () => {
    const answer = new Subject<void>();
    api.forgot.and.returnValue(answer);
    const fixture = TestBed.createComponent(AccountRecoveryComponent);
    const button = () => (fixture.nativeElement as HTMLElement).querySelector('.submit-btn')!;
    fixture.detectChanges();
    expect(button().getAttribute('aria-busy')).toBeNull();
    fixture.componentInstance.send();
    fixture.detectChanges();
    expect(button().getAttribute('aria-busy')).toBe('true');
    answer.next();
    fixture.detectChanges();
    expect(button().getAttribute('aria-busy')).toBeNull();
  });
});
