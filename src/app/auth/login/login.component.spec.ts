import { selectAuthLoading } from '../../store/auth/auth.selectors';
import { TestBed } from '@angular/core/testing';
import { provideMockStore, MockStore } from '@ngrx/store/testing';
import { provideRouter } from '@angular/router';
import { LoginComponent } from './login.component';
import { AuthActions } from '../../store/auth/auth.actions';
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

  it('keeps a refused password at its field and says every other failure over the button', () => {
    const c = TestBed.createComponent(LoginComponent).componentInstance;
    expect(c.refused('Invalid credentials.')).toBeTrue();
    expect(c.formMessage('Invalid credentials.')).toBeNull();
    expect(c.refused('Please sign in again')).withContext('a bare 401').toBeTrue();
    expect(c.formMessage('Too many attempts.')).toBe('Too many attempts.');
    expect(c.formMessage('Cannot reach the server')).toBe(
      'Cannot reach the server. Try again in a moment.',
    );
    expect(c.formMessage(null)).toBeNull();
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
