import { expect, test } from '@playwright/test';
import { ROUTES } from './routes';
import { growToContent } from './support/grow-to-content';
import { noUnansweredApi, openRoute } from './support/open-route';
import { repaintPage } from './support/repaint-page';

for (const route of ROUTES) {
  test(`${route.id} matches its baseline`, async ({ page, context }) => {
    const api = await openRoute(page, context, route);
    await growToContent(page);
    await repaintPage(page);

    noUnansweredApi(api);
    await expect(page).toHaveScreenshot(`${route.id}.png`, { fullPage: true });
    noUnansweredApi(api);
  });
}
