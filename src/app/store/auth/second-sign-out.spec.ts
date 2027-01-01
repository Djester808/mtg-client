import { provideLocationMocks } from '@angular/common/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AccountSecurityComponent } from '../../account/account-security.component';
import { AccountIdentityComponent } from '../../components/account-identity/account-identity.component';
import { Actions, EffectsRunner, ofType, provideEffects } from '@ngrx/effects';
import { provideStore, Store } from '@ngrx/store';
import { appMetaReducers, appReducers, AuthActions } from '..';
import { authInterceptor } from '../../interceptors/auth.interceptor';
import { clearAuth, saveAuth } from '../../services/auth-storage';
import { OfflineReadCache } from '../../services/offline-read-cache.service';
import { AuthEffects } from './auth.effects';

// MtgEngine#1206: Ann's page signs out once, while another tab keeps Bob signed in.
describe('A second sign-out of one page', () => {
  // `session` is the server's sign-in: a renewal keeps it and changes only the token.
  const jwt = (sub: string, session = sub + '-1', renewal = '') =>
    'x.' + btoa(JSON.stringify({ sub, session })) + '.x' + renewal;
  const refused = { status: 401, statusText: 'Unauthorized' };
  let http: HttpTestingController;
  let store: Store;
  let sent: jasmine.Spy;
  let signOuts: number;

  beforeEach(() => {
    clearAuth();
    sent = spyOn(window, 'fetch').and.resolveTo(new Response(null, { status: 204 }));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideLocationMocks(),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideStore(appReducers, { metaReducers: appMetaReducers }),
        provideEffects(AuthEffects),
        // The real one keeps its database open, and a later spec then waits on it.
        { provide: OfflineReadCache, useValue: { clear: () => Promise.resolve() } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    store = TestBed.inject(Store);
    signOuts = 0;
    TestBed.inject(Actions)
      .pipe(ofType(AuthActions.logout))
      .subscribe(() => signOuts++);
    signInHere('ann');
  });
  afterEach(() => {
    TestBed.inject(EffectsRunner).ngOnDestroy();
    clearAuth();
    sessionStorage.removeItem('auth_ended');
  });

  function signInHere(user: string, session?: string, renewal?: string) {
    saveAuth(jwt(user, session, renewal), user);
    store.dispatch(AuthActions.restoreSession());
  }
  const otherTabSignsInBob = () => saveAuth(jwt('bob'), 'bob');
  const read = () =>
    TestBed.inject(HttpClient)
      .get('/api/preferences')
      .subscribe({ error: () => undefined });
  const refuseReads = () => http.match('/api/preferences').forEach((r) => r.flush(null, refused));
  const refuseRenewal = () => http.expectOne('/api/auth/refresh').flush(null, refused);

  /** Ann's page signed out once, without the cookie; Bob's sign-in is where it was. */
  function expectOnlyAnnLeft() {
    expect(sent).toHaveBeenCalledTimes(1);
    expect(sent.calls.mostRecent().args[1].headers).toEqual({
      Authorization: `Bearer ${jwt('ann')}`,
    });
    http.expectNone('/api/auth/logout');
    expect(localStorage.getItem('auth_token')).toBe(jwt('bob'));
    expect(localStorage.getItem('auth_cookie_account')).toBe('bob');
  }

  it('is not asked for by a second read waiting on the same refused renewal', () => {
    read();
    read();
    otherTabSignsInBob();
    refuseReads();
    refuseRenewal();

    expect(signOuts).toBe(1);
    expectOnlyAnnLeft();
  });

  it('is not asked for by a renewal refused after Sign Out', () => {
    read();
    otherTabSignsInBob();
    refuseReads();
    store.dispatch(AuthActions.logout());
    refuseRenewal();

    expect(signOuts).toBe(1);
    expectOnlyAnnLeft();
  });

  it('leaves the server, the cookie and storage alone when the page shows nobody', () => {
    otherTabSignsInBob();
    store.dispatch(AuthActions.logout());
    store.dispatch(AuthActions.logout(true, 'ann'));

    expectOnlyAnnLeft();
  });

  for (const [left, leave] of [
    ['a cookie, its sign-in kept in that tab', () => localStorage.removeItem('auth_token')],
    ['a sign-in no cookie note names', () => localStorage.removeItem('auth_cookie_account')],
  ] as const)
    it('sends nothing when the page shows nobody and another tab left ' + left, () => {
      store.dispatch(AuthActions.logout());
      http.expectOne('/api/auth/logout').flush(null);
      otherTabSignsInBob();
      leave();
      store.dispatch(AuthActions.logout(true, 'ann'));

      http.expectNone('/api/auth/logout');
      expect(sent).not.toHaveBeenCalled();
    });

  it('does not end the account that signed in on this page since the read was sent', () => {
    read();
    refuseReads();
    signInHere('bob');
    refuseRenewal();

    expect(signOuts).toBe(0);
    expect(localStorage.getItem('auth_token')).toBe(jwt('bob'));
  });

  it('keeps the new sign-in when an old renewal is refused after signing out and in again', () => {
    read();
    refuseReads();
    store.dispatch(AuthActions.logout());
    http.expectOne('/api/auth/logout').flush(null);
    signInHere('ann', 'ann-2');
    refuseRenewal();

    expect(signOuts).toBe(1);
    expect(localStorage.getItem('auth_token')).toBe(jwt('ann', 'ann-2'));
  });

  it('ends the session although its token was renewed since the read was sent', () => {
    read();
    refuseReads();
    signInHere('ann', 'ann-1', '2');
    refuseRenewal();

    expect(signOuts).toBe(1);
    http.expectOne('/api/auth/logout').flush(null);
    expect(localStorage.getItem('auth_token')).toBeNull();
  });

  const answers: [string, () => string][] = [
    [
      'Sign out everywhere',
      () => {
        TestBed.createComponent(AccountSecurityComponent).componentInstance.signOutAll();
        return '/api/account/sign-out-all';
      },
    ],
    [
      'a change of name',
      () => {
        const identity = TestBed.createComponent(AccountIdentityComponent).componentInstance;
        identity.username = 'anne';
        identity.password = 'fixture-password';
        identity.available.set('anne');
        identity.changeUsername();
        return '/api/account/username';
      },
    ],
  ];
  for (const [what, ask] of answers) {
    for (const [who, next] of [
      ['another account', () => signInHere('bob')],
      ['a new sign-in of the same account', () => signInHere('ann', 'ann-2')],
    ] as const)
      it('keeps ' + who + ' signed in when the answer to ' + what + ' arrives late', () => {
        const url = ask();
        store.dispatch(AuthActions.logout());
        http.expectOne('/api/auth/logout').flush(null);
        next();
        const kept = localStorage.getItem('auth_token');
        http.expectOne(url).flush(null);

        expect(signOuts).toBe(1);
        expect(localStorage.getItem('auth_token')).toBe(kept);
      });

    it('signs out when the answer to ' + what + ' finds the same session, renewed', () => {
      const url = ask();
      signInHere('ann', 'ann-1', '2');
      http.expectOne(url).flush(null);

      expect(signOuts).toBe(1);
      http.expectOne('/api/auth/logout').flush(null);
    });
  }
});
