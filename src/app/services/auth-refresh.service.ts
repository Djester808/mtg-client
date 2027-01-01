import {
  cookieAccount,
  noteCookie,
  ownerOf,
  remembers,
  saveAuth,
  storedAuth,
} from './auth-storage';
import { Injectable } from '@angular/core';
import { HttpBackend, HttpClient } from '@angular/common/http';
import { Store } from '@ngrx/store';
import { NEVER, Observable, finalize, of, shareReplay, switchMap, filter, tap } from 'rxjs';
import { AuthActions } from '../store/auth/auth.actions';
import { AccountSwitch } from './account-switch.service';
import { OwnerDraftsService } from './owner-drafts.service';

interface RefreshedSession {
  token: string;
  username: string;
}

/** One refresh for concurrent expired requests; the HttpOnly cookie never enters JavaScript. */
@Injectable({ providedIn: 'root' })
export class AuthRefreshService {
  private readonly http: HttpClient;
  private pending: Observable<RefreshedSession> | null = null;
  constructor(
    backend: HttpBackend,
    private store: Store,
    private page: OwnerDraftsService,
    private accountSwitch: AccountSwitch,
  ) {
    this.http = new HttpClient(backend);
  }
  refresh(): Observable<RefreshedSession> {
    if (!this.pending) {
      const startingToken = storedAuth('auth_token');
      const asked = this.page.owner();
      this.pending = this.http
        .post<RefreshedSession>(
          '/api/auth/refresh',
          { rememberMe: remembers(cookieAccount(), asked) },
          { withCredentials: true },
        )
        .pipe(
          // The answer set the cookie, whether or not this page still wants it.
          tap((session) => noteCookie(session.token)),
          // Not after another sign-in, nor after this page signed out or changed account.
          filter(() => storedAuth('auth_token') === startingToken && this.page.owner() === asked),
          switchMap((session) => {
            const account = ownerOf(() => session.token);
            saveAuth(session.token, session.username, remembers(account, asked));
            // The cookie is another account's by now. The page starts again, and nothing
            // that waits here is answered: so nothing of this page is replayed as theirs.
            if (asked && account && asked !== account) {
              this.accountSwitch.leave(session.username);
              return NEVER;
            }
            this.store.dispatch(AuthActions.restoreSession());
            return of(session);
          }),
          finalize(() => {
            this.pending = null;
          }),
          shareReplay({ bufferSize: 1, refCount: false }),
        );
    }
    return this.pending;
  }
}
