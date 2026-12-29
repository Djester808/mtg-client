import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { ROUTES } from './routes';
import { openRoute } from './support/open-route';

// Lists open offline after one online visit (MtgEngine#152). The visit fills the offline
// copy; then the API becomes unreachable and the device reports no connection, and the page
// is loaded again. The app shell itself still loads here: keeping it offline is the service
// worker's job (MtgEngine#150), so this checks only what this change owns, the user's lists.
const SIZES = ['se-375', 'desktop-1280'];
const SAVED_NOTICE = /You’re offline\. Showing lists saved .+\. Changes won’t save\./;

const CUT_OFF = /\/api\//;

/** Cuts the API off and tells the page the device is offline, then loads it again. */
async function reloadOffline(page: Page, context: BrowserContext): Promise<void> {
  await context.route(CUT_OFF, (r) => r.abort('internetdisconnected'));
  await context.addInitScript(() =>
    Object.defineProperty(Navigator.prototype, 'onLine', { get: () => false }),
  );
  await page.reload();
  await page.locator('.intro-skip').press('Enter');
  await expect(page.locator('.brand-intro')).toHaveCount(0);
}

/**
 * The notice is a status line under the bar: the page starts below it, so it covers no part
 * of the page header. A toast pinned over the header at 375 is what this replaced.
 */
async function expectNoticeClearOfThePage(page: Page): Promise<void> {
  const notice = page.getByRole('status').filter({ hasText: SAVED_NOTICE });
  await expect(notice).toBeVisible();
  const line = (await notice.boundingBox())!;
  const main = (await page.locator('main#main').boundingBox())!;
  expect(main.y).toBeGreaterThanOrEqual(line.y + line.height);
}

test.beforeEach(({}, testInfo) => {
  test.skip(!SIZES.includes(testInfo.project.name), 'phone floor and desktop only');
});

for (const id of ['collection', 'deck'] as const) {
  const route = ROUTES.find((r) => r.id === id)!;

  test(`the ${id} list opens offline after one online visit`, async ({
    page,
    context,
  }, testInfo) => {
    await openRoute(page, context, route);
    const online = await page.locator(route.ready).allTextContents();

    await reloadOffline(page, context);

    await expect(page.locator(route.ready)).toHaveText(online);
    await expectNoticeClearOfThePage(page);
    if (id === 'deck') {
      await expect.soft(page.getByRole('button', { name: 'New Deck' })).toBeDisabled();
      await expect.soft(page.getByRole('button', { name: 'Import', exact: true })).toBeDisabled();
      const build = page.getByRole('link', { name: 'Build with AI', exact: true });
      await expect(build).toBeDisabled();
      await expect(build).not.toHaveAttribute('href');
    } else {
      await expect.soft(page.getByRole('button', { name: /New Collection/ })).toBeDisabled();
    }
    await page.screenshot({ path: testInfo.outputPath(`${id}-offline.png`) });
  });
}

test("a collection's cards open offline after one online visit", async ({
  page,
  context,
}, testInfo) => {
  const list = ROUTES.find((r) => r.id === 'collection')!;
  await openRoute(page, context, list);
  await page.locator(list.ready).first().click();
  await expect(page.getByRole('heading', { name: 'Binder' })).toBeVisible();
  await expect(page.getByLabel('Add a regular copy of Acorn Stash').first()).toBeAttached();

  await reloadOffline(page, context);

  await expect(page.getByRole('heading', { name: 'Binder' })).toBeVisible();
  await expect(page.getByLabel('Add a regular copy of Acorn Stash').first()).toBeAttached();
  await expect(
    page.getByLabel('Add a regular copy of Acornelia, Fashionable Filcher').first(),
  ).toBeAttached();
  await expect(page.getByText(/This collection didn.t load/)).toHaveCount(0);
  await expectNoticeClearOfThePage(page);
  for (const name of ['Add cards', 'Scan', 'Import', 'Export']) {
    await expect.soft(page.getByRole('button', { name, exact: true })).toBeDisabled();
  }
  await expect(page.getByLabel('Add a regular copy of Acorn Stash').first()).toBeDisabled();
  await page.screenshot({ path: testInfo.outputPath('collection-cards-offline.png') });
  const online = () =>
    page.evaluate(() => {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
      window.dispatchEvent(new Event('online'));
    });
  const add = page.getByRole('button', { name: 'Add cards', exact: true });
  // A network without the server: the cards are still the saved copy, so changes stay off
  // until they are read again (MtgEngine#1081).
  const reread = page.waitForEvent('requestfailed', (r) => /\/api\/collections\//.test(r.url()));
  await online();
  await reread;
  await expect(add).toBeDisabled();
  await context.unroute(CUT_OFF);
  await online();
  await expect(add).toBeEnabled();
});
