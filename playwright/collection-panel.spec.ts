import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { noUnansweredApi, openRoute } from './support/open-route';
import { settle } from './support/settle';
import { resize } from './support/sweep';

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

test('bulk picker keeps keyboard focus through Cancel, confirmation and named Undo', async ({
  page,
  context,
}, info) => {
  const phone = info.project.name === 'se-375';
  test.skip(!phone && info.project.name !== 'desktop-1280', 'narrow phone and desktop');
  if (phone) await resize(page, { width: 320, height: 568 });
  await answerDetail(page);
  await page.route('**/api/collections/owned', (r) => r.fulfill({ json: [] }));
  const destinations = Array.from({ length: 9 }, (_, i) => ({
    id: 'target-' + i,
    name: i === 8 ? 'Trade binder' : 'Box ' + i,
    cardCount: i,
  }));
  await page.route('**/api/collections', (r) =>
    r.fulfill({ json: [{ id: BINDER, name: 'Source' }, ...destinations] }),
  );
  await page.route('**/api/collections/*/cards/move', (r) =>
    r.fulfill({
      headers: {
        'X-Compleat-Undo': 'restore',
        'X-Compleat-Undo-Expires': '2099-01-01T00:00:00Z',
        'X-Compleat-Undo-Collections': BINDER,
        'X-Compleat-Undo-Kind': 'move',
      },
      json: { removedCardIds: r.request().postDataJSON().cardIds, copiesTransferred: 1 },
    }),
  );
  const api = await openRoute(page, context, route);
  if (phone)
    await page.evaluate(() => document.documentElement.style.setProperty('--text-scale', '1.6'));
  await page.locator('.collection-select').press('Enter');
  await page.locator('.tile-select').first().press('Space');
  const move = page.locator('.select-move-btn');
  await move.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Move 1 card' });
  // Nine destinations: focus starts in the search box, not on the icon-only Close (MtgEngine#82).
  const search = dialog.getByRole('textbox', { name: 'Search collections' });
  await expect(search).toBeFocused();
  await search.press('Shift+Tab');
  const close = dialog.getByRole('button', { name: 'Close' });
  await expect(close).toBeFocused();
  await close.press('Shift+Tab');
  const cancel = dialog.getByRole('button', { name: 'Cancel' });
  await expect(cancel).toBeFocused();
  await cancel.press('Enter');
  await expect(move).toBeFocused();
  await move.press('Enter');
  await search.press('Escape');
  await expect(move).toBeFocused();
  await move.press('Enter');
  await expect(dialog.getByRole('radio')).toHaveCount(9);
  await search.fill('trade');
  await search.press('Tab');
  await page.keyboard.press('Space');
  const confirm = dialog.getByRole('button', { name: 'Move to Trade binder' });
  await expect(confirm).toBeInViewport({ ratio: 1 });
  await confirm.press('Enter');
  await expect(page.getByRole('button', { name: 'Done', exact: true })).toBeFocused();
  const undo = page.locator('.collection-undo-banner');
  await expect(undo).toContainText('Moved 1 card to Trade binder');
  await expect(undo.getByRole('button', { name: 'Undo' })).toBeInViewport({ ratio: 1 });
  const banner = (await undo.boundingBox())!;
  expect(banner.y + banner.height).toBeLessThan(
    (await page.locator('.select-bar').boundingBox())!.y,
  );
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
  await settle(page);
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
    const inner = panel.getBoundingClientRect();
    // Each colour and mana value target, in row order: its size, and whether it overlaps the
    // next one or leaves the panel.
    const targets = q(':is([data-chips="colors"], [data-chips="cmc"]) button').map((e) =>
      e.getBoundingClientRect(),
    );
    return {
      colors: rows(q('[data-chips="colors"] button')),
      manaWidth: q('[data-chips="cmc"]')[0].clientWidth,
      cmc: rows(q('[data-chips="cmc"] button')),
      smallest: Math.min(...targets.map((r) => Math.min(r.width, r.height))),
      overlaps: targets.filter(
        (r, i) =>
          i + 1 < targets.length &&
          r.right > targets[i + 1].left + 0.5 &&
          r.top === targets[i + 1].top,
      ).length,
      outside: targets.filter((r) => r.left < inner.left || r.right > inner.right).length,
      // The owned-copy fields per row: Location through Tag.
      fields: rows(q('.owned-filters > :not(datalist)')),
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
    phone ? page.locator('app-binder-search:visible app-search-clear button') : button,
  ).toBeFocused();
  await expect(box).toHaveAttribute('aria-expanded', 'false');
  await box.focus();
  await expect(card).toBeHidden();
  await box.press('ArrowUp');
  await expect(card).toBeVisible();
  if (phone) await card.tap();
  else {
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
  if (info.project.name === 'se-375') await resize(page, { width: 320, height: 568 });
  data.cards = Array.from({ length: 8 }, (_, i) => ({
    ...template,
    id: template.id.slice(0, -1) + i,
    cardDetails: {
      ...template.cardDetails,
      name: 'Acorn, Keeper of the Ancient Forest ' + i,
      imageUriSmall: '/missing-art.jpg',
    },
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
    await expect(page.locator('app-binder-search:visible app-search-clear button')).toBeFocused();
    await expect(list).toBeHidden();
    await box.focus();
    await box.press('ArrowUp');
    await expect(last).toHaveAttribute('aria-selected', 'true');
  }
  await box.press('Enter');
  await expect(box).toHaveValue('Acorn, Keeper of the Ancient Forest 7');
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
  // Focus enters on the checked layout, the Layout radio group's one Tab stop (MtgEngine#588).
  await expect(view.getByRole('radio', { name: 'Grid', exact: true })).toBeFocused();
  const sort = view.getByRole('combobox', { name: /^Sort by:/ });
  const direction = view.getByRole('button', { name: /Sort direction/ });
  await sort.click();
  await expect(view.getByRole('listbox').getByRole('option')).toHaveCount(7);
  await view.getByRole('option', { name: 'Rarity', exact: true }).click();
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
  await view.getByRole('radio', { name: 'List', exact: true }).click();
  await expect(view.getByRole('radio', { name: 'Thumbnail' })).toHaveAttribute(
    'aria-checked',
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
  await resize(page, { width: 320, height: 667 });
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
  const back = page.locator('.side-list-header').getByRole('button', { name: 'Build' });
  await expect(back).toHaveAttribute('aria-pressed', 'true');
  await back.click();
  await expect(select).toHaveAttribute('aria-pressed', 'false');
});

// MtgEngine#457: a phone restored into Build opens on the search pane. Its field and match
// toggles are touch targets, Filters is on screen without scrolling the pane, and the
// copy-language row shares the search box's left edge.
for (const [width, height] of [
  [320, 568],
  [375, 667],
] as const) {
  for (const scale of ['1', '1.6']) {
    test(`opens the Build search pane usable at ${width}x${height} and ${Number(scale) * 100}% text`, async ({
      page,
      context,
    }, info) => {
      test.skip(info.project.name !== 'se-375', 'touch phone');
      await resize(page, { width, height });
      await answerDetail(page);
      await openRoute(page, context, route);
      await page.evaluate(
        (s) => document.documentElement.style.setProperty('--text-scale', s),
        scale,
      );
      await page.getByRole('button', { name: /^View:/ }).click();
      await page
        .getByRole('dialog', { name: 'View' })
        .getByRole('button', { name: 'Build' })
        .click();
      const pane = page.locator('app-card-search-panel.is-open');
      await expect(pane.locator('.search-input')).toBeVisible();
      const box = (await pane.locator('.search-input').boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      for (const name of ['Match case', 'Match whole word', 'Use regular expression']) {
        const r = (await pane.getByRole('button', { name, exact: true }).boundingBox())!;
        expect(Math.min(r.width, r.height), name).toBeGreaterThanOrEqual(44);
      }
      const clip = (await pane.boundingBox())!;
      // The phone disclosure pill (app-filter-facets): the icon font's glyph opens its name.
      const filters = (await pane.locator('.fx-toggle').boundingBox())!;
      expect(filters.y).toBeGreaterThanOrEqual(clip.y);
      expect(filters.y + filters.height).toBeLessThanOrEqual(clip.y + clip.height);
      const label = (await pane.locator('.copy-language-label').boundingBox())!;
      expect(label.x).toBe(box.x);
    });
  }
}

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
    await resize(page, { width, height: 667 });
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

// MtgEngine#505: Finish and Condition were native selects (left text, platform caret) beside
// Location, Set and Language, which are app-select-menu triggers (centred text, own chevron).
test('draws all five owned-copy selects as one trigger and picks Finish and Condition by keyboard', async ({
  page,
  context,
}, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'touch and mouse');
  await answerDetail(page);
  const api = await openRoute(page, context, route);
  await openPanel(page);
  const drawn = await page.evaluate(() =>
    ['Location', 'Set', 'Finish', 'Condition', 'Language'].map((name) => {
      const field = Array.from(
        document.querySelectorAll<HTMLElement>('.binder-panel .owned-filters > :not(datalist)'),
      ).find((f) => f.innerText.trim().split('\n')[0] === name)!;
      const trigger = field.querySelector<HTMLElement>('button.asm-btn');
      const s = trigger ? getComputedStyle(trigger) : null;
      return {
        name,
        trigger: !!trigger,
        native: !!field.querySelector('select'),
        chevron: !!trigger?.querySelector('.bi-chevron-down'),
        style: s && [
          s.textAlign,
          s.paddingLeft,
          s.paddingRight,
          s.height,
          s.fontSize,
          s.fontWeight,
          s.borderTopLeftRadius,
        ],
      };
    }),
  );
  for (const field of drawn) {
    expect.soft(field.trigger, `${field.name}: an app-select-menu trigger`).toBe(true);
    expect.soft(field.native, `${field.name}: no native select`).toBe(false);
    expect.soft(field.chevron, `${field.name}: the menu's chevron`).toBe(true);
    expect.soft(field.style, `${field.name}: trigger style`).toEqual(drawn[0].style);
  }
  const touch = !!info.project.use.hasTouch;
  for (const [name, label, pick, token, key, body] of [
    ['Finish', 'All finishes', 'ArrowDown', 'Finish: Regular', 'finish', 'nonfoil'],
    ['Condition', 'All conditions', 'End', 'Condition: DMG', 'condition', 'DMG'],
  ] as const) {
    const menu = page.getByRole('combobox', { name: new RegExp(`^${name}: `) });
    await expect(menu).toHaveText(label);
    await expect(menu).toHaveCSS('height', touch ? '44px' : '36px');
    await menu.evaluate((el) => {
      el.scrollIntoView({ block: 'end' });
      el.closest('.binder-panel')!.scrollBy(0, 12);
    });
    await menu.press('ArrowDown');
    await expect(page.getByRole('listbox', { name })).toBeVisible();
    await page.keyboard.press(pick);
    const request = page.waitForRequest(`**/api/collections/${BINDER}/query`);
    await page.keyboard.press('Enter');
    expect((await request).postDataJSON()[key]).toBe(body);
    await expect(menu).toBeFocused();
    await expect(page.getByRole('button', { name: `Remove ${token}` })).toBeVisible();
  }
  noUnansweredApi(api);
});

test.describe('collection filter panel on a phone', () => {
  test.beforeEach(({ page }, info) => {
    test.skip(info.project.name !== 'se-375', 'one phone project drives every width');
    return answerDetail(page);
  });

  // MtgEngine#407: John's phone feedback. A 4 + 3 wrap cost a row per group; seven 44 px
  // targets fit across the narrowest phone once the row may use part of the panel's gutter.
  for (const [width, height] of [
    [320, 568],
    [375, 667],
    [414, 896],
  ] as const) {
    for (const scale of ['1', '1.6']) {
      test(`keeps seven colours and eight mana values in balanced 44 px rows at ${width}px and ${Number(scale) * 100}% text`, async ({
        page,
        context,
      }) => {
        await resize(page, { width, height });
        const api = await openRoute(page, context, route);
        await page.evaluate(
          (s) => document.documentElement.style.setProperty('--text-scale', s),
          scale,
        );
        await openPanel(page);
        const g = await panelGeometry(page);
        expect.soft(g.colors, 'colour rows').toEqual([7]);
        const manaTarget = scale === '1' ? 44 : 50.4;
        expect.soft(g.cmc, 'mana value rows').toEqual(g.manaWidth < 8 * manaTarget ? [4, 4] : [8]);
        expect.soft(g.smallest, 'smallest target').toBeGreaterThanOrEqual(44);
        expect.soft(g.overlaps, 'targets overlapping the next').toBe(0);
        expect.soft(g.outside, 'targets outside the panel').toBe(0);
        // Even rows: no field left alone on the last one.
        expect.soft(new Set(g.fields).size, `fields per row ${g.fields}`).toBe(1);
        expect.soft(g.setBelowCmc, 'Set under mana value').toBe(true);
        expect.soft(g.overflow, 'overflow').toBe(0);
        noUnansweredApi(api);
      });
    }
  }

  test('draws the unselected rarity letters at 4.5:1 and their edges at 3:1', async ({
    page,
    context,
  }) => {
    await openRoute(page, context, route);
    await openPanel(page);
    const { panel, chips } = await page.evaluate(() => ({
      panel: getComputedStyle(document.querySelector('app-collection-detail .binder-panel')!)
        .backgroundColor,
      chips: Array.from(
        document.querySelectorAll<HTMLElement>(
          'app-collection-detail .binder-panel [data-chips="rarities"] button:not(.is-active)',
        ),
      ).map((e) => {
        const s = getComputedStyle(e);
        return {
          letter: e.textContent!.trim(),
          opacity: Number(s.opacity),
          ink: s.color,
          fill: s.backgroundColor,
          edge: s.borderTopColor,
        };
      }),
    }));
    expect(chips.map((r) => r.letter)).toEqual(['C', 'U', 'R', 'M']);
    for (const r of chips) {
      // What the eye gets: each colour composited over the panel at the chip's opacity.
      const seen = (c: string) => over(c, panel, r.opacity);
      expect.soft(r.opacity, r.letter).toBe(1);
      expect
        .soft(contrast(seen(r.ink), seen(r.fill)), `${r.letter} letter on its fill`)
        .toBeGreaterThanOrEqual(4.5);
      expect
        .soft(contrast(seen(r.edge), over(panel, panel)), `${r.letter} edge on the panel`)
        .toBeGreaterThanOrEqual(3);
    }
  });

  // MtgEngine#407: the selected colour chip changed only its border hue (1.06:1 against the
  // unselected edge), so the state showed through colour alone (WCAG 1.4.1).
  test('marks a selected colour with a ring at 3:1 against the unselected edge, and a fill', async ({
    page,
    context,
  }) => {
    await resize(page, { width: 320, height: 568 });
    const api = await openRoute(page, context, route);
    await openPanel(page);
    await expectSelectedColourMarked(page);
    await resize(page, { width: 375, height: 667 });
    await expectSelectedColourMarked(page);
    noUnansweredApi(api);
  });
});

/** sRGB channels of a computed colour composited over `under` at `opacity` × its own alpha. */
function over(colour: string, under: string, opacity = 1): number[] {
  const [r, g, b, a = 1] = (colour.match(/[\d.]+/g) ?? []).map(Number);
  const base = (under.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
  return [r, g, b].map((v, i) => v * a * opacity + base[i] * (1 - a * opacity));
}

/** WCAG contrast ratio of two sRGB colours. */
function contrast(a: number[], b: number[]): number {
  const lum = (c: number[]) => {
    const [r, g, bl] = c.map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

/** Selects Green in the open panel and compares its drawn disc with White's, unselected. */
async function expectSelectedColourMarked(page: Page): Promise<void> {
  const panel = page.getByRole('dialog', { name: 'Filters' });
  const green = panel.getByRole('button', { name: 'Green', exact: true });
  await green.click();
  await expect(green).toHaveAttribute('aria-pressed', 'true');
  // Read the settled colours, not a frame of the 150 ms border and fill transition.
  await settle(panel);
  // The ring and the fill are drawn by the chip's disc, its ::after.
  const disc = (name: string) =>
    panel.getByRole('button', { name, exact: true }).evaluate((e) => {
      const s = getComputedStyle(e, '::after');
      return {
        ring: s.borderTopColor,
        width: parseFloat(s.borderTopWidth),
        fill: s.backgroundColor,
      };
    });
  const [on, off] = [await disc('Green'), await disc('White')];
  const bg = await panel.evaluate((e) => getComputedStyle(e).backgroundColor);
  expect.soft(on.width, 'selected ring width').toBeGreaterThanOrEqual(2);
  expect
    .soft(
      contrast(over(on.ring, bg), over(off.ring, bg)),
      'selected ring against the unselected edge',
    )
    .toBeGreaterThanOrEqual(3);
  expect
    .soft(
      contrast(over(on.fill, bg), over(off.fill, bg)),
      'selected fill against the unselected one',
    )
    .toBeGreaterThan(1.2);
  await green.click();
  await expect(green).toHaveAttribute('aria-pressed', 'false');

  // A selected mana value fills its disc with the accent; the digit keeps 4.5:1 on it.
  const three = panel.getByRole('button', { name: '3', exact: true });
  await three.click();
  await expect(three).toHaveAttribute('aria-pressed', 'true');
  await settle(panel);
  const [value, rest] = [await disc('3'), await disc('4')];
  const ink = await three.evaluate((e) => getComputedStyle(e).color);
  expect
    .soft(contrast(over(value.fill, bg), over(rest.fill, bg)), 'selected mana value fill')
    .toBeGreaterThanOrEqual(3);
  expect
    .soft(contrast(over(ink, bg), over(value.fill, bg)), 'mana value digit on its fill')
    .toBeGreaterThanOrEqual(4.5);
  await three.click();
  await expect(three).toHaveAttribute('aria-pressed', 'false');
}

for (const width of [320, 375, 1280]) {
  test(`fits 7+ inside its mana disc at ${width}px`, async ({ page, context }) => {
    await resize(page, { width, height: 800 });
    await answerDetail(page);
    await openRoute(page, context, route);
    await openPanel(page);
    const group = page.locator('.ctl-panel [data-chips="cmc"]');
    const target = await group.evaluate((el) =>
      parseFloat(getComputedStyle(el).getPropertyValue('--ctl-h')),
    );
    for (const w of [8 * target - 1, 8 * target]) {
      await group.evaluate((el, w) => (el.style.width = w + 'px'), w);
      const g = await panelGeometry(page);
      expect(g.manaWidth).toBe(w);
      expect.soft(g.cmc).toEqual(w === 8 * target ? [8] : [4, 4]);
    }
    await group.evaluate((el) => el.style.removeProperty('width'));
    const chip = page.locator('.ctl-panel [data-chips="cmc"] button').filter({ hasText: '7+' });
    for (const scale of ['1', '2']) {
      await page.evaluate(
        (s) => document.documentElement.style.setProperty('--text-scale', s),
        scale,
      );
      for (const selected of [false, true]) {
        await expect(chip).toHaveAttribute('aria-pressed', String(selected));
        await settle(chip);
        const clearance = await chip.evaluate((el) => {
          const box = el.getBoundingClientRect();
          const disc = getComputedStyle(el, '::after');
          const range = document.createRange();
          range.selectNodeContents(el);
          const label = range.getBoundingClientRect();
          const prev = el.previousElementSibling!.getBoundingClientRect();
          const radius = parseFloat(disc.width) / 2;
          return {
            size: parseFloat(getComputedStyle(el).fontSize),
            gap: box.left - prev.left - 2 * radius,
            room:
              radius -
              Math.hypot(
                Math.max(box.right - label.left, label.right - box.left) - box.width / 2,
                Math.max(box.bottom - label.top, label.bottom - box.top) - box.height / 2,
              ),
          };
        });
        expect.soft(clearance.size).toBeGreaterThanOrEqual(12 * Number(scale));
        const geometry = await panelGeometry(page);
        const minimum = Math.max(target, clearance.size * 2.25);
        expect(geometry.cmc).toEqual(geometry.manaWidth < 8 * minimum ? [4, 4] : [8]);
        expect(geometry.outside).toBe(0);
        expect(geometry.overlaps).toBe(0);
        if (scale === '2' && width === 1280) expect.soft(clearance.gap).toBeGreaterThanOrEqual(2);
        expect
          .soft(clearance.room, JSON.stringify(clearance))
          .toBeGreaterThanOrEqual(scale === '2' ? 3 : 0);
        await chip.click();
      }
    }
  });
}

// MtgEngine#407: John's desktop feedback. The 820 px flyout spent a whole row on Location.
test('packs desktop Filters into 670 px with two rows of three fields in reading order', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'desktop panel');
  await answerDetail(page);
  const api = await openRoute(page, context, route);
  for (const [width, height] of [
    [1280, 800],
    [1551, 844],
    [1024, 768],
    [1920, 1080],
  ] as const) {
    await resize(page, { width, height });
    await openPanel(page);
    const g = await page.evaluate(() => {
      const panel = document.querySelector<HTMLElement>('app-collection-detail .binder-panel')!;
      const fields = Array.from(
        panel.querySelectorAll<HTMLElement>('.owned-filters > :not(datalist)'),
      ).map((e) => ({
        // The field's caption: its first drawn line.
        name: e.innerText.trim().split('\n')[0],
        box: e.getBoundingClientRect(),
      }));
      const tops = [...new Set(fields.map((f) => Math.round(f.box.top)))];
      const footer = panel.querySelector('footer')!.getBoundingClientRect();
      const dup = panel.querySelector('[role="switch"][aria-describedby]')!.getBoundingClientRect();
      return {
        width: panel.getBoundingClientRect().width,
        rows: tops.map((t) => fields.filter((f) => Math.round(f.box.top) === t).length),
        dom: fields.map((f) => f.name),
        reading: [...fields]
          .sort((a, b) => a.box.top - b.box.top || a.box.left - b.box.left)
          .map((f) => f.name),
        duplicatesInFooter: dup.top >= footer.top && dup.bottom <= footer.bottom,
        overflow: panel.scrollWidth - panel.clientWidth,
        // MtgEngine#502: the popover frame from the control tokens, as the View popover.
        // A probe resolves each token to its computed form for the comparison.
        frame: (() => {
          const s = getComputedStyle(panel);
          const probe = document.createElement('div');
          probe.style.borderRadius = 'var(--ctl-radius)';
          probe.style.boxShadow = 'var(--ctl-popover-shadow)';
          document.body.append(probe);
          const t = getComputedStyle(probe);
          const tokens = [t.borderTopLeftRadius, t.boxShadow];
          probe.remove();
          return { drawn: [s.borderTopLeftRadius, s.boxShadow], tokens };
        })(),
      };
    });
    expect.soft(g.frame.drawn, `${width}: radius and shadow`).toEqual(g.frame.tokens);
    expect.soft(g.width, `${width}: panel width`).toBeLessThanOrEqual(670);
    expect.soft(g.rows, `${width}: fields per row`).toEqual([3, 3]);
    expect
      .soft(g.dom, `${width}: field order`)
      .toEqual(['Location', 'Set', 'Finish', 'Condition', 'Language', 'Tag']);
    expect.soft(g.reading, `${width}: drawn in Tab order`).toEqual(g.dom);
    expect.soft(g.duplicatesInFooter, `${width}: Duplicates only in the footer`).toBe(true);
    expect.soft(g.overflow, `${width}: panel overflow`).toBe(0);
    const geometry = await panelGeometry(page);
    expect.soft(geometry.colors, `${width}: colour rows`).toEqual([7]);
    expect
      .soft(geometry.cmc, `${width}: mana value rows`)
      .toEqual(geometry.manaWidth < 8 * 36 ? [4, 4] : [8]);
    expect.soft(geometry.smallest, `${width}: smallest target`).toBeGreaterThanOrEqual(36);
    await expectSelectedColourMarked(page);
    await page.keyboard.press('Escape');
  }
  noUnansweredApi(api);
});

/** Turns on Type: Battle, Includes green and Rarity: Rare from the Filters panel, then closes it. */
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
    'Remove Includes green',
    'Remove Rarity: Rare',
    'Clear all',
  ];
  const box = page.getByRole('combobox', { name: 'Search this collection by name' });
  for (const width of phone ? [320, 375] : [1280]) {
    await resize(page, { width, height: phone ? 667 : 800 });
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
    await resize(page, { width, height: 800 });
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
    // A token leaving is outside the panel, and the panel's own reflow follows it: settle the page.
    await settle(page);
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
