import type { Page } from '@playwright/test';
import {
  capture,
  ctlHeight,
  expect,
  fonts,
  noClippedControls,
  noCutText,
  openScreen,
  settle,
  sweep,
  test,
  WORST_CASE,
  type SweepStep,
} from './support/kit';
import binder from './fixtures/collection-detail.json';

// MtgEngine#705: at 320 px and 200% text the binder's sticky filter panel took 513 of 667 px, and
// a long search token, which wraps since #701, made it taller still. MtgEngine#716: "Clear all"
// sat at the end of the panning token row, so a long token pushed it off the screen (at 375 px,
// at 1280 px with 200% text, where it drew "Cle", and in forced colours). The two are one fix:
// moving Clear all out of the row narrows the token and grows the panel.
//
// The panel pins only while it takes at most 40% of the screen's height. Two numbers set it: the
// issue asks that at least half the screen under the 56 px navbar shows the page, which holds for
// any panel up to 0.5 x (H - 56), 45% of a 568 px screen and 46% of 667; and a bar at 375 x 667
// with default text and a wrapped search (33%) must keep pinning as it did. 40% sits between,
// and keeps the half for any screen taller than 280 px.

const BUDGET = 0.4;
const PHONE = [
  { width: 320, height: 568 },
  { width: 320, height: 667 },
  { width: 375, height: 667 },
  { width: 667, height: 375 },
];
const BAR = 'app-collection-detail app-card-grid-filters';

test.beforeEach(({}, info) => {
  test.skip(
    !['se-375', 'desktop-1280', 'forced-colors'].includes(info.project.name),
    'the sweep sets every size itself: se-375 and forced-colors are touch, desktop-1280 the mouse',
  );
  test.setTimeout(180_000);
});

/** The binder with a search that matches nothing, so its token is the one place it is read. */
async function openWithSearch(
  page: Page,
  context: Parameters<typeof openScreen>[1],
  query: string,
) {
  await fonts(page, 'dejavu');
  await openScreen(page, context, 'binder');
  await page.route('**/api/collections/*/query', async (route) => {
    if (!route.request().postDataJSON()?.query) return route.fallback();
    await route.fulfill({
      json: { ...binder, cards: [], pageData: { ...binder.pageData, total: 0 } },
    });
  });
  await page.locator('app-binder-search .filter-input:visible').first().fill(query);
  await expect(page.locator('.filter-token').first()).toHaveAttribute(
    'aria-label',
    `Remove Search: ${query}`,
  );
}

/** Every vertical scroller on the page to its start (`at: 0`) or its end (`at: 1`). */
function scrollAll(page: Page, at: 0 | 1) {
  return page.evaluate((end) => {
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('*'))) {
      if (!/(auto|scroll)/.test(getComputedStyle(el).overflowY)) continue;
      el.scrollTop = end ? el.scrollHeight : 0;
    }
  }, at);
}

/** How the bar sits: pinned or not, its height, and where it is against its scroller. */
function panel(page: Page) {
  return page.evaluate((bar) => {
    const host = document.querySelector<HTMLElement>(bar)!;
    const r = host.getBoundingClientRect();
    return {
      sticky: getComputedStyle(host).position === 'sticky',
      height: Math.round(r.height),
      top: Math.round(r.top),
      scrollerTop: Math.round(host.parentElement!.getBoundingClientRect().top),
      screen: innerHeight,
    };
  }, BAR);
}

/**
 * Scrolls `selector` into view the way a reader gets to it: every scroller to its end (the
 * binder's grid scrolls inside a page that scrolls too), then the nearest edge, so nothing is
 * moved further than it has to be. Then the box, and whether any token row was panned for it.
 */
