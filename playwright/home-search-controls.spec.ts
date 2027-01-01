import {
  capture,
  ctlHeight,
  expect,
  fonts,
  noHorizontalScroll,
  openRoute,
  settle,
  settleLayout,
  sweep,
  test,
  tokenDump,
} from './support/kit';
import { ROUTES } from './routes';

// MtgEngine#601: the controls on home's search field. The clear control was a `<span>` with no
// role, name or key; the three flags (Aa, \b, .*) announced nothing about being on; and above
// the phone breakpoint a touch screen drew all four at 28 x 20 inside the field (a mouse too,
// MtgEngine#615). They are the shared `app-search-clear` and `app-search-toggles` now, the same
// pieces the card search panel draws. Everything is measured in DejaVu Sans (the face CI draws)
// and at every text size.

const home = ROUTES.find((r) => r.id === 'home')!;
const FLAGS = ['Match case', 'Match whole word', 'Use regular expression'];

/** Widths either side of $bp-phone (640), a tablet, and a desktop pane held by a touch screen. */
const WIDTHS = [344, 375, 639, 640, 667, 744, 1024];

test.beforeEach(async ({ page, context }) => {
  const sets = Array.from({ length: 12 }, (_, i) => ({
    code: 'ABCDE'.slice(0, 2 + (i % 3)) + String.fromCharCode(65 + i),
    name: 'The Lost Caverns of Ixalan Commander ' + i,
    cardCount: 1234 - i * 100,
  }));
  await page.route('**/api/cards/sets', (route) => route.fulfill({ json: sets }));
  await fonts(page, 'dejavu');
  await openRoute(page, context, home);
});

const wrap = (page: import('@playwright/test').Page) => page.locator('app-home .search-bar-wrap');
const field = (page: import('@playwright/test').Page) => page.locator('app-home .search-input');

test('the clear control is a named button that Enter and Space press, and focus goes back to the field', async ({
  page,
}) => {
  const clear = wrap(page).getByRole('button', { name: 'Clear search' });
  await expect(clear, 'nothing to clear in an empty field').toHaveCount(0);

  for (const key of ['Enter', 'Space']) {
    await field(page).fill('Lightning Bolt');
    await expect(clear).toBeVisible();
    expect(await clear.evaluate((el) => el.tagName), 'a real button, not a span').toBe('BUTTON');
    await clear.focus();
    await page.keyboard.press(key);
    await expect(field(page), `${key} empties the field`).toHaveValue('');
    await expect(field(page), `${key} returns focus to the field`).toBeFocused();
    await expect(clear, `${key} takes the button away`).toHaveCount(0);
  }
});

test('a screen reader hears each flag as a button that is on or off', async ({ page }) => {
  const names = async () => {
    const tree = await wrap(page).ariaSnapshot();
    return FLAGS.map((n) => ({
      name: n,
      line: tree.split('\n').find((l) => l.includes(`button "${n}"`)) ?? '(none)',
    }));
  };

  for (const f of await names()) {
    expect(f.line, `${f.name} is exposed as a button`).toMatch(/- button "[^"]+"/);
    expect(f.line, `${f.name} starts off`).not.toContain('[pressed]');
  }

  // Each flag is its own switch: turning one on leaves the others as they were.
  await wrap(page).getByRole('button', { name: FLAGS[1] }).click();
  await wrap(page).getByRole('button', { name: FLAGS[2] }).click();
  const on = await names();
  expect(on.map((f) => f.line.includes('[pressed]'))).toEqual([false, true, true]);

  await wrap(page).getByRole('button', { name: FLAGS[1] }).click();
  const off = await names();
  expect(off.map((f) => f.line.includes('[pressed]'))).toEqual([false, false, true]);
});

