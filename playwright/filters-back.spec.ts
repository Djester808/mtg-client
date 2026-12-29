import type { Page } from '@playwright/test';
import { capture, expect, openScreen, resize, settleLayout, test, textScale } from './support/kit';

// The Filters panel and the system Back button, on the browser's own history (MtgEngine#1014).

const choices = {
  types: ['Creature', 'Instant', 'Land'],
  tags: ['Trade'],
  colors: ['G', 'W'],
  cmc: ['1', '3'],
  rarities: ['common', 'rare'],
  finish: ['nonfoil', 'foil'],
  condition: ['NM', 'LP'],
  language: ['en', 'ja'],
  set: [
    { code: 'm11', name: 'Magic 2011' },
    { code: 'und', name: 'Unsanctioned' },
  ],
  location: [],
  hasNoLocation: true,
  duplicatesOnly: true,
  uniform: [],
};

const panel = (page: Page) => page.locator('.binder-panel');
const trigger = (page: Page) => page.locator('.filters-trigger:visible').first();
const onBinder = /\/collection\/[^/]+$/;
const onList = /\/collection$/;

/** The binder, reached from the list as a reader reaches it, so Back has a page to go to. */
async function openBinder(page: Page): Promise<void> {
  await openScreen(page, page.context(), 'binders');
  await page.route('**/api/collections/*/filter-choices', (r) => r.fulfill({ json: choices }));
  await page.locator('.collection-card').first().click();
  await expect(page).toHaveURL(onBinder);
  await expect(page.locator('.card-wrap').first()).toBeVisible();
}

async function open(page: Page): Promise<void> {
  await trigger(page).click();
  await expect(panel(page).locator('.set-filter-menu')).toBeVisible();
}

async function closed(page: Page): Promise<void> {
  await expect(panel(page)).toBeHidden();
  await expect(trigger(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(page).toHaveURL(onBinder);
}

/** The next Back leaves the binder: nothing a sheet added is in the way. */
async function oneBackLeaves(page: Page): Promise<void> {
  await page.goBack();
  await expect(page).toHaveURL(onList);
}

const holdsEntry = (info: { project: { use: { hasTouch?: boolean; viewport?: unknown } } }) =>
  !!info.project.use.hasTouch;

test('Back closes the Filters panel and keeps the page', async ({ page }, info) => {
  test.skip(!holdsEntry(info), 'phones and touch screens');
  await openBinder(page);
  await open(page);
  await capture(page, 'back-open');
  await page.goBack();
  await closed(page);
  await expect(trigger(page)).toBeFocused();
  await capture(page, 'back-closed');
  await oneBackLeaves(page);
});

test('a dropdown inside the panel closes first, on its own Back', async ({ page }, info) => {
  test.skip(!holdsEntry(info), 'phones and touch screens');
  await openBinder(page);
  await open(page);
  const set = panel(page).locator('.set-filter-menu .asm-btn');
  await set.click();
  await expect(set).toHaveAttribute('aria-expanded', 'true');
  await page.goBack();
  await expect(set).toHaveAttribute('aria-expanded', 'false');
  await expect(panel(page)).toBeVisible();
  await expect(trigger(page)).toHaveAttribute('aria-expanded', 'true');
  await page.goBack();
  await closed(page);
  await oneBackLeaves(page);
});

/** A sheet leaves the scrim above it; a popover leaves the page's corner. */
const outside = (page: Page, touch: boolean) => ({
  x: page.viewportSize()!.width - 8,
  y: touch ? 8 : 700,
});

/** A finger dragged across the screen, sent as the browser gets it from a touch screen. */
async function swipe(page: Page, from: { x: number; y: number }, dx: number, dy: number) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', step: number) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints:
        type === 'touchEnd' ? [] : [{ x: from.x + (dx * step) / 8, y: from.y + (dy * step) / 8 }],
    });
  await send('touchStart', 0);
  for (let step = 1; step <= 8; step++) await send('touchMove', step);
  await send('touchEnd', 8);
  await cdp.detach();
}

