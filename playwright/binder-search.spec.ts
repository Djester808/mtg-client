import type { Locator } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  capture,
  ctlHeight,
  expect,
  fonts,
  noHorizontalScroll,
  openDialog,
  openScreen,
  readInk,
  resize,
  settle,
  settleLayout,
  sweep,
  test,
  textScale,
} from './support/kit';

const field = 'app-binder-search:visible input';
const menu = 'app-binder-search [role=listbox]';

// Measure the printed name, not its stretched flex cell.
async function detailGap(row: Locator) {
  return row.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el.querySelector('.name')!);
    return (
      el.querySelector('app-mana-cost')!.getBoundingClientRect().left -
      range.getBoundingClientRect().right
    );
  });
}

test('#886 focusing the empty field keeps the toolbar still and the fill unchanged', async ({
  page,
  context,
}, info) => {
  await fonts(page, 'dejavu');
  await openScreen(page, context, 'binder');
  const input = page.locator(field);
  const width = page.viewportSize()!.width;
  const touch = !!info.project.use.hasTouch;
  const bar = page.locator('app-card-grid-filters:visible');
  const geometry = () =>
    bar
      .locator('input.filter-input,.filters-trigger,.view-trigger,.collection-select')
      .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()));
  const before = await geometry();
  expect(before).toHaveLength(4);
  expect.soft(before[0].height).toBe(ctlHeight(touch, width));
  expect
    .soft(await input.evaluate((el) => getComputedStyle(el).fontSize))
    .toBe(touch || width < 640 ? '16px' : '13px');
  const color = () => input.evaluate((el) => getComputedStyle(el).borderTopColor);
  const forced = info.project.use.forcedColors === 'active';
  if (!forced) {
    expect.soft(await color()).toBe('rgb(106, 106, 118)');
    if (!touch) {
      await input.hover();
      await settle(input);
      expect.soft(await color()).toBe('rgb(154, 154, 166)');
    }
  }
  await input.click({ position: { x: 45, y: 15 } });
  await settle(page);
  expect.soft(await geometry()).toEqual(before);
  expect.soft(await page.locator(menu).count()).toBe(0);
  if (!forced) expect.soft(await color()).toBe('rgb(184, 0, 224)');
  await capture(page, 'empty-focus');
  await input.fill('Acorn');
  await expect(page.locator(menu)).toBeVisible();
  await expect(page.getByRole('option').last()).toHaveAccessibleName(
    'Acornelia, Fashionable Filcher 3 generic, black und',
  );
  if (!touch) {
    const last = page.getByRole('option').last();
    // Check real text in an intrinsic-width list. A capped row can end a line
    // a whole word early, and must never stretch its spaces to fill that gap.
    for (const scale of [1, 2] as const) {
      await textScale(page, scale);
      await settleLayout(page);
      const popup = (await page.locator(menu).boundingBox())!;
      expect(popup.width).toBeLessThan(420 * scale);
      const gap = await detailGap(last);
      expect(gap).toBeGreaterThanOrEqual(8);
      expect(gap).toBeLessThanOrEqual(24);
    }
    await textScale(page, 1);
    await settleLayout(page);
    await last.hover();
    await expect(page.getByRole('option').last()).toHaveCSS('background-color', 'rgb(50, 50, 58)');
  }
  await input.press('ArrowDown');
  const current = page.getByRole('option', { selected: true });
  await expect(current).toHaveCSS('outline-style', 'solid');
  if (!forced) await expect(current).toHaveCSS('background-color', 'rgb(50, 50, 58)');
  await expect(current).toHaveCSS('box-shadow', 'none');
  await capture(page, 'arrow-match');
  const room = await input.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const end = box.right - parseFloat(getComputedStyle(el).paddingRight);
    const buttons = Array.from(el.parentElement!.querySelectorAll('.query-options button'))
      .map((b) => b.getBoundingClientRect())
      .filter((r) => r.width);
    return buttons.length > 0 && buttons.every((r) => r.left >= end && r.right <= box.right);
  });
  expect(room).toBe(true);
  const clear = bar.getByRole('button', { name: 'Clear search', exact: true });
  await clear.click();
  await expect(input).toHaveValue('');
  await expect(input).toBeFocused();
  await expect(page.locator(menu)).toHaveCount(0);
  await expect(clear).toHaveCount(0);
});

