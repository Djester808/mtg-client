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
