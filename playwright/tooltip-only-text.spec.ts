import type { Page } from '@playwright/test';
import {
  capture,
  expect,
  fonts,
  noCutText,
  openRoute,
  openScreen,
  settle,
  sweep,
  test,
  WORST_CASE,
  type SweepStep,
} from './support/kit';
import binder from './fixtures/collection-detail.json';
import myProfile from './fixtures/my-profile.json';

// MtgEngine#701: three names were cut with an ellipsis and read in full only through a `title`
// tooltip, which a finger cannot open: the account name in the navbar, an active filter's
// token, and the search quoted in the binder's "No cards match" message. Each is now measured
// with long real-world text: the account menu shows the whole name, a filter token wraps, and
// the quoted search may still be cut because its token right above it reads it whole.

const WIDTHS = [320, 375, 1280];
const SCALES = [1, 2] as const;

test.beforeEach(({}, info) => {
  test.skip(
    !['se-375', 'desktop-1280'].includes(info.project.name),
    'the sweep sets every width itself; se-375 covers touch, desktop-1280 the mouse',
  );
  test.setTimeout(120_000);
});

/** Opens whichever control shows the account here, checks it, and closes it again. */
async function accountNameWhole(page: Page, name: string, step: SweepStep) {
  const folded = await page.locator('.nav-toggle').isVisible();
  const toggle = folded ? page.locator('.nav-toggle') : page.locator('.account-btn');
  const shown = folded ? '#mobile-nav' : '.account-menu';
  await toggle.click();
  const panel = page.locator(folded ? '#mobile-nav' : '#account-menu');
  await expect(panel).toBeVisible();
  // The drawer and the menu slide in; measure and photograph where they come to rest.
  await settle(page);
  // The whole name, as text on screen, in the menu that opened (not only in the bar's button).
  await expect(panel.getByText(name, { exact: true })).toBeVisible();
  const where = `${folded ? 'menu drawer' : 'account menu'} ${step.where}`;
  await noCutText(page, shown, { where });
  // A long name makes the drawer taller than the screen: it scrolls, and no row is squeezed
  // shorter than its own text (a two-line "Account & security" was drawn over its neighbours).
  const squeezed = await panel.evaluate((el) =>
    Array.from(el.children)
      .filter((row) => row.scrollHeight > row.clientHeight + 1)
      .map((row) => row.textContent?.trim()),
  );
  expect(squeezed, `rows shorter than their text in the ${where}`).toEqual([]);
  await capture(page, `701-account-${name.length}-${step.width}-${step.scale}`);
  await toggle.click();
  await expect(panel).toBeHidden();
}

for (const name of WORST_CASE.displayNames) {
  test(`the account name "${name.slice(0, 20)}…" is read whole in the account menu or drawer at 320, 375 and 1280 px, 100% and 200% text`, async ({
    page,
    context,
  }) => {
    await page.route('**/api/profile/me', (route) =>
      route.fulfill({
        json: { ...myProfile, profile: { ...myProfile.profile, displayName: name } },
      }),
    );
    await fonts(page, 'dejavu');
    await openRoute(page, context, {
      id: 'tools',
      path: '/tools',
      ready: '.tool-card',
      signedIn: true,
    });
    await sweep(page, {
      widths: WIDTHS,
      scales: [...SCALES],
      each: (step) => accountNameWhole(page, name, step),
    });
  });
}

for (const query of WORST_CASE.searches) {
  test(`a search that matches nothing, "${query.slice(0, 20)}…", is read whole in its filter token at 320, 375 and 1280 px, 100% and 200% text`, async ({
    page,
    context,
  }) => {
    await fonts(page, 'dejavu');
    await openScreen(page, context, 'binder');
    // The binder is paged on the server: a search there that matches nothing returns no rows,
    // while the binder itself still holds its cards (`totalRows`).
    await page.route('**/api/collections/*/query', async (route) => {
      if (!route.request().postDataJSON()?.query) return route.fallback();
      await route.fulfill({
        json: { ...binder, cards: [], pageData: { ...binder.pageData, total: 0 } },
      });
    });
    await page.locator('app-binder-search .filter-input:visible').first().fill(query);
    await expect(page.locator('.no-results')).toBeVisible();
    const token = page.locator('.filter-token').first();
    await expect(token).toHaveAttribute('aria-label', `Remove Search: ${query}`);
    await sweep(page, {
      widths: WIDTHS,
      scales: [...SCALES],
      each: async (step) => {
        // The token is the one place the whole search is drawn: it wraps, never cuts, and it
        // is drawn on the page that shows the message cutting its copy.
        await expect(token).toBeVisible();
        await noCutText(page, '.filter-token', { where: `search token ${step.where}` });
        // The message may cut its quoted copy (marked), but nothing else in it.
        await noCutText(page, '.no-results', { where: `no-results message ${step.where}` });
        const shot = `701-search-${query.length}-${step.width}-${step.scale}`;
        // The page scrolls inside the shell, so each part is scrolled to and the screen taken.
        for (const [part, at] of [
          ['token', token],
          ['message', page.locator('.no-results')],
        ] as const) {
          await at.scrollIntoViewIfNeeded();
          await capture(page, `${shot}-${part}`);
        }
      },
    });
  });
}
