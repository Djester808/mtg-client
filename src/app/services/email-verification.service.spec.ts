import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { EmailVerificationService } from './email-verification.service';

const ACCOUNT = {
  id: 'user',
  username: 'Nissa',
  email: 'nissa@example.test',
  emailVerified: false,
  createdAt: '2026-01-01T00:00:00Z',
};

describe('EmailVerificationService', () => {
  let http: HttpTestingController;
  let store: MockStore;

  function start(token: string | null) {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideMockStore({ initialState: { auth: { token } } }),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    store = TestBed.inject(MockStore);
    return TestBed.inject(EmailVerificationService);
  }
  afterEach(() => http.verify());

  it('reads the status from the server once a session exists', fakeAsync(() => {
    const service = start('jwt');
    expect(service.status()).toBe('unknown');
    tick();
    http.expectOne('/api/account').flush(ACCOUNT);
    expect(service.status()).toBe('unverified');
    expect(service.account()?.email).toBe('nissa@example.test');
  }));

  it('reads the status in the same turn the session starts, with no deliberate delay', () => {
    start('jwt');
    http.expectOne('/api/account').flush(ACCOUNT);
  });

  it('asks nothing while signed out, and forgets the account and dismissal at sign-out', fakeAsync(() => {
    const service = start(null);
    tick();
    http.expectNone('/api/account');
    expect(service.loadFailed()).toBeFalse();
    store.setState({ auth: { token: 'jwt' } });
    tick();
    http.expectOne('/api/account').flush({ ...ACCOUNT, emailVerified: true });
    expect(service.status()).toBe('verified');
    service.dismissBanner();

    store.setState({ auth: { token: null } });
    tick();

    expect(service.status()).toBe('unknown');
    expect(service.bannerDismissed()).toBeFalse();
  }));

  it('reports a failed read and keeps it until the retry is answered', fakeAsync(() => {
    const service = start('jwt');
    tick();
    http.expectOne('/api/account').flush({}, { status: 500, statusText: 'Down' });
    expect(service.loadFailed()).toBeTrue();
    expect(service.status()).toBe('unknown');

    service.refresh();
    expect(service.loadFailed()).toBeTrue();
    expect(service.loading()).toBeTrue();
    http.expectOne('/api/account').flush(ACCOUNT);
    expect(service.loadFailed()).toBeFalse();
    expect(service.loading()).toBeFalse();
    expect(service.status()).toBe('unverified');
  }));

  describe('when the page changes hands', () => {
    const jwt = (sub: string) => `h.${btoa(JSON.stringify({ sub, session: sub + '-1' }))}.s`;
    const ANN = { ...ACCOUNT, email: 'ann@example.test' };
    const BOB = { ...ACCOUNT, email: 'bob@example.test' };
    const signIn = (sub: string | null) => store.setState({ auth: { token: sub && jwt(sub) } });
    const WAIT = { sent: true, retryAfterSeconds: 60 };
    const resend = () => http.expectOne('/api/account/verify-email/resend');

    function annSignedIn() {
      const service = start(jwt('ann'));
      http.expectOne('/api/account').flush(ANN);
      return service;
    }

    it('does not hand Ann’s wait for a code to Bob after a sign-out', () => {
      const service = annSignedIn();
      service.resend().subscribe();
      resend().flush(WAIT);
      expect(service.resendWait()).toBe(60);
      signIn(null);
      signIn('bob');
      http.expectOne('/api/account').flush(BOB);
      expect(service.resendWait()).toBe(0);
    });

    it('does not hand Ann’s wait to Bob who signs in over her', () => {
      const service = annSignedIn();
      service.resend().subscribe();
      resend().flush(WAIT);
      signIn('bob');
      http.match('/api/account');
      expect(service.resendWait()).toBe(0);
    });

    it('does not give Bob a wait from Ann’s late answer', () => {
      const service = annSignedIn();
      service.resend().subscribe();
      const late = resend();
      signIn(null);
      signIn('bob');
      http.expectOne('/api/account').flush(BOB);
      late.flush(WAIT);
      expect(service.resendWait()).toBe(0);
    });

    it('drops Ann’s details when Bob signs in over her, and reads his', () => {
      const service = annSignedIn();
      signIn('bob');
      expect(service.account()).toBeNull();
      http.expectOne('/api/account').flush(BOB);
      expect(service.account()?.email).toBe('bob@example.test');
    });

    it('does not fill Bob’s page from a late answer for Ann', () => {
      const service = start(jwt('ann'));
      const late = http.expectOne('/api/account');
      signIn('bob');
      const his = http.match('/api/account');
      late.flush(ANN);
      expect(service.account()).toBeNull();
      his.forEach((read) => read.flush(BOB));
      expect(service.account()?.email).toBe('bob@example.test');
    });
  });

  it('takes the verified state from the server after a code is accepted, not from the 204', fakeAsync(() => {
    const service = start('jwt');
    tick();
    http.expectOne('/api/account').flush(ACCOUNT);
    let verified: boolean | undefined;
    service.verify('123456').subscribe((v) => (verified = v));

    const post = http.expectOne('/api/account/verify-email');
    expect(post.request.body).toEqual({ code: '123456' });
    post.flush(null, { status: 204, statusText: 'No Content' });
    http.expectOne('/api/account').flush(ACCOUNT);

    expect(verified).toBeFalse();
    expect(service.status()).toBe('unverified');
  }));
});
