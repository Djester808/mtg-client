import type { BrowserContext, Page } from '@playwright/test';
import {
  expect,
  fonts,
  noClippedControls,
  noCutText,
  noOverlappingText,
  openRoute,
  resize,
  routeFixtures,
  settle,
  sweep,
  test,
  textScale,
} from './support/kit';

// MtgEngine#654: at 375 px the Commanders tab was an 82 px box around a 94 px label, so the label
// ran over Explore ("COMMANDERSEXPLORE"). A tab keeps the room its own label needs. The strip
// pans (with its faded edge) when four such tabs are wider than the screen, and each tab, brought
// into view, is whole. Measured in DejaVu Sans for both font tokens, the face CI draws.

const STRIP = '.community-tabs';
const TAB = '.community-tab';
/** The width of `scroll-edge-fade`, the mask over whichever edge has more strip past it. */
const FADE = 28;

type Route = { id: string; path: string; ready: string };
const FORUM: Route = { id: 'forum', path: '/community/forum', ready: TAB };
const COMMANDERS: Route = {
  id: 'commanders',
  path: '/community/commanders',
  ready: '.commander-card',
};
const PLAYERS: Route = { id: 'players', path: '/community/players', ready: '.pl-card' };

/**
 * Where `tab` sits in the strip: how many px of it are under a fade or past the strip, how far
 * its centre is from the strip's, and whether the strip is at an end of its pan (where a tab
 * cannot be centred). Also the fade classes beside the real overflow: the fade is what tells a
 * reader there is more strip, so the two have to agree.
 *
 * Measured two frames after the last scroll: a scroll's `scroll` event, which is where
 * `appScrollEdges` moves the fade, is dispatched in the next frame, not when scrollLeft
 * changes. On CI that frame came after the measurement and the fade read one step behind.
 */
function placement(page: Page, tab: string) {
  return page.evaluate(
    async ({ strip, tab, fade }) => {
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      const s = document.querySelector<HTMLElement>(strip)!;
      const t = document.querySelector<HTMLElement>(tab)!;
      const box = s.getBoundingClientRect();
      const r = t.getBoundingClientRect();
      const fadedLeft = s.classList.contains('can-scroll-left');
      const fadedRight = s.classList.contains('can-scroll-right');
      const max = s.scrollWidth - s.clientWidth;
      return {
        label: t.textContent!.trim(),
        hidden: Math.max(
          0,
          box.left + (fadedLeft ? fade : 0) - r.left,
          r.right - (box.right - (fadedRight ? fade : 0)),
        ),
        offCentre: Math.abs(r.left + r.width / 2 - (box.left + box.width / 2)),
        atEnd: s.scrollLeft <= 1 || s.scrollLeft >= max - 1,
        fade: { left: fadedLeft, right: fadedRight },
        overflow: { left: s.scrollLeft > 2, right: s.scrollLeft < max - 2 },
      };
    },
    { strip: STRIP, tab, fade: FADE },
  );
}

/** Opens a community page at 320 px, in CI's face, at 200% text. */
async function openNarrowLarge(page: Page, context: BrowserContext, route: Route): Promise<void> {
  await resize(page, { width: 320, height: 667 });
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  await openRoute(page, context, route);
  await textScale(page, 2);
  await settle(page.locator(STRIP));
}

test('every community tab holds its label and none is drawn over another, at 320 px and the project size, 100% to 200% text', async ({
  page,
  context,
}, info) => {
  const own = info.project.use.viewport!;
  await routeFixtures(page);
  await openRoute(page, context, COMMANDERS);
  await fonts(page, 'dejavu');
  const tabCount = await page.locator(TAB).count();
  expect(tabCount).toBe(4);
  await sweep(page, {
    // Each project at its own size, and on a phone also the narrowest width the app supports.
    widths: info.project.use.hasTouch ? [320, own] : [own],
    scales: [1, 1.6, 2],
    height: own.height,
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
      // view and measured on its own: whole, on screen, not cut, and the fade on the side
      // that still has strip past it.
      for (let i = 1; i <= tabCount; i++) {
        const tab = `${STRIP} > ${TAB}:nth-child(${i})`;
        await page
          .locator(tab)
          .evaluate((el) => el.scrollIntoView({ inline: 'center', block: 'nearest' }));
        await settle(page.locator(STRIP));
        await noClippedControls(page, tab, { where: `${tab} at ${where}` });
        await noCutText(page, tab, { where: `${tab} at ${where}` });
        const at = await placement(page, tab);
        expect.soft(at.fade, `fade classes with ${tab} in view at ${where}`).toEqual(at.overflow);
      }
    },
  });
});

