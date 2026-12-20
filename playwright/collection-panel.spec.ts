import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { noUnansweredApi, openRoute } from './support/open-route';

// The collection's filter panel on a phone (MtgEngine#369, mtg-client#95). Its controls are
// 44 px boxes, so the shared facet block's 302 px pin (kept by the deck and the search panel)
// would wrap the seven colour boxes six over one and the CMC chips into two rows, with the
// Set select floating between them. The Karma suite cannot see this: the wrap only happens
// at a phone viewport, so it is measured here, in the real page at real widths.

const BINDER = 'c0000000-0000-4000-8000-000000000001';
const route = {
  id: 'collection-detail',
  path: `/collection/${BINDER}`,
  ready: '.card-wrap',
  signedIn: true,
};
const detail = readFileSync(join(__dirname, 'fixtures', 'collection-detail.json'), 'utf8');

test('double-faced tiles keep Flip and both quantity pairs reachable', async ({
  page,
  context,
}, info) => {
  const phone = info.project.name === 'se-375';
  test.skip(!phone && info.project.name !== 'desktop-1280', 'pointer and phone controls');
  await answerDetail(page);
  const data = JSON.parse(detail);
  data.cards[0].cardDetails.imageUriNormalBack = data.cards[1].cardDetails.imageUriNormal;
  // A Flip button in the next row must not cover this tile's expanded foil controls.
  data.cards = Array.from({ length: 20 }, (_, i) => ({
    ...data.cards[0],
    id: '60000000-0000-4000-8000-' + String(i).padStart(12, '0'),
    quantity: 9999,
    quantityFoil: 9999,
  }));
  data.pageData.totalRows = data.pageData.total = data.cards.length;
  await page.route(`**/api/collections/${BINDER}/query`, (r) => r.fulfill({ json: data }));
  const api = await openRoute(page, context, route);
  const tile = page
    .locator('.card-tile')
    .filter({ has: page.locator('.ct-flip') })
    .first();
  const flip = tile.getByTitle('Flip card');
  await expect(flip).toBeVisible();
  if (phone) {
    const rect = (await flip.boundingBox())!;
    expect(Math.min(rect.width, rect.height)).toBeGreaterThanOrEqual(44);
    await flip.tap();
    await expect(flip).toHaveClass(/is-flipped/);
    await expect(page.locator('.qty-sheet-details')).toBeHidden();
    noUnansweredApi(api);
    return;
  }
  await page.evaluate(() => document.documentElement.style.setProperty('--text-scale', '1.6'));
  await page.evaluate(() => document.fonts.ready);
  for (const zoom of [1, 0.5, 0.75, 1.5, 2]) {
    await page.mouse.move(0, 0);
    await tile.evaluate(
      (el, z) => el.closest<HTMLElement>('.card-grid')!.style.setProperty('--card-zoom', String(z)),
      zoom,
    );
    const box = (await tile.boundingBox())!;
    const badges = (await tile.locator('.tile-badges').boundingBox())!;
    const button = (await flip.boundingBox())!;
    expect(badges.y).toBeGreaterThanOrEqual(button.y + button.height);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await expect(tile.locator('.card-bottom')).toHaveCSS('opacity', '1');
    const buttons = tile.locator('.ct-flip, .card-bottom .ctrl-btn');
    await expect(buttons).toHaveCount(5);
    const sizes = await buttons.evaluateAll((items) =>
      items.map((el) => {
        const { width, height } = el.getBoundingClientRect();
        return Math.min(width, height);
      }),
    );
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(36);
    await expect
      .poll(
        () =>
          buttons.evaluateAll((items) =>
            items
              .filter((el) => {
                const r = el.getBoundingClientRect();
                return !el.contains(
                  document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
                );
              })
              .map((el) => el.getAttribute('title')),
          ),
        { timeout: 3000 },
      )
      .toEqual([]);
  }
  await flip.click();
  await expect(flip).toHaveClass(/is-flipped/);
  await page.locator('.collection-select').click();
  await expect(flip).toBeHidden();
  await expect(tile.locator('.card-bottom')).toBeHidden();
  noUnansweredApi(api);
});

