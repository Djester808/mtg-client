import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { Store, provideStore } from '@ngrx/store';
import { provideEffects } from '@ngrx/effects';
import { filter, take } from 'rxjs';
import { authInterceptor } from './auth.interceptor';
import { authReducer } from '../store/auth/auth.reducer';
import { AuthEffects } from '../store/auth/auth.effects';
import { AuthActions } from '../store/auth/auth.actions';
import { selectIsLoggedIn } from '../store/auth/auth.selectors';
import { clearAuth, saveAuth } from '../services/auth-storage';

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
});
