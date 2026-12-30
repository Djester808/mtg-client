import { BINDER } from './support/arcane-signet';
import { DECK } from './support/deck-layout-dialogs';
import { DECK_READY } from './support/deck-page';
import { openDeckView } from './support/deck-view';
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
        ready: deck ? DECK_READY : '.card-wrap',
        signedIn: true,
      });
      if (deck) {
        await (await openDeckView(page)).getByRole('button', { name: 'Build' }).click();
      } else {
        await page.getByRole('button', { name: /^View:/ }).click();
        await page
          .getByRole('dialog', { name: 'View' })
          .getByRole('button', { name: 'Build' })
          .click();
      }
      // The binder's list is measured as a whole, its rows apart: at large text on a phone the
      // header's own box is dissolved (`display: contents`) so that "Build" can stick to the
      // list, and a box of no size holds none of its text.
      const header = !deck
        ? 'app-card-side-list'
        : info.project.name === 'se-375'
          ? '.build-head'
          : '.side-list-header';
      const skip = deck ? [] : ['.side-list-rows'];
      await expect(page.locator(deck ? header : '.side-list-title')).toBeVisible();
      for (const scale of [1, 1.6, 2] as const) {
        await textScale(page, scale);
        await settle(page);
        const where = (deck ? 'deck' : 'collection') + '-build-' + scale;
        await capture(page, where);
        await noHorizontalScroll(page, where);
        await noClippedControls(page, header, { where, skip });
        await noCutText(page, header, { where, skip });
      }
    },
  );
}