test('#886 high contrast keeps the white hover edge and distinguishes focus from both surfaces', async ({
  page,
  context,
}, info) => {
  await openScreen(page, context, 'binder');
  const input = page.locator(field);
  await page.locator('html').evaluate((el) => el.classList.add('high-contrast'));
  await settle(page);
  const rest = await input.evaluate((el) => getComputedStyle(el).borderTopColor);
  const forced = info.project.use.forcedColors === 'active';
  if (!forced) expect(rest).toBe('rgb(255, 255, 255)');
  if (!info.project.use.hasTouch) {
    await input.hover();
    await settle(input);
    expect.soft(await input.evaluate((el) => getComputedStyle(el).borderTopColor)).toBe(rest);
  }
  await input.focus();
  await settle(input);
  await capture(page, 'high-contrast-field-focus');
  const focus = await input.evaluate((el) => {
    const s = getComputedStyle(el);
    return { border: s.borderTopColor, ring: s.outlineColor, fill: s.backgroundColor };
  });
  expect.soft(focus.ring).toBe(focus.border);
  await expect(input).toHaveCSS('outline-width', '2px');
  if (forced) {
    const highlight = await page.evaluate(() => {
      const probe = document.body.appendChild(document.createElement('span'));
      probe.style.cssText = 'forced-color-adjust:none;color:Highlight';
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    });
    expect(focus.ring).toBe(highlight);
    return;
  }
  // Give the kit the field's computed edge as ink against the fill and the resting edge.
  await page.evaluate(
    ({ focus, rest }) => {
      for (const background of [focus.fill, rest]) {
        const probe = document.body.appendChild(document.createElement('span'));
        probe.className = 'field-contrast-probe';
        probe.style.cssText = `position:fixed;top:0;color:${focus.ring};background:${background}`;
        probe.textContent = 'edge';
      }
    },
    { focus, rest },
  );
  const { inks } = await readInk(page, '.field-contrast-probe');
  expect(inks).toHaveLength(2);
  expect.soft(inks[0].ratio, 'focus against field').toBeGreaterThanOrEqual(4.5);
  expect.soft(inks[1].ratio, 'focus against white').toBeGreaterThanOrEqual(3);
});

test('#886 invalid purchase price keeps its danger border under the mouse', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await openScreen(page, context, 'binder');
  const modal = await openDialog(page, 'Card modal');
  await modal.getByRole('tab', { name: 'Owned details' }).click();
  const price = modal.locator('input[name=purchasePrice]');
  await price.fill('-1');
  await price.blur();
  await expect(price).toHaveAttribute('aria-invalid', 'true');
  await price.hover();
  await settle(price);
  expect(await price.evaluate((el) => el.matches(':hover:not(:focus)'))).toBe(true);
  await expect(price).toHaveCSS('border-top-color', 'rgb(248, 113, 113)');
});

test('#886 tapping a match toggle off leaves no hover tint', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'se-375');
  await resize(page, { width: 768, height: 1024 });
  await openScreen(page, context, 'binder');
  const mode = page.getByRole('button', { name: 'Match case', exact: true });
  await mode.tap();
  await expect(mode).toHaveAttribute('aria-pressed', 'true');
  await mode.tap();
  await expect(mode).toHaveAttribute('aria-pressed', 'false');
  await settle(mode);
  expect(await mode.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
    'rgba(0, 0, 0, 0)',
  );
});

test('#886 Filters follows the capped search', async ({ page, context }) => {
  await fonts(page, 'dejavu');
  await openScreen(page, context, 'binder');
  await sweep(page, {
    widths: [320, 375, 639, 640, 1280, 1920],
    height: 800,
    scales: [1, 2],
    each: async ({ width, where }) => {
      const box = (await page.locator(field).boundingBox())!;
      const filters = page.locator('.filters-trigger:visible').first();
      const f = (await filters.boundingBox())!;
      if (width >= 1280) {
        expect.soft(box.width, where).toBeLessThanOrEqual(480);
        expect.soft(f.x - box.x - box.width, where).toBeGreaterThanOrEqual(0);
        expect.soft(f.x - box.x - box.width, where).toBeLessThanOrEqual(16);
      }
      await noHorizontalScroll(page, where);
    },
  });
});