test('the clear control and every flag are a 44 x 44 target on touch or a phone and 36 x 36 with a mouse, in the field once there is room', async ({
  page,
}, info) => {
  // MtgEngine#615: a mouse drew them at 28 x 20 and 14 x 14. They are the shared `--ctl-h`
  // squares now: 36 px with a mouse from $bp-phone, 44 px on touch or below it.
  const target = (width: number) => ctlHeight(info.project.use.hasTouch, width);
  await field(page).fill('Kodama of the West Tree');

  await sweep(page, {
    widths: WIDTHS,
    scales: [1, 1.6, 2],
    height: 800,
    each: async ({ width, where }) => {
      const read = await page.evaluate(() => {
        const box = (el: Element) => {
          const r = el.getBoundingClientRect();
          return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
        };
        const bar = document.querySelector('app-home .search-bar-wrap')!;
        return {
          field: box(bar.querySelector('.search-input')!),
          controls: Array.from(bar.querySelectorAll('button')).map((b) => ({
            name: b.getAttribute('aria-label')!,
            ...box(b),
          })),
        };
      });
      expect(
        read.controls.map((c) => c.name),
        `controls at ${where}`,
      ).toEqual(['Clear search', ...FLAGS]);

      for (const c of read.controls) {
        expect(c.right - c.left, `${c.name} width at ${where}`).toBeGreaterThanOrEqual(
          target(width),
        );
        expect(c.bottom - c.top, `${c.name} height at ${where}`).toBeGreaterThanOrEqual(
          target(width),
        );
        expect(c.right, `${c.name} on screen at ${where}`).toBeLessThanOrEqual(width);
        if (width >= 640) {
          expect(c.left, `${c.name} inside the field at ${where}`).toBeGreaterThanOrEqual(
            read.field.left,
          );
          expect(c.right, `${c.name} inside the field at ${where}`).toBeLessThanOrEqual(
            read.field.right,
          );
          expect(c.top, `${c.name} inside the field at ${where}`).toBeGreaterThanOrEqual(
            read.field.top,
          );
          expect(c.bottom, `${c.name} inside the field at ${where}`).toBeLessThanOrEqual(
            read.field.bottom,
          );
        }
      }

      // Two targets that overlap are one target to a finger.
      const row = read.controls.filter((c) => c.name !== 'Clear search');
      for (let i = 1; i < row.length; i++)
        expect(
          row[i].left,
          `${row[i].name} clear of ${row[i - 1].name} at ${where}`,
        ).toBeGreaterThan(row[i - 1].right - 0.5);
      if (width >= 640) {
        const clear = read.controls[0];
        expect(row[0].left, `Match case ends before Clear at ${where}`).toBeLessThan(clear.left);
        expect(row[2].right, `.* clear of Clear search at ${where}`).toBeLessThanOrEqual(
          clear.left + 0.5,
        );
      }

      await noHorizontalScroll(page, where);
      await capture(
        page,
        `home-search-${width}-x${info.project.name}-${where.replace(/ /g, '')}`,
        wrap(page),
      );
    },
  });
});

test('the typed text stays clear of the controls beside it on a touch screen', async ({
  page,
}, info) => {
  test.skip(!info.project.use.hasTouch, 'a mouse screen is measured in search-field-room.spec.ts');
  await field(page).fill('Kodama of the West Tree and the Wandering Emperor '.repeat(3));
  await sweep(page, {
    widths: [667, 744],
    scales: [1, 2],
    height: 800,
    each: async ({ where }) => {
      const read = await page.evaluate(() => {
        const input = document.querySelector<HTMLInputElement>('app-home .search-input')!;
        const s = getComputedStyle(input);
        const right = input.getBoundingClientRect().right - parseFloat(s.paddingRight);
        const lefts = Array.from(document.querySelectorAll('app-home .search-bar-wrap button')).map(
          (b) => b.getBoundingClientRect().left,
        );
        return { right, firstControl: Math.min(...lefts) };
      });
      expect(read.firstControl, `controls start after the text at ${where}`).toBeGreaterThanOrEqual(
        read.right - 0.5,
      );
    },
  });
});

test('forced colours draw a flag that is on differently from one that is off', async ({
  page,
}, info) => {
  test.skip(info.project.use.forcedColors !== 'active', 'only forced colours repaint the states');
  const flag = wrap(page).getByRole('button', { name: FLAGS[0] });
  const draw = () => tokenDump(flag).then(([t]) => `${t.border} | ${t.background} | ${t.color}`);
  const off = await draw();
  await flag.click();
  await expect(flag).toHaveAttribute('aria-pressed', 'true');
  expect(await draw(), 'on looks like off in forced colours').not.toBe(off);
});

