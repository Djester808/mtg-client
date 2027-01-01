import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { AuthActions } from '../store/auth/auth.actions';
import { AccountSwitch } from './account-switch.service';
import { clearAuth, saveAuth } from './auth-storage';
import { AuthRefreshService } from './auth-refresh.service';

describe('AuthRefreshService', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [provideMockStore()],
    }),
  );
  afterEach(() => {
    localStorage.removeItem('auth_token');
    localStorage.removeItem('auth_username');
  });
  it('does not restore a session after logout or replace a newer login', () => {
    const api = TestBed.inject(AuthRefreshService),
      http = TestBed.inject(HttpTestingController);
    saveAuth('old', 'Old');
    let replies = 0;
    api.refresh().subscribe(() => replies++);
    clearAuth();
    http.expectOne('/api/auth/refresh').flush({ token: 'stale', username: 'Old' });
    expect(localStorage.getItem('auth_token')).toBeNull();
    saveAuth('old', 'Old');
    api.refresh().subscribe(() => replies++);
    saveAuth('new-login', 'New');
    http.expectOne('/api/auth/refresh').flush({ token: 'stale', username: 'Old' });
    expect(localStorage.getItem('auth_token')).toBe('new-login');
    expect(replies).toBe(0);
    http.verify();
  });
  it('shares one refresh across concurrent requests and keeps the refresh cookie out of JavaScript', () => {
    const api = TestBed.inject(AuthRefreshService),
      http = TestBed.inject(HttpTestingController);
    let replies = 0;
    api.refresh().subscribe(() => replies++);
    api.refresh().subscribe(() => replies++);
    const request = http.expectOne('/api/auth/refresh');
    expect(request.request.withCredentials).toBeTrue();
    request.flush({ token: 'replacement', username: 'Nissa' });
    expect(replies).toBe(2);
    expect(localStorage.getItem('auth_token')).toBe('replacement');
    api.refresh().subscribe();
    http.expectOne('/api/auth/refresh').flush({ token: 'next', username: 'Nissa' });
    http.verify();
  });

  describe('with the page signed in as Ann', () => {
    const jwt = (sub: string, n = '') => 'x.' + btoa(JSON.stringify({ sub })) + '.x' + n;
    let api: AuthRefreshService;
    let http: HttpTestingController;
    let leave: jasmine.Spy;
    let dispatch: jasmine.Spy;

    beforeEach(() => {
      TestBed.inject(MockStore).setState({ auth: { token: jwt('ann'), username: 'Ann' } });
      leave = spyOn(TestBed.inject(AccountSwitch), 'leave');
      dispatch = spyOn(TestBed.inject(MockStore), 'dispatch');
      api = TestBed.inject(AuthRefreshService);
      http = TestBed.inject(HttpTestingController);
    });
    afterEach(() => {
      localStorage.clear();
      sessionStorage.clear();
      http.verify();
    });

    it('takes the page away, and answers nothing, when the cookie is another account’s', () => {
      saveAuth(jwt('bob'), 'Bob'); // the second tab signed Bob in, to be remembered
      let heard = 0;
      const listen = { next: () => heard++, error: () => heard++, complete: () => heard++ };
      api.refresh().subscribe(listen);
      http.expectOne('/api/auth/refresh').flush({ token: jwt('bob'), username: 'Bob' });

      expect(leave).toHaveBeenCalledOnceWith('Bob');
      expect(localStorage.getItem('auth_token')).toBe(jwt('bob'));
      // The store never shows Bob over Ann's lists.
      expect(dispatch).not.toHaveBeenCalled();
      // A later request waits too: a second rotation could sign Bob out.
      api.refresh().subscribe(listen);
      http.expectNone('/api/auth/refresh');
      expect(heard).toBe(0);
    });

    it('drops an answer that arrives after this page signed out', () => {
      saveAuth(jwt('bob'), 'Bob'); // another tab's account stays in storage after our sign-out
      let heard = 0;
      api.refresh().subscribe(() => heard++);
      const request = http.expectOne('/api/auth/refresh');
      TestBed.inject(MockStore).setState({ auth: { token: null, username: null } });
      request.flush({ token: jwt('bob', '2'), username: 'Bob' });

      expect(heard).toBe(0);
      expect(dispatch).not.toHaveBeenCalled();
      expect(leave).not.toHaveBeenCalled();
      expect(localStorage.getItem('auth_token')).toBe(jwt('bob'));
    });

    it('notes whose cookie a dropped answer set', () => {
      saveAuth(jwt('ann'), 'Ann');
      api.refresh().subscribe();
      const request = http.expectOne('/api/auth/refresh');
      saveAuth(jwt('bob'), 'Bob'); // another tab signed in meanwhile
      request.flush({ token: jwt('ann', '2'), username: 'Ann' });

      expect(localStorage.getItem('auth_token')).toBe(jwt('bob'));
      expect(localStorage.getItem('auth_cookie_account')).toBe('ann');
    });

    it('does not turn Remember me on for the other account', () => {
      // The second tab signed Bob in without Remember me: nothing of his is in shared storage.
      localStorage.setItem('auth_cookie_account', 'bob');
      api.refresh().subscribe();
      const request = http.expectOne('/api/auth/refresh');
      expect(request.request.body).toEqual({ rememberMe: false });
      request.flush({ token: jwt('bob', '2'), username: 'Bob' });

      expect(localStorage.getItem('auth_token')).toBeNull();
      expect(sessionStorage.getItem('auth_token')).toBe(jwt('bob', '2'));
      expect(leave).toHaveBeenCalledOnceWith('Bob');
    });

    it('renews in place for the same account', () => {
      saveAuth(jwt('ann'), 'Ann');
      let token = '';
      api.refresh().subscribe((session) => (token = session.token));
      http.expectOne('/api/auth/refresh').flush({ token: jwt('ann', '2'), username: 'Ann' });

      expect(token).toBe(jwt('ann', '2'));
      expect(dispatch).toHaveBeenCalledOnceWith(AuthActions.restoreSession());
      expect(leave).not.toHaveBeenCalled();
    });

    it('leaves the other account signed in past its tab, from a tab that does not remember', () => {
      saveAuth(jwt('ann'), 'Ann', false);
      // The second tab signed Bob in, to be remembered: his cookie, his token.
      localStorage.setItem('auth_token', jwt('bob'));
      localStorage.setItem('auth_username', 'Bob');
      localStorage.setItem('auth_cookie_account', 'bob');
      api.refresh().subscribe();
      const request = http.expectOne('/api/auth/refresh');
      expect(request.request.body).toEqual({ rememberMe: true });
      request.flush({ token: jwt('bob', '2'), username: 'Bob' });

      expect(localStorage.getItem('auth_token')).toBe(jwt('bob', '2'));
      expect(sessionStorage.getItem('auth_token')).toBeNull();
    });
  });
});