test('a touch swipe on the scrim closes the panel', async ({ page }, info) => {
  test.skip(!holdsEntry(info), 'phones and touch screens');
  await openBinder(page);
  for (const [dx, dy] of [
    [0, 60],
    [-80, 4],
  ]) {
    await open(page);
    await swipe(page, outside(page, true), dx, dy);
    await closed(page);
  }
  await oneBackLeaves(page);
});

/** A reload plays the intro again. */
async function reload(page: Page): Promise<void> {
  await page.reload();
  await page.locator('.intro-skip').press('Enter');
  await expect(page.locator('.card-wrap').first()).toBeVisible();
}

test('after a reload with the panel open, no Back is dead', async ({ page }, info) => {
  test.skip(!holdsEntry(info), 'phones and touch screens');
  await openBinder(page);
  await open(page);
  await reload(page);
  await expect(panel(page)).toBeVisible();
  await page.goBack();
  await closed(page);
  await oneBackLeaves(page);
});

test('a reload left to play its intro opens the panel after it', async ({ page }, info) => {
  test.skip(!holdsEntry(info), 'phones and touch screens');
  await openBinder(page);
  await open(page);
  await page.reload();
  const intro = page.locator('.brand-intro');
  await expect(intro).toBeVisible({ timeout: 30_000 });
  // Long enough for an open that did not wait, well inside the intro.
  await page.waitForTimeout(1500);
  await expect(intro).toBeVisible();
  await expect(panel(page)).toBeHidden();
  await expect(intro).toHaveCount(0, { timeout: 15_000 });
  await expect(panel(page)).toBeVisible();
  await expect(panel(page).locator('.done')).toBeFocused();
  await page.goBack();
  await closed(page);
  await oneBackLeaves(page);
});

test('after a reload with a dropdown open, Done and Back each work once', async ({
  page,
}, info) => {
  test.skip(!holdsEntry(info), 'phones and touch screens');
  await openBinder(page);
  await open(page);
  await panel(page).locator('.set-filter-menu .asm-btn').click();
  await reload(page);
  await expect(panel(page)).toBeVisible();
  // The panel widens when its choices arrive, which moves Done from under a press.
  await expect(panel(page).locator('.set-filter-menu')).toBeVisible();
  await panel(page).locator('.done').click();
  await closed(page);
  await oneBackLeaves(page);
});

test('back to a page left by code with the panel open, no Back is dead', async ({ page }, info) => {
  test.skip(!holdsEntry(info), 'phones and touch screens');
  await openBinder(page);
  await open(page);
  // Not a tap, which the scrim would take: the app itself leaving, as on a lost session.
  await page.locator('.back-btn').evaluate((el: HTMLElement) => el.click());
  await expect(page).toHaveURL(onList);
  await page.goBack();
  await expect(page).toHaveURL(onBinder);
  await expect(panel(page)).toBeVisible();
  await page.goBack();
  await closed(page);
  await oneBackLeaves(page);
});

test('closing with Done, Escape or a press outside leaves no dead Back', async ({ page }, info) => {
  await openBinder(page);
  const at = outside(page, !!info.project.use.hasTouch);
  const ways: (() => Promise<unknown>)[] = [
    () => panel(page).locator('.done').click(),
    () => page.keyboard.press('Escape'),
    () => page.mouse.click(at.x, at.y),
    () => panel(page).locator('.done').click(),
  ];
  for (const close of ways) {
    await open(page);
    await close();
    await closed(page);
  }
  await oneBackLeaves(page);
});

test('Forward brings the panel back and Back closes it again', async ({ page }, info) => {
  test.skip(!holdsEntry(info), 'phones and touch screens');
  await openBinder(page);
  await open(page);
  await panel(page).locator('.done').click();
  await closed(page);
  await page.goForward();
  await expect(panel(page)).toBeVisible();
  await expect(trigger(page)).toHaveAttribute('aria-expanded', 'true');
  await page.goBack();
  await closed(page);
  await oneBackLeaves(page);
});

test('a filter chosen in the panel stays after Back', async ({ page }, info) => {
  test.skip(!holdsEntry(info), 'phones and touch screens');
  await openBinder(page);
  await open(page);
  await panel(page).getByRole('button', { name: 'Creature', exact: true }).click();
  await page.goBack();
  await closed(page);
  await expect(page.getByRole('button', { name: 'Remove Type: Creature' })).toBeVisible();
  await oneBackLeaves(page);
});

