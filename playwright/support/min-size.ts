import { expect } from '@playwright/test';

/**
 * Chromium lays a 36 px control out at 35.99997 px often enough that a raw `>= 36` fails at
 * random (MtgEngine#465). A control is the size the design asks for when it is within this
 * many px of the floor; a real shortfall (35 px) is a whole pixel away, so it still fails.
 */
export const SUBPIXEL_PX = 0.01;

/** Asserts a measured size meets a whole-pixel floor, allowing sub-pixel layout rounding. */
export function expectAtLeastPx(
  actual: number,
  floor: number,
  message?: string,
  soft = false,
): void {
  const check = soft ? expect.soft : expect;
  check(actual, message).toBeGreaterThanOrEqual(floor - SUBPIXEL_PX);
}
