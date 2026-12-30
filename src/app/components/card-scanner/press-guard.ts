/** A choice replaces the whole step. Even a second tap that misses the first can hit a control. */
const CHOICE_MS = 300;
/** A second press this soon at the same place is part of the double press. */
const SETTLE_MS = 400;
/** Add can land right under the chosen row. Protect just that spot from a slow second tap. */
const ADD_MS = 750;
/** How far the second press of a double press may land from the first, in CSS px. */
const SLOP_PX = 24;

interface Armed {
  action: 'choose' | 'add';
  press: MouseEvent;
  target: EventTarget | null;
  at: number;
  /** A new press came after SETTLE_MS, so a higher click count belongs to that one. */
  newer?: boolean;
}

/**
 * Taking or adding a card swaps what is under the finger, so the rest of a double press would
 * land on a review control or on the backdrop. After Add, a press elsewhere acts at once.
 */
export class PressGuard {
  private armed: Armed | null = null;

  /** `press` is the click that took or added the card; a call without one guards nothing. */
  arm(action: Armed['action'], press?: MouseEvent): void {
    // The monotonic clock: a change of the wall clock must not stretch the guard.
    this.armed = press ? { action, press, target: press.target, at: performance.now() } : null;
  }

  /** A capture listener: it runs before the control's own. */
  readonly swallow = (event: MouseEvent): void => {
    if (!this.armed) return;
    if (event.detail === 1 && performance.now() - this.armed.at >= SETTLE_MS)
      this.armed.newer = true;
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

  private repeats(event: MouseEvent, { action, press, target, at, newer }: Armed): boolean {
    const elapsed = performance.now() - at;
    const soon = elapsed < SETTLE_MS;
    // A click from the keyboard or a screen reader has no place (detail 0): only the control
    // itself tells.
    if (event.detail === 0) return soon && event.target === target;
    if (press.detail === 0) return false;
    if (action === 'choose' && elapsed < CHOICE_MS) return true;
    if (Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY) > SLOP_PX)
      return false;
    // The browser counts a slow double press as one (detail above 1) after the time is up.
    if (soon || (event.detail > 1 && !newer)) return true;
    return (
      action === 'choose' &&
      elapsed < ADD_MS &&
      event.target instanceof Element &&
      event.target.closest('[data-scan-add]') !== null
    );
  }
}
