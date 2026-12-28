import type { Locator } from '@playwright/test';
import {
  capture,
  ctlHeight,
  expect,
  fonts,
  noHorizontalScroll,
  openScreen,
  sweep,
  settleLayout,
  test,
} from './support/kit';
import binder from './fixtures/collection-detail.json';

const one = {
  types: ['Instant'],
  tags: [],
  colors: ['R'],
  cmc: ['1'],
  rarities: ['uncommon'],
  finish: ['nonfoil'],
  condition: [],
  language: ['en'],
  set: [{ code: 'm11', name: 'Magic 2011' }],
  location: [],
  hasNoLocation: true,
  duplicatesOnly: false,
};
const small = {
  ...one,
  types: ['Land', 'Creature', 'Instant'],
  colors: ['G', 'W'],
  cmc: ['1', '3'],
  rarities: ['common', 'rare'],
  condition: ['NM'],
  set: [...one.set, { code: 'und', name: 'Unsanctioned' }],
};
const large = {
  ...small,
  types: [...small.types, 'Sorcery', 'Artifact', 'Enchantment', 'Planeswalker', 'Battle'],
  colors: [...'WUBRGCM'],
  cmc: [...'0123456', '7+'],
  rarities: ['common', 'uncommon', 'rare', 'mythic'],
  finish: ['nonfoil', 'foil', 'etched'],
  condition: ['NM', 'LP', 'MP', 'HP', 'DMG'],
  language: ['en', 'ja', 'de'],
  duplicatesOnly: true,
  set: Array.from({ length: 60 }, (_, i) => ({
    code: 's' + i,
    name: i === 59 ? 'Adventures in the Forgotten Realms Commander' : 'Edition ' + i,
  })),
  location: [{ id: 'box', name: 'Archive shelf by the far north window 02' }],
  tags: Array.from({ length: 12 }, (_, i) => 'Trade ' + i),
};

async function checkRows(
  panel: Locator,
  phone: boolean,
  touch: boolean,
  scale: number,
  where: string,
) {
  const measure = await panel.evaluate((root) => {
    const el = (s: string) => root.querySelector<HTMLElement>(s)!;
    const box = (s: string) => el(s).getBoundingClientRect();
    const border = (s: string) => getComputedStyle(el(s)).borderTopColor;
    const mana = Array.from(root.querySelectorAll('[data-chips=cmc] button'), (b) =>
      b.getBoundingClientRect(),
    );
    return {
      pip: box('.color-chip'),
      disc: box('.color-chip .ms'),
      gap: box('.color-chip + .color-chip').left - box('.color-chip').right,
      colors: box('[data-chips=colors]'),
      mode: box('[role=radiogroup]'),
      note: box('app-color-mode small'),
      line: parseFloat(getComputedStyle(el('app-color-mode small')).lineHeight),
      mana,
      row: box('[data-chips=cmc]'),
      rarity: border('.rarity-badge'),
      chip: border('[data-chips=types] button'),
      title: box('header strong'),
      done: box('header .done'),
      clear: box('header .clear'),
      count: box('header [role=status]'),
      header: box('header'),
    };
  });
  const { pip, disc, colors, mode, note, mana, row, title, done, clear, count, header } = measure;
  const check = (n: number) => expect.soft(n, where);
  expect.soft(measure.rarity, where).toBe(measure.chip);
  check(measure.gap).toBeCloseTo(2, 0);
  const size = phone || touch ? 44 : 32;
  check(pip.width).toBe(Math.max(size, 20 * scale));
  check(pip.height).toBe(pip.width);
  check(disc.width).toBeCloseTo(Math.min(pip.width - 4, (size === 32 ? 24 : 32) * scale), 0);
  check(note.left).toBeCloseTo(colors.left, 0);
  if (phone) {
    check(mode.width).toBeCloseTo(row.width, 0);
    check(mode.top).toBeGreaterThanOrEqual(colors.bottom);
    if (scale === 2) {
      check(title.bottom).toBeLessThanOrEqual(done.bottom);
      check(Math.abs(count.y + count.height / 2 - clear.y - clear.height / 2)).toBeLessThan(1);
      check(header.height).toBeLessThanOrEqual(128);
    }
  } else if (scale === 1) {
    check(mode.width).toBeGreaterThanOrEqual(210);
    check(mode.width).toBeLessThanOrEqual(260);
    if (!touch) {
      check(mode.left).toBeGreaterThan(colors.right);
      check(Math.abs(mode.y + mode.height / 2 - pip.y - pip.height / 2)).toBeLessThan(1);
    }
    check(note.height).toBeCloseTo(measure.line, 0);
  } else {
    check(mode.top).toBeGreaterThanOrEqual(colors.bottom);
    check(mode.width).toBeCloseTo(row.width, 0);
  }
  expect(mana).toHaveLength(8);
  if (phone) {
    const columns = scale === 1 && row.width >= 330 ? 8 : 4;
    check(new Set(mana.map((b) => b.y)).size).toBe(8 / columns);
    for (const b of mana) {
      check(b.width).toBeCloseTo((row.width - 6 * (columns - 1)) / columns, 0);
      check(b.height).toBe(44);
    }
  }
}

