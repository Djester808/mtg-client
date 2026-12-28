/**
 * The history entry a sheet or window holds while it is open, so the system Back button
 * closes it and keeps the page. The entry is this page again with a mark in its state, so
 * the route does not change. A layer opened over it spreads that state into its own entry,
 * so Back from that layer leaves this one open.
 */
export class BackEntry {
  constructor(
    private readonly key: string,
    private readonly mark: string | boolean = true,
  ) {}

  /** True while the current history entry is this layer's, or one stacked on it. */
  get held(): boolean {
    return history.state?.[this.key] === this.mark;
  }

  push(): void {
    history.pushState({ ...history.state, [this.key]: this.mark }, '');
  }

  /** Gives the entry back. Does nothing once Back, or a navigation, has left it. */
  release(): void {
    if (this.held) history.back();
  }
}
