import type { Page } from '@playwright/test';
import { DECK } from './support/deck-layout-dialogs';
import { DECK_READY, openInsights } from './support/deck-page';
import { pickDeckLayout } from './support/deck-view';
import { holdsStill } from './support/holds-still';
import {
  capture,
  ctlHeight,
  expect,
  fonts,
  openRoute,
  resize,
  routeFixtures,
  settle,
  settleLayout,
  test,
  textScale,
} from './support/kit';

const board = '.groups-list.is-free';
const menu = '#column-menu';
const labels = (page: Page) => page.locator('.free-col-label');
const options = (page: Page) => page.getByRole('button', { name: /^Column options, / });
const longName = 'Answers for opponents and late game cuts';

// Icon fonts include blank side bearings. At 200% the last dot can miss the
// card edge even when the icon's box is exactly flush with it.
async function expectDotsAtEdge(page: Page) {
  const edge = await options(page)
    .first()
    .locator('i')
    .evaluate((icon) => {
      const style = getComputedStyle(icon, '::before');
      const ctx = document.createElement('canvas').getContext('2d')!;
      ctx.font = style.fontSize + ' ' + style.fontFamily;
      const glyph = ctx.measureText(style.content.slice(1, -1));
      const r = icon.getBoundingClientRect();
      return r.left + r.width / 2 - glyph.width / 2 + glyph.actualBoundingBoxRight;
    });
  const card = (await page.locator('.free-card').first().boundingBox())!;
  expect(Math.abs(edge - card.x - card.width)).toBeLessThanOrEqual(2);
}

test.beforeEach(async ({ page, context }) => {
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  await openRoute(page, context, { id: 'deck', path: DECK, ready: DECK_READY, signedIn: true });
  await pickDeckLayout(page, 'Free arrange');
  await settle(page);
});

test('dots align with the first line and menu and rename leave cards still', async ({
  page,
}, info) => {
  const trigger = options(page).first();
  await expect(trigger).toHaveAccessibleName(
    'Column options, ' + (await labels(page).first().innerText()),
    { timeout: 1500 },
  );
  const size = ctlHeight(!!info.project.use.hasTouch, page.viewportSize()!.width);
  const box = (await trigger.boundingBox())!;
  expect([box.width, box.height]).toEqual([size, size]);
  const first = await labels(page)
    .first()
    .evaluate((el) => {
      const words = document.createRange();
      words.selectNodeContents(el);
      const r = words.getClientRects()[0];
      return r.y + r.height / 2;
    });
  expect(Math.abs(first - box.y - box.height / 2)).toBeLessThanOrEqual(1);
  await expectDotsAtEdge(page);
  expect(
    await trigger.evaluate((button) => {
      const r = button.getBoundingClientRect();
      return [r.left + 1, r.right - 1].every((x) =>
        button.contains(document.elementFromPoint(x, r.y + r.height / 2)),
      );
    }),
  ).toBe(true);
  const fill = () => trigger.locator('i').evaluate((i) => getComputedStyle(i).backgroundColor);
  const closed = await fill();
  const widths = () =>
    page
      .locator('.groups-area, .groups-list, main.app-content, html')
      .evaluateAll((nodes) => nodes.map((n) => [n.scrollWidth, n.clientWidth]));
  const before = await widths();
  await holdsStill(page, { press: trigger, visible: menu });
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  expect(await fill()).not.toBe(closed);
  expect(await widths()).toEqual(before);
  await capture(page, 'column-open');
  await holdsStill(page, {
    press: menu + ' [data-id=rename]',
    visible: '.col-label-input',
    gone: menu,
  });
  await expect(page.locator('.col-label-input')).toBeFocused();
  await holdsStill(page, { press: '.col-label-input', input: 'Escape', gone: '.col-label-input' });
  await expect(trigger).toBeFocused();
  expect(await widths()).toEqual(before);
  await holdsStill(page, { press: trigger, visible: menu });
  await holdsStill(page, { press: menu + ' [data-id=rename]', input: 'Escape', gone: menu });
  await expect(trigger).toBeFocused();
  expect(await fill()).toBe(closed);
});

