/** A second press this soon after a card was taken, at the same place, is the same double press. */
const SETTLE_MS = 400;
/** How far the second press of a double press may land from the first, in CSS px. */
const SLOP_PX = 24;

interface Armed {
  press: MouseEvent;
  target: EventTarget | null;
  at: number;
}

/**
 * Taking or adding a card swaps what is under the finger, so the rest of a double press would
 * land on a review control or on the backdrop. Only that is ignored: a press somewhere else
 * acts at once.
 */
export class PressGuard {
  private armed: Armed | null = null;

  /** `press` is the click that took or added the card; a call without one guards nothing. */
  arm(press?: MouseEvent): void {
    // The monotonic clock: a change of the wall clock must not stretch the guard.
    this.armed = press ? { press, target: press.target, at: performance.now() } : null;
  }

  /** A capture listener: it runs before the control's own. */
  readonly swallow = (event: MouseEvent): void => {
    if (!this.armed) return;
    if (this.repeats(event, this.armed)) {
      event.stopPropagation();
      event.preventDefault();
    } else if (event.detail === 1) {
      this.armed = null;
    }
  };

  /** A capture listener: a held Enter presses nothing again, whatever took the focus. */
  readonly holdKey = (event: KeyboardEvent): void => {
    if (event.repeat && event.key === 'Enter') event.preventDefault();
  };

  private repeats(event: MouseEvent, { press, target, at }: Armed): boolean {
    const soon = performance.now() - at < SETTLE_MS;
    // A click from the keyboard or a screen reader has no place (detail 0): only the control
    // itself tells.
    if (event.detail === 0) return soon && event.target === target;
    // The browser counts a slow double press as one (detail above 1) after the time is up.
    return (
      press.detail > 0 &&
      (soon || event.detail > 1) &&
      Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY) <= SLOP_PX
    );
  }
}
