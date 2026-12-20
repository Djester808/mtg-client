import type { Page } from '@playwright/test';
import { textScale, type TextScale } from './look';
import { settleLayout } from './settle';

/** A screen to visit: a width at the sweep's height, or a whole size (a phone held sideways). */
export type SweepSize = number | { width: number; height: number };

/** Where the sweep stands when it calls `each`. */
export interface SweepStep {
  width: number;
  height: number;
  /** Undefined when the sweep leaves the text size alone. */
  scale?: TextScale;
  /** "375 x 667 at 200% text", for assertion messages and capture names. */
  where: string;
}

export interface SweepOptions {
  widths: SweepSize[];
  /** Text sizes, outer loop. Leave out to keep the page's own. */
  scales?: TextScale[];
  /** Height for a bare width. Defaults to the viewport's height when the sweep starts. */
  height?: number;
  each: (step: SweepStep) => Promise<void>;
}

/**
 * Visits every text size and, inside each, every width, settled before `each` measures:
 * the hand-written `for scale / for width / setViewportSize / settle` loop of most specs.
 */
export async function sweep(page: Page, options: SweepOptions): Promise<void> {
  const height = options.height ?? page.viewportSize()!.height;
  for (const scale of options.scales ?? [undefined]) {
    if (scale !== undefined) await textScale(page, scale);
    for (const size of options.widths) {
      const box = typeof size === 'number' ? { width: size, height } : size;
      await page.setViewportSize(box);
      await settleLayout(page);
      const text = scale === undefined ? '' : ` at ${scale * 100}% text`;
      await options.each({ ...box, scale, where: `${box.width} x ${box.height}${text}` });
    }
  }
}
