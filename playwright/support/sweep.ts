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

/** Where `resize` keeps, inside the page, the promise of the next `resize` event. */
type ResizeWindow = Window & { kitResized?: Promise<unknown> };

/**
 * `page.setViewportSize`, then a wait for the page's own `resize` event, both bounded.
 *
 * Chromium answers the call, and reports the new `innerWidth`, before it has sent that event. A
 * box a component sizes from it, like the card window's, still had the old width two frames
 * later, so a sweep measured a 1280 px window on a 320 px screen (MtgEngine#1056). The listener
 * added here is the newest, so the page's own have run when it does. The event is the signal,
 * not `innerWidth`: a phone page with wide content lays out wider than the size asked for.
 *
 * Playwright gives the call no timeout of its own, and once Chromium did not answer it at all:
 * on CI (MtgEngine#611) a 320-1920 px sweep sat in one resize until the test's 3 minutes ran
 * out. Here it fails at the deadline, naming the size, and the time left goes to the next test.
 */
export async function resize(
  page: Pick<Page, 'setViewportSize' | 'viewportSize' | 'evaluate'>,
  size: { width: number; height: number },
  deadlineMs = RESIZE_DEADLINE_MS,
): Promise<void> {
  const was = page.viewportSize();
  const changes = was?.width !== size.width || was?.height !== size.height;

  let answered = false;
  const applied = async () => {
    if (changes)
      await acrossReloads(() =>
        page.evaluate(({ width, height }) => {
          (window as ResizeWindow).kitResized = new Promise<void>((done) => {
            // `screen` is the size Playwright emulates, so a late event of an earlier resize,
            // sent before this one is applied, does not count.
            const arrived = () => {
              if (screen.width !== width || screen.height !== height) return;
              removeEventListener('resize', arrived);
              done();
            };
            addEventListener('resize', arrived);
          });
        }, size),
      );
    await page.setViewportSize(size);
    answered = true;
    await acrossReloads(() =>
      page.evaluate((waits) => {
        // A spec that set this size itself may be ahead of the browser's event: the page is
        // told now. `innerWidth` is already the new one.
        if (!waits) return void dispatchEvent(new Event('resize'));
        // A document loaded during the resize has no promise, and already has the size.
        return (window as ResizeWindow).kitResized;
      }, changes),
    );
    return true;
  };
  if (await within(applied(), deadlineMs)) return;
  const asked = `resize to ${size.width} x ${size.height}`;
  if (!answered) throw new Error(`${asked}: Chromium did not answer in ${deadlineMs} ms`);
  const seen = await within(
    page.evaluate(() => `${innerWidth} x ${innerHeight}`),
    Math.min(deadlineMs, 1_000),
  );
  const found = seen ? `the page is ${seen}` : 'the page did not answer';
  throw new Error(`${asked}: no resize event in ${deadlineMs} ms; ${found}`);
}

/** The promise's value, or undefined once the deadline has passed. */
async function within<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((done) => {
    timer = setTimeout(() => done(undefined), ms);
  });
  try {
    return await Promise.race([promise, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** A reload drops the document in the middle of an `evaluate`; the new one is asked again. */
async function acrossReloads<T>(ask: () => Promise<T>): Promise<T> {
  for (;;) {
    try {
      return await ask();
    } catch (error) {
      if (!String(error).includes('Execution context was destroyed')) throw error;
    }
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
