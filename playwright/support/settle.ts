import type { Page } from '@playwright/test';

/**
 * Waits for every running animation on the page to end. An animation that is cancelled
 * rather than finished (a modal closed by Escape while its exit ran, a transition a new state
 * replaced) rejects `finished` with an AbortError; it has ended all the same, so it counts as
 * settled instead of failing the test (mtg-client#141 failed CI on desktop-1280 this way).
 */
export const settle = (page: Page): Promise<unknown> =>
  page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        // A spinner or a pulse never finishes; waiting on it only runs out the test's time.
        .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );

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
