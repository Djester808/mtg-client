import type { BrowserContext, Page } from '@playwright/test';
import {
  capture,
  expect,
  fonts,
  noClippedControls,
  noHorizontalScroll,
  openScreen,
  resize,
  settle,
  sweep,
  test,
  textScale,
  WORST_CASE,
} from './support/kit';
import binder from './fixtures/collection-detail.json';

// MtgEngine#461 and #459: the binder's filter tokens pan in `.token-rail` (since #705/#716 it is
// the rail alone, with Clear all in a slot of its own). A rail wider than the screen was cut flat
// at the glass, so it read as a clipped control. It carries `appScrollEdges` now: the shared
// `scroll-edge-fade` dims the edge that has more tokens past it, and a token that keyboard focus
// reaches is brought clear of the fade. Measured in DejaVu Sans for both font tokens, the face CI
// draws.

const RAIL = '.token-rail';
const TOKEN = `${RAIL} .filter-token`;
/** The width of `scroll-edge-fade`, the mask over whichever edge has more tokens past it. */
const FADE = 28;
/** How the computed mask spells a fade out to transparent at the left edge, and at the right. */
const FADES_LEFT = /rgba\(0, 0, 0, 0\) 0px/;
const FADES_RIGHT = /rgba\(0, 0, 0, 0\) 100%/;

/**
 * In the page: wait until the rail has stopped moving (its scrollLeft the same for 5 frames) and
 * then two frames more for `scroll`, which is where `appScrollEdges` moves the fade, to be
 * dispatched. Two frames alone were not enough on a loaded machine.
 */
function quiet(page: Page) {
  return page.locator(RAIL).evaluate(async (r) => {
    const frame = () => new Promise((done) => requestAnimationFrame(done));
    let last = -1;
    let same = 0;
    for (let i = 0; i < 120 && same < 5; i++) {
      await frame();
      same = r.scrollLeft === last ? same + 1 : 0;
      last = r.scrollLeft;
    }
    await frame();
    await frame();
  });
}

/** Chips the reader taps in the Filters panel: the first `n` of each facet. */
const CHIPS = [
  ['types', 2],
  ['colors', 2],
  ['rarities', 2],
] as const;

/**
 * A facet's chips in the open Filters panel. The bar keeps a hidden `types` row of its own, and
 * the panel shows only the active types until the binder's choices arrive: unscoped, a click
 * landed on the hidden row and waited for it for ever on CI's slower Chrome.
 */
const facetChips = (page: Page, facet: string) =>
  page.getByRole('dialog', { name: 'Filters' }).locator(`[data-chips="${facet}"]`);
/** Tap a type by name, which waits for the choices to bring it. */
const tapType = (page: Page, name: string) =>
  facetChips(page, 'types').getByRole('button', { name, exact: true }).click();

test.beforeEach(({}, info) => {
  test.skip(
    !['se-375', 'desktop-1280', 'forced-colors'].includes(info.project.name),
    'the sweep sets every size itself: se-375 and forced-colors are touch, desktop-1280 the mouse',
  );
  test.setTimeout(180_000);
});

/** The binder with a search and, when `facets`, a handful of chips tapped, so the rail has tokens. */
async function openWithTokens(
  page: Page,
  context: BrowserContext,
  query: string,
  facets: boolean,
): Promise<void> {
  await fonts(page, 'dejavu');
  await openScreen(page, context, 'binder');
  await page.route('**/api/collections/*/query', async (route) => {
    if (!route.request().postDataJSON()?.query) return route.fallback();
    await route.fulfill({
      json: { ...binder, cards: [], pageData: { ...binder.pageData, total: 0 } },
    });
  });
  await page.locator('app-binder-search .filter-input:visible').first().fill(query);
  if (facets) {
    await page.locator('app-collection-filters .filters-trigger').first().click();
    for (const [facet, count] of CHIPS)
      for (let i = 0; i < count; i++)
        await facetChips(page, facet).locator('button').nth(i).click();
    await page.getByRole('button', { name: 'Done' }).click();
  }
  await expect(page.locator(TOKEN).first()).toBeVisible();
  await textScale(page, 1);
  await settle(page.locator(RAIL));
}

/**
 * What the rail says and what is true of it, measured two frames after the last scroll: a
 * scroll's event, which is where `appScrollEdges` moves the fade, is dispatched in the next frame,
 * not when scrollLeft changes (the same wait community-tabs.spec.ts makes).
 */
