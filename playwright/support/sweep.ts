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

/** How long one resize may take. CI answers in under 0.1 s and a 6x CPU throttle in under 3 s. */
const RESIZE_DEADLINE_MS = 10_000;

/**
 * `page.setViewportSize`, bounded. Playwright gives that call no timeout of its own, and once
 * Chromium did not answer it at all: on CI (MtgEngine#611) the renderer drew the new width and
 * the protocol reply never came, so a 320-1920 px sweep sat in one resize until the test's
 * 3 minutes ran out. Here a resize with no answer fails at once, naming the size, and the time
 * left goes to the next test.
 */
export async function resize(
  page: Pick<Page, 'setViewportSize'>,
  size: { width: number; height: number },
  deadlineMs = RESIZE_DEADLINE_MS,
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stalled = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () =>
        reject(
          new Error(
            `resize to ${size.width} x ${size.height}: Chromium did not answer in ${deadlineMs} ms`,
          ),
        ),
      deadlineMs,
    );
  });
  try {
    await Promise.race([page.setViewportSize(size), stalled]);
  } finally {
    clearTimeout(timer);
  }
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
      await resize(page, box);
      await settleLayout(page);
      const text = scale === undefined ? '' : ` at ${scale * 100}% text`;
      await options.each({ ...box, scale, where: `${box.width} x ${box.height}${text}` });
    }
  }
}
