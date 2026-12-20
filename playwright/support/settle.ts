import type { Locator, Page } from '@playwright/test';

/** The in-page wait: every animation in `root` and its subtree, or the whole document. */
async function settleIn(root: Element | null): Promise<void> {
  for (let round = 0; round < 20; round++) {
    const running = (
      root ? root.getAnimations({ subtree: true }) : document.getAnimations()
    ).filter(
      (a) => a.playState === 'running' && a.effect?.getComputedTiming().endTime !== Infinity,
    );
    if (running.length === 0) return;
    await Promise.all(running.map((a) => a.finished.catch(() => undefined)));
  }
  throw new Error('settle: animations still running after 20 rounds');
}

/**
 * Waits for every running animation and transition to end: on the whole page, or, given a
 * locator, on that element and everything inside it (its descendants' pseudo-elements too).
 * Hand-rolled `Promise.all(getAnimations().map((a) => a.finished))` waits fail in the three
 * ways this one does not (MtgEngine#618). An animation that is cancelled
 * rather than finished (a modal closed by Escape while its exit ran, a transition a new state
 * replaced) rejects `finished` with an AbortError; it has ended all the same, so it counts as
 * settled instead of failing the test (mtg-client#141 failed CI on desktop-1280 this way).
 *
 * A cancelled transition is often replaced by its reversal (the price chart's loading dim when
 * the answer lands mid-way, MtgEngine#592), and that new animation was not in the first list.
 * So it looks again after each round and returns only when nothing is running. An animation
 * that keeps restarting fails the call rather than passing as settled.
 *
 * An endless animation (a spinner, a pulse) never finishes, so it is not waited on: waiting on
 * it only runs out the test's time. A finite one is, however slow or delayed.
 */
export const settle = (target: Page | Locator): Promise<void> =>
  'page' in target ? target.evaluate(settleIn) : target.evaluate(settleIn, null);

/**
 * `settle`, then two frames for what a ResizeObserver writes back after a resize (the deck's
 * board row height). Measure after this, not after a frame of the resize itself: on CI only
 * the reduced-motion project, whose transitions end at once, saw the settled layout.
 */
export async function settleLayout(page: Page): Promise<void> {
  await settle(page);
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
}