// MtgEngine#670: the labels were 0.66rem (10.56 px) below the nav breakpoint, under the 12 px type
// floor. Fixed widths, so the sizes do not depend on the project: it runs once, in se-375.
test('every community tab label is at least 12 px at 320, 344, 375, 667 x 375 and 1280 px, 100% to 200% text', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375', 'fixed sizes: one project measures them all');
  const FLOOR = 12;
  await routeFixtures(page);
  await openRoute(page, context, COMMANDERS);
  await fonts(page, 'dejavu');
  await sweep(page, {
    widths: [320, 344, 375, { width: 667, height: 375 }, 1280],
    scales: [1, 1.6, 2],
    height: 667,
    each: async ({ where, scale, width }) => {
      // The bigger label must not cost the fit: at 100% text all four tabs sit in the strip
      // from 344 px (the fold) up with nothing to pan. At 320 px, in DejaVu, they are 16 px too
      // wide and pan under the fade, the fallback #654 allowed for.
      if (scale === 1) {
        const pans = await page.$eval(STRIP, (s) => s.scrollWidth > s.clientWidth);
        expect(pans, `strip pans at ${where}`).toBe(width < 344);
      }
      const sizes = await page.$$eval(TAB, (tabs) =>
        tabs.map((t) => ({
          label: t.textContent!.trim(),
          px: parseFloat(getComputedStyle(t).fontSize),
        })),
      );
      expect(sizes).toHaveLength(4);
      for (const { label, px } of sizes) {
        // 12 x 1.6 is 19.200000000000003 in floating point, so allow a hundredth of a px.
        expect
          .soft(px, `"${label}" font-size at ${where}`)
          .toBeGreaterThanOrEqual(FLOOR * scale! - 0.01);
      }
    },
  });
});

for (const route of [FORUM, COMMANDERS, PLAYERS]) {
  test(`opened on ${route.id} at 320 px and 200% text, the strip centres that tab, clear of the fade`, async ({
    page,
    context,
  }, info) => {
    test.skip(!info.project.use.hasTouch, 'the strip pans only below the nav breakpoint');
    await openNarrowLarge(page, context, route);
    const at = await placement(page, `${TAB}.active`);
    expect(at.hidden, `px of "${at.label}" under a fade or off the strip`).toBeLessThanOrEqual(0.5);
    // Centred, unless the strip is at an end of its pan and cannot go further.
    if (!at.atEnd) expect(at.offCentre, `"${at.label}" off centre`).toBeLessThanOrEqual(1);
  });
}

test('Tab and Shift+Tab bring each community tab out from under the fade at 320 px and 200% text', async ({
  page,
  context,
}, info) => {
  test.skip(!info.project.use.hasTouch, 'the strip pans only below the nav breakpoint');
  await openNarrowLarge(page, context, FORUM);
  const tabs = page.locator(TAB);
  await tabs.first().focus();
  const steps: [string, number][] = [
    ['Tab', 1],
    ['Tab', 2],
    ['Tab', 3],
    ['Shift+Tab', 2],
    ['Shift+Tab', 1],
    ['Shift+Tab', 0],
  ];
  for (const [key, i] of steps) {
    await page.keyboard.press(key);
    await expect(tabs.nth(i)).toBeFocused();
    await settle(page.locator(STRIP));
    const at = await placement(page, `${STRIP} > ${TAB}:nth-child(${i + 1})`);
    expect
      .soft(at.hidden, `px of focused "${at.label}" under a fade or off the strip after ${key}`)
      .toBeLessThanOrEqual(0.5);
  }
});
