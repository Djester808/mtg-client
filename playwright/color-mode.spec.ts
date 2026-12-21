import {
  capture,
  ctlHeight,
  expect,
  noCutText,
  noHorizontalScroll,
  openRoute,
  resize,
  routeFixtures,
  test,
  textScale,
} from './support/kit';
import binder from './fixtures/collection-detail.json';

for (const width of [375, 320, 1280]) {
  test('Green finds The Chief Warg at ' + width + 'px (#749)', async ({ page, context }, info) => {
    const project = info.project.name;
    test.skip(
      width === 1280
        ? project !== 'desktop-1280'
        : project !== 'se-375' && !(project === 'forced-colors' && width === 320),
    );
    await resize(page, { width, height: width === 1280 ? 800 : 667 });
    await routeFixtures(page);
    const row = binder.cards[0];
    const warg = {
      ...row,
      quantity: 5,
      cardDetails: {
        ...row.cardDetails,
        name: 'The Chief Warg',
        manaCost: '{2}{B}{G}',
        colorIdentity: ['B', 'G'],
      },
    };
    await page.route('**/api/collections/*/query', async (route) => {
      const { colors, colorMode } = route.request().postDataJSON();
      // This one-card binder has just two answers for the Green pick.
      const cards = !colors?.length || colorMode === 'includes' ? [warg] : [];
      await route.fulfill({
        json: {
          ...binder,
          cards,
          pageData: {
            ...binder.pageData,
            total: cards.length,
            totalRows: 1,
            valuation: { ...binder.pageData.valuation, copies: 5 },
          },
        },
      });
    });
    await openRoute(page, context, {
      id: 'collection-detail',
      path: '/collection/' + binder.id,
      ready: '.card-wrap',
      signedIn: true,
    });
    if (width === 320) await textScale(page, 2);
    await expect(page.locator('.tools-meta .meta-part').first()).toHaveText('5 copies');
    await page.locator('.filters-trigger').click();
    const panel = page.getByRole('dialog', { name: 'Filters' });
    const green = panel.getByRole('button', { name: 'Green', exact: true });
    const request = page.waitForRequest(
      (r) => r.url().endsWith('/query') && r.postDataJSON().colors?.includes('G'),
    );
    await green.click();
    expect((await request).postDataJSON()).toMatchObject({ colors: ['G'], colorMode: 'includes' });
    await expect(page.locator('.card-wrap')).toHaveCount(1);
    await expect(panel.getByRole('status')).toHaveText('Showing 1 of 1 printing');
    const group = panel.getByRole('radiogroup', { name: 'Color matching' });
    const includes = group.getByRole('radio', { name: 'Includes' });
    await expect(includes).toBeChecked();
    await includes.focus();
    await capture(page, 'green-' + width);
    await noHorizontalScroll(page, String(width));
    await noCutText(page, '.binder-panel [aria-label="Color matching"]', { where: String(width) });
    for (const radio of await group.getByRole('radio').all()) {
      expect((await radio.boundingBox())!.height).toBeGreaterThanOrEqual(
        ctlHeight(!!info.project.use.hasTouch, width),
      );
    }
    await includes.press('ArrowRight');
    const only = group.getByRole('radio', { name: 'Only' });
    await expect(only).toBeFocused();
    await expect(only).toBeChecked();
    await expect(panel.getByRole('status')).toHaveText('Showing 0 of 1 printing');
    await only.press('ArrowDown');
    await expect(group.getByRole('radio', { name: 'Exactly' })).toBeChecked();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Remove Exactly green' })).toBeVisible();
    await page.getByRole('button', { name: 'Show cards that include green' }).click();
    await expect(page.getByRole('button', { name: 'Remove Includes green' })).toBeVisible();
    await expect(page.locator('.card-wrap')).toHaveCount(1);
  });
}
