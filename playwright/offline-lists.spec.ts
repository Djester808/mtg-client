import { expect, test } from '@playwright/test';
import { ROUTES } from './routes';
import { openRoute } from './support/open-route';

// Lists open offline after one online visit (MtgEngine#152). The visit fills the offline
// copy; then the API becomes unreachable and the device reports no connection, and the page
// is loaded again. The app shell itself still loads here: keeping it offline is the service
// worker's job (MtgEngine#150), so this checks only what this change owns, the user's lists.
const SIZES = ['se-375', 'desktop-1280'];

for (const id of ['collection', 'deck'] as const) {
  const route = ROUTES.find((r) => r.id === id)!;

  test(`the ${id} list opens offline after one online visit`, async ({
    page,
    context,
  }, testInfo) => {
    test.skip(!SIZES.includes(testInfo.project.name), 'phone floor and desktop only');
    await openRoute(page, context, route);
    const online = await page.locator(route.ready).allTextContents();

    await context.route(/\/api\//, (r) => r.abort('internetdisconnected'));
    await context.addInitScript(() =>
      Object.defineProperty(Navigator.prototype, 'onLine', { get: () => false }),
    );
    await page.reload();
    await page.locator('.intro-skip').press('Enter');

    await expect(page.locator(route.ready)).toHaveText(online);
    await expect(page.getByText(/^You’re offline\. Showing lists saved .+\./)).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`${id}-offline.png`) });
  });
}