async function checkWords(panel: Locator, location: Locator, where: string) {
  const label = location.locator('.asm-label');
  const prefix = location.locator('.asm-prefix');
  const value = (await label.boundingBox())!;
  const name = (await prefix.boundingBox())!;
  expect.soft(value.x, where).toBeCloseTo(name.x, 0);
  expect.soft(value.y, where).toBeGreaterThanOrEqual(name.y + name.height - 1);
  expect.soft(value.width, where).toBeGreaterThan(180);
  await expect.soft(label).toHaveCSS('text-align', /left|start/);
  const broken = await panel.locator('.asm-prefix,.asm-label').evaluateAll((nodes) =>
    nodes
      .filter((n) => {
        const range = document.createRange();
        range.selectNodeContents(n);
        return !n.textContent?.trim().includes(' ') && range.getClientRects().length > 1;
      })
      .map((n) => n.textContent),
  );
  expect.soft(broken, where).toEqual([]);
}

// Two colors make the narrowest color row, the case that left blank space around the modes.
test('keeps the color modes close to two colors, and one ring in an open list', async ({
  page,
  context,
}, info) => {
  await fonts(page, 'dejavu');
  await openScreen(page, context, 'binder');
  await page.route('**/api/collections/*/filter-choices', (r) => r.fulfill({ json: small }));
  await page.locator('.filters-trigger:visible').first().click();
  const panel = page.getByRole('dialog', { name: 'Filters' });
  await panel.getByRole('button', { name: 'Green', exact: true }).click();
  await settleLayout(page);
  const space = await panel.evaluate((root) => {
    const box = (s: string) => root.querySelector(s)!.getBoundingClientRect();
    const colors = box('[data-chips=colors]');
    const mode = box('app-color-mode [role=radiogroup]');
    const note = box('app-color-mode small');
    const next = box('[data-chips=cmc]');
    return {
      above: mode.top > colors.bottom ? mode.top - colors.bottom : 0,
      below: next.top - note.bottom,
    };
  });
  // A 6 px gap, then the next row's 10 px gap and, on a phone, its label.
  expect.soft(space.above).toBeLessThanOrEqual(8);
  expect
    .soft(space.below)
    .toBeLessThanOrEqual((info.project.use.viewport?.width ?? 0) < 640 ? 34 : 16);
  const set = panel.getByRole('combobox', { name: /^Set:/ });
  await set.focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  const list = panel.getByRole('listbox');
  await expect(list).toBeFocused();
  await expect.soft(list).toHaveCSS('outline-style', 'none');
});

