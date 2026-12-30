/** A second press this soon after a card was taken was aimed at what the review replaced. */
const SETTLE_MS = 400;

/**
 * Taking a card swaps the list for the review under the finger, so the rest of a double press
 * would land on a review control or on the backdrop. Keyboard presses (`detail` 0) pass.
 */
export class PressGuard {
  private since = 0;

  // The monotonic clock: a change of the wall clock must not stretch the guard.
  arm(): void {
    this.since = performance.now();
  }

  /** A capture listener: it runs before the control's own. A new single press ends the guard. */
  readonly swallow = (event: MouseEvent): void => {
    if (!this.since || event.detail === 0) return;
    if (event.detail === 1 && performance.now() - this.since >= SETTLE_MS) {
      this.since = 0;
      return;
    }
    event.stopPropagation();
    event.preventDefault();
  };
}
