import { HttpErrorResponse, HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { inject, untracked } from '@angular/core';
import { Store } from '@ngrx/store';
import { catchError, from, mergeMap, tap, throwError } from 'rxjs';
import { isCacheableRead, OfflineReadCache } from '../services/offline-read-cache.service';
import { OfflineNoticeService } from '../shared/offline-notice.service';
import { selectUsername } from '../store/auth/auth.selectors';

/**
 * Network first for the signed-in user's collection and deck reads: every good response is
 * saved, and when the request cannot reach the server at all (status 0) the saved copy is
 * served instead and the offline notice says how old it is (#152). Signed-out requests,
 * writes and server errors pass through untouched, so a write offline still fails.
 */
export const offlineReadInterceptor: HttpInterceptorFn = (request, next) => {
  const owner = untracked(inject(Store).selectSignal(selectUsername));
  if (!owner || !isCacheableRead(request)) return next(request);
  const cache = inject(OfflineReadCache);
  const notice = inject(OfflineNoticeService);
  const url = request.urlWithParams;
  return next(request).pipe(
    tap((event) => {
      if (event instanceof HttpResponse && event.ok) void cache.put(owner, url, event.body);
    }),
    catchError((error) => {
      if (!(error instanceof HttpErrorResponse) || error.status !== 0)
        return throwError(() => error);
      return from(cache.get(owner, url)).pipe(
        mergeMap((saved) => {
          if (!saved) return throwError(() => error);
          notice.showingSaved(saved.savedAt);
          return [new HttpResponse({ body: saved.body, status: 200, url })];
        }),
      );
    }),
  );
};
