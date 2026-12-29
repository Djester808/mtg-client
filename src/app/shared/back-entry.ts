/**
 * The history entry a sheet or window holds while it is open, so the system Back button
 * closes it and keeps the page. The entry is this page again with a mark in its state, so
 * the route does not change. A layer opened over it spreads that state into its own entry,
 * so Back from that layer leaves this one open.
 */
export class BackEntry {
  /** The layer given back and not yet left: `history.back()` lands later. */
  private static leaving: string | null = null;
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
    private readonly mark: string | boolean = true,
  ) {}

  /** True while the current history entry is this layer's, or one stacked on it. */
  get held(): boolean {
    return history.state?.[this.key] === this.mark;
  }

  /**
   * For a layer that starts closed: true when the page is already on its entry (a reload, or
   * coming back to a page left open), so it has to open. False while that entry is on its way
   * out, as when a layer is taken down and built again in one go.
   */
  get waiting(): boolean {
    return this.held && BackEntry.leaving !== this.key;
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
      history.pushState({ ...history.state, [this.key]: this.mark }, '');
    } else if (!this.queued) {
      this.queued = () => {
        this.queued = null;
        this.push();
      };
      addEventListener('popstate', this.queued, { once: true });
    }
  }

  /** Gives the entry back. Does nothing once Back, or a navigation, has left it. */
  release(): void {
    if (this.queued) {
      removeEventListener('popstate', this.queued);
      this.queued = null;
    } else if (this.held) this.leave();
  }

  /**
   * Leaves an entry of this kind that no layer holds, as Forward onto a closed one lands on.
   * Every layer may ask: the first one steps back, once.
   */
  stepOff(): void {
    if (!BackEntry.leaving && history.state?.[this.key] !== undefined) this.leave();
  }

  private leave(): void {
    BackEntry.leaving = this.key;
    addEventListener('popstate', () => (BackEntry.leaving = null), { once: true });
    history.back();
  }
}
