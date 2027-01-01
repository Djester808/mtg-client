import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { of, Subject, throwError } from 'rxjs';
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
        // The "Hidden and blocked" section has its own spec; here it only needs to load.
        { provide: SafetyApiService, useValue: { blocks: () => of([]), hidden: () => of([]) } },
      ],
    });
  });
  it('leads with the verification form and supports session revocation', async () => {
    const fixture = TestBed.createComponent(AccountSecurityComponent);
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
    const page = fixture.componentInstance;
    // The verification form leads the page (its behaviour: email-verification.component.spec).
    const first = fixture.nativeElement.querySelector(
      'app-email-verification, app-account-identity',
    );
    expect(first.tagName.toLowerCase()).toBe('app-email-verification');
    expect(first.textContent).toContain('nissa@example.test');
    page.revoke({
      id: 'other',
      deviceLabel: 'Other',
      current: false,
      createdAt: '',
      lastUsedAt: '',
      expiresAt: '',
    });
    expect(api.revoke).toHaveBeenCalledWith('other');
    fixture.destroy();
  });
  it('signs out after changing credentials and does not delete without confirmation', () => {
    const fixture = TestBed.createComponent(AccountSecurityComponent);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    const dispatch = spyOn(TestBed.inject(MockStore), 'dispatch');
    page.deletePassword = 'password';
    page.deleteAccount();
    expect(api.delete).not.toHaveBeenCalled();
    page.deleteConfirmation = 'Nissa';
    page.deleteAccount();
    expect(api.delete).toHaveBeenCalledWith('password');
    expect(dispatch).toHaveBeenCalledWith(AuthActions.logout());
    page.password = 'old';
    page.newPassword = 'new';
    page.changePassword();
    expect(api.changePassword).toHaveBeenCalledWith('old', 'new');
    page.password = 'old';
    page.email = 'new@example.test';
    page.changeEmail();
    expect(api.changeEmail).toHaveBeenCalledWith('old', 'new@example.test');
    page.signOutAll();
    expect(api.signOutAll).toHaveBeenCalled();
    fixture.destroy();
  });
  it('reports errors without pretending a change succeeded', () => {
    api.get.and.returnValue(throwError(() => new Error('offline')));
    const fixture = TestBed.createComponent(AccountSecurityComponent);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain("Account settings didn't load");
    api.signOutAll.and.returnValue(throwError(() => new Error('offline')));
    fixture.componentInstance.signOutAll();
    expect(fixture.componentInstance.error()).toContain('could not be saved');
    fixture.destroy();
  });
  const refused = (detail: string) =>
    throwError(() => new HttpErrorResponse({ status: 400, error: { detail } }));
  it('names the field each refused change was about', () => {
    const fixture = TestBed.createComponent(AccountSecurityComponent);
    const page = fixture.componentInstance;
    fixture.detectChanges();
    page.password = 'old';
    api.changePassword.and.returnValue(refused('Current password is incorrect.'));
    page.changePassword();
    expect(page.faults.text('current-password')).toBe('Current password is incorrect.');
    expect(page.error()).withContext('not also above the page').toBe('');
    api.changeEmail.and.returnValue(refused('That email address is already in use.'));
    page.changeEmail();
    expect(page.faults.text('new-email')).toBe('That email address is already in use.');
    expect(page.faults.text('current-password')).toBe('');
    api.changeEmail.and.returnValue(refused('Current password is incorrect.'));
    page.changeEmail();
    expect(page.faults.text('current-password')).toBe('Current password is incorrect.');
    page.deletePassword = 'old';
    page.deleteConfirmation = 'Nissa';
    api.delete.and.returnValue(refused('Current password is incorrect.'));
    page.deleteAccount();
    expect(page.faults.text('delete-password')).toBe('Current password is incorrect.');
    api.signOutAll.and.returnValue(refused('No.'));
    page.signOutAll();
    expect(page.faults.text('delete-password')).withContext('cleared').toBe('');
    fixture.destroy();
  });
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
