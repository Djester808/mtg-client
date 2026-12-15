/**
 * Waits until the browser has laid out and run its observers: ResizeObserver reports in the
 * frame that changed the size, and a MutationObserver in a microtask, so two frames cover both.
 */
export function settleLayout(): Promise<void> {
  return new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
}
