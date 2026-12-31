import type { Page } from '@playwright/test';
import {
  capture,
  expect,
  findClippedControls,
  findHorizontalScroll,
  findInteractions,
  findTextLayout,
  resize,
  settle,
  settleLayout,
  test,
  textScale,
} from './support/kit';
import {
  openPage,
  pageData,
  screens,
  names,
  type Screen,
  type Size,
  type Name,
} from './support/page-data';

async function controlOverlaps(page: Page) {
  return page.locator('main.app-content').evaluate((main) => {
    const selector =
      'button,a[href],input:not([type=hidden]),select,textarea,[role=button],[role=radio],[role=combobox],[role=switch],[role=checkbox]';
    const controls = Array.from(main.querySelectorAll(selector))
      .filter(
        (e) =>
          !e.closest('[inert],.sr-only,app-card-search-panel:not(.is-open)') &&
          e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }),
      )
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 1 && r.height > 1)
      .sort((a, b) => a.r.top - b.r.top);
    const hits: string[] = [];
    const rename: string[] = [];
    const name = (el: Element) => [el.localName, ...Array.from(el.classList)].join('.');
    for (const [i, a] of controls.entries()) {
      for (let j = i + 1; j < controls.length && controls[j].r.top < a.r.bottom; j++) {
        const b = controls[j];
        // The search switches occupy reserved input padding. Each stack deliberately fans its art.
        if (
          a.el.matches('.filter-input') &&
          b.el.matches('.search-mode') &&
          b.r.left >= a.r.right - parseFloat(getComputedStyle(a.el).paddingRight)
        )
          continue;
        if (
          a.el.matches('.card-open') &&
          b.el.matches('.card-open') &&
          a.el.closest('.visual-stack') &&
          a.el.closest('.visual-stack') === b.el.closest('.visual-stack')
        )
          continue;
        if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
        const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
        const h = Math.min(a.r.bottom, b.r.bottom) - b.r.top;
        const pair =
          a.el.matches('.rename-btn') && b.el.matches('.deck-tag-summary') ? rename : hits;
        if (w > 0 && h > 0)
          pair.push(name(a.el) + ' and ' + name(b.el) + ' overlap ' + w + ' x ' + h + ' px');
      }
    }
    return { hits, rename };
  });
}
async function geometry(page: Page, screen: Screen) {
  return page.evaluate(({ header, item }) => {
    const host = document.querySelector(header)!;
    const controls = Array.from(host.querySelectorAll('button,a[href],[role=button]')).filter((e) =>
      e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }),
    );
    const boxes: Record<string, number> = { 'header height': host.getBoundingClientRect().height };
    const first = document.querySelector(item);
    if (first) boxes['first card top'] = first.getBoundingClientRect().top;
    for (const [i, el] of controls.entries()) {
      const { x, y, width, height } = el.getBoundingClientRect();
      const key =
        i +
        ' ' +
        (Array.from(el.classList)
          .filter((c) => c.endsWith('-btn') || c.startsWith('tool-btn'))
          .pop() ||
          el.classList[0] ||
          el.getAttribute('aria-label') ||
          el.localName);
      for (const [axis, n] of Object.entries({ x, y, width, height })) boxes[key + ' ' + axis] = n;
    }
    return boxes;
  }, screens[screen]);
}

const projects = ['se-375', 'ipad-744', 'desktop-1280', 'desktop-1920'];
const variants: Name[] = ['words', 'solid'];

async function show(page: Page, screen: Screen, size: Size, variant: Name = 'words') {
  await pageData(page, size, variant);
  await openPage(page, screen, size);
  await settle(page);
  await settleLayout(page);
  const boxes = await geometry(page, screen);
  expect(Object.keys(boxes).length, screen + ' header controls').toBeGreaterThan(4);
  if (size === 'empty') await expect(page.locator(screens[screen].item)).toHaveCount(0);
  else expect(boxes['first card top'], screen + ' first item').toBeDefined();
  return boxes;
}

function compare(normal: Record<string, number>, full: Record<string, number>, label: string) {
  const keys = new Set([...Object.keys(normal), ...Object.keys(full)]);
  const diff = Array.from(keys)
    .filter((k) => !(Math.abs(normal[k] - full[k]) <= 1))
    .map((k) => k + ' ' + normal[k] + ' -> ' + full[k]);
  expect.soft(diff, label + ' normal to full (px)').toEqual([]);
}

