import type { Page } from '@playwright/test';

/**
 * Waits for every running animation on the page to end. An animation that is cancelled
 * rather than finished (a modal closed by Escape while its exit ran, a transition a new state
 * replaced) rejects `finished` with an AbortError; it has ended all the same, so it counts as
 * settled instead of failing the test (mtg-client#141 failed CI on desktop-1280 this way).
 */
export const settle = (page: Page): Promise<unknown> =>
  page.evaluate(() =>
    Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))),
  );
