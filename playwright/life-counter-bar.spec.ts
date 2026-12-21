import {
  capture,
  expect,
  fonts,
  noClippedControls,
  noHorizontalScroll,
  openRoute,
  sweep,
  test,
} from './support/kit';

// The life counter's table bar: New game, Undo, Face across, Tools (MtgEngine#627). On a phone
// with 160% or 200% text the four ran past the right edge in one line, so the page scrolled
// sideways and Tools sat off screen (x = 409 on a 320 px screen). The bar is derived chrome, so
// it reflows rather than pans: the two pairs share a line when they fit and take a line each
// when they do not, and a control never sits on a line by itself.

const LIFE_COUNTER = { id: 'life-counter', path: '/tools/life-counter', ready: '.setup' };
const BAR = '.lc-bar';

/** The phone floor and the SE, a phone sideways, desktop, and forced colours at the SE. */
const SIZES: Record<string, (number | { width: number; height: number })[]> = {
  'se-375': [320, 375],
  'phone-landscape': [{ width: 667, height: 375 }],
  'desktop-1280': [1280],
  'forced-colors': [320, 375],
};

/** `$tap-min` on touch; `--ctl-h` with a mouse. */
const TAP_MIN = 44;
const CTL_MOUSE = 36;

test('the table bar reflows inside the screen, two controls a line at least, at 100%, 160% and 200% text', async ({
  page,
  context,
}, info) => {
  const sizes = SIZES[info.project.name];
  test.skip(!sizes, 'the phone floor, the SE, a phone sideways, desktop and forced colours');
  await openRoute(page, context, LIFE_COUNTER);
  await fonts(page, 'dejavu');
  await page.locator('.setup .primary-btn').click();
  const controls = page.locator(`${BAR} :is(button, a)`);
  await expect(controls).toHaveText(['New game', 'Undo', 'Face across', 'Tools'], {
    ignoreCase: true,
  });
  const floor = info.project.use.hasTouch ? TAP_MIN : CTL_MOUSE;
  // Every size is measured even after one fails, so a run names all of them.
  const failures: string[] = [];
  await sweep(page, {
    widths: sizes,
    scales: [1, 1.6, 2],
    each: async ({ width, height, scale, where }) => {
      await capture(page, `life-counter-bar-${width}x${height}-x${scale}`);
      for (const check of [
        () => noHorizontalScroll(page, where),
        () => noClippedControls(page, BAR, { where }),
      ])
        await check().catch((e: Error) => failures.push(e.message));

      const boxes = await controls.evaluateAll((els) =>
        els.map((el) => {
          const r = el.getBoundingClientRect();
          return { name: el.textContent!.trim(), top: r.top, bottom: r.bottom, height: r.height };
        }),
      );
      for (const box of boxes)
        if (box.height < floor)
          failures.push(`${box.name} is ${box.height} px tall, under ${floor} px, ${where}`);
      // Two controls share a line when their boxes overlap top to bottom; none may be alone.
      for (const box of boxes) {
        const beside = boxes.filter(
          (other) => other !== box && other.top < box.bottom - 1 && box.top < other.bottom - 1,
        );
        if (beside.length === 0) failures.push(`${box.name} sits alone on its line, ${where}`);
      }
    },
  });
  expect(failures.join('\n\n')).toBe('');
});
