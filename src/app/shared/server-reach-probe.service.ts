import { HttpBackend, HttpClient, HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, inject, Injectable } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import {
  catchError,
  defer,
  EMPTY,
  finalize,
  fromEvent,
  merge,
  Observable,
  of,
  retry,
  startWith,
  switchMap,
  take,
  throwError,
  timeout,
  timer,
} from 'rxjs';
import { neverReachedApi } from '../utils/http-error.utils';
import { OfflineNoticeService } from './offline-notice.service';

/**
 * One check for the shell (MtgEngine#444, #1110). A visibility change or a real API
 * answer cancels both the wait and any pending request. Only the wait listens for a
 * press or an online event: either interrupts it, and a running check serves both.
 */
@Injectable({ providedIn: 'root' })
export class ServerReachProbe {
  private readonly notice = inject(OfflineNoticeService);
  private readonly away = toObservable(this.notice.unreachable);
  private readonly destroyRef = inject(DestroyRef);
  // Anonymous, in-memory rules metadata. Skip auth (a 401 must never refresh the
  // session), and revalidate even within the endpoint's one-hour cache lifetime.
  private readonly http = new HttpClient(inject(HttpBackend));

  start(): void {
    this.away
      .pipe(
        switchMap((away) =>
          away
            ? merge(fromEvent(document, 'visibilitychange'), fromEvent(window, 'offline')).pipe(
                startWith(null),
                switchMap((shown) => (document.hidden ? EMPTY : this.poll(!!shown))),
              )
            : EMPTY,
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => this.notice.reachedServer());
  }

  private wait(attempt: number) {
    const delay = Math.min(5000 * 2 ** attempt, 30000);
    return merge(
      fromEvent(window, 'online'),
      this.notice.retry,
      navigator.onLine ? timer(Math.round(delay * (0.9 + Math.random() * 0.2))) : EMPTY,
    ).pipe(take(1));
  }

  private poll(now: boolean) {
    const check = defer(() => {
      this.notice.checking.set(true);
      return this.http.get('/api/rules/meta', { headers: { 'Cache-Control': 'no-cache' } }).pipe(
        timeout(10000),
        catchError((error) =>
          error instanceof HttpErrorResponse && !neverReachedApi(error)
            ? of(null)
            : throwError(() => error),
        ),
        finalize(() => this.notice.checking.set(false)),
      );
    });
    const start: Observable<unknown> = now && navigator.onLine ? of(null) : this.wait(0);
    return start.pipe(
      switchMap(() => check.pipe(retry({ delay: (_, attempt) => this.wait(attempt) }))),
    );
  }
}
