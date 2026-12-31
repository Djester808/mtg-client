import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideMockActions } from '@ngrx/effects/testing';
import { provideRouter, Router } from '@angular/router';
import { Observable, Subject, of, throwError } from 'rxjs';
import { HttpErrorResponse, HttpRequest } from '@angular/common/http';
import { ROOT_EFFECTS_INIT } from '@ngrx/effects';
import { clearAuth, saveAuth } from '../../services/auth-storage';
import { AuthEffects } from './auth.effects';
import { AuthActions } from './auth.actions';
import { AuthService } from '../../services/auth.service';
import { OfflineReadCache } from '../../services/offline-read-cache.service';

describe('AuthEffects', () => {
  let actions$: Observable<unknown>;
  let auth: jasmine.SpyObj<AuthService>;

  beforeEach(() => {
    auth = jasmine.createSpyObj('AuthService', ['login', 'register', 'logout']);

    auth.logout.and.returnValue(of(undefined));
    TestBed.configureTestingModule({
      providers: [
        AuthEffects,
        provideRouter([]),
        provideMockActions(() => actions$),
        { provide: AuthService, useValue: auth },
      ],
    });

    spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
  });

  it('ignores a pending login after logout', () => {
    const input = new Subject<any>(),
      response = new Subject<any>();
    actions$ = input;
    auth.login.and.returnValue(response);
    const received: unknown[] = [];
    const sub = TestBed.inject(AuthEffects).login$.subscribe((action) => received.push(action));
    input.next(AuthActions.login({ username: 'old', password: 'password' }));
    input.next(AuthActions.logout());
    response.next({ token: 'stale', username: 'old' });
    expect(received).toEqual([]);
    sub.unsubscribe();
  });
  it('stores the username the server returned, not the one that was typed', (done) => {
    // Login accepts a username OR an email address. Echoing the request put people's email
    // addresses in the navbar, into the avatar's colour hash, and into every /u/:username
    // link built from the store — where it 404s, because no profile is keyed on an email.
    auth.login.and.returnValue(of({ token: 'jwt', username: 'TestUser' }));
    actions$ = of(AuthActions.login({ username: 'tester@example.test', password: 'pw' }));

    TestBed.inject(AuthEffects).login$.subscribe((action) => {
      expect(action).toEqual(AuthActions.loginSuccess({ token: 'jwt', username: 'TestUser' }));
      done();
    });
  });

  it('keeps a session-only sign-in out of persistent storage', (done) => {
    actions$ = of(
      AuthActions.loginSuccess({
        token: 'session-jwt',
        username: 'SessionUser',
        rememberMe: false,
      }),
    );
    TestBed.inject(AuthEffects).persistOnSuccess$.subscribe(() => {
      expect(localStorage.getItem('auth_token')).toBeNull();
      expect(sessionStorage.getItem('auth_token')).toBe('session-jwt');
      sessionStorage.clear();
      done();
    });
  });
  it('does the same on register', (done) => {
    auth.register.and.returnValue(of({ token: 'jwt', username: 'Nissa' }));
    actions$ = of(
      AuthActions.register({ username: 'nissa', email: 'n@example.com', password: 'pw' }),
    );

    TestBed.inject(AuthEffects).register$.subscribe((action) => {
      expect(action).toEqual(AuthActions.registerSuccess({ token: 'jwt', username: 'Nissa' }));
      done();
    });
  });

  it('reports a failed login as a failure action rather than throwing', (done) => {
    auth.login.and.returnValue(
      throwError(
        () =>
          new HttpErrorResponse({
            status: 401,
            error: { detail: 'Invalid credentials' },
          }),
      ),
    );
    actions$ = of(AuthActions.login({ username: 'nobody', password: 'pw' }));

    TestBed.inject(AuthEffects).login$.subscribe((action) => {
      expect(action).toEqual(AuthActions.loginFailure({ error: 'Invalid credentials' }));
      done();
    });
  });

  it('still signs out locally when the server sign-out fails, without an uncaught error', fakeAsync(() => {
    localStorage.setItem('auth_token', 'ending-jwt');
    auth.logout.and.returnValue(throwError(() => new HttpErrorResponse({ status: 500 })));
    actions$ = of(AuthActions.logout());

    TestBed.inject(AuthEffects).clearOnLogout$.subscribe();

    expect(auth.logout).toHaveBeenCalledWith('ending-jwt');
    expect(() => tick()).not.toThrow();
    expect(localStorage.getItem('auth_token')).toBeNull();
  }));

  // Kept filters go with the session, and with a change of account (MtgEngine#1081).
  for (const [name, action] of [
    ['sign-out', AuthActions.logout()],
    ['sign-in', AuthActions.loginSuccess({ token: 'jwt', username: 'Bob' })],
  ] as const)
    it(`drops the kept filters on ${name}`, fakeAsync(() => {
      auth.logout.and.returnValue(of(undefined));
      sessionStorage.setItem('compleat.filters.v1.ann.binder.b1', '{"query":"elf"}');
      actions$ = of(action);
      const effects = TestBed.inject(AuthEffects);

      const effect: Observable<unknown> =
        name === 'sign-out' ? effects.clearOnLogout$ : effects.persistOnSuccess$;
      effect.subscribe();
      tick();

      expect(sessionStorage.getItem('compleat.filters.v1.ann.binder.b1')).toBeNull();
      clearAuth();
    }));

  describe('offline copy', () => {
    const lists = new HttpRequest('GET', '/api/collections');
    const settle = () => new Promise((resolve) => setTimeout(resolve, 50));
    let cache: OfflineReadCache;
    // An IndexedDB mutant that never settles fails here rather than hanging to StrykerJS's
    // timeout, which restarts Karma (offline-read.interceptor.spec.ts). A loaded machine has
    // taken over 2.5 s to open the database, so the limit is 10 s.
    let usual = 0;
    beforeAll(() => {
      usual = jasmine.DEFAULT_TIMEOUT_INTERVAL;
      jasmine.DEFAULT_TIMEOUT_INTERVAL = 10_000;
    });
    afterAll(() => (jasmine.DEFAULT_TIMEOUT_INTERVAL = usual));

    beforeEach(async () => {
      cache = TestBed.inject(OfflineReadCache);
      await cache.put('alice', lists, ['c1']);
    });
    afterEach(() => clearAuth());

    it('forgets the saved offline lists on sign-out', async () => {
      actions$ = of(AuthActions.logout());

      TestBed.inject(AuthEffects).clearOnLogout$.subscribe();
      await settle();

      expect(await cache.get('alice', lists)).toBeNull();
    });

    it('forgets them at start-up when no session is restored ("don\'t remember me")', async () => {
      clearAuth();
      actions$ = of({ type: ROOT_EFFECTS_INIT });

      TestBed.inject(AuthEffects).clearWithoutSession$.subscribe();
      await settle();

      expect(await cache.get('alice', lists)).toBeNull();
    });

    it('keeps them at start-up when a session is restored', async () => {
      saveAuth('jwt', 'alice', false);
      actions$ = of({ type: ROOT_EFFECTS_INIT });

      TestBed.inject(AuthEffects).clearWithoutSession$.subscribe();
      await settle();

      expect((await cache.get('alice', lists))?.body).toEqual(['c1']);
    });
  });

  it('persists the server username so a restored session is not stale', (done) => {
    auth.login.and.returnValue(of({ token: 'jwt', username: 'TestUser' }));
    actions$ = of(AuthActions.loginSuccess({ token: 'jwt', username: 'TestUser' }));

    TestBed.inject(AuthEffects).persistOnSuccess$.subscribe(() => {
      expect(localStorage.getItem('auth_username')).toBe('TestUser');
      localStorage.removeItem('auth_username');
      localStorage.removeItem('auth_token');
      done();
    });
  });
});