async function rail(page: Page) {
  await quiet(page);
  return page.evaluate(
    ({ rail, fade }) => {
      const r = document.querySelector<HTMLElement>(rail)!;
      const max = r.scrollWidth - r.clientWidth;
      const mask = getComputedStyle(r).maskImage;
      return {
        fade: {
          left: r.classList.contains('can-scroll-left'),
          right: r.classList.contains('can-scroll-right'),
        },
        // What is really past each edge, by the directive's own 2 px tolerance.
        overflow: { left: r.scrollLeft > 2, right: r.scrollLeft < max - 2 },
        pans: max > 2,
        scrollLeft: Math.round(r.scrollLeft),
        max: Math.round(max),
        // `none` is no fade; the gradient's stops say which edge it dims.
        mask: mask === 'none' ? 'none' : mask.replace(/\s+/g, ' '),
        fadeWidth: fade,
      };
    },
    { rail: RAIL, fade: FADE },
  );
}

/**
 * How much of `token` is under a fade or past the rail, in px: 0 is whole and clear. A token
 * wider than the rail less both fades (a long search wraps in a chip up to 95% of the rail, #701)
 * cannot be clear of them, so it is held to the rail's own box.
 */
async function hiddenPx(page: Page, token: string) {
  await quiet(page);
  return page.evaluate(
    ({ rail, token, fade }) => {
      const r = document.querySelector<HTMLElement>(rail)!;
      const t = document.querySelector<HTMLElement>(token)!;
      const box = r.getBoundingClientRect();
      const at = t.getBoundingClientRect();
      const room = at.width <= box.width - 2 * fade;
      const left = room && r.classList.contains('can-scroll-left') ? fade : 0;
      const right = room && r.classList.contains('can-scroll-right') ? fade : 0;
      return Math.round(Math.max(0, box.left + left - at.left, at.right - (box.right - right)));
    },
    { rail: RAIL, token, fade: FADE },
  );
}

test('the rail fades only the edge that has more tokens past it, and nothing when they all fit', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name === 'desktop-1280', 'a phone row: the mouse project fits it');
  await resize(page, { width: 320, height: 667 });
  await openWithTokens(page, context, 'li', true);

  // Pans: six chips and a search are wider than 320 px. At the start only the right edge fades.
  await page.locator(RAIL).evaluate((el) => (el.scrollLeft = 0));
  let at = await rail(page);
  expect(at.pans, 'six chips and a search pan at 320 px').toBe(true);
  expect(at.fade, 'at the start').toEqual({ left: false, right: true });
  expect(at.mask, 'the fade is drawn on the right edge only').toMatch(/to right, rgb\(0, 0, 0\)/);
  expect(at.mask).not.toMatch(FADES_LEFT);

  // Between the ends both edges fade.
  await page
    .locator(RAIL)
    .evaluate((el) => (el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2));
  at = await rail(page);
  expect(at.fade, 'in the middle').toEqual({ left: true, right: true });
  expect(at.mask, 'both edges are drawn').toMatch(FADES_LEFT);
  expect(at.mask, 'both edges are drawn').toMatch(FADES_RIGHT);

  // At the end only the left edge fades, so the last token is fully legible.
  await page.locator(RAIL).evaluate((el) => (el.scrollLeft = el.scrollWidth));
  at = await rail(page);
  expect(at.fade, 'at the end').toEqual({ left: true, right: false });
  expect(at.mask, 'the fade is drawn on the left edge only').toMatch(FADES_LEFT);
  expect(at.mask).not.toMatch(FADES_RIGHT);
  expect(await hiddenPx(page, `${TOKEN}:last-child`), 'the last token at the end').toBe(0);
});

test('the rail draws no fade when its tokens fit', async ({ page, context }) => {
  await resize(page, { width: 375, height: 667 });
  await openWithTokens(page, context, 'li', false);
  const at = await rail(page);
  expect(at.pans, 'one short token fits').toBe(false);
  expect(at.fade).toEqual({ left: false, right: false });
  expect(at.mask).toBe('none');
});

test('a token keyboard focus reaches is brought whole and clear of the fade', async ({
  page,
  context,
}) => {
  await resize(page, { width: 320, height: 667 });
  await openWithTokens(page, context, 'li', true);
  await page.locator(RAIL).evaluate((el) => (el.scrollLeft = 0));
  await settle(page.locator(RAIL));
  const count = await page.locator(TOKEN).count();
  expect(count).toBeGreaterThanOrEqual(5);
  // Tab from the first token to the last, as a keyboard reader does.
  await page.locator(TOKEN).first().focus();
  for (let i = 1; i < count; i++) {
    await page.keyboard.press('Tab');
    await settle(page.locator(RAIL));
    expect(
      await hiddenPx(page, `${TOKEN}:nth-child(${i + 1})`),
      `token ${i + 1} of ${count} under the fade or off the rail after Tab`,
    ).toBe(0);
  }
  await expect(page.locator(TOKEN).last()).toBeFocused();
  // Shift+Tab walks back and brings the earlier ones in.
  await page.keyboard.press('Shift+Tab');
  await settle(page.locator(RAIL));
  expect(await hiddenPx(page, `${TOKEN}:nth-child(${count - 1})`)).toBe(0);
});