// Between upright and on its side the page moves the whole bar into or out of its rail, which
// takes the open panel with it: its entry has to go too.
test('turning the screen leaves no dead Back', async ({ page }, info) => {
  test.skip(!holdsEntry(info), 'phones and touch screens');
  await openBinder(page);
  await open(page);
  let asked = 0;
  page.on('request', (r) => void (r.url().endsWith('/filter-choices') && asked++));
  const { width, height } = page.viewportSize()!;
  await resize(page, { width: height, height: width });
  // A phone's page moves the whole bar, which closes the panel. A tablet's does not.
  if (Math.min(width, height) >= 640) {
    await expect(panel(page)).toBeVisible();
    await page.goBack();
  }
  await closed(page);
  await oneBackLeaves(page);
  // The bar's new panel did not open on the entry the old one was giving back.
  expect(asked).toBe(0);
});

test('Back still closes the panel after the window widens', async ({ page }, info) => {
  test.skip(!holdsEntry(info) || page.viewportSize()!.width >= 640, 'an upright phone');
  await openBinder(page);
  await open(page);
  await resize(page, { width: 800, height: 900 });
  await expect(panel(page)).toBeVisible();
  await expect(panel(page)).not.toHaveAttribute('aria-modal');
  await page.goBack();
  await closed(page);
  await oneBackLeaves(page);
});

test('a mouse window narrowed to a sheet closes it on Back', async ({ page }, info) => {
  test.skip(!!info.project.use.hasTouch, 'a mouse');
  await openBinder(page);
  await open(page);
  await resize(page, { width: 500, height: 800 });
  await expect(panel(page)).toHaveAttribute('aria-modal', 'true');
  await page.goBack();
  await closed(page);
  await oneBackLeaves(page);
});

test('with a mouse the panel adds nothing to history', async ({ page }, info) => {
  test.skip(!!info.project.use.hasTouch, 'a mouse');
  await openBinder(page);
  await open(page);
  await oneBackLeaves(page);
});

// A touch screen wide enough for the popover and the navbar. A tap that both closed the panel and
// followed the link would be undone by the Back that gives the entry back, so the first tap only
// closes, as under the sheet, and the next one goes.
test('a tap on a link outside the touch popover closes it, then goes', async ({ page }, info) => {
  test.skip(!holdsEntry(info), 'a mouse takes no entry');
  await resize(page, { width: 1024, height: 900 });
  await openBinder(page);
  await open(page);
  const home = page.locator('app-navbar a[href="/"]:visible').first();
  const box = (await home.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await closed(page);
  await home.click();
  await expect(page).toHaveURL(/:\d+\/$/);
  // The entry already given back must not take the reader back to the binder.
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(/:\d+\/$/);
});

test('the open panel leaves no part of the chosen filters showing', async ({ page }) => {
  test.skip(page.viewportSize()!.width < 640, 'the sheet dims the whole page');
  await openBinder(page);
  const row = page.locator('.filter-tokens');
  const card = page.locator('.card-wrap').first();
  await open(page);
  for (const name of ['Creature', 'Instant', 'Land', 'Green', 'White', 'common', 'rare']) {
    const chip = panel(page).getByRole('button', { name: new RegExp('^' + name, 'i') });
    await chip.first().click();
  }
  await expect(row).toBeAttached();
  for (const width of [768, 1024, 1280, 1920]) {
    for (const scale of [1, 2] as const) {
      await resize(page, { width, height: page.viewportSize()!.height });
      await textScale(page, scale);
      const where = width + ' at ' + scale;
      await expect(row, where).toBeHidden();
      await panel(page).locator('.done').click();
      await settleLayout(page);
      await expect(row, where).toBeVisible();
      const below = (await card.boundingBox())!.y;
      await open(page);
      await settleLayout(page);
      expect((await card.boundingBox())!.y, where + ': the page moved').toBe(below);
      await capture(page, `tokens-${width}-${scale}`);
    }
  }
});
