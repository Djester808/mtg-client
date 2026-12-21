import type { Page } from '@playwright/test';
import {
  expect,
  fonts,
  noClippedControls,
  noCutText,
  noOverlappingText,
  openRoute,
  routeFixtures,
  sweep,
  test,
} from './support/kit';

// MtgEngine#654: at 375 px the Commanders tab was an 82 px box around a 94 px label, so the label
// ran over Explore ("COMMANDERSEXPLORE"). A tab keeps the room its own label needs. The strip
// pans (with its faded edge) when four such tabs are wider than the screen, and each tab, brought
// into view, is whole. Measured in DejaVu Sans for both font tokens, the face CI draws.

const STRIP = '.community-tabs';
const TAB = '.community-tab';

/**
 * Pans the strip to `tab` the way a swipe lands: at its start (the strip snaps to a tab
 * boundary), the last tab as far as the strip goes. Returns once the strip has stopped moving.
 */
async function scrollTabIn(page: Page, tab: string): Promise<void> {
  await page.locator(tab).evaluate((el) => el.scrollIntoView({ inline: 'start' }));
  let last = Number.NaN;
  for (let tries = 0; tries < 50; tries++) {
    await page.waitForTimeout(100);
    const left = await page.locator(tab).evaluate((el) => el.getBoundingClientRect().left);
    if (left === last) return;
    last = left;
  }
  throw new Error(`${tab} never stopped moving`);
}

test('every community tab holds its label and none is drawn over another, 320 to 1280 px at 100%, 160% and 200% text', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375', 'one phone project sets every size itself');
  await routeFixtures(page);
  await openRoute(page, context, {
    id: 'commanders',
    path: '/community/commanders',
    ready: '.commander-card',
  });
  await fonts(page, 'dejavu');
  const tabCount = await page.locator(TAB).count();
  expect(tabCount).toBe(4);
  await sweep(page, {
    widths: [320, 375, { width: 667, height: 375 }, 1280],
    scales: [1, 1.6, 2],
    height: 667,
    each: async ({ where }) => {
      // The label is inside its own box.
      const short = await page.$$eval(TAB, (tabs) =>
        tabs
          .filter((t) => t.scrollWidth > t.clientWidth)
          .map((t) => `"${t.textContent?.trim()}" ${t.scrollWidth} > ${t.clientWidth}`),
      );
      expect.soft(short, `tab narrower than its label at ${where}`).toEqual([]);
      await noOverlappingText(page, STRIP, { where });
      // A strip that pans clips what is scrolled away on purpose, so each tab is brought into
      // view and measured on its own: whole, on screen, and not cut.
      for (let i = 1; i <= tabCount; i++) {
        const tab = `${STRIP} > ${TAB}:nth-child(${i})`;
        await scrollTabIn(page, tab);
        await noClippedControls(page, tab, { where: `${tab} at ${where}` });
        await noCutText(page, tab, { where: `${tab} at ${where}` });
      }
    },
  });
});
