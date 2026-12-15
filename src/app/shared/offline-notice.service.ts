import { DOCUMENT } from '@angular/common';
import { DestroyRef, inject, Injectable } from '@angular/core';
import { ToastService } from '../services/toast.service';

/**
 * Says so while the device has no connection, because nothing else does: a save that cannot
 * reach the server otherwise looks exactly like one that worked until the page is reloaded.
 *
 * The notice is the shell's status line under the navbar (ToastService.status), not a toast:
 * it lasts as long as the connection is gone, and a persistent toast covered the page header
 * on a phone for all of that time (MtgEngine#152). When the connection returns the line goes
 * and a short "Back online." toast says why.
 */
@Injectable({ providedIn: 'root' })
export class OfflineNoticeService {
  private readonly toasts = inject(ToastService);
  private readonly window = inject(DOCUMENT).defaultView;
  private readonly destroyRef = inject(DestroyRef);

  watch(): void {
    const win = this.window;
    if (!win) return;
    const offline = () => this.wentOffline();
    const online = () => this.cameBack();
    win.addEventListener('offline', offline);
    win.addEventListener('online', online);
    this.destroyRef.onDestroy(() => {
      win.removeEventListener('offline', offline);
      win.removeEventListener('online', online);
    });
    if (!win.navigator.onLine) this.wentOffline();
  }

  /**
   * A saved copy of the user's lists is on screen instead of a live one (#152): the notice
   * says so, with the time it was saved, so nobody mistakes it for current counts. It says
   * "offline" only when the device is; otherwise the server is what could not be reached.
   */
  showingSaved(savedAt: number): void {
    const time = new Date(savedAt).toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
    // mutation-gate equivalent `this.window.navigator`: a browser always has its window
    const why =
      this.window?.navigator.onLine === false ? 'You’re offline.' : 'Can’t reach the server.';
    this.toasts.setStatus(`${why} Showing lists saved ${time}. Changes won’t save.`);
  }

  /**
   * A request just got an answer from the server. When the server was all that was down, no
   * `online` event will ever come, so this is what takes the notice away.
   */
  reachedServer(): void {
    this.cameBack();
  }

  private wentOffline(): void {
    if (this.toasts.status() !== null) return;
    this.toasts.setStatus('You’re offline. Changes won’t save until you reconnect.');
  }

  private cameBack(): void {
    if (this.toasts.status() === null) return;
    this.toasts.setStatus(null);
    this.toasts.show('Back online.', 'success');
  }
}
