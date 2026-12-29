import type { BrowserContext, Page } from '@playwright/test';
import { expect, openRoute, routeFixtures, sweepFixtures, test } from './support/kit';

// History entries a sheet leaves behind, on the browser's own history and clock
// (MtgEngine#1006). A leftover may cost one Back that does nothing. It must never cost a page.

test.beforeEach(({}, info) => test.skip(info.project.name !== 'se-375'));

const sheet = (page: Page) => page.locator('.asm-menu.sheet:not([data-leaving])');
const format = (page: Page) => page.locator('.pe-select .asm-btn');
/** A tap on a link, from under whatever sheet covers it. */
const tap = (page: Page, link: string) =>
  page.evaluate((s) => document.querySelector<HTMLElement>(s)!.click(), link);
/** Long enough for a Back, the router's navigation and a second Back to land. */
const settle = (page: Page) => page.waitForTimeout(350);
async function go(page: Page, delta: number) {
  await page.evaluate((d) => history.go(d), delta);
  await settle(page);
}
async function shows(page: Page, path: string, open: boolean, step: string) {
  expect(new URL(page.url()).pathname, step).toBe(path);
  await expect(sheet(page), step).toHaveCount(open ? 1 : 0);
}

/** Account, after Settings and an earlier Account: there are pages to lose. */
async function openAccount(page: Page, context: BrowserContext) {
  await routeFixtures(page);
  await sweepFixtures(page, 'account');
  const route = { id: 'account', signedIn: true, path: '/account', ready: '.pe-select' };
  await openRoute(page, context, { ...route, realClock: true } as typeof route);
  await tap(page, 'a.nav-settings');
  await expect(page).toHaveURL(/\/settings$/);
  await tap(page, 'a[href="/account"]');
  await expect(format(page)).toBeVisible();
  await settle(page);
}

async function reload(page: Page) {
  await page.reload();
  await page.locator('.intro-skip').press('Enter');
  await expect(page.locator('.brand-intro')).toHaveCount(0);
  await expect(format(page)).toBeVisible();
}

test('Back from a sheet keeps the page after a reload left an entry behind', async ({
  page,
  context,
}) => {
  await openAccount(page, context);
  await format(page).click();
  await settle(page);
  await reload(page);
  for (let attempt = 1; attempt <= 4; attempt++) {
    await tap(page, 'app-navbar a[href^="/deck"]');
    await expect(page).toHaveURL(/\/deck$/);
    await settle(page);
    await go(page, -1);
    await shows(page, '/account', false, 'back to Account');
    await format(page).click();
    await settle(page);
    await go(page, -1);
    await shows(page, '/account', false, 'Back closes the sheet, try ' + attempt);
  }
});

test('Forward onto a closed sheet costs one dead Back and no more', async ({ page, context }) => {
  await openAccount(page, context);
  await format(page).click();
  await sheet(page).getByRole('button', { name: 'Close' }).click();
  await settle(page);
  await go(page, 1);
  await shows(page, '/account', false, 'Forward');
  await go(page, -1);
  await shows(page, '/account', false, 'the dead Back');
  await go(page, -1);
  await shows(page, '/settings', false, 'the next Back');
});

test('Filters and its dropdown, left by a route change, take no page with them', async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await routeFixtures(page);
  await page.route('**/api/collections/*/filter-choices', (r) =>
    r.fulfill({
      json: {
        types: ['Creature'],
        tags: [],
        colors: ['G'],
        cmc: ['1'],
        rarities: ['rare'],
        finish: ['nonfoil'],
        condition: ['NM'],
        language: ['en'],
        set: [{ code: 'm11', name: 'Magic 2011' }],
        location: [],
        hasNoLocation: true,
        duplicatesOnly: false,
        uniform: [],
      },
    }),
  );
  const route = {
    id: 'collection',
    signedIn: true,
    path: '/collection',
    ready: '.collection-card',
  };
  await openRoute(page, context, { ...route, realClock: true } as typeof route);
  const panel = page.locator('.binder-panel');
  for (let attempt = 1; attempt <= 12; attempt++) {
    const step = 'try ' + attempt;
    await page.locator('.collection-card').first().click();
    await expect(page).toHaveURL(/\/collection\/[^/]+$/);
    const binder = new URL(page.url()).pathname;
    await settle(page);
    await expect(panel, step).toBeHidden();
    await page.locator('.filters-trigger:visible').first().click();
    await panel.locator('.set-filter-menu .asm-btn').click();
    await settle(page);
    // Not a tap, which the sheet would take: the app itself leaving, as on a lost session.
    await tap(page, '.back-btn');
    await settle(page);
    await shows(page, '/collection', false, step + ', left');
    await go(page, -1);
    await shows(page, binder, false, step + ', back');
    await page.locator('.filters-trigger:visible').first().click();
    await settle(page);
    await expect(panel, step).toBeVisible();
    await panel.locator('.done').click();
    await settle(page);
    await expect(panel, step).toBeHidden();
    await shows(page, binder, false, step + ', Done');
    await tap(page, '.back-btn');
    await settle(page);
    await shows(page, '/collection', false, step + ', list');
  }
});

// The model is the browser's history: one item per entry, and a sheet's entry is its page
// again. Nothing the app does may move the reader anywhere the model does not.
for (const seed of [1, 2, 3, 4])
  test('random walk ' + seed + ' never leaves the model', async ({ page, context }) => {
    test.setTimeout(120_000);
    await openAccount(page, context);
    const entries = ['/account', '/settings', '/account'];
    let at = 2;
    let open = false;
    let random = seed * 7919;
    const trail: string[] = [];
    const push = (path: string) => entries.splice(++at, entries.length, path);
    for (let step = 0; step < 40; step++) {
      random = (random * 48271) % 2147483647;
      const choices = [
        ...(at > 0 ? ['back', 'back'] : []),
        ...(at < entries.length - 1 ? ['forward', 'forward'] : []),
        ...(open ? ['done', 'escape'] : ['change']),
        ...(!open && entries[at] === '/account' ? ['open', 'open', 'open'] : []),
      ];
      const action = choices[random % choices.length];
      trail.push(action);
      if (action === 'open') {
        await format(page).click();
        push('/account');
        open = true;
      } else if (action === 'done' || action === 'escape') {
        if (action === 'done') await sheet(page).getByRole('button', { name: 'Close' }).click();
        else await page.keyboard.press('Escape');
        at--;
        open = false;
      } else if (action === 'change') {
        const to = entries[at] === '/account' ? '/settings' : '/account';
        await tap(page, to === '/settings' ? 'a.nav-settings' : 'a[href="/account"]');
        push(to);
      } else {
        await page.evaluate((d) => history.go(d), action === 'back' ? -1 : 1);
        at += action === 'back' ? -1 : 1;
        open = false;
      }
      await settle(page);
      await shows(page, entries[at], open, trail.join(' '));
    }
  });
