import type { Page } from '@playwright/test';

/**
 * Waits for every running animation on the page to end. An animation that is cancelled
 * rather than finished (a modal closed by Escape while its exit ran, a transition a new state
 * replaced) rejects `finished` with an AbortError; it has ended all the same, so it counts as
 * settled instead of failing the test (mtg-client#141 failed CI on desktop-1280 this way).
 *
 * A cancelled transition is often replaced by its reversal (the price chart's loading dim when
 * the answer lands mid-way, MtgEngine#592), and that new animation was not in the first list.
 * So it looks again after each round and returns only when nothing is running. An animation
 * that keeps restarting fails the call rather than passing as settled.
 */
export const settle = (page: Page): Promise<void> =>
  page.evaluate(async () => {
    for (let round = 0; round < 20; round++) {
      const running = document.getAnimations().filter((a) => a.playState === 'running');
      if (running.length === 0) return;
      await Promise.all(running.map((a) => a.finished.catch(() => undefined)));
    }
    throw new Error('settle: animations still running after 20 rounds');
  });