/** Page-specific requests, including the hover prefetch when a resize moves a tile under the pointer. */
async function answerDetail(page: Page): Promise<void> {
  const json = (body: string) => ({ contentType: 'application/json', body });
  await page.route(`**/api/collections/${BINDER}/query`, (r) => r.fulfill(json(detail)));
  await page.route('**/api/preferences', (r) => r.fulfill(json('{}')));
  await page.route('**/api/collections/*/filter-choices', (r) =>
    r.fulfill({ json: { types: ['Battle', 'Creature', 'Other'], tags: ['Trade', 'Trade night'] } }),
  );
  for (const card of JSON.parse(detail).cards) {
    await page.route(`**/api/cards/${card.oracleId}/printings`, (r) => r.fulfill(json('[]')));
  }
}

async function openPanel(page: Page): Promise<void> {
  await page
    .getByRole('button', { name: /^Filters/ })
    .first()
    .click();
  await expect(page.getByRole('dialog', { name: 'Filters' })).toBeVisible();
  await page.evaluate(() =>
    Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))),
  );
}

/** Rows (distinct tops) of each facet group, the Set select's place, and any overflow. */
function panelGeometry(page: Page) {
  return page.evaluate(() => {
    const q = (s: string) =>
      Array.from(
        document.querySelectorAll<HTMLElement>(`app-collection-detail .binder-panel ${s}`),
      );
    const rows = (els: HTMLElement[]) => {
      const tops = els.map((e) => Math.round(e.getBoundingClientRect().top));
      return [...new Set(tops)].map((t) => tops.filter((x) => x === t).length);
    };
    const cmc = q('[data-chips="cmc"] button').map((e) => e.getBoundingClientRect());
    const set = q('.set-filter-menu .asm-btn')[0]?.getBoundingClientRect();
    const panel = document.querySelector<HTMLElement>('app-collection-detail .binder-panel')!;
    return {
      colors: rows(q('[data-chips="colors"] button')),
      cmc: rows(q('[data-chips="cmc"] button')),
      // The Set select is under the last CMC row, never level with or between CMC rows.
      setBelowCmc: !!set && set.top >= Math.max(...cmc.map((r) => r.bottom)),
      overflow:
        document.documentElement.scrollWidth -
        innerWidth +
        Math.max(0, panel.scrollWidth - panel.clientWidth),
    };
  });
}

test('chooses a printing by name and moves match options into Filters on phones', async ({
  page,
  context,
}, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'touch and keyboard');
  await answerDetail(page);
  const api = await openRoute(page, context, route);
  const box = page.getByRole('combobox', { name: 'Search this collection by name' });
  const button = page.getByRole('button', { name: 'Match case', exact: true });
  const phone = info.project.name === 'se-375';
  if (phone) {
    await expect(button).toBeHidden();
    await openPanel(page);
    const toggle = page.getByRole('switch', { name: 'Match case' });
    await toggle.tap();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await page.getByRole('button', { name: 'Done', exact: true }).tap();
  } else {
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
  }
  await box.fill('Acorn');
  const rows = page.getByRole('listbox', { name: 'Matching cards' }).getByRole('option');
  await expect(rows).toHaveCount(2);
  const card = rows.last();
  await expect(card.locator('app-set-icon img')).toHaveAttribute('src', /\/und\.svg/);
  await expect(card.locator('.ms.ms-cost.ms-shadow')).toHaveCount(2);
  await box.press('Tab');
  await expect(
    phone ? page.getByRole('button', { name: /^Filters/ }).first() : button,
  ).toBeFocused();
  await expect(box).toHaveAttribute('aria-expanded', 'false');
  await box.focus();
  await expect(card).toBeVisible();
  if (phone) await card.tap();
  else {
    await box.press('ArrowUp');
    await expect(card).toHaveAttribute('aria-selected', 'true');
    await box.press('Enter');
  }
  await expect(box).toHaveValue('Acornelia, Fashionable Filcher');
  await expect(box).toHaveAttribute('aria-expanded', 'false');
  noUnansweredApi(api);
});