test('double click renames, a long name wraps level with adjacent cards even at 320 and 200%', async ({
  page,
}) => {
  await labels(page).first().dblclick();
  const field = page.locator('.col-label-input');
  await field.fill(longName);
  await page.keyboard.press('Enter');
  await expect(options(page).first()).toBeFocused({ timeout: 1200 });
  for (const tiny of [false, true]) {
    if (tiny) {
      await resize(page, { width: 320, height: 568 });
      await textScale(page, 2);
    }
    await settle(page);
    const label = labels(page).first();
    await expect(label).toHaveText(longName);
    await expectDotsAtEdge(page);
    const geometry = await label.evaluate((l) => {
      const range = document.createRange();
      range.selectNodeContents(l);
      const r = l.getBoundingClientRect();
      return {
        lines: range.getClientRects().length,
        inside: Array.from(range.getClientRects()).every(
          (b) => b.left >= r.left - 1 && b.right <= r.right + 1 && b.bottom <= r.bottom + 1,
        ),
      };
    });
    expect(geometry.lines).toBeGreaterThan(1);
    expect(geometry.inside).toBeTruthy();
    const cards = await page
      .locator('.free-col')
      .evaluateAll((cols) =>
        cols.map((c) => c.querySelector('.free-card')!.getBoundingClientRect().y),
      );
    expect(cards).toEqual([cards[0], cards[0]]);
    await options(page).first().click();
    const remove = page.getByRole('menuitem', { name: 'Remove column' });
    await remove.scrollIntoViewIfNeeded();
    await expect(remove).toBeInViewport({ ratio: 1 });
    await remove.click({ trial: true });
    await capture(page, tiny ? 'column-large-text' : 'column-long');
    await page.keyboard.press('Escape');
  }
});

/** What the options button paints, against the letters of its heading. */
function paint(page: Page) {
  return page.locator('.free-col-header').evaluateAll((heads) =>
    heads.map((head) => {
      const button = head.querySelector('button')!;
      const icon = button.querySelector('i')!;
      const box = icon.getBoundingClientRect();
      const glyph = getComputedStyle(icon, '::before');
      const ctx = document.createElement('canvas').getContext('2d')!;
      ctx.font = glyph.fontSize + ' ' + glyph.fontFamily;
      const ink = ctx.measureText(glyph.content.slice(1, -1));
      const start = box.left + box.width / 2 - ink.width / 2;
      const words = document.createRange();
      words.selectNodeContents(head.querySelector('.free-col-label')!);
      const letters = [
        ...Array.from(words.getClientRects()),
        head.querySelector('.group-count')!.getBoundingClientRect(),
      ].filter((r) => r.bottom > box.top && r.top < box.bottom);
      const own = getComputedStyle(button);
      const face = getComputedStyle(icon);
      return {
        name: head.querySelector('.free-col-label')!.textContent,
        offCentre:
          box.left +
          box.width / 2 -
          (start + (ink.actualBoundingBoxRight - ink.actualBoundingBoxLeft) / 2),
        covered: Math.max(0, ...letters.map((r) => r.right - box.left)),
        box: [box.width, box.height],
        button: {
          fill: own.backgroundColor,
          border: parseFloat(own.borderTopWidth),
          shadow: own.boxShadow,
          ring: own.outlineStyle,
        },
        face: { fill: face.backgroundColor, ring: face.outlineStyle },
      };
    }),
  );
}

const CLEAR = 'rgba(0, 0, 0, 0)';