async function reach(page: Page, selector: string) {
  await scrollAll(page, 1);
  return page
    .locator(selector)
    .first()
    .evaluate((el) => {
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      const r = el.getBoundingClientRect();
      return {
        onScreen: [r.left >= 0, r.right <= innerWidth, r.top >= 0, r.bottom <= innerHeight],
        box: `${Math.round(r.left)}..${Math.round(r.right)} x ${Math.round(r.top)}..${Math.round(r.bottom)} of ${innerWidth} x ${innerHeight}`,
        cut: el.scrollWidth > el.clientWidth,
        panned: Array.from(document.querySelectorAll('.filter-tokens, .filter-tokens *')).some(
          (n) => n.scrollLeft > 0,
        ),
      };
    });
}

/** A kit check recorded as a soft failure, so the sweep goes on and reports every size. */
async function soft(check: Promise<void>) {
  const failure = await check.then(
    () => '',
    (e: Error) => e.message,
  );
  expect.soft(failure).toBe('');
}

async function check(page: Page, query: string, step: SweepStep) {
  const where = `with a ${query.length}-character search at ${step.where}`;

  // #705: a pinned bar is never taller than its share of the screen. Scrolled to the end, so a
  // pinned bar sits at its scroller's top.
  await scrollAll(page, 1);
  const end = await panel(page);
  if (end.sticky)
    expect
      .soft(end.height, `px of the ${end.screen} px screen the pinned bar takes ${where}`)
      .toBeLessThanOrEqual(Math.floor(end.screen * BUDGET));
  // A bar that fits its share still pins at the top of its scroller (375 x 667, default text).
  if (step.width === 375 && step.height === 667 && step.scale === 1) {
    expect.soft(end.sticky, `the bar pins ${where}`).toBe(true);
    expect.soft(end.top, `the bar stuck to its scroller's top ${where}`).toBe(end.scrollerTop);
  }
  await capture(page, `705-end-${query.length}-${step.width}x${step.height}-${step.scale}`);

  // #716: Clear all is whole on the screen without panning the token row.
  const c = await reach(page, '.filter-tokens .clear');
  expect.soft(c.panned, `the token row panned to show Clear all ${where}`).toBe(false);
  expect.soft(c.onScreen, `Clear all box ${c.box} ${where}`).toEqual([true, true, true, true]);
  expect.soft(c.cut, `Clear all's label cut ${where}`).toBe(false);
  await capture(page, `716-clear-${query.length}-${step.width}x${step.height}-${step.scale}`);
  await soft(
    noClippedControls(page, 'app-collection-filters', {
      where,
      // The search field holds the long query and scrolls it, as any input does.
      skip: ['app-binder-search'],
    }),
  );

  // The Search token stays reachable and whole: the "No cards match" message cuts its copy of
  // the query because the token reads it in full (MtgEngine#701).
  const t = await reach(page, '.filter-token');
  expect.soft(t.onScreen, `the Search token ${t.box} ${where}`).toEqual([true, true, true, true]);
  await soft(noCutText(page, '.filter-token', { where: `search token ${where}` }));
  await capture(page, `705-token-${query.length}-${step.width}x${step.height}-${step.scale}`);
}

for (const query of WORST_CASE.searches) {
  test(`the filter bar leaves the page its share and Clear all stays whole, "${query.slice(0, 20)}…", at 320 to 1280 px and 100% and 200% text`, async ({
    page,
    context,
  }, info) => {
    await openWithSearch(page, context, query);
    await sweep(page, {
      widths: info.project.name === 'desktop-1280' ? [{ width: 1280, height: 800 }] : PHONE,
      scales: [1, 2],
      each: (step) => check(page, query, step),
    });
  });
}

// MtgEngine#1101: a rule written into the middle of a selector list took this panel's chips away.
test("the Filters panel's chips are as tall as every control", async ({ page, context }, info) => {
  await openScreen(page, context, 'binder');
  await page
    .getByRole('button', { name: /^Filters/ })
    .first()
    .click();
  // The panel grows as it opens, and its chips with it.
  await settle(page);
  const chip = page.locator('app-collection-filters .binder-panel [data-chips="types"] button');
  expect((await chip.first().boundingBox())!.height).toBeCloseTo(
    ctlHeight(info.project.use.hasTouch, page.viewportSize()!.width),
  );
});
