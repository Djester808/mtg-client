import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject, untracked } from '@angular/core';
import { Store } from '@ngrx/store';
import { catchError, switchMap, throwError } from 'rxjs';
import { AuthActions } from '../store/auth/auth.actions';
import { selectToken } from '../store/auth/auth.selectors';
import { AuthRefreshService } from '../services/auth-refresh.service';

export const authInterceptor: HttpInterceptorFn = (request, next) => {
  const store = inject(Store);
  const refresh = inject(AuthRefreshService);
  // The store, not storage: subscribers to the store run on sign-in before AuthEffects
  // persists the token, so a request they fire would otherwise go out unsigned (#284).
  // restoreSession fills the store from storage at boot. Untracked, so a request sent from
  // inside a computed or effect does not make it re-run whenever the session changes.
  const token = untracked(store.selectSignal(selectToken));
  const ownAuthorization = request.headers.has('Authorization');
  const req =
    token && !ownAuthorization
      ? request.clone({ setHeaders: { Authorization: `Bearer ${token}` } })
      : request;
  return next(req).pipe(
    catchError((error) => {
      if (
        !(error instanceof HttpErrorResponse) ||
        error.status !== 401 ||
        !token ||
        ownAuthorization ||
        req.url.includes('/auth/')
      )
        return throwError(() => error);
      return refresh.refresh().pipe(
        switchMap((session) =>
          next(request.clone({ setHeaders: { Authorization: `Bearer ${session.token}` } })),
        ),
        catchError((failure) => {
          if (failure instanceof HttpErrorResponse && failure.status === 401)
            store.dispatch(AuthActions.logout());
          return throwError(() => failure);
        }),
      );
    }),
  );
};
