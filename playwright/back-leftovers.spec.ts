import type { BrowserContext, Page } from '@playwright/test';
import { expect, openRoute, routeFixtures, sweepFixtures, test } from './support/kit';

// Random walks over sheets and Back, on the browser's own history and clock and with real
// reloads (MtgEngine#1006). Sheets leave entries behind, so a Back may do nothing. It must
// never skip a page.

/** Long enough for a Back, the router's navigation and a second Back to land. */
const settle = (page: Page) => page.waitForTimeout(400);
/** A tap on a link, without moving the pointer over what the next step looks at. */
const tap = (page: Page, link: string) =>
  page.evaluate((s) => document.querySelector<HTMLElement>(s)!.click(), link);

/** A reload, and a Back or Forward onto a page from before one, play the intro again. */
async function land(page: Page) {
  await settle(page);
  if (!(await page.locator('.brand-intro').count())) return;
  await page.locator('.intro-skip').press('Enter');
  await expect(page.locator('.brand-intro')).toHaveCount(0);
  await settle(page);
}

interface Walk {
  /** The pages passed through, without the entries sheets add, and where the reader is. */
  pages: string[];
  at: number;
  isOpen: () => Promise<boolean>;
  open: () => Promise<void>;
  close: () => Promise<void>;
  change: (from: string) => Promise<void>;
}

/**
 * The model is only the pages: Back shows this one or the one before it, Forward this one or
 * the one after it, and closing a sheet or reloading shows this one.
 */
async function walk(page: Page, seed: number, w: Walk) {
  let random = seed * 7919;
  const trail: string[] = [];
  const path = () => new URL(page.url()).pathname;
  async function move(delta: -1 | 1) {
    await page.evaluate((d) => history.go(d), delta);
    await land(page);
    const next = w.pages[w.at + delta];
    if (path() === next) w.at += delta;
    expect(path(), trail.join(' ')).toBe(w.pages[w.at]);
  }
  for (let step = 0; step < 25; step++) {
    random = (random * 48271) % 2147483647;
    const open = await w.isOpen();
    const choices = [
      ...(w.at > 0 ? ['back', 'back'] : []),
      ...(w.at < w.pages.length - 1 ? ['forward', 'forward'] : []),
      ...(open ? ['close', 'escape'] : ['change', 'open', 'open', 'open']),
      'reload',
    ];
    const action = choices[random % choices.length];
    trail.push(action);
    if (action === 'back' || action === 'forward') {
      await move(action === 'back' ? -1 : 1);
      continue;
    }
    if (action === 'open') await w.open();
    else if (action === 'close') await w.close();
    else if (action === 'escape') await page.keyboard.press('Escape');
    else if (action === 'reload') await page.reload();
    else {
      const from = w.pages[w.at];
      await w.change(from);
      // The list's cards are still loading right after a reload.
      await expect.poll(path).not.toBe(from);
      await settle(page);
      w.pages.splice(++w.at, w.pages.length, path());
    }
    await land(page);
    expect(path(), trail.join(' ')).toBe(w.pages[w.at]);
  }
  // And the reader is not held: Back still reaches the first page.
  for (let step = 0; w.at > 0; step++) {
    expect(step, 'Backs to the first page: ' + trail.join(' ')).toBeLessThan(40);
    trail.push('back');
    await move(-1);
  }
}

/** Account, after Settings and an earlier Account, and its format dropdown. */
async function accountWalk(page: Page, context: BrowserContext): Promise<Walk> {
  await routeFixtures(page);
  await sweepFixtures(page, 'account');
  const route = { id: 'account', signedIn: true, path: '/account', ready: '.pe-select' };
  await openRoute(page, context, { ...route, realClock: true } as typeof route);
  await tap(page, 'a.nav-settings');
  await expect(page).toHaveURL(/\/settings$/);
  await tap(page, 'a[href="/account"]');
  const format = page.locator('.pe-select .asm-btn');
  await expect(format).toBeVisible();
  await settle(page);
  const sheet = page.locator('.asm-menu.sheet:not([data-leaving])');
  return {
    pages: ['/account', '/settings', '/account'],
    at: 2,
    isOpen: async () => (await sheet.count()) > 0,
    open: async () => {
      if (new URL(page.url()).pathname === '/account') await format.click();
    },
    close: () => sheet.getByRole('button', { name: 'Close' }).click(),
    change: (from) => tap(page, from === '/account' ? 'a.nav-settings' : 'a[href="/account"]'),
  };
}

/** A binder, after the list, and its Filters panel, which opens again after a reload. */
async function binderWalk(page: Page, context: BrowserContext): Promise<Walk> {
  await routeFixtures(page);
  const route = {
    id: 'collection',
    signedIn: true,
    path: '/collection',
    ready: '.collection-card',
  };
  await openRoute(page, context, { ...route, realClock: true } as typeof route);
  await page.locator('.collection-card').first().click();
  await expect(page).toHaveURL(/\/collection\/[^/]+$/);
  await settle(page);
  const binder = new URL(page.url()).pathname;
  const panel = page.locator('.binder-panel');
  return {
    pages: ['/collection', binder],
    at: 1,
    isOpen: () => panel.isVisible(),
    open: async () => {
      if (new URL(page.url()).pathname === binder)
        await page.locator('.filters-trigger:visible').first().click();
    },
    close: () => panel.locator('.done').click(),
    change: async (from) => {
      if (from === binder) await tap(page, '.back-btn');
      else await page.locator('.collection-card').first().click();
    },
  };
}

for (const seed of [1, 2, 3]) {
  test('account sheet walk ' + seed + ' skips no page', async ({ page, context }, info) => {
    test.skip(info.project.name !== 'se-375');
    test.setTimeout(150_000);
    await walk(page, seed, await accountWalk(page, context));
  });

  test('Filters walk ' + seed + ' skips no page', async ({ page, context }, info) => {
    test.skip(
      !info.project.use.hasTouch || !['se-375', 'phone-landscape'].includes(info.project.name),
    );
    test.setTimeout(150_000);
    await walk(page, seed, await binderWalk(page, context));
  });
}
