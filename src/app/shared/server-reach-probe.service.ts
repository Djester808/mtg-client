import { DOCUMENT } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { DestroyRef, inject, Injectable } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { catchError, EMPTY, exhaustMap, filter, switchMap, timer } from 'rxjs';
import { OfflineNoticeService } from './offline-notice.service';

/**
 * Brings the app back by itself when a server that could not be reached answers again
 * (MtgEngine#444). The status line comes down only on an answer from the server, and while it
 * is up every control that would ask the server is off, so a user left on a screen had no way
 * to send one: the line stayed up, and the screen read-only, after the server was back.
 *
 * While the line is up and the device says it is online (the server was the problem), it asks
 * the server for the account every {@link ServerReachProbe.EVERY_MS}. The answer goes through
 * the server-reach interceptor like any other, and a 2xx there takes the line down, which
 * stops the asking. A device that is offline is left to the browser's `online` event.
 */
@Injectable({ providedIn: 'root' })
export class ServerReachProbe {
  static readonly EVERY_MS = 10_000;
  private readonly http = inject(HttpClient);
  private readonly offline = toObservable(inject(OfflineNoticeService).offline);
  private readonly window = inject(DOCUMENT).defaultView;
  private readonly destroyRef = inject(DestroyRef);

  start(): void {
    this.offline
      .pipe(
        switchMap((off) =>
          off ? timer(ServerReachProbe.EVERY_MS, ServerReachProbe.EVERY_MS) : EMPTY,
        ),
        filter(() => this.window?.navigator.onLine !== false),
        // One question at a time: a slow answer is not asked again over the top of itself.
        exhaustMap(() => this.http.get('/api/account').pipe(catchError(() => EMPTY))),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
  }
}
