import type { Page } from '@playwright/test';
import {
  capture,
  expect,
  fonts,
  noClippedControls,
  noCutText,
  noHorizontalScroll,
  openRoute,
  sweep,
  test,
} from './support/kit';

// The life counter's seat sheet tab row, Counters / Commander / Seat (MtgEngine#606). At 1280 px
// with 200 % text, in the face CI draws, the row read "COUNTERS COMMANDER SEA": the third tab ran
// past the sheet's right edge and nothing said the row went on. The row reflows instead: one tab
// a line once the three no longer fit side by side.

const LIFE_COUNTER = { id: 'life-counter', path: '/tools/life-counter', ready: '.setup' };
const TABS = 'app-seat-sheet .sheet-tabs';

/** Neither the sheet, its tab row nor its body is wider than its own box. */
async function noSheetPan(page: Page, where: string) {
  const wide = await page.locator('app-seat-sheet').evaluate((host) =>
    ['.sheet', '.sheet-tabs', '.sheet-body']
      .map((s) => host.querySelector(s)!)
      .filter((el) => el.scrollWidth > el.clientWidth)
      .map((el) => `${el.className} ${el.scrollWidth - el.clientWidth} px`),
  );
  expect(wide, `seat sheet pans sideways ${where}`).toEqual([]);
}

/** The phone floor and the SE, a phone held sideways, and desktop: the sizes the issue names. */
const SIZES: Record<string, (number | { width: number; height: number })[]> = {
  'se-375': [320, 375],
  'phone-landscape': [{ width: 667, height: 375 }],
  'desktop-1280': [1280],
};

test('seat sheet tabs: every tab is whole and inside the sheet, at 100%, 160% and 200% text', async ({
  page,
  context,
}, info) => {
  const sizes = SIZES[info.project.name];
  test.skip(!sizes, 'the phone floor, the SE, a phone sideways and desktop');
  await openRoute(page, context, LIFE_COUNTER);
  await fonts(page, 'dejavu');
  await page.locator('.setup .primary-btn').click();
  await page.locator('.seat-menu').first().click();
  await expect(page.getByRole('tablist', { name: 'Seat options' })).toBeVisible();
  const tabs = page.getByRole('tab');
  await expect(tabs).toHaveText(['Counters', 'Commander', 'Seat'], { ignoreCase: true });
  // Every size is measured even after one fails, so a run names all of them.
  const failures: string[] = [];
  await sweep(page, {
    widths: sizes,
    scales: [1, 1.6, 2],
    each: async ({ width, height, scale, where }) => {
      await capture(page, `seat-sheet-tabs-${width}x${height}-x${scale}`);
      // The table bar under the sheet pans the page on a phone with large text, sheet or no
      // sheet: MtgEngine#627, its own fix. The sheet itself must never pan.
      const barOverflows = width < 640 && scale !== 1;
      for (const check of [
        ...(barOverflows ? [] : [() => noHorizontalScroll(page, where)]),
        () => noSheetPan(page, where),
        () => noClippedControls(page, TABS, { where }),
        () => noCutText(page, TABS, { where }),
      ])
        await check().catch((e: Error) => failures.push(e.message));
      // The issue's own measure: each tab lies inside the sheet, edge to edge.
      const sheet = (await page.locator('app-seat-sheet .sheet').boundingBox())!;
      for (const tab of await tabs.all()) {
        const box = (await tab.boundingBox())!;
        const name = (await tab.textContent())!.trim();
        if (box.x < sheet.x - 0.5 || box.x + box.width > sheet.x + sheet.width + 0.5)
          failures.push(
            `${name} tab spans ${box.x}..${box.x + box.width}, sheet ${sheet.x}..${sheet.x + sheet.width}, ${where}`,
          );
      }
      // In a row or stacked, the tablist says which way it runs, so a screen reader names the
      // arrows that move it (WAI-ARIA tabs pattern).
      const [first, second] = [
        (await tabs.nth(0).boundingBox())!,
        (await tabs.nth(1).boundingBox())!,
      ];
      const runs = second.y >= first.y + first.height ? 'vertical' : 'horizontal';
      const says = await page
        .getByRole('tablist', { name: 'Seat options' })
        .getAttribute('aria-orientation');
      if (says !== runs) failures.push(`tablist says ${says}, its tabs run ${runs}, ${where}`);
      // Down moves along a column and leaves a row alone (Up and Down may scroll the page).
      await tabs.nth(0).focus();
      await page.keyboard.press('ArrowDown');
      const chosen = await page.getByRole('tab', { selected: true }).textContent();
      const expected = runs === 'vertical' ? 'Commander' : 'Counters';
      if (chosen!.trim() !== expected)
        failures.push(`ArrowDown chose ${chosen!.trim()}, tabs run ${runs}, ${where}`);
      await tabs.nth(0).click();
    },
  });
  expect(failures.join('\n\n')).toBe('');
});
