import { DOCUMENT } from '@angular/common';
import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { Subject } from 'rxjs';
import { ToastService } from '../services/toast.service';

/** A failure this soon after the line came down means the server is not steady. */
const QUIET_MS = 30000;
/** Returns undone in a row before the line stops coming back for one read. */
const MAX_RELAPSES = 3;

/** The shell status line and controls share one offline state, including server outages. */
@Injectable({ providedIn: 'root' })
export class OfflineNoticeService {
  private readonly toasts = inject(ToastService);
  readonly offline = computed(() => this.held() || this.toasts.status() !== null);
  readonly retry = new Subject<void>();
  readonly checking = signal(false);
  /** Mounted saved lists listen here. Held binders wait for their own read before unlocking. */
  readonly restored = new Subject<void>();
  private readonly outage = signal<'network' | 'server' | null>(null);
  readonly unreachable = computed(() => this.outage() !== null);
  private readonly ups = signal(0);
  /**
   * Which time the line is up, or 0 while the server is reached. It differs even when the line
   * comes down and goes up again before anything has looked, so the probe starts again.
   */
  readonly lostTime = computed(() => (this.unreachable() ? this.ups() : 0));
  readonly canRetry = computed(() => this.outage() === 'server');
  private readonly window = inject(DOCUMENT).defaultView;
  private readonly destroyRef = inject(DestroyRef);
  private readonly held = signal(false);
  /** When the lists on screen were saved, while they are a saved copy. */
  private savedAt: number | null = null;
  /** When the line last came down, until a failure is counted against it. */
  private restoredAt = -Infinity;
  /** Recoveries in a row that a failed read undid within half a minute. */
  private undone = 0;
  /** "Back online." is owed to a held page once its rows arrive. */
  private backOwed = false;
  /** Asks the probe whether the server is there, without raising the line first. */
  readonly verify = new Subject<void>();

  /** While above 0 only the probe takes the line down, and it waits longer each time. */
  get relapses(): number {
    return this.undone;
  }

  /**
   * One read keeps failing while the server answers everything else: the line has stopped
   * coming back for it, and the page says what did not load.
   */
  answeringElsewhere(): boolean {
    return this.toasts.status() === null && this.undone >= MAX_RELAPSES;
  }

  /** A saved binder stays read-only until it has fresh rows, even after the server answers. */
  readonly holding = this.held.asReadonly();
  /** The server answered while the page was held. */
  readonly answered = computed(() => this.held() && !this.unreachable());

  /** True when a page that arrives now cannot have come from the server. */
  cutOff(): boolean {
    return this.unreachable();
  }

  /** The rows on screen are a saved copy: writing from their counts would undo newer ones. */
  hold(): void {
    this.held.set(true);
  }

  /** A page was really read, or the saved rows left the screen. */
  release(): void {
    this.held.set(false);
    if (this.backOwed && this.toasts.status() === null) this.sayBack();
  }

  watch(): void {
    const win = this.window;
    if (!win) return;
    const offline = () => this.wentOffline();
    const online = () => {
      if (!this.unreachable()) return;
      // A network is back; whether the server is, only an answer says.
      this.outage.set('server');
      this.say();
    };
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
    // The copy can arrive after a good answer took the line down: that is a relapse too.
    if (this.toasts.status() === null && this.window?.navigator.onLine !== false)
      this.countsAsOutage();
    this.savedAt = savedAt;
    this.outage.set(this.window?.navigator.onLine === false ? 'network' : 'server');
    this.say();
  }

  /**
   * A request just got an answer from the server. When the server was all that was down, no
   * `online` event will ever come, so this is what takes the notice away.
   */
  reachedServer(byProbe = false): void {
    if (this.toasts.status() === null) return;
    // After a relapse an ordinary answer proves nothing: another read may still fail.
    if (!byProbe && this.undone > 0) return;
    this.outage.set(null);
    this.savedAt = null;
    this.toasts.setStatus(null);
    this.restoredAt = Date.now();
    // Said once, not again on each return of an unstable server.
    if (this.undone === 0) {
      if (this.held()) this.backOwed = true;
      else this.sayBack();
    }
    this.restored.next();
  }

  /** The probe's one check, asked for by {@link verify}, found no server. */
  confirmedLost(): void {
    if (this.window?.navigator.onLine === false) return this.wentOffline();
    this.calm();
    this.lost('server');
  }

  /**
   * A request never reached the server (status 0) while the device may still say it is
   * online: Wi-Fi with no internet, or the API down. That is offline for every control that
   * needs the server, so the status line goes up and they turn off (MtgEngine#444). A notice
   * already up, the saved copy's with its time, stays.
   */
  serverUnreachable(): void {
    // A device with no connection is told so, not that the server is down.
    // mutation-gate equivalent `this.window.navigator`: a browser always has its window
    if (this.window?.navigator.onLine === false) return this.wentOffline();
    if (this.toasts.status() === null && !this.countsAsOutage()) return;
    this.lost('server');
  }

  private wentOffline(): void {
    // A dropped network says nothing about how steady the server is.
    this.calm();
    this.lost('network');
  }

  private calm(): void {
    this.undone = 0;
    this.restoredAt = -Infinity;
  }

  private sayBack(): void {
    this.backOwed = false;
    this.toasts.show('Back online.', 'success');
  }

  /** Whether a failure met while the line is down raises it. */
  private countsAsOutage(): boolean {
    if (Date.now() - this.restoredAt > QUIET_MS) {
      this.calm();
      return true;
    }
    if (this.undone < MAX_RELAPSES) {
      this.undone++;
      this.restoredAt = -Infinity;
      return true;
    }
    // It has come and gone three times with the probe answering: one read is broken. A real
    // outage is still found, by one check.
    this.restoredAt = Date.now();
    this.verify.next();
    return false;
  }

  /** A line already up is said again only when what is lost has changed. */
  private lost(what: 'network' | 'server'): void {
    const was = this.outage();
    this.outage.set(what);
    if (this.toasts.status() === null || (was !== null && was !== what)) this.say();
  }

  /** The words of the line, for the state as it is now: they never outlive it (#1110). */
  private say(): void {
    if (this.toasts.status() === null) this.ups.update((n) => n + 1);
    this.backOwed = false;
    // One still up would stand beside the line that says the opposite.
    this.toasts.dismissStarting('Back online.');
    const offline = this.outage() === 'network';
    const why = offline ? 'You’re offline.' : 'Can’t reach the server.';
    if (this.savedAt === null) {
      const until = offline ? 'you reconnect' : 'it’s back';
      this.toasts.setStatus(`${why} Changes won’t save until ${until}.`);
      return;
    }
    const saved = new Date(this.savedAt);
    // No-break spaces keep the date and time on one line: the date wrapped away from
    // "10:08 AM" on a phone (MtgEngine#448). This year goes without saying.
    const time = saved
      .toLocaleString(undefined, {
        year: saved.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
      .replace(/\s/g, '\u00a0');
    this.toasts.setStatus(`${why} Lists from ${time}. Changes won’t save.`);
  }
}
