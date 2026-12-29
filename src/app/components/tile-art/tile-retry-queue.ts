import { inject, Injectable, NgZone } from '@angular/core';

/** The waits before each test request. After the last one the queue stops until `online`. */
export const RETRY_WAITS = [5000, 15000, 45000, 120000];
/** Tries of one picture: one that still fails while others load is not there (a 404). */
const TRIES = 3;
/** How many go out together once the server has answered. */
const TOGETHER = 3;

interface Entry {
  readonly retry: () => void;
  visible: boolean;
  busy: boolean;
  /** Failed since the last test request, so a release does not send it again. */
  spent: boolean;
  tries: number;
}

/**
 * The failed pictures of the whole page, waiting for their server. After a failure ONE test
 * request goes out; the others follow, a few at a time, only when it succeeds. Nothing is sent
 * while the tab is hidden, or for a tile off screen or under an inert part of the page (the deck
 * behind Build). One observer and one set of listeners serve every tile, all outside Angular.
 */
@Injectable({ providedIn: 'root' })
export class TileRetryQueue {
  private readonly zone = inject(NgZone);
  private readonly entries = new Map<Element, Entry>();
  private observer?: IntersectionObserver;
  private timer?: ReturnType<typeof setTimeout>;
  private quiet?: ReturnType<typeof setTimeout>;
  private probe?: Entry;
  private attempt = 0;
  private releasing = false;
  private streak = 0;

  failed(tile: Element, retry: () => void) {
    this.zone.runOutsideAngular(() => {
      let entry = this.entries.get(tile);
      if (!entry) {
        if (!this.entries.size) this.listen();
        entry = { retry, visible: false, busy: false, spent: false, tries: 0 };
        this.entries.set(tile, entry);
        this.observer!.observe(tile);
      }
      if (entry.busy) {
        entry.busy = false;
        entry.spent = true;
        entry.tries++;
        if (this.probe === entry) {
          this.probe = undefined;
          this.attempt++;
        } else if (++this.streak > 1) this.releasing = false;
      }
      this.next();
    });
  }

  loaded(tile: Element) {
    const entry = this.entries.get(tile);
    if (!entry) return;
    if (entry.busy) {
      this.streak = this.attempt = 0;
      if (this.probe === entry) this.releasing = true;
    }
    this.forget(tile);
  }

  /** A tile that is gone, has loaded, or shows another picture. */
  forget(tile: Element) {
    const entry = this.entries.get(tile);
    if (!entry) return;
    this.entries.delete(tile);
    this.observer?.unobserve(tile);
    if (this.probe === entry) this.probe = undefined;
    if (this.entries.size) this.zone.runOutsideAngular(() => this.next());
    else this.stop();
  }

  private listen() {
    this.observer = new IntersectionObserver((seen) => {
      for (const { target, isIntersecting } of seen) {
        const entry = this.entries.get(target);
        if (entry) entry.visible = isIntersecting;
      }
      this.next();
    });
    window.addEventListener('online', this.online);
    document.addEventListener('visibilitychange', this.shown);
  }

  private stop() {
    this.clearTimer();
    clearTimeout(this.quiet);
    this.quiet = undefined;
    this.observer?.disconnect();
    this.observer = undefined;
    window.removeEventListener('online', this.online);
    document.removeEventListener('visibilitychange', this.shown);
    this.attempt = this.streak = 0;
    this.releasing = false;
  }

  private clearTimer() {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  private ready(): [Element, Entry][] {
    return [...this.entries].filter(
      ([tile, e]) => e.visible && !e.busy && e.tries < TRIES && !tile.closest('[inert]'),
    );
  }

  private next() {
    if (document.visibilityState === 'hidden') return;
    if (this.releasing) return this.release();
    if (this.timer || this.probe || this.attempt >= RETRY_WAITS.length) return;
    if (![...this.entries.values()].some((e) => e.tries < TRIES)) return;
    this.timer = setTimeout(() => this.test(), RETRY_WAITS[this.attempt]);
  }

  private release() {
    let out = [...this.entries.values()].filter((e) => e.busy).length;
    for (const [, entry] of this.ready()) {
      if (out >= TOGETHER) return;
      if (entry.spent) continue;
      entry.busy = true;
      out++;
      entry.retry();
    }
    if (!out) {
      this.releasing = false;
      this.next();
    }
  }

  private test() {
    this.timer = undefined;
    if (document.visibilityState === 'hidden') return;
    // The least tried first, so one missing picture does not stand for the server.
    const [first] = this.ready().sort((a, b) => a[1].tries - b[1].tries);
    // Nothing to ask for now; an uncovered page sends no event, so look again later.
    if (!first) return this.next();
    for (const entry of this.entries.values()) entry.spent = false;
    this.streak = 0;
    this.probe = first[1];
    this.probe.busy = true;
    this.probe.retry();
  }

  private readonly online = () => {
    // A network that comes and goes must not become a stream of requests.
    if (this.quiet) return;
    this.quiet = setTimeout(() => (this.quiet = undefined), RETRY_WAITS[0]);
    this.clearTimer();
    this.attempt = 0;
    for (const entry of this.entries.values()) entry.tries = 0;
    if (!this.probe) this.test();
  };

  private readonly shown = () => {
    if (document.visibilityState === 'hidden') this.clearTimer();
    else this.next();
  };
}
