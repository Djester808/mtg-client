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
      return icon.getBoundingClientRect().left + glyph.actualBoundingBoxRight;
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
  const fill = () => trigger.evaluate((b) => getComputedStyle(b).backgroundColor);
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
