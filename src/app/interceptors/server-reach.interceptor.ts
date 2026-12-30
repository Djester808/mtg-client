import { HttpErrorResponse, HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { tap } from 'rxjs';
import { OfflineNoticeService } from '../shared/offline-notice.service';
import { neverReachedApi } from '../utils/http-error.utils';

/**
 * Whether the API can be reached, from what every API request actually got back
 * (MtgEngine#444). A request that never reached it (status 0, or a proxy's or gateway's 5xx
 * standing in for a stopped API: `neverReachedApi`) raises the status line, so the
 * controls that need the server turn off even when the device reports itself online; any
 * answer the server gave (including an error) takes the line down again.
 *
 * It sits inside the offline-read interceptor, so it sees the network's answer before a saved
 * copy stands in for it: a read served from the cache is not mistaken for the server being back.
 */
export const serverReachInterceptor: HttpInterceptorFn = (request, next) => {
  if (!request.url.startsWith('/api/')) return next(request);
  const notice = inject(OfflineNoticeService);
  return next(request).pipe(
    tap({
      next: (event) => {
        if (event instanceof HttpResponse) notice.reachedServer();
      },
      error: (error: unknown) => {
        if (!(error instanceof HttpErrorResponse)) return;
        if (neverReachedApi(error)) notice.serverUnreachable();
        else notice.reachedServer();
      },
    }),
  );
};