for (const count of [1, 8]) {
  test(
    '#886 suggestions fit ' + count + ' rows without hiding mana',
    async ({ page, context }, info) => {
      await fonts(page, 'dejavu');
      const data = JSON.parse(
        readFileSync(join(__dirname, 'fixtures', 'collection-detail.json'), 'utf8'),
      );
      const card = data.cards[1];
      data.cards = Array.from({ length: count }, (_, i) => ({
        ...card,
        id: card.id.slice(0, -1) + i,
        cardDetails: {
          ...card.cardDetails,
          name: count === 1 ? 'Atog' : 'Atog, the Legendary Keeper of Forgotten Lands ' + i,
          manaCost: '{W}{U}{B}{R}{G}',
        },
      }));
      await page.route('**/api/collections/*/query', (r) => r.fulfill({ json: data }));
      await openScreen(page, context, 'binder');
      const width = page.viewportSize()!.width;
      const input = page.locator(field);
      await input.fill('to');
      const list = page.locator(menu);
      const rows = list.getByRole('option');
      await expect(rows).toHaveCount(count);
      await settle(page);
      const box = (await input.boundingBox())!;
      const rect = (await list.boundingBox())!;
      expect.soft(rect.width).toBe(width < 640 ? box.width : count === 1 ? 280 : 420);
      expect.soft(rect.x + rect.width).toBeLessThanOrEqual(width);
      expect
        .soft(
          Math.min(Math.abs(rect.y - box.y - box.height), Math.abs(box.y - rect.y - rect.height)),
        )
        .toBeCloseTo(6, 0);
      if (count === 1)
        expect
          .soft((await rows.boundingBox())!.height)
          .toBe(ctlHeight(!!info.project.use.hasTouch, width));
      await capture(page, 'suggestions-' + count);
      for (const scale of [1, 2] as const) {
        if (scale === 2) {
          if (width < 640) await resize(page, { width: 320, height: 667 });
          await textScale(page, scale);
          await input.scrollIntoViewIfNeeded();
          await settleLayout(page);
          const moved = (await input.boundingBox())!;
          const popup = (await list.boundingBox())!;
          expect
            .soft(
              Math.min(
                Math.abs(popup.y - moved.y - moved.height),
                Math.abs(moved.y - popup.y - popup.height),
              ),
            )
            .toBeCloseTo(6, 0);
        }
        const name = rows.first().locator('.name');
        if (width >= 640) {
          const drawn = (await list.boundingBox())!;
          expect
            .soft(drawn.width)
            .toBeCloseTo(Math.min((count === 1 ? 280 : 420) * scale, width - drawn.x - 8), 0);
        } else if (scale === 2) {
          const label = (await name.boundingBox())!;
          const group = (await rows.first().locator('.details').boundingBox())!;
          const row = (await rows.first().boundingBox())!;
          const em = await name.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
          expect.soft(label.width).toBeGreaterThanOrEqual(7 * em);
          expect.soft(group.y).toBeGreaterThanOrEqual(label.y + label.height);
          expect.soft(group.x + group.width).toBeCloseTo(row.x + row.width - 8, 0);
        }
        if (count === 8) {
          const lines = await name.evaluate((el) => {
            const r = document.createRange();
            r.selectNodeContents(el);
            return new Set(Array.from(r.getClientRects(), (box) => Math.round(box.top))).size;
          });
          expect.soft(lines).toBeGreaterThan(1);
          await expect(name).toHaveCSS('text-align', 'start');
        }
        const details = await rows.evaluateAll((els) =>
          els.map((el) => {
            const row = el.getBoundingClientRect();
            const cost = el.querySelector('app-mana-cost')!;
            const pips = Array.from(cost.querySelectorAll('.ms-cost'), (pip) =>
              pip.getBoundingClientRect(),
            );
            return {
              right: cost.getBoundingClientRect().right,
              set: el.querySelector('app-set-icon')!.getBoundingClientRect().left,
              visible: pips.filter(
                (p) =>
                  p.width > 0 &&
                  p.left >= row.left &&
                  p.right <= row.right &&
                  p.top >= row.top &&
                  p.bottom <= row.bottom,
              ).length,
              overflow: getComputedStyle(cost).overflow,
            };
          }),
        );
        expect
          .soft(details)
          .toEqual(Array(count).fill({ ...details[0], visible: 5, overflow: 'visible' }));
        expect.soft(await list.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
        await noHorizontalScroll(page, 'suggestions ' + scale);
        if (scale === 2) await capture(page, 'large-suggestions-' + count);
      }
    },
  );
}
