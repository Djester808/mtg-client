import { HttpErrorResponse, HttpInterceptorFn, HttpRequest } from '@angular/common/http';
import { inject, untracked } from '@angular/core';
import { Store } from '@ngrx/store';
import { catchError, of, switchMap, throwError, throwIfEmpty } from 'rxjs';
import { AuthActions } from '../store/auth/auth.actions';
import { selectToken, selectUsername } from '../store/auth/auth.selectors';
import { AuthRefreshService } from '../services/auth-refresh.service';
import { SignInReturn } from '../services/sign-in-return.service';
import { ownerOf } from '../services/auth-storage';

const signed = (request: HttpRequest<unknown>, token: string) =>
  request.clone({ setHeaders: { Authorization: `Bearer ${token}` } });

/**
 * Signs each request with the store's session. A 401 on an expired access token is replayed
 * exactly once with a fresh token, and only for the account that sent it (#111, #430). A read
 * whose session is over is asked once more as a guest (#1168).
 */
export const authInterceptor: HttpInterceptorFn = (request, next) => {
  const store = inject(Store);
  const refresh = inject(AuthRefreshService);
  const signInReturn = inject(SignInReturn);
  // The store, not storage: subscribers to the store run on sign-in before AuthEffects
  // persists the token, so a request they fire would otherwise go out unsigned (#284).
  // restoreSession fills the store from storage at boot. Untracked, so a request sent from
  // inside a computed or effect does not make it re-run whenever the session changes.
  const session = () => ({
    token: untracked(store.selectSignal(selectToken)),
    user: untracked(store.selectSignal(selectUsername)),
  });
  const sent = session();
  const ownAuthorization = request.headers.has('Authorization');
  const req = sent.token && !ownAuthorization ? signed(request, sent.token) : request;
  return next(req).pipe(
    catchError((error) => {
      if (
        !(error instanceof HttpErrorResponse) ||
        error.status !== 401 ||
        !sent.token ||
        ownAuthorization ||
        req.url.includes('/auth/')
      )
        return throwError(() => error);
      const now = session();
      // The session is over. A read a guest may do must not ask them to sign in.
      const read = request.method === 'GET';
      if (!now.token && read) return next(request);
      // Never replay one account's request as another's. Nor is its sign-in the other's.
      const another = () => {
        signInReturn.sessionEnded(sent.user);
        return throwError(() => error);
      };
      if (now.user !== sent.user) return another();
      // Another request already refreshed while this one was in flight: replay, don't rotate again.
      if (now.token !== sent.token) return next(signed(request, now.token!));
      return refresh.refresh().pipe(
        catchError((failure) => {
          if (!(failure instanceof HttpErrorResponse && failure.status === 401))
            return throwError(() => failure);
          // One refusal reaches every waiting request. Only a page that still shows the sender
          // signs out.
          const shows = session().token;
          if (shows && ownerOf(() => shows) === ownerOf(() => sent.token))
            store.dispatch(AuthActions.logout(true, sent.user ?? undefined));
          // null: ask again as a guest.
          return read ? of(null) : throwError(() => failure);
        }),
        // The refresh yields nothing when the session changed under it: fail, never go silent.
        throwIfEmpty(() => error),
        // The refresh cookie is shared by every tab, so it can belong to another account by now.
        // `next`, not the full chain: a second 401 reaches the caller instead of refreshing again.
        switchMap((renewed) => {
          if (!renewed) return next(request);
          return renewed.username === sent.user ? next(signed(request, renewed.token)) : another();
        }),
      );
    }),
  );
};
