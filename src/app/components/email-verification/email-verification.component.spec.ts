import {
  ComponentFixture,
  TestBed,
  discardPeriodicTasks,
  fakeAsync,
  tick,
} from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideMockStore } from '@ngrx/store/testing';
import { EmailVerificationComponent } from './email-verification.component';

const ACCOUNT = {
  id: 'user',
  username: 'Nissa',
  email: 'nissa@example.test',
  emailVerified: false,
  createdAt: '2026-01-01T00:00:00Z',
};

describe('EmailVerificationComponent', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<EmailVerificationComponent>;

  const text = () => (fixture.nativeElement as HTMLElement).textContent!.replace(/\s+/g, ' ');
  const resendButton = () =>
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      '.verification-resend',
    )!;
  const notice = () =>
    (fixture.nativeElement as HTMLElement).querySelector('[role="status"]')!.textContent!.trim();
  const alert = () =>
    (fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')!.textContent!.trim();

  function render(account: object | 'fail' = ACCOUNT) {
    TestBed.configureTestingModule({
      imports: [EmailVerificationComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideMockStore({ initialState: { auth: { token: 'jwt' } } }),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(EmailVerificationComponent);
    fixture.detectChanges();
    tick();
    const read = http.expectOne('/api/account');
    if (account === 'fail') read.flush({}, { status: 500, statusText: 'Down' });
    else read.flush(account);
    fixture.detectChanges();
  }
  function submit(code: string) {
    const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(
      '#verification-code',
    )!;
    input.value = code;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    (fixture.nativeElement as HTMLElement)
      .querySelector('form')!
      .dispatchEvent(new Event('submit'));
    fixture.detectChanges();
  }
  afterEach(() => http.verify());

  it('shows the unverified address and the code form', fakeAsync(() => {
    render();
    expect(text()).toContain('Not verified');
    expect(text()).toContain('nissa@example.test');
    expect(fixture.nativeElement.querySelector('#verification-code').value).toBe('');
    expect(alert()).withContext('no error before anything was tried').toBe('');
    expect(notice()).withContext('no notice before anything was tried').toBe('');
  }));

  it('sends one check while one is pending, and clears the last error when it starts', fakeAsync(() => {
    render();
    submit('000000');
    http
      .expectOne('/api/account/verify-email')
      .flush({ detail: 'Wrong code.' }, { status: 400, statusText: 'Bad Request' });
    fixture.detectChanges();
    expect(alert()).toBe('Wrong code.');

    submit('123456');
    fixture.componentInstance.verify();
    expect(fixture.componentInstance.busy()).toBeTrue();
    expect(alert()).toBe('');
    const pending = http.expectOne('/api/account/verify-email');
    pending.flush(null, { status: 204, statusText: 'No Content' });
    http.expectOne('/api/account').flush({ ...ACCOUNT, emailVerified: true });
    expect(fixture.componentInstance.busy()).toBeFalse();
  }));

  it('says nothing about success when the server still reports the address unverified', fakeAsync(() => {
    render();
    submit('123456');
    http
      .expectOne('/api/account/verify-email')
      .flush(null, { status: 204, statusText: 'No Content' });
    http.expectOne('/api/account').flush(ACCOUNT);
    fixture.detectChanges();

    expect(notice()).toBe('');
    expect(text()).toContain('Not verified');
  }));

  it('falls back to its own words when a failure carries none', fakeAsync(() => {
    render();
    submit('123456');
    http.expectOne('/api/account/verify-email').flush(null, { status: 418, statusText: 'Teapot' });
    fixture.detectChanges();
    expect(alert()).toBe('That code could not be checked. Try again.');

    resendButton().click();
    http
      .expectOne('/api/account/verify-email/resend')
      .flush(null, { status: 418, statusText: 'Teapot' });
    fixture.detectChanges();
    expect(alert()).toBe('A new code could not be sent. Try again.');
  }));

  it('clears the last notice when a new request starts', fakeAsync(() => {
    render();
    resendButton().click();
    http.expectOne('/api/account/verify-email/resend').flush({ sent: true, retryAfterSeconds: 0 });
    fixture.detectChanges();
    expect(notice()).toContain('We sent a new code');

    submit('123456');
    fixture.detectChanges();
    expect(notice()).toBe('');
    http
      .expectOne('/api/account/verify-email')
      .flush(null, { status: 204, statusText: 'No Content' });
    http.expectOne('/api/account').flush(ACCOUNT);
  }));

  it('starts no countdown when the server says another code can go now', fakeAsync(() => {
    render();
    fixture.componentInstance.resend();
    http.expectOne('/api/account/verify-email/resend').flush({ sent: true, retryAfterSeconds: 0 });
    tick(1000);
    expect(fixture.componentInstance.retryIn()).toBe(0);
  }));

  it('shows the server reason beside the form when a code is wrong, and stays unverified', fakeAsync(() => {
    render();
    submit('000000');
    http
      .expectOne('/api/account/verify-email')
      .flush(
        { detail: 'That code is incorrect or expired. Request a new code.' },
        { status: 400, statusText: 'Bad Request' },
      );
    fixture.detectChanges();

    expect(alert()).toBe('That code is incorrect or expired. Request a new code.');
    expect(text()).toContain('Not verified');
    expect(fixture.componentInstance.busy()).toBeFalse();
  }));

  it('replaces the form with the verified status once the server confirms it', fakeAsync(() => {
    render();
    submit('123456');
    http
      .expectOne('/api/account/verify-email')
      .flush(null, { status: 204, statusText: 'No Content' });
    http.expectOne('/api/account').flush({ ...ACCOUNT, emailVerified: true });
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('form')).toBeNull();
    expect(text()).toContain('Verified');
    expect(text()).not.toContain('Not verified');
    expect(notice()).toBe('Your email is verified.');
    expect(fixture.componentInstance.code).toBe('');
  }));

  it('counts the server cooldown down on the resend button and then allows another', fakeAsync(() => {
    render();
    resendButton().click();
    http.expectOne('/api/account/verify-email/resend').flush({ sent: true, retryAfterSeconds: 3 });
    fixture.detectChanges();

    expect(notice()).toContain('We sent a new code');
    expect(resendButton().textContent!.trim()).toBe('Send new code in 3 s');
    expect(resendButton().disabled).toBeTrue();

    tick(1000);
    fixture.detectChanges();
    expect(resendButton().textContent!.trim()).toBe('Send new code in 2 s');

    tick(2000);
    fixture.detectChanges();
    expect(resendButton().textContent!.trim()).toBe('Send new code');
    expect(resendButton().disabled).toBeFalse();
    tick(2000);
    expect(fixture.componentInstance.retryIn()).withContext('the countdown stops at zero').toBe(0);
    fixture.componentInstance.resend();
    http.expectOne('/api/account/verify-email/resend').flush({ sent: true, retryAfterSeconds: 60 });
    discardPeriodicTasks();
  }));

  it('does not send while the cooldown runs', fakeAsync(() => {
    render();
    fixture.componentInstance.resend();
    http.expectOne('/api/account/verify-email/resend').flush({ sent: true, retryAfterSeconds: 60 });
    fixture.componentInstance.resend();
    http.expectNone('/api/account/verify-email/resend');
    discardPeriodicTasks();
  }));

  it('says so when the server held the code back inside the cooldown', fakeAsync(() => {
    render();
    resendButton().click();
    http
      .expectOne('/api/account/verify-email/resend')
      .flush({ sent: false, retryAfterSeconds: 41 });
    fixture.detectChanges();

    expect(notice()).toBe(
      'A code was sent less than a minute ago. Check your inbox and spam folder.',
    );
    expect(resendButton().textContent!.trim()).toBe('Send new code in 41 s');
    discardPeriodicTasks();
  }));

  it('leaves the resend button usable after a failed request', fakeAsync(() => {
    render();
    resendButton().click();
    http
      .expectOne('/api/account/verify-email/resend')
      .flush({}, { status: 503, statusText: 'Unavailable' });
    fixture.detectChanges();

    expect(alert()).not.toBe('');
    expect(resendButton().disabled).toBeFalse();
    expect(resendButton().textContent!.trim()).toBe('Send new code');
  }));

  it('offers a retry when the status could not load', fakeAsync(() => {
    render('fail');
    expect(text()).toContain('Your email status could not load.');
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button')!.click();
    http.expectOne('/api/account').flush(ACCOUNT);
    fixture.detectChanges();
    expect(text()).toContain('Not verified');
  }));

  it('stops the countdown when it is destroyed', fakeAsync(() => {
    render();
    fixture.componentInstance.resend();
    http.expectOne('/api/account/verify-email/resend').flush({ sent: true, retryAfterSeconds: 60 });
    fixture.destroy();
    tick(60_000);
    expect(fixture.componentInstance.retryIn()).toBe(60);
  }));
});
