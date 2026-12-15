import { DOCUMENT } from '@angular/common';
import { DestroyRef, inject, Injectable } from '@angular/core';
import { ToastService } from '../services/toast.service';

/**
 * Says so while the device has no connection, because nothing else does: a save that cannot
 * reach the server otherwise looks exactly like one that worked until the page is reloaded.
 *
 * The notice is a persistent toast in the shared stack rather than a second banner, so the app
 * keeps one place where status messages appear. It stays until the connection returns, then
 * gives way to a short "Back online."
 */
@Injectable({ providedIn: 'root' })
export class OfflineNoticeService {
  private readonly toasts = inject(ToastService);
  private readonly window = inject(DOCUMENT).defaultView;
  private readonly destroyRef = inject(DestroyRef);
  /** The id of the offline toast while it is up. */
  private notice: number | null = null;
  /** The text of the notice while it is up, so a repeat does not flash it. */
  private message: string | null = null;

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
   * says so, with the time it was saved, so nobody mistakes it for current counts.
   */
  showingSaved(savedAt: number): void {
    const time = new Date(savedAt).toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
    this.replace(`You’re offline. Showing lists saved ${time}. Changes won’t save.`);
  }

  private wentOffline(): void {
    if (this.notice !== null) return;
    this.replace('You’re offline. Changes won’t save until you reconnect.');
  }

  private replace(message: string): void {
    if (this.notice !== null && this.message === message) return;
    if (this.notice !== null) this.toasts.dismiss(this.notice);
    this.notice = this.toasts.show(message, 'warn', 0);
    this.message = message;
  }

  private cameBack(): void {
    if (this.notice === null) return;
    this.toasts.dismiss(this.notice);
    this.notice = null;
    this.toasts.show('Back online.', 'success');
  }
}
