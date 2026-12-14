import { expect, test } from '@playwright/test';
import { ROUTES } from './routes';
import { growToContent } from './support/grow-to-content';
import { noUnansweredApi, openRoute } from './support/open-route';

for (const route of ROUTES) {
  test(`${route.id} matches its baseline`, async ({ page, context }) => {
    const api = await openRoute(page, context, route);
    await growToContent(page);

    noUnansweredApi(api);
    await expect(page).toHaveScreenshot(`${route.id}.png`, { fullPage: true });
    noUnansweredApi(api);
  });
}
