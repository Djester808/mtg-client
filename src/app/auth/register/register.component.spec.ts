import { provideRouter } from '@angular/router';
import { TestBed } from '@angular/core/testing';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { selectAuthError } from '../../store/auth/auth.selectors';
import { RegisterComponent } from './register.component';

/** What `RegisterAsync` of the API says when either is in use (MtgEngine#1200). */
const TAKEN = 'Username or email is already taken.';

/** The page with a filled form, sent once, and a way to make the store answer. */
function sent() {
  const store = TestBed.inject(MockStore);
  const answered = store.overrideSelector(selectAuthError, null);
  if (!jasmine.isSpy(store.dispatch)) spyOn(store, 'dispatch');
  const fixture = TestBed.createComponent(RegisterComponent);
  fixture.detectChanges();
  const host = fixture.nativeElement as HTMLElement;
  const form = fixture.componentInstance.form;
  form.setValue({
    username: 'Valid_123',
    email: 'valid@example.test',
    password: 'a'.repeat(8),
    confirmPassword: 'a'.repeat(8),
    acceptedTerms: true,
  });
  fixture.componentInstance.submit();
  return {
    form,
    answer(sentence: string | null) {
      answered.setResult(sentence);
      store.refreshState();
      fixture.detectChanges();
    },
    draw: () => fixture.detectChanges(),
    said: (id: string) => host.querySelector(`#${id}-note [role="alert"]`)!.textContent!.trim(),
    marked: (id: string) => host.querySelector(`#${id}`)!.getAttribute('aria-invalid'),
  };
}
describe('Registration policy', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      imports: [RegisterComponent],
      providers: [provideRouter([]), provideMockStore({ initialState: { auth: {} } })],
    }),
  );
  it('requires matching passwords and explicit terms acceptance', () => {
    const c = TestBed.createComponent(RegisterComponent).componentInstance;
    c.form.setValue({
      username: 'Valid_123',
      email: 'valid@example.test',
      password: 'ValidPassword123',
      confirmPassword: 'different',
      acceptedTerms: false,
    });
    expect(c.form.valid).toBeFalse();
    c.form.patchValue({ confirmPassword: 'ValidPassword123' });
    expect(c.form.valid).toBeFalse();
    c.form.patchValue({ acceptedTerms: true });
    expect(c.form.valid).toBeTrue();
    expect(c.passwordStrength).toBe('Strong');
  });
  it('shows the mismatch error only once Confirm password was left and the two differ', () => {
    const c = TestBed.createComponent(RegisterComponent).componentInstance;
    c.form.patchValue({ password: 'ValidPassword123', confirmPassword: 'different' });
    expect(c.showMismatch).withContext('differ, not left yet').toBeFalse();
    c.form.controls.confirmPassword.markAsTouched();
    expect(c.showMismatch).withContext('differ, left').toBeTrue();
    c.form.patchValue({ confirmPassword: 'ValidPassword123' });
    expect(c.showMismatch).withContext('left, equal').toBeFalse();
  });
  it('says a field is wrong only once something was typed there and it was left', () => {
    const c = TestBed.createComponent(RegisterComponent).componentInstance;
    const email = c.form.controls.email;
    email.setValue('nope');
    expect(c.wrong('email')).withContext('still typing').toBeFalse();
    email.markAsTouched();
    expect(c.wrong('email')).toBeTrue();
    email.setValue('');
    expect(c.wrong('email')).withContext('left empty').toBeFalse();
    email.setValue('valid@example.test');
    expect(c.wrong('email')).toBeFalse();
  });
  it('enforces the server username alphabet and bounds', () => {
    const c = TestBed.createComponent(RegisterComponent).componentInstance;
    for (const value of ['bad name', 'a'.repeat(33), 'ab']) {
      c.form.controls.username.setValue(value);
      expect(c.form.controls.username.valid).withContext(value).toBeFalse();
    }
    c.form.controls.username.setValue('Valid_123');
    expect(c.form.controls.username.valid).toBeTrue();
  });
  it('requires passwords between eight and 128 characters', () => {
    const c = TestBed.createComponent(RegisterComponent).componentInstance;
    for (const value of ['1234567', 'a'.repeat(129)]) {
      c.form.controls.password.setValue(value);
      expect(c.form.controls.password.valid).toBeFalse();
    }
    c.form.controls.password.setValue('a'.repeat(8));
    expect(c.form.controls.password.valid).toBeTrue();
  });
  it('once the button was pressed, marks the empty fields too', () => {
    const c = TestBed.createComponent(RegisterComponent).componentInstance;
    expect(c.confirmProblem).toBeNull();
    expect(c.termsMissing).toBeFalse();
    c.submit();
    expect(c.problem('username')).toBe('Use 3–32 letters, numbers or underscores.');
    expect(c.problem('email')).toBe('Enter an email like you@example.com.');
    expect(c.problem('password')).toBe('Use 8 to 128 characters.');
    expect(c.confirmProblem).toBe('Enter the password again.');
    expect(c.termsMissing).toBeTrue();
    c.form.patchValue({ acceptedTerms: true, confirmPassword: 'x' });
    expect(c.termsMissing).toBeFalse();
    expect(c.confirmProblem).withContext('typed, not left').toBeNull();
  });

  it('says what the server refused under the one field it names, else over the button', () => {
    // The sentences of the API's `RegisterAsync`, `Username` and model validation.
    for (const [sentence, place] of [
      ['Use 3–32 letters, numbers or underscores for your username.', 'username'],
      ['The Email field is not a valid e-mail address.', 'email'],
      ['Accept the terms of use before creating an account.', 'form'],
    ] as const) {
      const page = sent();
      page.answer(sentence);
      expect(page.said(place)).withContext(sentence).toBe(sentence);
      TestBed.inject(MockStore).resetSelectors();
    }
    const page = sent();
    page.answer('Cannot reach the server');
    expect(page.said('form')).toBe('Cannot reach the server. Try again in a moment.');
  });

  it('says a sentence that names two fields over the button, and marks neither', () => {
    const page = sent();
    page.answer(TAKEN);
    expect(page.said('form')).toBe(TAKEN);
    expect([page.said('username'), page.marked('username')]).toEqual(['', null]);
    expect([page.said('email'), page.marked('email')]).toEqual(['', null]);
  });

  it('drops a field’s refusal when that field changes, not when another does', () => {
    const page = sent();
    page.answer('That username is reserved.');
    expect(page.said('username')).toBe('That username is reserved.');
    expect(page.marked('username')).toBe('true');
    page.form.controls.email.setValue('other@example.test');
    page.draw();
    expect(page.said('username')).toBe('That username is reserved.');
    page.form.controls.username.setValue('Other_123');
    page.draw();
    expect([page.said('username'), page.marked('username')]).toEqual(['', null]);
  });

  it('drops the form’s message with any change', () => {
    const page = sent();
    page.answer(TAKEN);
    page.form.controls.confirmPassword.setValue('b'.repeat(8));
    page.draw();
    expect(page.said('form')).toBe('');
  });

  it('does not show what the store still holds from another form', () => {
    TestBed.inject(MockStore).overrideSelector(selectAuthError, 'Invalid credentials.');
    const fixture = TestBed.createComponent(RegisterComponent);
    fixture.detectChanges();
    const alerts = (fixture.nativeElement as HTMLElement).querySelectorAll('[role="alert"]');
    expect(Array.from(alerts, (a) => a.textContent!.trim()).join('')).toBe('');
  });

  afterEach(() => TestBed.inject(MockStore).resetSelectors());

  it('shows the length rule under Password until something is typed, then the strength', () => {
    const c = TestBed.createComponent(RegisterComponent).componentInstance;
    expect(c.passwordHint).toBe('8 to 128 characters');
    c.form.controls.password.setValue('a'.repeat(9));
    expect(c.passwordHint).toBe('Password strength: Weak');
  });

  it('goes to the first field that will not do', () => {
    const fixture = TestBed.createComponent(RegisterComponent);
    document.body.append(fixture.nativeElement);
    fixture.detectChanges();
    const c = fixture.componentInstance;
    const focused = () => document.activeElement!.getAttribute('formcontrolname');
    c.submit();
    expect(focused()).toBe('username');
    c.form.patchValue({ username: 'Valid_123', email: 'a@example.test', password: 'a'.repeat(8) });
    c.submit();
    expect(focused()).toBe('confirmPassword');
    c.form.patchValue({ confirmPassword: 'a'.repeat(8) });
    c.submit();
    expect(focused()).toBe('acceptedTerms');
    (fixture.nativeElement as HTMLElement).remove();
  });

  it('opens the terms from Read the terms and closes them when they ask', () => {
    const fixture = TestBed.createComponent(RegisterComponent);
    fixture.detectChanges();
    spyOn(history, 'back');
    (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.terms-link')!.click();
    fixture.detectChanges();
    const close = document.querySelector<HTMLElement>('app-terms-dialog [aria-label="Close"]')!;
    close.click();
    fixture.detectChanges();
    expect(document.querySelector('app-terms-dialog')).toBeNull();
    fixture.destroy();
  });
});