for (const [count, choices] of [
  [1, one],
  [40, small],
  [12480, large],
] as const) {
  test('compact Filters for ' + count + ' cards', async ({ page, context }, info) => {
    test.setTimeout(120000);
    await fonts(page, 'dejavu');
    const data = {
      ...binder,
      cards: Array.from({ length: Math.min(100, count) }, (_, i) => ({
        ...binder.cards[i % binder.cards.length],
        id: 'b84ec361-ad1e-4f8c-95cc-' + String(i).padStart(12, '0'),
      })),
      pageData: {
        ...binder.pageData,
        total: count,
        matchingCopies: count,
        totalRows: count,
        valuation: { ...binder.pageData.valuation, copies: count },
      },
    };
    await page.route('**/api/collections/*/query', (r) => r.fulfill({ json: data }));
    await openScreen(page, context, 'binder');
    await page.route('**/api/collections/*/filter-choices', (r) => r.fulfill({ json: choices }));
    const trigger = page.locator('.filters-trigger:visible').first();
    const panel = page.getByRole('dialog', { name: 'Filters' });
    const widths =
      info.project.name === 'desktop-1280'
        ? [
            { width: 768, height: 1024 },
            { width: 1280, height: 800 },
            { width: 1920, height: 1080 },
          ]
        : info.project.name === 'se-375'
          ? [
              { width: 320, height: 568 },
              { width: 375, height: 667 },
              { width: 667, height: 375 },
            ]
          : [page.viewportSize()!];
    await sweep(page, {
      widths,
      scales: [1, 2],
      each: async ({ width, height, scale = 1, where }) => {
        await trigger.click();
        await expect(panel).toBeVisible();
        await expect(panel.locator('header [role=status]')).toContainText(
          count.toLocaleString('en-US'),
        );
        await expect(panel.locator('[data-chips=types] button')).toHaveCount(
          count === 1 ? 0 : choices.types.length,
        );
        if (count === 12480)
          await panel.getByRole('button', { name: 'Green', exact: true }).click();
        const name = [count, width, height, scale].join('-');
        await settleLayout(page);
        await capture(page, name);
        await noHorizontalScroll(page, where);
        const box = await panel.evaluate((el) => ({
          w: el.clientWidth + 2,
          h: el.getBoundingClientRect().height,
          overflow: el.scrollWidth - el.clientWidth,
          scroll: el.scrollHeight - el.clientHeight,
        }));
        expect.soft(box.overflow, where).toBe(0);
        if (width < 640) expect.soft(box.h, where).toBeLessThanOrEqual(height * 0.88 + 1);
        else {
          expect.soft(box.w, where).toBeGreaterThanOrEqual(360);
          expect.soft(box.w, where).toBeLessThanOrEqual(616);
          // Landscape touch also has a row of search switches. Compare the actual rows
          // with and without the note instead of making them fit a desktop-only cap.
          const rowsWidth = await panel.evaluate((el) => {
            const note = el.querySelector<HTMLElement>('.same, app-color-mode small')!;
            note.style.display = 'none';
            const width = el.clientWidth + 2;
            note.style.removeProperty('display');
            return width;
          });
          expect.soft(box.w, where).toBe(rowsWidth);
          if (scale === 1 && height >= 640 && count < 12480)
            expect.soft(box.w, where).toBeLessThanOrEqual(count === 1 ? 360 : 410);
          if (count === 1 && scale === 1) expect.soft(box.h, where).toBeLessThanOrEqual(200);
          if (width >= 1280 && scale === 1) expect.soft(box.scroll, where).toBe(0);
        }
        if (count === 12480) {
          await checkRows(
            panel,
            width < 640,
            ctlHeight(!!info.project.use.hasTouch, width) === 44,
            scale,
            where,
          );
          const menu = panel.getByRole('combobox', { name: /^Set:/ });
          await menu.click();
          await expect(panel.getByRole('option')).toHaveCount(61);
          await settleLayout(page);
          await capture(page, 'menu-' + name);
          const find = panel.locator('.asm-menu input');
          const current = panel.getByRole('option').first();
          await expect
            .soft(width < 640 ? panel.locator('.menu-heading button') : find)
            .toBeFocused({ timeout: 500 });
          expect
            .soft(await current.evaluate((el) => getComputedStyle(el).outlineStyle), where)
            .toBe('none');
          await expect(current.locator('.bi-check-lg')).toBeVisible();
          await page.keyboard.press('ArrowDown');
          await expect
            .soft(panel.getByRole('option').nth(1))
            .toHaveCSS('outline-width', '2px', { timeout: 500 });
          await find.fill('Forgotten');
          await expect(panel.getByRole('option')).toHaveText([
            'Adventures in the Forgotten Realms Commander',
          ]);
          await page.keyboard.press('Escape');
          await expect(menu).toBeFocused();
          await expect(panel).toBeVisible();
          const location = panel.getByRole('combobox', { name: /^Location:/ });
          await location.click();
          await panel.getByRole('option', { name: /^Archive/ }).click();
          await expect(location).toContainText(large.location[0].name);
          await settleLayout(page);
          await capture(page, 'location-' + name);
          await checkWords(panel, location, where);
          await panel.locator('header .clear').click();
        }
        await page.keyboard.press('Escape');
        await expect(trigger).toBeFocused();
      },
    });
  });
}