test('hover, open and focus paint a small box on the dots that covers no letter', async ({
  page,
}, info) => {
  await labels(page).first().dblclick();
  await page.locator('.col-label-input').fill(longName);
  await page.keyboard.press('Enter');
  await fonts(page, 'system');
  await settle(page);
  const trigger = options(page).first();
  const check = async (state: string) => {
    for (const col of await paint(page)) {
      const where = state + ' ' + JSON.stringify(col);
      expect.soft(Math.abs(col.offCentre), where).toBeLessThanOrEqual(1);
      expect.soft(col.covered, where).toBeLessThanOrEqual(0);
      expect.soft(col.box[0], where).toBeLessThan(28);
      expect.soft(col.button, where).toEqual({
        fill: expect.stringMatching(/, 0\)$/),
        border: 0,
        shadow: 'none',
        ring: 'none',
      });
    }
  };
  await trigger.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(trigger).toBeFocused();
  await check('focus');
  expect((await paint(page))[0].face.ring).toBe('solid');
  await capture(page, 'column-focus');
  await page.keyboard.press('Enter');
  await expect(page.locator(menu)).toBeVisible();
  await check('open');
  expect((await paint(page))[0].face.fill).not.toBe(CLEAR);
  await page.keyboard.press('Escape');
  if (!info.project.use.hasTouch) {
    await trigger.blur();
    await trigger.hover();
    await expect.poll(async () => (await paint(page))[0].face.fill).not.toBe(CLEAR);
    await check('hover');
    await capture(page, 'column-hover');
    await page.mouse.move(0, 0);
  }
  await page.emulateMedia({ forcedColors: 'active' });
  await trigger.blur();
  await settle(page);
  await check('forced colours at rest');
  for (const col of await paint(page))
    expect
      .soft(col.face, col.name!)
      .toEqual({ fill: expect.stringMatching(/, 0\)$/), ring: 'none' });
});

test('the rename field has the heading size with a mouse and 16px under a finger', async ({
  page,
}, info) => {
  // Twelve columns, so that even at 1920 a heading is under 11em and small.
  for (let i = 0; i < 10; i++) await page.locator('.add-col-btn').click();
  await settle(page);
  const touch = !!info.project.use.hasTouch;
  if (!touch) await expect(labels(page).first()).toHaveCSS('font-size', '14px');
  await labels(page).first().dblclick();
  await expect(page.locator('.col-label-input')).toHaveCSS('font-size', touch ? '16px' : '14px');
});

test('the name stands still when renaming starts, in a field of the control height', async ({
  page,
}, info) => {
  // Eight columns: the narrow headings of a real board.
  for (let i = 0; i < 6; i++) await page.locator('.add-col-btn').click();
  await settle(page);
  const size = ctlHeight(!!info.project.use.hasTouch, page.viewportSize()!.width);
  const field = page.locator('.col-label-input');
  const cardTop = () =>
    page
      .locator('.free-card')
      .first()
      .evaluate((card) => card.getBoundingClientRect().top);
  for (const [lines, name] of [
    [1, 'Ramp'],
    [2, longName],
  ] as const) {
    await labels(page).first().dblclick();
    await field.fill(name);
    await field.press('Enter');
    // A taller name moves the cards: their glide starts a frame after the change.
    await settleLayout(page);
    // The glide may start in those frames: wait for it to end too.
    await settle(page);
    const before = await labels(page)
      .first()
      .evaluate((label) => {
        const words = document.createRange();
        words.selectNodeContents(label);
        const rows = words.getClientRects();
        return { x: rows[0].left, y: rows[0].y + rows[0].height / 2, lines: rows.length };
      });
    expect(Math.min(before.lines, 2), name).toBe(lines);
    const card = await cardTop();
    await labels(page).first().dblclick();
    await expect(field).toBeFocused();
    const during = await field.evaluate((input: HTMLInputElement) => {
      const box = input.getBoundingClientRect();
      const style = getComputedStyle(input);
      return {
        x:
          box.left +
          parseFloat(style.borderLeftWidth) +
          parseFloat(style.paddingLeft) -
          input.scrollLeft,
        y: box.y + box.height / 2,
        height: box.height,
      };
    });
    const where = name + ' ' + JSON.stringify({ before, during });
    expect.soft(during.height, where).toBe(size);
    expect.soft(Math.abs(during.x - before.x), where).toBeLessThanOrEqual(1);
    expect.soft(Math.abs(during.y - before.y), where).toBeLessThanOrEqual(1);
    expect.soft(await cardTop(), where).toBe(card);
    await capture(page, 'column-rename-' + lines);
    await field.press('Escape');
  }
});

