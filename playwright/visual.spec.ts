import { expect, test } from '@playwright/test';
import { ROUTES } from './routes';
import { growToContent } from './support/grow-to-content';
import { isolate, type ApiLedger } from './support/mock-api';
import { repaintPage } from './support/repaint-page';
import { FIXTURE_USER, signIn } from './support/session';

/** Every relative date on screen ("3 days ago") is measured from this instant. */
const NOW = new Date('2026-06-15T17:00:00Z');

/** A request with no fixture is the likeliest reason a page never got ready, so name it. */
const noUnansweredApi = (api: ApiLedger) =>
  expect(api.unmatched, 'API calls with no fixture').toEqual([]);

for (const route of ROUTES) {
  test(`${route.id} matches its baseline`, async ({ page, context }) => {
    const api = await isolate(context);
    if (route.signedIn) await signIn(context, FIXTURE_USER);
    await page.clock.setFixedTime(NOW);

    await page.goto(route.path);
    // The intro plays on every load; its own Skip button is how the app leaves it. Pressed
    // from the keyboard, because a click leaves the pointer parked over whatever the intro
    // was covering, and that element is then photographed in its hover state.
    await page.locator('.intro-skip').press('Enter');
    await expect(page.locator('.brand-intro')).toHaveCount(0);
    await expect(page.locator(route.ready).first())
      .toBeVisible()
      .catch((notReady) => {
        noUnansweredApi(api);
        throw notReady;
      });
    // Some pages ask for more after they first paint (home's set list waits out a 350 ms
    // debounce). Quiet network is the only signal common to all of them.
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => document.fonts.ready);
    await growToContent(page);
    await repaintPage(page);

    noUnansweredApi(api);
    await expect(page).toHaveScreenshot(`${route.id}.png`, { fullPage: true });
    noUnansweredApi(api);
  });
}
