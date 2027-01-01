import { TestBed } from '@angular/core/testing';
import {
  HttpClient,
  HttpErrorResponse,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { Store, provideStore } from '@ngrx/store';
import { provideEffects } from '@ngrx/effects';
import { filter, take } from 'rxjs';
import { authInterceptor } from './auth.interceptor';
import { authReducer } from '../store/auth/auth.reducer';
import { AuthEffects } from '../store/auth/auth.effects';
import { AuthActions } from '../store/auth/auth.actions';
import { selectIsLoggedIn, selectToken } from '../store/auth/auth.selectors';
import { clearAuth, saveAuth } from '../services/auth-storage';
import { SignInReturn } from '../services/sign-in-return.service';

// The real store, reducer and AuthEffects, so the order the app runs them in is the order
// the test runs them in: the reducer, then every store subscriber, then the effects.
describe('authInterceptor', () => {
  let http: HttpClient;
  let backend: HttpTestingController;
  let store: Store;

  beforeEach(() => {
    clearAuth();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        provideStore({ auth: authReducer }),
        provideEffects(AuthEffects),
      ],
    });
    spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
    store = TestBed.inject(Store);
  });

  afterEach(() => {
    backend.verify();
    clearAuth();
    // The note of an ended session would send a later spec's sign-in Home.
    sessionStorage.removeItem('auth_ended');
  });

  const authorization = (url: string) =>
    backend.expectOne(url).request.headers.get('Authorization');

  it('signs a request fired the moment registration signs the user in', () => {
    // The navbar and the verification banner both react to selectIsLoggedIn like this.
    store
      .select(selectIsLoggedIn)
      .pipe(filter(Boolean), take(1))
      .subscribe(() => http.get('/api/profile/me').subscribe());

    store.dispatch(AuthActions.registerSuccess({ token: 'fresh-jwt', username: 'Nissa' }));

    expect(authorization('/api/profile/me')).toBe('Bearer fresh-jwt');
  });

  it('signs with the session in the store, not a stale token left in storage', () => {
    store.dispatch(AuthActions.loginSuccess({ token: 'current-jwt', username: 'Nissa' }));
    saveAuth('stale-jwt', 'Someone');

    http.get('/api/decks').subscribe();

    expect(authorization('/api/decks')).toBe('Bearer current-jwt');
  });

  it('sends no token while signed out, even if storage still holds one', () => {
    saveAuth('leftover-jwt', 'Someone');

    http.get('/api/decks').subscribe();

    expect(authorization('/api/decks')).toBeNull();
  });

  it('leaves an Authorization header the caller set itself', () => {
    // A life-counter seat signs as that seat's player, not as whoever holds the device.
    store.dispatch(AuthActions.loginSuccess({ token: 'device-jwt', username: 'Nissa' }));

    http.get('/api/matches', { headers: { Authorization: 'Bearer seat-jwt' } }).subscribe();

    expect(authorization('/api/matches')).toBe('Bearer seat-jwt');
  });

  it('signs the sign-out request with the session it ends, and sends the refresh cookie', () => {
    store.dispatch(AuthActions.loginSuccess({ token: 'ending-jwt', username: 'Nissa' }));

    store.dispatch(AuthActions.logout());

    const request = backend.expectOne('/api/auth/logout').request;
    expect(request.headers.get('Authorization')).toBe('Bearer ending-jwt');
    expect(request.withCredentials).toBeTrue();
  });

  it('sends the sign-out request unsigned when there was no session', () => {
    store.dispatch(AuthActions.logout());

    expect(authorization('/api/auth/logout')).toBeNull();
  });

  describe('when the access token has expired', () => {
    const expired = { status: 401, statusText: 'Unauthorized' };
    const signedIn = () => store.selectSignal(selectIsLoggedIn)();
    const send = (url: string) => {
      const seen: { data?: unknown; error?: HttpErrorResponse; done: boolean } = { done: false };
      http.get(url).subscribe({
        next: (data) => (seen.data = data),
        error: (error: HttpErrorResponse) => (seen.error = error),
        complete: () => (seen.done = true),
      });
      return seen;
    };
    const refresh = (token: string, username = 'Nissa') =>
      backend.expectOne('/api/auth/refresh').flush({ token, username });

    beforeEach(() =>
      store.dispatch(AuthActions.loginSuccess({ token: 'old-jwt', username: 'Nissa' })),
    );

    const passesThrough = (url: string, status: number, headers?: Record<string, string>) => {
      const seen: { error?: HttpErrorResponse } = {};
      http.get(url, { headers }).subscribe({ error: (e: HttpErrorResponse) => (seen.error = e) });
      backend.expectOne(url).flush(null, { status, statusText: 'No' });
      backend.expectNone('/api/auth/refresh');
      expect(seen.error?.status).toBe(status);
      expect(seen.error?.url).toBe(url);
    };

    it('hands any other failure straight to the caller', () => passesThrough('/api/decks', 500));

    it('leaves a 401 on a request that carried its own token to the caller', () =>
      passesThrough('/api/matches', 401, { Authorization: 'Bearer seat-jwt' }));

    it('never refreshes for a 401 from the auth endpoints themselves', () =>
      passesThrough('/api/auth/sessions', 401));

    it('does not refresh for a request sent while signed out', () => {
      store.dispatch(AuthActions.logout());
      backend.expectOne('/api/auth/logout').flush(null);
      passesThrough('/api/decks', 401);
    });

    it('replays the request once with the refreshed token and hands the caller its data', () => {
      const seen = send('/api/storage-locations');
      backend.expectOne('/api/storage-locations').flush(null, expired);
      refresh('new-jwt');

      const replay = backend.expectOne('/api/storage-locations');
      expect(replay.request.headers.get('Authorization')).toBe('Bearer new-jwt');
      replay.flush([{ id: 'a', name: 'Box' }]);

      expect(seen).toEqual({ data: [{ id: 'a', name: 'Box' }], done: true });
      expect(store.selectSignal(selectToken)()).toBe('new-jwt');
    });

    it('hands a second 401 to the caller without refreshing again or signing out', () => {
      const seen = send('/api/profile/me');
      backend.expectOne('/api/profile/me').flush(null, expired);
      refresh('new-jwt');
      backend.expectOne('/api/profile/me').flush(null, expired);

      expect(seen.error?.status).toBe(401);
      expect(seen.error?.url).toBe('/api/profile/me');
      backend.expectNone('/api/auth/refresh');
      backend.expectNone('/api/auth/logout');
      expect(signedIn()).toBeTrue();
    });

    it('shares one refresh between requests that expire together', () => {
      const first = send('/api/decks');
      const second = send('/api/collections');
      backend.expectOne('/api/decks').flush(null, expired);
      backend.expectOne('/api/collections').flush(null, expired);
      refresh('new-jwt');

      for (const url of ['/api/decks', '/api/collections']) {
        const replay = backend.expectOne(url);
        expect(replay.request.headers.get('Authorization')).toBe('Bearer new-jwt');
        replay.flush([url]);
      }
      expect(first.data).toEqual(['/api/decks']);
      expect(second.data).toEqual(['/api/collections']);
    });

    it('replays a request that expires after the refresh finished without refreshing again', () => {
      const early = send('/api/decks');
      const late = send('/api/collections');
      backend.expectOne('/api/decks').flush(null, expired);
      refresh('new-jwt');
      backend.expectOne('/api/decks').flush([]);
      // Sent with the old token; its 401 arrives once the new token is already in place.
      backend.expectOne('/api/collections').flush(null, expired);

      backend.expectNone('/api/auth/refresh');
      const replay = backend.expectOne('/api/collections');
      expect(replay.request.headers.get('Authorization')).toBe('Bearer new-jwt');
      replay.flush(['late']);
      expect(early.done).toBeTrue();
      expect(late.data).toEqual(['late']);
    });

    it('never replays a request as a different account', () => {
      const seen = send('/api/collections');
      store.dispatch(AuthActions.logout());
      backend.expectOne('/api/auth/logout').flush(null);
      store.dispatch(AuthActions.loginSuccess({ token: 'jace-jwt', username: 'Jace' }));
      backend.expectOne('/api/collections').flush(null, expired);

      expect(seen.error?.status).toBe(401);
      backend.expectNone('/api/auth/refresh');
      backend.expectNone('/api/collections');
    });

    it('never replays a request as the account another tab signed the refresh cookie into', () => {
      const seen = send('/api/collections');
      backend.expectOne('/api/collections').flush(null, expired);
      refresh('jace-jwt', 'Jace');

      expect(seen.error?.status).toBe(401);
      expect(seen.error?.url).toBe('/api/collections');
      backend.expectNone('/api/collections');
    });

    for (const [how, end] of [
      [
        'a refused refresh, with another account in storage',
        () => {
          backend.expectOne('/api/collections').flush(null, expired);
          saveAuth('jace-jwt', 'Jace');
          backend.expectOne('/api/auth/refresh').flush(null, expired);
          backend.expectOne('/api/auth/logout').flush(null);
          backend.expectOne('/api/collections').flush(null, expired);
        },
      ],
      [
        "a refresh cookie that is another account's",
        () => {
          backend.expectOne('/api/collections').flush(null, expired);
          refresh('jace-jwt', 'Jace');
        },
      ],
      [
        'a session that changed before the answer',
        () => {
          const first = backend.expectOne('/api/collections');
          store.dispatch(AuthActions.loginSuccess({ token: 'jace-jwt', username: 'Jace' }));
          first.flush(null, expired);
        },
      ],
    ] as const) {
      it('notes whose request was refused: ' + how, () => {
        const ended = spyOn(TestBed.inject(SignInReturn), 'sessionEnded');
        send('/api/collections');
        end();
        expect(ended.calls.allArgs()).toEqual([['Nissa']]);
      });
    }

    it('fails the request instead of completing silently when the session changed during the refresh', () => {
      const seen = send('/api/storage-locations');
      backend.expectOne('/api/storage-locations').flush(null, expired);
      saveAuth('other-tab-jwt', 'Nissa');
      refresh('new-jwt');

      expect(seen.error?.status).toBe(401);
      expect(seen.error?.url).toBe('/api/storage-locations');
      backend.expectNone('/api/storage-locations');
    });

    it('signs out and asks a read once more as a guest when the refresh is refused', () => {
      const seen = send('/api/decks');
      backend.expectOne('/api/decks').flush(null, expired);
      backend.expectOne('/api/auth/refresh').flush(null, expired);

      expect(signedIn()).toBeFalse();
      backend.expectOne('/api/auth/logout').flush(null);
      const again = backend.expectOne('/api/decks');
      expect(again.request.headers.has('Authorization')).toBeFalse();
      again.flush(null, expired);
      expect(seen.error?.status).toBe(401);
      backend.expectNone('/api/auth/refresh');
    });

    it('gives a guest answer to every read the ended session had in flight', () => {
      const first = send('/api/commanders');
      const second = send('/api/users/nissa');
      backend.expectOne('/api/commanders').flush(null, expired);
      backend.expectOne('/api/auth/refresh').flush(null, expired);
      backend.expectOne('/api/auth/logout').flush(null);
      backend.expectOne('/api/commanders').flush(['public']);
      backend.expectOne('/api/users/nissa').flush(null, expired);
      backend.expectOne('/api/users/nissa').flush(['profile']);

      expect(first.data).toEqual(['public']);
      expect(second.data).toEqual(['profile']);
    });

    it('never sends a write again for an ended session', () => {
      let status = 0;
      http
        .post('/api/decks', {})
        .subscribe({ error: (e: HttpErrorResponse) => (status = e.status) });
      backend.expectOne('/api/decks').flush(null, expired);
      backend.expectOne('/api/auth/refresh').flush(null, expired);

      expect(status).toBe(401);
      backend.expectOne('/api/auth/logout').flush(null);
      backend.expectNone('/api/decks');
    });

    it('keeps the session when the refresh fails for another reason', () => {
      const seen = send('/api/decks');
      backend.expectOne('/api/decks').flush(null, expired);
      backend
        .expectOne('/api/auth/refresh')
        .flush(null, { status: 503, statusText: 'Service Unavailable' });

      expect(seen.error?.status).toBe(503);
      expect(signedIn()).toBeTrue();
      backend.expectNone('/api/auth/logout');
    });
  });
});