test('the cards stand still all through a rename, and through the next one', async ({ page }) => {
  const field = page.locator('.col-label-input');
  // The tallest name sets the height every column reserves.
  await labels(page).first().dblclick();
  await field.fill(longName);
  await field.press('Enter');
  await settleLayout(page);
  // The glide may start in those frames: wait for it to end too.
  await settle(page);
  // Every card's top, each frame: a glide from another copy's place shows as a second value.
  const seen = await page.evaluateHandle(() => {
    const tops = new Set<string>();
    const frame = () => {
      tops.add(
        Array.from(document.querySelectorAll('.free-card'), (card) =>
          Math.round(card.getBoundingClientRect().top),
        ).join(),
      );
      requestAnimationFrame(frame);
    };
    frame();
    return tops;
  });
  const frames = () =>
    page.evaluate(async () => {
      for (let i = 0; i < 20; i++) await new Promise(requestAnimationFrame);
    });
  for (const [column, key] of [
    [0, 'Escape'],
    [0, 'Enter'],
    [1, 'Enter'],
  ] as const) {
    await labels(page).nth(column).dblclick();
    await expect(field).toBeFocused();
    await frames();
    if (key === 'Escape') await field.pressSequentially('x');
    await field.press(key);
    await frames();
  }
  expect(await seen.evaluate((tops) => Array.from(tops))).toHaveLength(1);
});

test('a finger held on a heading and lifted selects nothing', async ({ page, context }, info) => {
  test.skip(!info.project.use.hasTouch);
  const name = (await labels(page).first().boundingBox())!;
  const session = await context.newCDPSession(page);
  const point = [{ x: name.x + 8, y: name.y + name.height / 2 }];
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point });
  await expect(page.locator('.is-dragging-col')).toHaveCount(1, { timeout: 1800 });
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator('.is-dragging-col')).toHaveCount(0);
  await settle(page);
  await expect(page.locator('.is-selected-col')).toHaveCount(0);
  await labels(page).first().tap();
  await expect(page.locator('.is-selected-col')).toHaveCount(1);
});

test('at 320px and 200% no default heading leaves its number alone on a line', async ({ page }) => {
  await resize(page, { width: 320, height: 568 });
  await textScale(page, 2);
  await fonts(page, 'system');
  await settle(page);
  const alone = await labels(page).evaluateAll((all) =>
    all.flatMap((label) => {
      if (!/ \d+\+?$/.test(label.textContent!)) return [];
      const text = label.firstChild!;
      const range = document.createRange();
      const last = text.textContent!.search(/\s\S+$/);
      const top = (from: number, to: number) => {
        range.setStart(text, from);
        range.setEnd(text, to);
        return Math.round(range.getClientRects()[0].top);
      };
      const word = text.textContent!.slice(0, last).search(/\S+$/);
      return top(word, last) === top(last + 1, text.textContent!.length) ? [] : [text.textContent];
    }),
  );
  expect(alone).toEqual([]);
});

async function saved(page: Page, order: string[]) {
  await expect(labels(page)).toHaveText(order, { timeout: 2000 });
  await page.locator('.free-save-btn').click();
  await expect(page.locator('.free-save-btn')).toHaveText('Saved');
  await page.reload();
  await pickDeckLayout(page, 'Free arrange');
  await expect(labels(page)).toHaveText(order);
}

