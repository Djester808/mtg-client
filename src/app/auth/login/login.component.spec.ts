import { selectAuthError, selectAuthLoading } from '../../store/auth/auth.selectors';
import { TestBed } from '@angular/core/testing';
import { provideMockStore, MockStore } from '@ngrx/store/testing';
import { provideRouter } from '@angular/router';
import { LoginComponent } from './login.component';
import { AuthActions } from '../../store/auth/auth.actions';
import { SignOutService } from '../../services/sign-out.service';
describe('Login persistence choice', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      imports: [LoginComponent],
      providers: [provideRouter([]), provideMockStore({ initialState: { auth: {} } })],
    }),
  );
  it('sends the selected session-only preference and ignores an incomplete form', () => {
    const c = TestBed.createComponent(LoginComponent).componentInstance,
      dispatch = spyOn(TestBed.inject(MockStore), 'dispatch');
    c.submit();
    expect(dispatch).not.toHaveBeenCalled();
    c.form.patchValue({ username: 'TestUser', password: 'TestPassword', rememberMe: false });
    c.submit();
    expect(dispatch).toHaveBeenCalledWith(
      AuthActions.login({ username: 'TestUser', password: 'TestPassword', rememberMe: false }),
    );
  });
  it('says what is missing under each field and goes to the first of them', () => {
    const fixture = TestBed.createComponent(LoginComponent);
    document.body.append(fixture.nativeElement);
    fixture.detectChanges();
    const c = fixture.componentInstance;
    const host = fixture.nativeElement as HTMLElement;
    expect(c.missing('username')).withContext('before the press').toBeFalse();
    c.form.patchValue({ username: 'TestUser' });
    c.submit();
    expect(c.missing('username')).toBeFalse();
    expect(c.missing('password')).toBeTrue();
    expect(document.activeElement).toBe(host.querySelector('#password'));
    c.form.patchValue({ username: '' });
    c.submit();
    expect(document.activeElement).toBe(host.querySelector('#username'));
    host.remove();
  });

  it('says once why the last change signed the account out (MtgEngine#1200)', () => {
    const signOut = TestBed.inject(SignOutService);
    spyOn(TestBed.inject(MockStore), 'dispatch');
    signOut.after(signOut.asked(), 'Password changed. Sign in again.');
    const draw = () => {
      const fixture = TestBed.createComponent(LoginComponent);
      fixture.detectChanges();
      return fixture.nativeElement as HTMLElement;
    };
    const first = draw();
    const note = first.querySelector('#sign-out-note')!;
    expect(note.textContent!.trim()).toBe('Password changed. Sign in again.');
    expect(note.getAttribute('role')).toBe('status');
    expect(first.querySelector('h1')!.getAttribute('aria-describedby')).toBe('sign-out-note');
    const second = draw();
    expect(second.querySelector('#sign-out-note')).toBeNull();
    expect(second.querySelector('h1')!.hasAttribute('aria-describedby')).toBeFalse();
  });

  /** The page with both fields filled, sent once, and the store answering `sentence`. */
  function answered(sentence: string) {
    const store = TestBed.inject(MockStore);
    const error = store.overrideSelector(selectAuthError, null);
    if (!jasmine.isSpy(store.dispatch)) spyOn(store, 'dispatch');
    const fixture = TestBed.createComponent(LoginComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const form = fixture.componentInstance.form;
    form.patchValue({ username: 'TestUser', password: 'TestPassword' });
    fixture.componentInstance.submit();
    error.setResult(sentence);
    store.refreshState();
    fixture.detectChanges();
    return {
      form,
      draw: () => fixture.detectChanges(),
      said: (id: string) => host.querySelector(`#${id}-note [role="alert"]`)!.textContent!.trim(),
      marked: (id: string) => host.querySelector(`#${id}`)!.getAttribute('aria-invalid'),
    };
  }

  for (const field of ['username', 'password'] as const) {
    it(`drops a refused sign-in once the ${field} changes`, () => {
      const page = answered('Invalid credentials.');
      expect(page.said('password')).toBe('That username or password is wrong.');
      expect(page.marked('password')).toBe('true');
      page.form.controls[field].setValue('other');
      page.draw();
      expect([page.said('password'), page.marked('password')]).toEqual(['', null]);
      TestBed.inject(MockStore).resetSelectors();
    });
  }

  it('drops the form’s message with any change', () => {
    const page = answered('Too many attempts.');
    expect(page.said('form')).toBe('Too many attempts.');
    page.form.controls.rememberMe.setValue(false);
    page.draw();
    expect(page.said('form')).toBe('');
    TestBed.inject(MockStore).resetSelectors();
  });

  it('keeps a bare 401 at Password and says every other failure over the button', () => {
    for (const [sentence, place, said] of [
      ['Please sign in again', 'password', 'That username or password is wrong.'],
      ['Cannot reach the server', 'form', 'Cannot reach the server. Try again in a moment.'],
    ] as const) {
      const page = answered(sentence);
      expect(page.said(place)).withContext(sentence).toBe(said);
      TestBed.inject(MockStore).resetSelectors();
    }
  });

  it('does not show what the store still holds from another form', () => {
    const store = TestBed.inject(MockStore);
    store.overrideSelector(selectAuthError, 'Username or email is already taken.');
    const fixture = TestBed.createComponent(LoginComponent);
    fixture.detectChanges();
    const alerts = (fixture.nativeElement as HTMLElement).querySelectorAll('[role="alert"]');
    expect(Array.from(alerts, (a) => a.textContent!.trim()).join('')).toBe('');
    store.resetSelectors();
  });

  it('sends nothing while a sign-in is on its way', () => {
    TestBed.inject(MockStore).overrideSelector(selectAuthLoading, true);
    const c = TestBed.createComponent(LoginComponent).componentInstance;
    const dispatch = spyOn(TestBed.inject(MockStore), 'dispatch');
    c.form.patchValue({ username: 'TestUser', password: 'TestPassword' });
    c.submit();
    expect(dispatch).not.toHaveBeenCalled();
    TestBed.inject(MockStore).resetSelectors();
  });
});
