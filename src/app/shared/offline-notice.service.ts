import { DOCUMENT } from '@angular/common';
import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { ToastService } from '../services/toast.service';

/** The shell status line and controls share one offline state, including server outages. */
@Injectable({ providedIn: 'root' })
export class OfflineNoticeService {
  private readonly toasts = inject(ToastService);
  readonly offline = computed(() => this.toasts.status() !== null);
  private readonly window = inject(DOCUMENT).defaultView;
  private readonly destroyRef = inject(DestroyRef);
  private readonly held = signal(false);
  private readonly answer = signal(false);

  /** A saved copy is on screen: the line stays, and controls stay off, until it is let go. */
  readonly holding = this.held.asReadonly();
  /** The server, or the network, came back while the line was held. */
  readonly answered = this.answer.asReadonly();

  /** True when a page that arrives now cannot have come from the server. */
  cutOff(): boolean {
    return this.toasts.status() !== null && !this.answer();
  }

  /** The rows on screen are a saved copy: writing from their counts would undo newer ones. */
  hold(): void {
    this.held.set(true);
  }

  /** A page was really read, or the saved rows left the screen. */
  release(): void {
    if (!this.held()) return;
    this.held.set(false);
    if (this.answer()) this.cameBack();
  }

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
    this.answer.set(false);
    // No-break spaces keep the date and time on one line: "Dec 16, 2026," wrapped away from
    // "10:08 AM" on a phone (MtgEngine#448).
    const time = new Date(savedAt)
      .toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
      .replace(/\s/g, ' ');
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

  /**
   * A request never reached the server (status 0) while the device may still say it is
   * online: Wi-Fi with no internet, or the API down. That is offline for every control that
   * needs the server, so the status line goes up and they turn off (MtgEngine#444). A notice
   * already up, the saved copy's with its time, stays.
   */
  serverUnreachable(): void {
    this.answer.set(false);
    // A device with no connection is told so, not that the server is down.
    // mutation-gate equivalent `this.window.navigator`: a browser always has its window
    if (this.window?.navigator.onLine === false) return this.wentOffline();
    if (this.toasts.status() !== null) return;
    this.toasts.setStatus('Can’t reach the server. Changes won’t save until it’s back.');
  }

  private wentOffline(): void {
    this.answer.set(false);
    if (this.toasts.status() !== null) return;
    this.toasts.setStatus('You’re offline. Changes won’t save until you reconnect.');
  }

  private cameBack(): void {
    if (this.toasts.status() === null) return;
    // Held: the line stays until the saved rows are read again.
    if (this.held()) return this.answer.set(true);
    this.toasts.setStatus(null);
    this.toasts.show('Back online.', 'success');
  }
}
