import { signal } from '@angular/core';

/**
 * A field's own sentence waits for a press to end (MtgEngine#893). A press takes focus from the
 * field, and a sentence that appears then moves the button out from under the pointer before it
 * is let go, so there is no click. The keyboard presses nothing, so it hears at once.
 *
 * The mouse events are listened to as well as the pointer ones: a touch moves focus on the
 * emulated `mousedown`, after its own `pointerup`.
 */
const pressed = signal(false);
let listening = false;

/** Nothing is held down any more. Also for the test runner, between one spec and the next. */
export function endPress(): void {
  pressed.set(false);
}

function listen(): void {
  if (listening) return;
  listening = true;
  const down = (e: MouseEvent) => {
    if (e.button === 0) pressed.set(true);
  };
  // The click follows the release in the same task; the sentence comes after it.
  const up = () => setTimeout(() => pressed.set(false));
  for (const type of ['pointerdown', 'mousedown'] as const) addEventListener(type, down, true);
  for (const type of ['pointerup', 'mouseup', 'pointercancel', 'dragend', 'contextmenu'] as const)
    addEventListener(type, up, true);
  // Let go outside the window, the release never arrives here. Not captured: a field losing
  // focus to the press itself is also a `blur`, and that one must not end it.
  addEventListener('blur', () => endPress());
}

/** What a screen shows of each sentence: while a press is on, what it showed before it. */
export class HeldWhilePressed {
  private readonly shown = new Set<string>();

  constructor() {
    listen();
  }

  see(key: string, now: boolean): boolean {
    if (pressed()) return this.shown.has(key);
    if (now) this.shown.add(key);
    else this.shown.delete(key);
    return now;
  }
}