test('reopening with ArrowUp brings the last card into view at large text', async ({
  page,
  context,
}, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'touch and keyboard');
  await answerDetail(page);
  const data = JSON.parse(detail);
  const template = data.cards[1];
  if (info.project.name === 'se-375') await page.setViewportSize({ width: 320, height: 568 });
  data.cards = Array.from({ length: 8 }, (_, i) => ({
    ...template,
    id: template.id.slice(0, -1) + i,
    cardDetails: { ...template.cardDetails, name: 'Acorn ' + i, imageUriSmall: '/missing-art.jpg' },
  }));
  await page.route('**/missing-art.jpg', (r) => r.abort());
  await page.route(`**/api/collections/${BINDER}/query`, (r) => r.fulfill({ json: data }));
  const api = await openRoute(page, context, route);
  await page.evaluate(() => document.documentElement.style.setProperty('--text-scale', '1.6'));
  const box = page.getByRole('combobox', { name: 'Search this collection by name' });
  await box.fill('Acorn');
  const list = page.getByRole('listbox', { name: 'Matching cards' });
  await expect(list.getByRole('option')).toHaveCount(8);
  // A sticky header can cover an option that is geometrically inside the viewport.
  const hit = (option: ReturnType<typeof page.locator>) =>
    option.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
    });
  await expect.poll(() => hit(list.getByRole('option').first())).toBe(true);
  await box.press('Escape');
  await expect(list).toBeHidden();
  await box.press('ArrowUp');
  const last = list.getByRole('option').last();
  await expect(last).toHaveAttribute('aria-selected', 'true');
  await expect(last.locator('img[width="22"]')).toBeHidden();
  await expect(last).toBeInViewport({ ratio: 0.99 });
  await expect(list).toBeInViewport({ ratio: 0.99 });
  await expect.poll(() => hit(last)).toBe(true);
  if (info.project.name === 'se-375') {
    expect(await list.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    await box.press('Tab');
    await expect(page.getByRole('button', { name: /^Filters/ }).first()).toBeFocused();
    await expect(list).toBeHidden();
    await box.focus();
    await box.press('ArrowUp');
    await expect(last).toHaveAttribute('aria-selected', 'true');
  }
  await box.press('Enter');
  await expect(box).toHaveValue('Acorn 7');
  noUnansweredApi(api);
});

test('filters the binder, counts tokens and returns focus after clearing', async ({
  page,
  context,
}, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'touch and mouse');
  await answerDetail(page);
  const api = await openRoute(page, context, route);
  const trigger = page.getByRole('button', { name: /^Filters/ }).first();
  await trigger.press('Enter');
  const panel = page.getByRole('dialog', { name: 'Filters' });
  await expect(panel.getByRole('button', { name: 'Done' })).toBeFocused({ timeout: 3000 });
  await expect(panel.locator('[data-chips=types] button')).toHaveText([
    'Creature',
    'Other',
    'Battle',
  ]);
  const reset = panel.getByRole('button', { name: 'Clear all filters' });
  await expect(reset).toBeDisabled();
  for (const name of ['Battle', 'Green', 'Rare']) {
    await panel.getByRole('button', { name, exact: true }).click();
  }
  await expect(trigger).toHaveText('Filters 3');
  await expect(panel).toContainText('Printings you own more than one copy of.');
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  const tokens = page
    .getByRole('group', { name: 'Active filters' })
    .getByRole('button', { name: /^Remove / });
  await expect(tokens).toHaveCount(3);
  await expect(tokens.first()).toHaveAccessibleName('Remove Type: Battle');
  await tokens.nth(1).press('Enter');
  await expect(tokens).toHaveCount(2);
  await expect(tokens.nth(1)).toBeFocused();
  await expect(trigger).toHaveText('Filters 2');
  await tokens.first().press('Enter');
  await expect(tokens).toHaveCount(1);
  await expect(tokens.first()).toHaveAccessibleName('Remove Rarity: Rare');
  await page.getByRole('button', { name: 'Clear all', exact: true }).click();
  await expect(tokens).toHaveCount(0);
  await expect(trigger).toHaveText('Filters');
  await expect(trigger).toBeFocused();
  await page.getByRole('button', { name: /^View: Grid · Name/ }).click();
  await expect(page.getByRole('dialog', { name: 'View' })).toBeInViewport({ ratio: 1 });
  noUnansweredApi(api);
});

