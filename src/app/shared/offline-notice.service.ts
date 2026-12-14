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

  private wentOffline(): void {
    if (this.notice !== null) return;
    this.notice = this.toasts.show(
      'You’re offline. Changes won’t save until you reconnect.',
      'warn',
      0,
    );
  }

  private cameBack(): void {
    if (this.notice === null) return;
    this.toasts.dismiss(this.notice);
    this.notice = null;
    this.toasts.show('Back online.', 'success');
  }
}
