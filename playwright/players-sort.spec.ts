import {
  capture,
  expect,
  fonts,
  noClippedControls,
  noCutText,
  noHorizontalScroll,
  openRoute,
  routeFixtures,
  sweep,
  test,
} from './support/kit';

// MtgEngine#638: the Players filter bar's Sort choice was a row of 24 px pressed buttons beside a
// 44 px search field on touch, and at 320 px with 200% text in DejaVu Sans it was 291 px wide in
// a 270 px bar, so the page scrolled sideways by 12 px. It is the app's segmented control now: a
// radio group whose options are each `--ctl-h` tall (44 px on touch, 36 px with a mouse), as tall
// as the field beside it, and that stacks one option a line when the three do not fit in a row.

const PLAYERS = { id: 'players', path: '/community/players', ready: '.pl-card' };
const BAR = 'app-players-list .pl-filters';

test.beforeEach(async ({ page }, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'touch and mouse');
  await fonts(page, 'dejavu');
});

test('the Sort control fits the filter bar at 320, 375, 667 x 375 and 1280 px, 100% to 200% text', async ({
  page,
  context,
}) => {
  await routeFixtures(page);
  await openRoute(page, context, PLAYERS);
  const failures: string[] = [];
  const check = async (what: () => Promise<void>) => {
    try {
      await what();
    } catch (e) {
      failures.push((e as Error).message.split('\n').slice(0, 12).join('\n'));
    }
  };
  await sweep(page, {
    widths: [320, 375, { width: 667, height: 375 }, 1280],
    height: 667,
    scales: [1, 1.6, 2],
    each: async ({ where }) => {
      await capture(page, `players-sort-${where}`.replace(/\W+/g, '-'), page.locator(BAR));
      await check(() => noHorizontalScroll(page, `at ${where}`));
      await check(() => noCutText(page, BAR, { where }));
      await check(() => noClippedControls(page, BAR, { where }));
      // Measured on the drawn boxes: each option, the group and the field against the bar.
      const m = await page.evaluate((bar) => {
        const box = (el: Element | null) => el!.getBoundingClientRect();
        const root = document.querySelector(bar)!;
        const ctlH = parseFloat(getComputedStyle(root).getPropertyValue('--ctl-h'));
        const group = root.querySelector('[role="radiogroup"]');
        return {
          ctlH,
          bar: box(root),
          // The bar's inner right edge: where its content may end.
          innerRight:
            box(root).right -
            parseFloat(getComputedStyle(root).borderRightWidth) -
            parseFloat(getComputedStyle(root).paddingRight),
          group: group ? box(group) : null,
          options: Array.from(root.querySelectorAll('[role="radio"]'), (r) => box(r).height),
          field: box(root.querySelector('.si-input')),
        };
      }, BAR);
      const at = `at ${where}`;
      await check(async () => {
        expect(m.group, `${at}: Sort is a radiogroup`).not.toBeNull();
        expect(m.options, `${at}: three Sort options`).toHaveLength(3);
        for (const h of m.options)
          expect(
            h,
            `${at}: each Sort option is --ctl-h (${m.ctlH} px) tall`,
          ).toBeGreaterThanOrEqual(m.ctlH - 0.5);
        expect(m.field.height, `${at}: the field is --ctl-h tall`).toBeGreaterThanOrEqual(
          m.ctlH - 0.5,
        );
        const g = m.group!;
        expect(g.left, `${at}: Sort starts inside the bar`).toBeGreaterThanOrEqual(m.bar.left);
        expect(g.right, `${at}: Sort ends inside the bar`).toBeLessThanOrEqual(m.bar.right + 0.5);
        // On one line with the field, the two are one height, and Sort ends on the bar's inner
        // edge as the field starts on the other: no slack left after it.
        if (g.top < m.field.bottom && m.field.top < g.bottom) {
          expect(
            Math.abs(g.height - m.field.height),
            `${at}: Sort and field share a height`,
          ).toBeLessThanOrEqual(0.5);
          expect(
            Math.abs(m.innerRight - g.right),
            `${at}: Sort ends on the bar's inner edge`,
          ).toBeLessThanOrEqual(0.5);
        }
      });
    },
  });
  expect(failures, 'players filter bar').toEqual([]);
});

test('an option not chosen lightens under the mouse, and the chosen one keeps its colour', async ({
  page,
  context,
}, info) => {
  test.skip(!!info.project.use.hasTouch, 'hover needs a mouse');
  await routeFixtures(page);
  await openRoute(page, context, PLAYERS);
  const group = page.getByRole('radiogroup', { name: 'Sort' });
  const colour = (name: string) =>
    group.getByRole('radio', { name }).evaluate((el) => getComputedStyle(el).color);
  const tokens = await page.evaluate(() => {
    const probe = document.createElement('span');
    document.body.append(probe);
    const read = (v: string) => ((probe.style.color = `var(${v})`), getComputedStyle(probe).color);
    const t = { primary: read('--text-primary'), secondary: read('--text-secondary') };
    probe.remove();
    return t;
  });
  const chosen = await colour('Decks');
  expect(await colour('Comments'), 'at rest').toBe(tokens.secondary);
  await group.getByRole('radio', { name: 'Comments' }).hover();
  await expect.poll(() => colour('Comments'), { message: 'under the mouse' }).toBe(tokens.primary);
  await group.getByRole('radio', { name: 'Decks' }).hover();
  expect(await colour('Decks'), 'the chosen option under the mouse').toBe(chosen);
});