test('All sets opens a sheet inside the phone, and the chosen set stays readable', async ({
  page,
}) => {
  await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);
  await sweep(page, {
    height: 667,
    widths: [320, 375],
    scales: [1, 2],
    each: async ({ where, scale }) => {
      const trigger = page.locator('app-home app-set-picker .asm-btn');
      await trigger.click();
      const menu = page.locator('.asm-menu section');
      const rows = menu.locator('[role=option]');
      // "All sets" and the twelve.
      await expect(rows).toHaveCount(13);
      await settleLayout(page);
      await capture(page, 'all-sets-' + where);

      for (const selected of [false, true]) {
        if (selected) {
          await rows.nth(1).click();
          await trigger.click();
          await expect(rows).toHaveCount(13);
          await settleLayout(page);
          await capture(page, 'selected-' + where);
        }
        await settle(menu);
        const rect = (await menu.boundingBox())!;
        expect.soft(rect.x, where).toBeGreaterThanOrEqual(0);
        expect.soft(rect.x + rect.width, where).toBeLessThanOrEqual(page.viewportSize()!.width);
        expect.soft(rect.y, where).toBeGreaterThanOrEqual(0);
        expect.soft(rect.y + rect.height, where).toBeLessThanOrEqual(667);
        expect
          .soft(
            await menu.evaluate((el) =>
              Math.max(
                ...Array.from(
                  el.querySelectorAll('.choices, .name, .asm-detail'),
                  (item) => item.scrollWidth - item.clientWidth,
                ),
              ),
            ),
            where,
          )
          .toBeLessThanOrEqual(0);
        const visible = await menu.locator('.choices').evaluate((el) => {
          const r = el.getBoundingClientRect();
          return Array.from(el.querySelectorAll('[role=option]')).filter((item) => {
            const b = item.getBoundingClientRect();
            return b.top >= r.top - 1 && b.bottom <= r.bottom + 1;
          }).length;
        });
        // At 200% the sheet stands at its full 90% (600 of 667 px), 488 px of it the list.
        // A 40-letter set is a 300 px row at 320 and 220 px at 375, with its count under the
        // name, so the list holds "All sets" and one set whole (4 px short of two at 375).
        expect.soft(visible, where).toBeGreaterThanOrEqual(scale === 2 ? 2 : 3);
        // Every row keeps the symbol's column: every name starts at the same x.
        const names = await rows.locator('.name').evaluateAll((els) =>
          els.map((el) => {
            const text = Array.from(el.childNodes).find(
              (node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim(),
            )!;
            const range = document.createRange();
            range.selectNodeContents(text);
            return Math.round(range.getBoundingClientRect().x);
          }),
        );
        expect.soft(new Set(names).size, where + ' name starts ' + names.join()).toBe(1);

        if (selected && scale === 2) {
          const lines = await trigger.evaluate((el) => {
            const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            const rects: DOMRect[] = [];
            while (walker.nextNode()) {
              // Text clipped away for a screen reader draws no line.
              if (getComputedStyle(walker.currentNode.parentElement!).clipPath !== 'none') continue;
              const range = document.createRange();
              range.selectNodeContents(walker.currentNode);
              rects.push(...Array.from(range.getClientRects()).filter((r) => r.width > 1));
            }
            let count = 0;
            let bottom = -Infinity;
            for (const r of rects.sort((a, b) => a.top - b.top)) {
              if (r.top + r.height / 2 > bottom) count++;
              bottom = Math.max(bottom, r.bottom);
            }
            return count;
          });
          expect.soft(lines, where + ' trigger lines').toBeLessThanOrEqual(3);
          await expect
            .soft(trigger, where)
            .toHaveAccessibleName(/The Lost Caverns of Ixalan Commander 0/);
        }
      }
      // The sheet closes, then the field's own clear button empties the choice.
      await page.keyboard.press('Escape');
      await page.locator('app-home .set-clear').click();
    },
  });
});
