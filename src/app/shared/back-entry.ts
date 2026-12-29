import type { Router } from '@angular/router';

/**
 * The history entry a sheet or window holds while it is open, so the system Back button
 * closes it and keeps the page. The entry is this page again with a mark in its state, so
 * the route does not change. A layer opened over it spreads that state into its own entry,
 * so Back from that layer leaves this one open.
 *
 * Each push writes a new mark, and only the entry with the last one is ever given back. A mark
 * left by an earlier load, a Forward or a route change stays where it is and nothing acts on
 * it: that can cost one Back that does nothing, never a page.
 */
export class BackEntry {
  /** The layer given back and not yet left: `history.back()` lands later. */
  private static leaving: string | null = null;
  private mark: string | null = null;
  /** A push that waits for an entry of the same kind to be left. */
  private queued: (() => void) | null = null;

  /**
   * For specs that fake `history.back`: a faked Back never lands, and the one on its way out
   * would hold back every later push.
   */
  static reset(): void {
    BackEntry.leaving = null;
  }

  constructor(
    private readonly key: string,
    private readonly router: Pick<Router, 'getCurrentNavigation'>,
  ) {}

  /** True while the current history entry is this layer's, or one stacked on it. */
  get held(): boolean {
    return this.mark !== null && history.state?.[this.key] === this.mark;
  }

  /** True while a push waits: the popstate on its way is not a Back off this layer. */
  get pending(): boolean {
    return this.queued !== null;
  }

  /**
   * Waits while an entry of the same kind is being given back: Back lands later, and would
   * step over an entry pushed before it does.
   */
  push(): void {
    if (BackEntry.leaving !== this.key) {
      // Random, so that no other load of the page can have written it.
      this.mark = String(Math.random());
      history.pushState({ ...history.state, [this.key]: this.mark }, '');
    } else if (!this.queued) {
      this.queued = () => {
        this.queued = null;
        this.push();
      };
      addEventListener('popstate', this.queued, { once: true });
    }
  }

  /**
   * Gives the entry back. Does nothing once Back, or a navigation, has left it, or while the
   * router is navigating: a Back then can land the reader on another page.
   */
  release(): void {
    if (this.queued) {
      removeEventListener('popstate', this.queued);
      this.queued = null;
    } else if (this.held && !this.router.getCurrentNavigation()) {
      BackEntry.leaving = this.key;
      addEventListener('popstate', () => (BackEntry.leaving = null), { once: true });
      history.back();
    }
  }
}
