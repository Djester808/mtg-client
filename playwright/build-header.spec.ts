import { BINDER } from './support/arcane-signet';
import { DECK } from './support/deck-layout-dialogs';
import {
  capture,
  expect,
  fonts,
  noClippedControls,
  noCutText,
  noHorizontalScroll,
  openRoute,
  routeFixtures,
  settle,
  test,
  textScale,
} from './support/kit';

for (const deck of [true, false]) {
  test(
    (deck ? 'Deck' : 'Collection') + ' Build header keeps the toggle and title in view',
    async ({ page, context }, info) => {
      test.skip(!['desktop-1280', 'desktop-1920', 'se-375'].includes(info.project.name));
      if (info.project.name === 'se-375') await page.setViewportSize({ width: 320, height: 667 });
      await fonts(page, 'dejavu');
      await routeFixtures(page);
      await openRoute(page, context, {
        id: deck ? 'deck' : 'collection-detail',
        path: deck ? DECK : '/collection/' + BINDER,
        ready: deck ? '.tool-btn' : '.card-wrap',
        signedIn: true,
      });
      if (deck) {
        const build = page.locator('app-card-grid-filters app-build-toggle button');
        if (!(await build.isVisible())) await page.locator('.cgf-menu-btn').click();
        await build.click();
      } else {
        await page.getByRole('button', { name: /^View:/ }).click();
        await page
          .getByRole('dialog', { name: 'View' })
          .getByRole('button', { name: 'Build' })
          .click();
      }
      const header = deck && info.project.name === 'se-375' ? '.build-head' : '.side-list-header';
      await expect(page.locator(header)).toBeVisible();
      for (const scale of [1, 1.6, 2] as const) {
        await textScale(page, scale);
        await settle(page);
        const where = (deck ? 'deck' : 'collection') + '-build-' + scale;
        await capture(page, where);
        await noHorizontalScroll(page, where);
        await noClippedControls(page, header, { where });
        await noCutText(page, header, { where });
      }
    },
  );
}