async function check(page: Page, screen: Screen, size: Size, variant: Name) {
  const label = screen + ' ' + size + ' ' + variant;
  const boxes = await show(page, screen, size, variant);
  const detail = screen === 'deck' || screen === 'binder';
  if (size === 'full') {
    await capture(page, screen + '-' + variant);
    if (detail) await expect(page.locator('.detail-header h1')).toHaveText(names[variant]);
    else {
      const tiles = page.locator(screens[screen].item);
      await expect(tiles.locator('app-tile-art img')).toHaveCount(100);
      await expect(tiles.locator('app-no-art')).toHaveCount(100);
    }
    if (screen === 'binder')
      await expect(page.locator('.collection-paging')).toContainText('Page 1 of 100');
    if (screen === 'deck') {
      await expect(page.locator('.deck-status-btn')).toContainText('5 to fix');
      await expect(page.locator('.deck-count')).toContainText('250 cards');
      if (page.viewportSize()!.width >= 1280) {
        const summary = page.locator('.deck-tag-summary');
        await expect(summary).toBeVisible();
        await expect(summary.locator('.deck-tag')).toHaveCount(30);
        const lines = await summary.evaluate((e) =>
          Array.from(
            new Set(
              Array.from(e.children)
                .filter((c) => c.checkVisibility({ checkVisibilityCSS: true }))
                .map((c) => {
                  const r = c.getBoundingClientRect();
                  return Math.round(r.top + r.height / 2);
                }),
            ),
          ),
        );
        expect.soft(lines, 'tag summary line centres (px)').toHaveLength(1);
      }
    }
  }

  const scope = 'main.app-content';
  const toggle = page.locator('.name-toggle');
  const clamped = screen === 'binder' && (await toggle.isVisible());
  // A clamp is readable only if the control really reveals the entire name.
  const { cut, overlap } = await findTextLayout(
    page,
    scope,
    clamped ? ['.header-title .header-name'] : [],
  );
  const clipped = await findClippedControls(page, scope, [
    '[inert]',
    'app-card-search-panel:not(.is-open)',
  ]);
  const { hits, rename } = await controlOverlaps(page);
  const scroll = await findHorizontalScroll(page, scope);
  for (const [kind, list] of Object.entries({ cut, overlap, clipped, scroll, hits }))
    expect.soft(list, label + ' ' + kind).toEqual([]);
  // The desktop Rename/Tags pair has its own failing case below.
  if (
    screen !== 'deck' ||
    page.viewportSize()!.width < 1280 ||
    (size === 'full' && page.viewportSize()!.width === 1280)
  )
    expect.soft(rename, label).toEqual([]);
  if (clamped) {
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await settle(page);
    expect
      .soft(await findTextLayout(page, scope), label + ' expanded')
      .toEqual({ cut: [], overlap: [] });
    await toggle.click();
    await settle(page);
  }
  // Hover and focus header actions. Only open the inline Insights disclosure here.
  const actions = await findInteractions(page, screens[screen].header, undefined, [], {
    minControls: 1,
    skipControls: ':is([aria-expanded],[aria-haspopup],[aria-pressed]):not(.insights-btn)',
  });
  expect.soft(actions, label).toEqual({ cut: [], scrollbar: [], samestate: [] });
  return boxes;
}

test.beforeEach(({}, info) => {
  test.skip(!projects.includes(info.project.name));
});
for (const screen of Object.keys(screens) as Screen[]) {
  for (const size of ['empty', 'normal', 'full'] as const) {
    test(screen + ' ' + size, async ({ page }) => {
      const errors: string[] = [];
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.location().url + ' ' + m.text());
      });
      page.on('pageerror', (e) => errors.push(e.message));
      const detail = screen === 'deck' || screen === 'binder';
      const normal = !detail && size === 'full' ? await show(page, screen, 'normal') : null;
      const full = await check(page, screen, size, 'words');
      if (normal) compare(normal, full, screen);
      if (detail && size === 'full') await check(page, screen, size, 'solid');
      expect(errors, screen + ' ' + size + ' console').toEqual([]);
    });
  }
}

for (const screen of ['deck', 'binder'] as const) {
  // Long names and the binder description move header actions and the first card.
  test.fixme(screen + ' keeps header and first card geometry with full data', async ({ page }) => {
    const normal = await show(page, screen, 'normal');
    for (const variant of variants)
      compare(normal, await show(page, screen, 'full', variant), screen + ' ' + variant);
  });
}

// Rename overlaps the tag summary by 7 px vertically in the wide header.
test.fixme('deck Rename and Tags have separate hit areas', async ({ page }) => {
  test.skip(page.viewportSize()!.width < 1280);
  for (const size of ['empty', 'normal', 'full'] as const) {
    await show(page, 'deck', size);
    expect.soft((await controlOverlaps(page)).rename, size).toEqual([]);
  }
});

// At 320 px and double text Add cards is clipped and the board tabs disappear.
test.fixme('deck actions remain readable at 320 px with double text', async ({ page }, info) => {
  test.skip(info.project.name !== 'se-375');
  await show(page, 'deck', 'full');
  await resize(page, { width: 320, height: 568 });
  await textScale(page, 2);
  expect.soft(await findTextLayout(page, 'main.app-content')).toEqual({ cut: [], overlap: [] });
  expect(
    await page.locator('.detail-body').evaluate((e) => e.clientHeight),
    'deck body height (px)',
  ).toBeGreaterThan(0);
});

// Collections clips 120 px of description to 80 px at double text.
test.fixme('Collections shows the description at 320 px with double text', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'se-375');
  await show(page, 'collections', 'full');
  await resize(page, { width: 320, height: 568 });
  await textScale(page, 2);
  expect(await findTextLayout(page, 'main.app-content')).toEqual({ cut: [], overlap: [] });
});
