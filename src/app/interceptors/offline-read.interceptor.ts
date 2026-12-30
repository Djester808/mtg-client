import { HttpErrorResponse, HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { inject, untracked } from '@angular/core';
import { Store } from '@ngrx/store';
import { catchError, from, mergeMap, tap, throwError } from 'rxjs';
import { isCacheableRead, OfflineReadCache } from '../services/offline-read-cache.service';
import { OfflineNoticeService } from '../shared/offline-notice.service';
import { selectUsername } from '../store/auth/auth.selectors';
import { neverReachedApi } from '../utils/http-error.utils';

/**
 * Network first for the signed-in user's collection and deck reads: every good response is
 * saved, and when the request cannot reach the server at all (`neverReachedApi`: status 0,
 * or a proxy's 5xx in front of a stopped API) the saved copy is
 * served instead and the offline notice says how old it is (#152). Signed-out requests,
 * writes and server errors pass through untouched, so a write offline still fails.
 *
 * A response is saved only for the user who asked for it, in the session it was asked in: one
 * that lands after sign-out (or after another user signed in) is dropped.
 */
export const offlineReadInterceptor: HttpInterceptorFn = (request, next) => {
  const username = inject(Store).selectSignal(selectUsername);
  const owner = untracked(username);
  if (!owner || !isCacheableRead(request)) return next(request);
  const cache = inject(OfflineReadCache);
  const notice = inject(OfflineNoticeService);
  const generation = cache.generation;
  return next(request).pipe(
    tap((event) => {
      // Only a 2xx arrives here as a response; anything else is an error, below. The
      // server-reach interceptor, inside this one, has already taken the notice down.
      if (!(event instanceof HttpResponse)) return;
      if (untracked(username) === owner) void cache.put(owner, request, event.body, generation);
    }),
    catchError((error) => {
      if (!(error instanceof HttpErrorResponse) || !neverReachedApi(error))
        return throwError(() => error);
      return from(cache.get(owner, request)).pipe(
        mergeMap((saved) => {
          // One broken read beside a server that answers: the page says it did not load.
          if (!saved || notice.answeringElsewhere()) return throwError(() => error);
          notice.showingSaved(saved.savedAt);
          return [new HttpResponse({ body: saved.body, status: 200, url: request.urlWithParams })];
        }),
      );
    }),
  );
};
