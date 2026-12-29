import type { BrowserContext, Page } from '@playwright/test';
import { expect, openRoute, routeFixtures, sweepFixtures, test } from './support/kit';

// Random walks over sheets and Back, on the browser's own history and with real reloads
// (MtgEngine#1006). Sheets leave entries behind, so a Back may do nothing. It must never
// skip a page.

/** In the page: counts the traversals asked for, by the walk or the app, and not yet answered. */
function countTraversals() {
  let asked = 0;
  addEventListener('popstate', () => (asked = Math.max(0, asked - 1)));
  for (const name of ['back', 'forward', 'go'] as const) {
    const native = history[name].bind(history) as (delta?: number) => void;
    history[name] = (delta?: number) => {
      asked++;
      native(delta);
    };
  }
  Object.assign(window, {
    quiet: () => asked === 0 && !!document.querySelector('.brand-intro, router-outlet + *'),
  });
}

/**
 * Every traversal answered and the page drawn, two frames apart, so that what a popstate set
 * off has had its turn. A Forward with nothing ahead of it is never answered: after two
 * seconds the walk goes on.
 */
async function settle(page: Page) {
  await page
    .waitForFunction(
      async () => {
        const quiet = () => (window as unknown as { quiet?: () => boolean }).quiet?.();
        if (!quiet()) return false;
        await new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done))),
        );
        return quiet();
      },
      null,
      { timeout: 2000 },
    )
    .catch(() => {});
}

/** A tap on a link, without moving the pointer over what the next step looks at. */
const tap = (page: Page, link: string) =>
  page.evaluate((s) => document.querySelector<HTMLElement>(s)!.click(), link);

/** A reload, and a Back or Forward onto a page from before one, play the intro again. */
async function land(page: Page) {
  await settle(page);
  if (await page.locator('.brand-intro').count()) {
    await page.locator('.intro-skip').press('Enter');
    await expect(page.locator('.brand-intro')).toHaveCount(0);
  }
  // A new document's data, which a sheet that opens again waits for.
  await page.waitForLoadState('networkidle');
  await settle(page);
}

interface Walk {
  /** The pages passed through, without the entries sheets add, and where the reader is. */
  pages: string[];
  at: number;
  isOpen: () => Promise<boolean>;
  /** Opens the sheet, on the page that has one. */
  open: () => Promise<void>;
  close: () => Promise<void>;
  change: (from: string) => Promise<void>;
}

/**
 * The model is only the pages: Back shows this one or the one before it, and this one if a
 * sheet was open; Forward this one or the one after it; closing a sheet or reloading, this one.
 */
async function walk(page: Page, seed: number, w: Walk) {
  let random = seed * 7919;
  const trail: string[] = [];
  const path = () => new URL(page.url()).pathname;
  async function move(delta: -1 | 1) {
    const open = delta === -1 && (await w.isOpen());
    await page.evaluate((d) => history.go(d), delta);
    await land(page);
    const next = w.pages[w.at + delta];
    if (!open && path() === next) w.at += delta;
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
    else if (action === 'reload') await page.reload();
    else if (action === 'change') {
      const from = w.pages[w.at];
      await w.change(from);
      // The list's cards are still loading right after a reload.
      await expect.poll(path).not.toBe(from);
      await settle(page);
      w.pages.splice(++w.at, w.pages.length, path());
    } else {
      if (action === 'close') await w.close();
      else await page.keyboard.press('Escape');
      await expect.poll(w.isOpen, trail.join(' ')).toBe(false);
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
  await page.addInitScript(countTraversals);
  const route = { id: 'account', signedIn: true, path: '/account', ready: '.pe-select' };
  await openRoute(page, context, route);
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
      if (new URL(page.url()).pathname !== '/account') return;
      await format.click();
      await expect(sheet).toHaveCount(1);
    },
    close: () => sheet.getByRole('button', { name: 'Close' }).click(),
    change: (from) => tap(page, from === '/account' ? 'a.nav-settings' : 'a[href="/account"]'),
  };
}

/** A binder, after the list, and its Filters panel, which opens again after a reload. */
async function binderWalk(page: Page, context: BrowserContext): Promise<Walk> {
  await routeFixtures(page);
  await page.addInitScript(countTraversals);
  const route = {
    id: 'collection',
    signedIn: true,
    path: '/collection',
    ready: '.collection-card',
  };
  await openRoute(page, context, route);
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
      if (new URL(page.url()).pathname !== binder) return;
      await page.locator('.filters-trigger:visible').first().click();
      await expect(panel).toBeVisible();
    },
    close: async () => {
      // The panel widens when its choices arrive, which moves Done from under a press.
      await expect(panel.locator('.set-filter-menu')).toBeVisible();
      await panel.locator('.done').click();
    },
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