test('forced colours still draw an edge cue on a rail that pans', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'forced-colors', 'the forced-colors project only');
  await resize(page, { width: 320, height: 667 });
  await openWithTokens(page, context, 'li', true);
  await page.locator(RAIL).evaluate((el) => (el.scrollLeft = 0));
  const at = await rail(page);
  expect(at.fade).toEqual({ left: false, right: true });
  // The mode drops every background-image but keeps a mask: the shared fade still dims the edge.
  expect(at.mask, 'the mask survives forced colours').not.toBe('none');
  const forced = await page.evaluate(() => matchMedia('(forced-colors: active)').matches);
  expect(forced).toBe(true);
});

for (const query of WORST_CASE.searches) {
  test(`the rail's fade tells the truth and its tokens stay reachable, "${query.slice(0, 20)}…", at 320 to 1280 px and 100% and 200% text`, async ({
    page,
    context,
  }, info) => {
    await openWithTokens(page, context, query, true);
    await sweep(page, {
      widths:
        info.project.name === 'desktop-1280'
          ? [{ width: 1280, height: 800 }]
          : [
              { width: 320, height: 568 },
              { width: 375, height: 667 },
              { width: 667, height: 375 },
            ],
      scales: [1, 2],
      each: async ({ where }) => {
        for (const end of [0, 1] as const) {
          await page.locator(RAIL).evaluate((el, atEnd) => {
            el.scrollLeft = atEnd ? el.scrollWidth : 0;
          }, end);
          const at = await rail(page);
          // The fade is what tells a reader there is more rail, so it agrees with the overflow.
          expect
            .soft(at.fade, `fade classes with the rail at ${end ? 'end' : 'start'}, ${where}`)
            .toEqual(at.overflow);
          expect
            .soft(at.mask !== 'none', `a drawn fade where the rail pans, ${where}`)
            .toBe(at.fade.left || at.fade.right);
        }
        // Every token, brought in by keyboard focus, is whole and clear of the fade.
        const count = await page.locator(TOKEN).count();
        for (let i = 1; i <= count; i++) {
          await page.locator(`${TOKEN}:nth-child(${i})`).focus();
          await settle(page.locator(RAIL));
          expect
            .soft(
              await hiddenPx(page, `${TOKEN}:nth-child(${i})`),
              `token ${i} hidden px, ${where}`,
            )
            .toBe(0);
        }
        await noClippedControls(page, 'app-collection-filters .clear', { where });
      },
    });
  });
}

// Add through Filters, then check the new chip before keyboard focus can reveal it.
for (const size of [
  { width: 375, height: 667 },
  { width: 320, height: 568 },
  { width: 667, height: 375 },
  { width: 1280, height: 800 },
]) {
  test(`one row keeps Clear all beside 1, 4, 8 and 12 filters at ${size.width}px`, async ({
    page,
    context,
  }, info) => {
    test.skip((size.width === 1280) !== (info.project.name === 'desktop-1280'));
    await resize(page, size);
    await fonts(page, 'dejavu');
    await openScreen(page, context, 'binder');
    const types = [
      'Creature',
      'Instant',
      'Sorcery',
      'Enchantment',
      'Artifact',
      'Land',
      'Planeswalker',
      'Token',
      'Other',
      'Battle',
      'Tribal',
      'Kindred',
    ];
    await page.route('**/api/collections/*/filter-choices', (route) =>
      route.fulfill({ json: { types, tags: [] } }),
    );
    const bar = page.locator('app-collection-detail app-card-grid-filters');
    const chips = page.locator('.filter-tokens .filter-token');
    const clear = page.locator('.filter-tokens .clear');
    let height = 0;
    let added = 0;
    for (const count of [1, 4, 8, 12]) {
      await page.locator('app-collection-filters .filters-trigger').click();
      while (added < count) await tapType(page, types[added++]);
      await page.getByRole('button', { name: 'Done' }).click();
      await expect(chips).toHaveCount(count);
      await settle(bar);
      const label = count + ' filters at ' + size.width;
      if (count === 8) await capture(page, 'chips-' + size.width);
      const current = (await bar.boundingBox())!.height;
      if (count === 1) height = current;
      expect.soft(current, label).toBe(height);
      if (size.width === 375) await expect.soft(bar).toHaveCSS('position', 'sticky');
      await expect.soft(clear).toBeInViewport({ ratio: 1 });
      const first = (await chips.first().boundingBox())!;
      const last = (await chips.last().boundingBox())!;
      const button = (await clear.boundingBox())!;
      expect.soft(last.y, label).toBe(first.y);
      expect.soft(button.y, label).toBe(first.y);
      await noHorizontalScroll(page, label);
      const railBox = (await page.locator(RAIL).boundingBox())!;
      const gap = button.x - railBox.x - railBox.width;
      expect.soft(gap, label).toBeGreaterThanOrEqual(0);
      expect.soft(gap, label).toBeLessThanOrEqual(16);
      if (count === 1) expect.soft(button.x - last.x - last.width, label).toBeCloseTo(8, 1);
      expect.soft(await hiddenPx(page, TOKEN + ':last-child'), 'new chip ' + label).toBe(0);
    }
    await chips.first().focus();
    for (let i = 0; i < 12; i++) {
      await expect(chips.nth(i)).toBeFocused();
      expect(await hiddenPx(page, TOKEN + ':nth-child(' + (i + 1) + ')')).toBe(0);
      await page.keyboard.press('Tab');
    }
    await expect(clear).toBeFocused();
  });
}

