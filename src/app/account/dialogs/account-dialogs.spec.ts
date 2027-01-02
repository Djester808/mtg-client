import { Type } from '@angular/core';
import {
  ComponentFixture,
  TestBed,
  discardPeriodicTasks,
  fakeAsync,
  tick,
} from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { SignOutService } from '../../services/sign-out.service';
import { AuthActions } from '../../store/auth/auth.actions';
import { CodeDialogComponent } from './code-dialog.component';
import { DeleteDialogComponent } from './delete-dialog.component';
import { EmailDialogComponent } from './email-dialog.component';
import { PasswordDialogComponent } from './password-dialog.component';
import { UsernameDialogComponent } from './username-dialog.component';

const jwt = (session: string) => `h.${btoa(JSON.stringify({ sub: 'ann', session }))}.s`;

// The five account windows (MtgEngine#1200), through what is typed and what is on screen.
describe('account windows', () => {
  let http: HttpTestingController;
  let store: MockStore;
  let dispatch: jasmine.Spy;
  let fixture: ComponentFixture<unknown>;
  let closed: number;

  beforeEach(() => {
    // The windows hold a history entry; giving it back must not move the test runner.
    spyOn(history, 'back');
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideMockStore({ initialState: { auth: { token: jwt('one') } } }),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    store = TestBed.inject(MockStore);
    dispatch = spyOn(store, 'dispatch');
    closed = 0;
  });

  afterEach(() => {
    fixture.destroy();
    TestBed.inject(SignOutService).take();
  });

  function open<T>(type: Type<T>, inputs: Record<string, unknown> = {}): T {
    const created = TestBed.createComponent(type);
    fixture = created;
    for (const [name, value] of Object.entries(inputs)) created.componentRef.setInput(name, value);
    (created.componentInstance as { closed: { subscribe(fn: () => void): void } }).closed.subscribe(
      () => closed++,
    );
    created.detectChanges();
    return created.componentInstance;
  }

  // The window stands on the body.
  const q = <E extends HTMLElement = HTMLElement>(selector: string) =>
    document.querySelector<E>(selector)!;
  const input = (id: string) => q<HTMLInputElement>(`#${id}`);
  const type = (id: string, value: string) => {
    input(id).value = value;
    input(id).dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  const press = (selector = '.account-submit') => {
    q<HTMLButtonElement>(selector).click();
    fixture.detectChanges();
  };
  const said = (id: string) => q(`#${id}-note [role=alert]`).textContent!.trim();
  const formMessage = () => q('.account-panel-message').textContent!.trim();
  const refuse = (url: string, detail: string, status = 400) => {
    http.expectOne(url).flush({ detail }, { status, statusText: 'Refused' });
    fixture.detectChanges();
  };

  describe('what every window does', () => {
    const FIELDS: [string, Type<unknown>, Record<string, unknown>, [string, string, string][]][] = [
      [
        'username',
        UsernameDialogComponent,
        {},
        [
          ['new-username', 'username', 'username'],
          ['username-password', 'password', 'current-password'],
        ],
      ],
      [
        'password',
        PasswordDialogComponent,
        {},
        [
          ['current-password', 'currentPassword', 'current-password'],
          ['new-password', 'newPassword', 'new-password'],
        ],
      ],
      [
        'email',
        EmailDialogComponent,
        {},
        [
          ['new-email', 'email', 'email'],
          ['email-password', 'currentPassword', 'current-password'],
        ],
      ],
      [
        'code',
        CodeDialogComponent,
        { email: 'ann@example.test' },
        [['verification-code', 'code', 'one-time-code']],
      ],
      [
        'delete',
        DeleteDialogComponent,
        { username: 'ann' },
        [
          ['delete-password', 'deletePassword', 'current-password'],
          ['delete-confirmation', 'deleteConfirmation', 'off'],
        ],
      ],
    ];

    for (const [what, component, inputs, fields] of FIELDS) {
      it(`${what}: is a form of its own that a password manager can read`, () => {
        open(component, inputs);
        http.match('/api/account');
        for (const [id, name, autocomplete] of fields) {
          expect(input(id).closest('form')).withContext(id).not.toBeNull();
          expect(input(id).name).withContext(id).toBe(name);
          expect(input(id).getAttribute('autocomplete')).withContext(id).toBe(autocomplete);
          expect(q(`label[for=${id}]`))
            .withContext(id)
            .not.toBeNull();
        }
      });

      it(`${what}: gives a screen reader its warning as the window's description`, () => {
        open(component, inputs);
        http.match('/api/account');
        const about = q('[role=dialog]').getAttribute('aria-describedby');
        expect(about).withContext('tied').toBeTruthy();
        expect(q(`#${about}`)).toBe(q('.account-lead'));
      });

      it(`${what}: marks the first empty field on a press and sends nothing`, () => {
        open(component, inputs);
        http.match('/api/account');
        press();
        const [id] = fields[0];
        expect(input(id).getAttribute('aria-invalid')).toBe('true');
        expect(said(id)).not.toBe('');
        expect(document.activeElement).toBe(input(id));
        http.expectNone((r) => r.method !== 'GET');
      });
    }
  });

  it('stays open when Back is pressed while a change is being sent', () => {
    open(PasswordDialogComponent);
    type('current-password', 'fixture-old');
    type('new-password', 'fixture-new-1');
    press();
    // Back has left the window's history entry.
    history.replaceState({}, '');
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(closed).toBe(0);
    expect(history.state?.accountDialog).withContext('the entry is taken again').toBeTrue();
    http.expectOne('/api/account/password').flush(null);
    history.replaceState({}, '');
  });

  describe('change password', () => {
    const fill = () => {
      type('current-password', 'fixture-old');
      type('new-password', 'fixture-new-1');
    };

    it('says the rule of a short new password under it', () => {
      open(PasswordDialogComponent);
      type('current-password', 'fixture-old');
      type('new-password', 'short');
      press();
      expect(said('new-password')).toBe('Use at least 8 characters.');
      http.expectNone('/api/account/password');
    });

    it('signs out after the change and leaves the reason for the sign-in page', () => {
      open(PasswordDialogComponent);
      fill();
      press();
      const request = http.expectOne('/api/account/password');
      expect(request.request.body).toEqual({
        currentPassword: 'fixture-old',
        newPassword: 'fixture-new-1',
      });
      request.flush(null);
      expect(dispatch).toHaveBeenCalledOnceWith(AuthActions.logout());
      expect(TestBed.inject(SignOutService).take()).toBe('Password changed. Sign in again.');
    });

    it('keeps a newer sign-in when the answer comes late, and closes', () => {
      open(PasswordDialogComponent);
      fill();
      press();
      store.setState({ auth: { token: jwt('two') } });
      http.expectOne('/api/account/password').flush(null);
      expect(dispatch).not.toHaveBeenCalled();
      expect(closed).toBe(1);
    });

    it('waits while it sends: one request, fields read only, no way out', () => {
      open(PasswordDialogComponent);
      fill();
      press();
      press();
      expect(input('current-password').hasAttribute('readonly')).toBeTrue();
      expect(q('.account-submit').getAttribute('aria-busy')).toBe('true');
      press('.account-cancel');
      press('.modal-close-btn');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(closed).toBe(0);
      http.expectOne('/api/account/password').flush(null);
    });

    it('says a wrong password under its field and keeps what was typed', () => {
      open(PasswordDialogComponent);
      fill();
      press();
      refuse('/api/account/password', 'Current password is incorrect.');
      expect(said('current-password')).toBe('Current password is incorrect.');
      expect(input('new-password').value).toBe('fixture-new-1');
      expect(formMessage()).toBe('');
      expect(dispatch).not.toHaveBeenCalled();
      type('current-password', 'fixture-old-2');
      expect(said('current-password')).withContext('typing takes it back').toBe('');
    });

    it('says a server failure over the buttons, not under a field', () => {
      open(PasswordDialogComponent);
      fill();
      press();
      refuse('/api/account/password', 'Down', 500);
      expect(formMessage()).not.toBe('');
      expect(said('current-password')).toBe('');
    });

    for (const [how, leave] of [
      ['Escape', () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))],
      ['Cancel', () => press('.account-cancel')],
      ['Close', () => press('.modal-close-btn')],
      ['a press outside', () => press('.account-overlay')],
    ] as const)
      it(`closes on ${how}`, () => {
        open(PasswordDialogComponent);
        leave();
        expect(closed).toBe(1);
      });

    it('stays open on a press inside, and closes on Back', () => {
      open(PasswordDialogComponent);
      press('.account-panel');
      expect(closed).toBe(0);
      history.replaceState(null, '');
      window.dispatchEvent(new PopStateEvent('popstate'));
      expect(closed).toBe(1);
    });
  });

  describe('change username', () => {
    const answer = (name: string, available: boolean) => {
      http.expectOne(`/api/account/username-available?username=${name}`).flush({ available });
      fixture.detectChanges();
    };
    const good = () => q('.account-good').textContent!.trim();

    it('checks the typed name and says it is free until another is typed', () => {
      open(UsernameDialogComponent);
      type('new-username', 'NewName');
      press('.account-side');
      press('.account-side');
      answer('NewName', true);
      expect(good()).toBe('NewName is available.');
      type('new-username', 'Other');
      expect(good()).toBe('');
    });

    it('drops the answer about a name that is no longer typed', () => {
      open(UsernameDialogComponent);
      type('new-username', 'stale');
      press('.account-side');
      type('new-username', 'different');
      answer('stale', true);
      expect(good()).toBe('');
    });

    it('says a taken name and a broken rule under the field', () => {
      open(UsernameDialogComponent);
      type('new-username', 'no');
      press('.account-side');
      expect(said('new-username')).toBe('Use 3–32 letters, numbers or underscores.');
      type('new-username', 'Taken');
      press('.account-side');
      answer('Taken', false);
      expect(said('new-username')).toBe('That username is taken.');
    });

    it('says so when the check itself fails', () => {
      open(UsernameDialogComponent);
      type('new-username', 'NewName');
      press('.account-side');
      http
        .expectOne('/api/account/username-available?username=NewName')
        .flush(null, { status: 418, statusText: 'Teapot' });
      fixture.detectChanges();
      expect(formMessage()).toBe('Could not check that username.');
    });

    it('changes the name without a check first, and says why you are signed out', () => {
      open(UsernameDialogComponent);
      type('new-username', 'NewName');
      type('username-password', 'fixture-password');
      press();
      const request = http.expectOne('/api/account/username');
      expect(request.request.body).toEqual({
        username: 'NewName',
        currentPassword: 'fixture-password',
      });
      request.flush(null);
      expect(TestBed.inject(SignOutService).take()).toBe(
        'Username changed. Sign in with your new name.',
      );
    });

    it('puts a refused change under the field the server spoke of', () => {
      open(UsernameDialogComponent);
      type('new-username', 'NewName');
      type('username-password', 'wrong');
      press();
      refuse('/api/account/username', 'Current password is incorrect.');
      expect(said('username-password')).toBe('Current password is incorrect.');
      expect(said('new-username')).toBe('');
      press();
      refuse('/api/account/username', 'You can change your username once every 30 days.', 409);
      expect(said('new-username')).toBe('You can change your username once every 30 days.');
      expect(said('username-password')).toBe('');
    });
  });

  describe('change email', () => {
    const fill = () => {
      type('new-email', 'new@example.test');
      type('email-password', 'fixture-password');
    };

    it('sends the address with its own password and says why you are signed out', () => {
      open(EmailDialogComponent);
      fill();
      press();
      const request = http.expectOne('/api/account/email');
      expect(request.request.body).toEqual({
        currentPassword: 'fixture-password',
        email: 'new@example.test',
      });
      request.flush(null);
      expect(TestBed.inject(SignOutService).take()).toBe(
        'Email changed. Sign in and verify your new address.',
      );
    });

    it('refuses half an address itself, and puts the server’s words under their field', () => {
      open(EmailDialogComponent);
      type('new-email', 'nope');
      type('email-password', 'x');
      press();
      expect(said('new-email')).toBe('Enter a full email address, like you@example.com.');
      http.expectNone('/api/account/email');
      fill();
      press();
      refuse('/api/account/email', 'That email address is already in use.', 409);
      expect(said('new-email')).toBe('That email address is already in use.');
      press();
      refuse('/api/account/email', 'Current password is incorrect.');
      expect(said('email-password')).toBe('Current password is incorrect.');
    });
  });

  describe('delete account', () => {
    it('takes the name character for character', () => {
      open(DeleteDialogComponent, { username: 'a+b' });
      type('delete-password', 'fixture-password');
      type('delete-confirmation', 'aab');
      press();
      expect(said('delete-confirmation')).toBe('Type a+b exactly, capitals included.');
      http.expectNone('/api/account');
      type('delete-confirmation', 'a+b');
      press();
      const request = http.expectOne('/api/account');
      expect(request.request.method).toBe('DELETE');
      expect(request.request.body).toEqual({ password: 'fixture-password' });
      request.flush(null);
      expect(TestBed.inject(SignOutService).take()).toBe('Your account was deleted.');
    });

    it('says a wrong password under the password', () => {
      open(DeleteDialogComponent, { username: 'ann' });
      type('delete-password', 'wrong');
      type('delete-confirmation', 'ann');
      press();
      refuse('/api/account', 'Current password is incorrect.');
      expect(said('delete-password')).toBe('Current password is incorrect.');
      expect(dispatch).not.toHaveBeenCalled();
    });

    it('is the one red button', () => {
      open(DeleteDialogComponent, { username: 'ann' });
      expect(q('.account-submit').classList).toContain('is-danger');
    });
  });

  describe('email code', () => {
    let verified: number;
    const account = (emailVerified: boolean) => ({ email: 'ann@example.test', emailVerified });
    const resend = () => q('.verification-resend');
    const notice = () => q('.account-panel-body [role=status]').textContent!.trim();

    function start() {
      const component = open(CodeDialogComponent, { email: 'ann@example.test' });
      http.match('/api/account').forEach((r) => r.flush(account(false)));
      verified = 0;
      component.verified.subscribe(() => verified++);
      return component;
    }
    const send = () => {
      type('verification-code', '123456');
      press();
      http.expectOne('/api/account/verify-email').flush(null);
    };

    it('reports success only once the server says verified', () => {
      start();
      send();
      http.expectOne('/api/account').flush(account(false));
      fixture.detectChanges();
      expect(verified).toBe(0);
      expect(formMessage()).toBe('That code could not be checked. Try again.');
      send();
      http.expectOne('/api/account').flush(account(true));
      expect(verified).toBe(1);
    });

    it('says the server’s words about a wrong code under the field', () => {
      start();
      type('verification-code', '000000');
      press();
      refuse('/api/account/verify-email', 'That code is incorrect or expired.');
      expect(said('verification-code')).toBe('That code is incorrect or expired.');
    });

    it('counts the server’s wait down, sends nothing during it, then allows another', fakeAsync(() => {
      start();
      press('.verification-resend');
      http
        .expectOne('/api/account/verify-email/resend')
        .flush({ sent: true, retryAfterSeconds: 2 });
      fixture.detectChanges();
      expect(notice()).toContain('We sent a new code');
      expect(resend().textContent!.trim()).toBe('Send new code in 2 s');
      expect(resend().getAttribute('aria-disabled')).toBe('true');
      press('.verification-resend');
      http.expectNone('/api/account/verify-email/resend');
      tick(1000);
      fixture.detectChanges();
      expect(resend().textContent!.trim()).toBe('Send new code in 1 s');
      tick(1000);
      fixture.detectChanges();
      expect(resend().textContent!.trim()).toBe('Send new code');
      expect(resend().getAttribute('aria-disabled')).toBeNull();
      tick(2000);
      fixture.detectChanges();
      expect(resend().textContent!.trim()).withContext('stops at zero').toBe('Send new code');
    }));

    it('says so when the server held the code back', fakeAsync(() => {
      start();
      press('.verification-resend');
      http
        .expectOne('/api/account/verify-email/resend')
        .flush({ sent: false, retryAfterSeconds: 41 });
      fixture.detectChanges();
      expect(notice()).toBe(
        'A code was sent less than a minute ago. Check your inbox and spam folder.',
      );
      discardPeriodicTasks();
    }));

    it('stops counting when the window is closed', fakeAsync(() => {
      const component = start();
      press('.verification-resend');
      http
        .expectOne('/api/account/verify-email/resend')
        .flush({ sent: true, retryAfterSeconds: 60 });
      fixture.destroy();
      tick(60_000);
      expect(component.retryIn()).toBe(60);
    }));

    it('goes on counting when the window is closed and opened again', fakeAsync(() => {
      start();
      press('.verification-resend');
      http
        .expectOne('/api/account/verify-email/resend')
        .flush({ sent: true, retryAfterSeconds: 60 });
      fixture.destroy();
      tick(5000);
      start();
      expect(resend().textContent!.trim()).toBe('Send new code in 55 s');
      press('.verification-resend');
      http.expectNone('/api/account/verify-email/resend');
      discardPeriodicTasks();
    }));

    it('says so when a new code could not be sent, and can be pressed again', () => {
      start();
      press('.verification-resend');
      http
        .expectOne('/api/account/verify-email/resend')
        .flush(null, { status: 418, statusText: 'Teapot' });
      fixture.detectChanges();
      expect(formMessage()).toBe('A new code could not be sent. Try again.');
      expect(resend().getAttribute('aria-disabled')).toBeNull();
    });
  });
});