test('keyboard moves, announces and saves the column and a held Enter cannot reopen Rename', async ({
  page,
}) => {
  const order = await labels(page).allInnerTexts();
  await expect(options(page)).toHaveCount(2, { timeout: 1200 });
  await options(page).first().focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Rename' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.col-label-input')).toBeFocused();
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expect(options(page).first()).toBeFocused();
  await expect(page.locator(menu)).toHaveCount(0);
  await page.keyboard.press('Enter');
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowUp');
  await expect(page.getByRole('menuitem', { name: 'Move right' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(options(page).last()).toBeFocused();
  await expect(page.locator('.free-bar [role=status]')).toHaveText(
    order[0] + ' moved to column 2 of 2.',
  );
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Move left' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(options(page).first()).toBeFocused();
  await expect(labels(page)).toHaveText(order);
  await page.keyboard.press('Enter');
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await saved(page, order.reverse());
});

test('heading scrolls on swipe, then drags past the last column with edge scrolling', async ({
  page,
  context,
}, info) => {
  const touch = !!info.project.use.hasTouch;
  for (let i = 0; i < 10; i++) await page.locator('.add-col-btn').click();
  await settle(page);
  const order = await labels(page).allInnerTexts();
  expect(order).toHaveLength(12);
  const list = page.locator(board);
  const r = (await list.boundingBox())!;
  const name = (await labels(page).first().boundingBox())!;
  const x = name.x + name.width / 2,
    y = name.y + 10,
    end = r.x + r.width - 3;
  const session = await context.newCDPSession(page);
  const finger = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: number) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: at === undefined ? [] : [{ x: at, y }],
    });
  if (touch) {
    // A touch during momentum stops the fling. Wait for native scrolling to end
    // before trying a separate hold on the original heading.
    const stopped = await list.evaluateHandle((b) => ({
      done: new Promise<void>((resolve) =>
        b.addEventListener('scrollend', () => resolve(), { once: true }),
      ),
    }));
    await finger('touchStart', x);
    await finger('touchMove', x - 25);
    await finger('touchMove', 5);
    await finger('touchEnd');
    await expect.poll(() => list.evaluate((b) => b.scrollLeft)).toBeGreaterThan(0);
    await expect(labels(page)).toHaveText(order);
    await stopped.evaluate((s) => s.done);
    await list.evaluate((b) => (b.scrollLeft = 0));
    await settle(page);
    await finger('touchStart', x);
    await expect(page.locator('.is-dragging-col')).toHaveCount(1, { timeout: 1800 });
    await finger('touchMove', end);
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(end, y, { steps: 6 });
    await expect(page.locator('.is-dragging-col')).toHaveCount(1, { timeout: 1200 });
  }
  await expect
    .poll(() => list.evaluate((b) => b.scrollWidth - b.clientWidth - b.scrollLeft))
    .toBeLessThan(1);
  await expect(page.locator('.col-insert-line').last()).toHaveClass(/active/);
  const badge = (await page.locator('.drag-ghost').boundingBox())!;
  expect(badge.x + badge.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  if (touch) await finger('touchEnd');
  else await page.mouse.up();
  await saved(page, [...order.slice(1), order[0]]);
});

test('Escape gives up a column drag, and the release does not select the column', async ({
  page,
}, info) => {
  test.skip(info.project.use.hasTouch === true);
  const order = await labels(page).allInnerTexts();
  const name = (await labels(page).first().boundingBox())!;
  await page.mouse.move(name.x + 4, name.y + name.height / 2);
  await page.mouse.down();
  await page.mouse.move(name.x + 90, name.y + 60, { steps: 6 });
  await expect(page.locator('.is-dragging-col')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('.is-dragging-col')).toHaveCount(0);
  // Back over the heading, where the captured release would count as a press on it.
  await page.mouse.move(name.x + 4, name.y + name.height / 2);
  await page.mouse.up();
  await expect(page.locator('.is-selected-col')).toHaveCount(0);
  await expect(labels(page)).toHaveText(order);
  // The next press is an ordinary one.
  await page.mouse.down();
  await page.mouse.up();
  await expect(page.locator('.is-selected-col')).toHaveCount(1);
});

test('the last item beside Insights is reachable', async ({ page }, info) => {
  test.skip(info.project.use.hasTouch === true);
  await openInsights(page);
  await expect(options(page)).toHaveCount(2, { timeout: 1200 });
  await options(page).last().click();
  await page.getByRole('menuitem', { name: 'Remove column' }).click({ trial: true });
});