test('summarizes View, keeps the sort while grouped and returns keyboard focus', async ({
  page,
  context,
}, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'touch and mouse');
  await answerDetail(page);
  const api = await openRoute(page, context, route);
  const trigger = page.getByRole('button', { name: /^View:/ });
  await expect(trigger).toContainText('Grid · Name', { timeout: 3500 });
  await expect(page.getByRole('button', { name: 'Select', exact: true })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await trigger.press('Enter');
  const view = page.getByRole('dialog', { name: 'View', exact: true });
  await expect(view.getByRole('button', { name: 'List', exact: true })).toBeFocused();
  const sort = view.getByRole('combobox', { name: 'Sort by', exact: true });
  const direction = view.getByRole('button', { name: /Sort direction/ });
  await expect(sort.locator('option')).toHaveCount(7);
  await sort.selectOption('rarity');
  await direction.click();
  await expect(trigger).toContainText('Grid · Rarity ↓');
  const group = view.getByRole('combobox', { name: /^Group by:/ });
  await group.click();
  await expect(view.getByRole('listbox').getByRole('option')).toHaveCount(14);
  await expect(view.getByRole('option', { name: 'Location', exact: true })).toHaveCount(1);
  await view.getByRole('option', { name: 'Color', exact: true }).click();
  await expect(trigger).toContainText('Grid · by Color');
  await expect(sort).toBeDisabled();
  await expect(direction).toBeDisabled();
  await expect(view.getByText('Groups set their own order')).toBeVisible();
  await group.click();
  await view.getByRole('option', { name: 'No grouping' }).click();
  await expect(trigger).toContainText('Grid · Rarity ↓');
  await expect(sort).toBeEnabled();
  await view.getByRole('button', { name: 'List', exact: true }).click();
  await expect(view.getByRole('button', { name: 'Thumbnail' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await view.getByRole('button', { name: 'Zoom in' }).click();
  await expect(view.getByRole('slider')).toHaveValue('125');
  await view.getByRole('switch', { name: 'Merge printings' }).click();
  await view.getByRole('button', { name: /^Reset/ }).click();
  await expect(trigger).toContainText('Grid · Name ↑');
  await expect(view.getByRole('slider')).toHaveValue('100');
  await expect(view.getByRole('switch', { name: 'Merge printings' })).toHaveAttribute(
    'aria-checked',
    'false',
  );
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(view).toBeHidden();
  noUnansweredApi(api);
});

test('keeps View and Build reachable while selecting at 320px and 160% text', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375', 'narrow phone');
  await page.setViewportSize({ width: 320, height: 667 });
  await answerDetail(page);
  await openRoute(page, context, route);
  await page.evaluate(() => document.documentElement.style.setProperty('--text-scale', '1.6'));
  const select = page
    .locator('app-card-grid-filters')
    .getByRole('button', { name: 'Select', exact: true });
  const trigger = page.getByRole('button', { name: /^View:/ });
  await select.click();
  await expect(select).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.select-bar')).toBeInViewport();
  await trigger.click({ timeout: 5000 });
  await page.getByRole('dialog', { name: 'View' }).getByRole('button', { name: 'Build' }).click();
  await expect(select).toHaveCount(0);
  await expect(page.locator('.select-bar')).toHaveCount(0);
  const back = page.locator('.swap-exit-btn');
  await expect(back).toHaveText('Grid');
  await expect(back).toHaveCSS('min-height', '44px');
  await back.click();
  await expect(select).toHaveAttribute('aria-pressed', 'false');
});

test('keeps Set and its focus ring inside the panel after a keyboard selection', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375', 'both phone widths');
  await answerDetail(page);
  const data = JSON.parse(detail);
  data.pageData.setOptions = [
    { value: '__all', label: 'All sets' },
    { value: 'und', label: 'UND' },
  ];
  await page.route(`**/api/collections/${BINDER}/query`, (r) => r.fulfill({ json: data }));
  await openRoute(page, context, route);
  for (const width of [320, 375]) {
    await page.setViewportSize({ width, height: 667 });
    await openPanel(page);
    const menu = page.getByRole('combobox', { name: /^Set:/ });
    await menu.scrollIntoViewIfNeeded();
    await menu.press('ArrowDown');
    await page.keyboard.press('End');
    await expect(page.getByRole('option', { name: /UND · Unsanctioned/ })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(menu).toBeFocused();
    await expect(menu).toContainText('UND');
    const edge = await menu.evaluate(
      (el) =>
        el.getBoundingClientRect().left - el.closest('.binder-panel')!.getBoundingClientRect().left,
    );
    expect(edge).toBeGreaterThanOrEqual(12);
    await page.keyboard.press('Escape');
    await expect(
      page.getByRole('button', { name: 'Remove Set: UND' }).locator('app-set-icon'),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Remove Set: UND' }).click();
  }
});

test('selects a language by name and sends its code, then clears the filter', async ({
  page,
  context,
}, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'touch and mouse');
  await answerDetail(page);
  const api = await openRoute(page, context, route);
  await openPanel(page);
  const menu = page.getByRole('combobox', { name: /^Language: / });
  await expect(menu).toHaveText('Any language');
  await expect(menu).toHaveCSS('height', info.project.use.hasTouch ? '44px' : '36px');
  // A real user scrolls the field into view before tapping it. A scroll closes fixed menus.
  await menu.evaluate((el) => {
    el.scrollIntoView({ block: 'end' });
    el.closest('.binder-panel')!.scrollBy(0, 12);
  });
  await expect(menu).toBeInViewport({ ratio: 1 });
  await menu.click();
  const languages: { name: string }[] = JSON.parse(
    readFileSync(join(__dirname, 'fixtures', 'card-languages.json'), 'utf8'),
  );
  const options = page.getByRole('listbox').getByRole('option');
  await expect(options).toHaveText(['Any language', ...languages.map((l) => l.name)]);
  for (const [name, code] of [
    ['Japanese', 'ja'],
    ['Any language', ''],
  ]) {
    const request = page.waitForRequest(`**/api/collections/${BINDER}/query`);
    await page.getByRole('option', { name, exact: true }).click();
    expect((await request).postDataJSON().language).toBe(code);
    await expect(menu).toHaveText(name);
    await expect(menu).toBeInViewport({ ratio: 1, timeout: 3000 });
    await menu.press('Enter');
    await expect(options).toHaveCount(languages.length + 1);
  }
  await page.keyboard.press('Escape');
  await expect(options).toHaveCount(0);
  await expect(menu).toBeFocused();
  noUnansweredApi(api);
});

test.describe('collection filter panel on a phone', () => {
  test.beforeEach(({ page }, info) => {
    test.skip(info.project.name !== 'se-375', 'one phone project drives every width');
    return answerDetail(page);
  });

  test('keeps the seven colour boxes and the CMC chips on one line, Set under them', async ({
    page,
    context,
  }) => {
    const api = await openRoute(page, context, route);
    await openPanel(page);
    for (const width of [375, 390, 414]) {
      await page.setViewportSize({ width, height: 667 });
      const g = await panelGeometry(page);
      expect.soft(g.colors, `${width}: colour rows`).toEqual([7]);
      expect.soft(g.cmc, `${width}: CMC rows`).toEqual([7]);
      expect.soft(g.setBelowCmc, `${width}: Set under CMC`).toBe(true);
      expect.soft(g.overflow, `${width}: overflow`).toBe(0);
    }
    noUnansweredApi(api);
  });

  test('wraps four over three at 320 px and overflows nothing', async ({ page, context }) => {
    await page.setViewportSize({ width: 320, height: 667 });
    await openRoute(page, context, route);
    await openPanel(page);
    const g = await panelGeometry(page);
    expect.soft(g.colors).toEqual([4, 3]);
    expect.soft(g.cmc).toEqual([4, 3]);
    expect.soft(g.setBelowCmc).toBe(true);
    expect.soft(g.overflow).toBe(0);
  });

  test('draws the unselected rarity letters at 4.5:1 and their edges at 3:1', async ({
    page,
    context,
  }) => {
    await openRoute(page, context, route);
    await openPanel(page);
    const ratios = await page.evaluate(() => {
      const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
      const lum = (c: number[]) => {
        const [r, g, b] = c.map((v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const ratio = (a: number[], b: number[]) => {
        const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
        return (x + 0.05) / (y + 0.05);
      };
      const panel = rgb(
        getComputedStyle(document.querySelector('app-collection-detail .binder-panel')!)
          .backgroundColor,
      );
      return Array.from(
        document.querySelectorAll<HTMLElement>(
          'app-collection-detail .binder-panel [data-chips="rarities"] button:not(.is-active)',
        ),
      ).map((e) => {
        const s = getComputedStyle(e);
        // What the eye gets: each colour composited over the panel at the chip's opacity.
        const op = Number(s.opacity);
        const seen = (c: string) => rgb(c).map((v, i) => v * op + panel[i] * (1 - op));
        return {
          letter: e.textContent!.trim(),
          opacity: op,
          ink: ratio(seen(s.color), seen(s.backgroundColor)),
          edge: ratio(seen(s.borderTopColor), panel),
        };
      });
    });
    expect(ratios.map((r) => r.letter)).toEqual(['C', 'U', 'R', 'M']);
    for (const r of ratios) {
      expect.soft(r.opacity, r.letter).toBe(1);
      expect.soft(r.ink, `${r.letter} letter on its fill`).toBeGreaterThanOrEqual(4.5);
      expect.soft(r.edge, `${r.letter} edge on the panel`).toBeGreaterThanOrEqual(3);
    }
  });
});

/** Turns on Type: Battle, Color: Green and Rarity: Rare from the Filters panel, then closes it. */
async function threeFilters(page: Page): Promise<void> {
  await openPanel(page);
  const panel = page.getByRole('dialog', { name: 'Filters' });
  for (const name of ['Battle', 'Green', 'Rare']) {
    await panel.getByRole('button', { name, exact: true }).click();
  }
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
}

test('tabs through the bar in the order it is drawn, tokens last (MtgEngine#405)', async ({
  page,
  context,
}, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'phone and desktop bar');
  await answerDetail(page);
  const api = await openRoute(page, context, route);
  await threeFilters(page);
  const phone = info.project.name === 'se-375';
  const bar = [
    ...(phone ? [] : ['Match case', 'Whole word', 'Regular expression']),
    'Filters 3',
    'View: Grid · Name ↑',
    'Select',
    'Remove Type: Battle',
    'Remove Color: Green',
    'Remove Rarity: Rare',
    'Clear all',
  ];
  const box = page.getByRole('combobox', { name: 'Search this collection by name' });
  for (const width of phone ? [320, 375] : [1280]) {
    await page.setViewportSize({ width, height: phone ? 667 : 800 });
    await box.focus();
    const order: string[] = [];
    for (let i = 0; i < bar.length; i++) {
      await page.keyboard.press('Tab');
      order.push(
        await page.evaluate(() => {
          const el = document.activeElement!;
          return (el.getAttribute('aria-label') ?? el.textContent ?? '')
            .replace(/\s+/g, ' ')
            .trim();
        }),
      );
    }
    expect.soft(order, `${width}: Tab order`).toEqual(bar);
  }
  // Removing the last token hands focus back to Filters, never to the page body.
  const tokens = page
    .getByRole('group', { name: 'Active filters' })
    .getByRole('button', { name: /^Remove / });
  for (const left of [2, 1, 0]) {
    await tokens.first().press('Enter');
    await expect(tokens).toHaveCount(left);
    if (left) await expect(tokens.first()).toBeFocused();
  }
  await expect(page.getByRole('button', { name: /^Filters/ }).first()).toBeFocused();
  noUnansweredApi(api);
});

test('keeps the bar packed, View on one line and Filters unscrolled from 320 to 1280 (MtgEngine#406)', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'one project sweeps every width');
  test.setTimeout(180_000);
  await answerDetail(page);
  const api = await openRoute(page, context, route);
  await threeFilters(page);
  const trigger = page.getByRole('button', { name: /^Filters/ }).first();
  const panel = page.getByRole('dialog', { name: 'Filters' });
  for (let width = 320; width <= 1280; width += 20) {
    await page.setViewportSize({ width, height: 800 });
    const bar = await page.evaluate(() => {
      const q = (s: string) => document.querySelector<HTMLElement>('app-card-grid-filters ' + s)!;
      const controls = ['.filters-trigger', '.view-trigger', '.collection-select'].map((s) =>
        q(s).getBoundingClientRect(),
      );
      const gaps = controls
        .slice(1)
        .map((r, i) => [r, controls[i]] as const)
        .filter(([r, prev]) => Math.abs(r.top - prev.top) < 2)
        .map(([r, prev]) => Math.round(r.left - prev.right));
      const view = q('.view-trigger');
      const drawn = view.getBoundingClientRect().width;
      view.style.width = 'max-content';
      const natural = view.getBoundingClientRect().width;
      view.style.width = '';
      const label = view.querySelector('span')!;
      const range = document.createRange();
      range.selectNodeContents(label);
      const lines = new Set(Array.from(range.getClientRects(), (r) => Math.round(r.top))).size;
      return {
        gaps,
        stretch: Math.round(drawn - natural),
        lines,
        clipped: label.scrollWidth - label.clientWidth,
        overflow: document.documentElement.scrollWidth - innerWidth,
      };
    });
    expect
      .soft(Math.max(0, ...bar.gaps), `${width}: widest gap between bar controls`)
      .toBeLessThanOrEqual(8);
    if (width >= 640)
      expect.soft(bar.stretch, `${width}: View wider than its summary`).toBeLessThanOrEqual(0);
    expect.soft(bar.lines, `${width}: View summary lines`).toBe(1);
    expect.soft(bar.clipped, `${width}: View summary cut short`).toBeLessThanOrEqual(0);
    expect.soft(bar.overflow, `${width}: page overflow`).toBe(0);

    await trigger.click();
    await expect(panel).toBeVisible();
    // A cancelled animation (a token leaving) rejects `finished`; only the settled box matters.
    await page.evaluate(() =>
      Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))),
    );
    const fit = await panel.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const tag = el.querySelector('input[placeholder="Exact tag"]')!.getBoundingClientRect();
      return {
        fits: el.scrollHeight <= innerHeight - 16,
        inner: el.scrollHeight - el.clientHeight,
        top: box.top,
        bottom: box.bottom,
        tagClipped: tag.bottom > box.bottom || tag.bottom > innerHeight,
      };
    });
    if (fit.fits) {
      expect.soft(fit.inner, `${width}: Filters scrolls inside itself`).toBeLessThanOrEqual(0);
      expect.soft(fit.tagClipped, `${width}: Tag field cut off`).toBe(false);
    }
    expect.soft(fit.top, `${width}: panel top`).toBeGreaterThanOrEqual(0);
    expect.soft(fit.bottom, `${width}: panel bottom`).toBeLessThanOrEqual(800);
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
  }
  noUnansweredApi(api);
});