// The chip row spans the bar's grid. With no flexible track it widened the controls' own tracks.
for (const width of [1024, 1280, 1920]) {
  test(`filters leave the bar's controls where they were at ${width}px`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'these widths are a mouse screen');
    await resize(page, { width, height: 800 });
    await fonts(page, 'dejavu');
    await openScreen(page, context, 'binder');
    const types = Array.from({ length: 12 }, (_, i) => 'Type' + i);
    await page.route('**/api/collections/*/filter-choices', (route) =>
      route.fulfill({ json: { types, tags: [] } }),
    );
    const bar = page.locator('app-collection-detail app-card-grid-filters');
    const boxes = async () => {
      await settle(bar);
      const at = async (selector: string) => (await bar.locator(selector).first().boundingBox())!;
      return {
        search: await at('app-binder-search .filter-input'),
        filters: await at('.filters-trigger'),
        view: await at('.view-trigger'),
        select: await at('.collection-select'),
      };
    };
    const bare = await boxes();
    let added = 0;
    for (const count of [1, 4, 8, 12]) {
      await page.locator('app-collection-filters .filters-trigger').click();
      while (added < count) await tapType(page, types[added++]);
      await page.getByRole('button', { name: 'Done' }).click();
      await expect(page.locator(TOKEN)).toHaveCount(count);
      const now = await boxes();
      const label = count + ' filters at ' + width;
      const badge = now.filters.width - bare.filters.width;
      expect.soft(badge, 'Filters grows by its badge, ' + label).toBeGreaterThanOrEqual(0);
      expect.soft(badge, 'Filters grows by its badge, ' + label).toBeLessThanOrEqual(40);
      for (const name of ['search', 'filters', 'view', 'select'] as const) {
        const moved = name === 'view' || name === 'select' ? badge : 0;
        expect.soft(now[name].x - moved, name + ' x, ' + label).toBeCloseTo(bare[name].x, 0);
        if (name !== 'filters')
          expect.soft(now[name].width, name + ' width, ' + label).toBeCloseTo(bare[name].width, 0);
      }
      // The chips have the whole bar, and pan only when they are wider than it.
      const row = await page.locator('.filter-tokens').evaluate((group) => {
        const rail = group.querySelector('.token-rail')!;
        const clear = group.querySelector('.clear')!;
        const grid = group.closest('.cgf-row')!;
        const style = getComputedStyle(grid);
        return {
          group: group.getBoundingClientRect().width,
          bar:
            grid.getBoundingClientRect().width -
            parseFloat(style.paddingLeft) -
            parseFloat(style.paddingRight),
          needed: rail.scrollWidth - 8 + 8 + clear.getBoundingClientRect().width,
          pans: rail.scrollWidth - rail.clientWidth > 2,
        };
      });
      expect.soft(row.group, 'chip row spans the bar, ' + label).toBeCloseTo(row.bar, 0);
      expect.soft(row.pans, 'pans only when too wide, ' + label).toBe(row.needed > row.group + 1);
      await capture(page, 'bar-' + width + '-' + count);
    }
  });
}
