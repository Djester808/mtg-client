import { expect, type BrowserContext, type Page } from '@playwright/test';
import type { SnapshotRoute } from '../routes';
import { isolate, type ApiLedger } from './mock-api';
import { FIXTURE_USER, signIn } from './session';

/** Every relative date on screen ("3 days ago") is measured from this instant. */
const NOW = new Date('2026-06-15T17:00:00Z');

/** A request with no fixture is the likeliest reason a page never got ready, so name it. */
export const noUnansweredApi = (api: ApiLedger) =>
  expect(api.unmatched, 'API calls with no fixture').toEqual([]);

/**
 * Opens a snapshotted route the way a user arrives at it: API answered from fixtures,
 * signed in when the route needs it, intro skipped, data on screen, network quiet and
 * fonts loaded.
 */
export async function openRoute(
  page: Page,
  context: BrowserContext,
  route: SnapshotRoute,
): Promise<ApiLedger> {
  const api = await isolate(context);
  if (route.signedIn) await signIn(context, FIXTURE_USER);
  await page.clock.setFixedTime(NOW);

  // A `goto` to the same address keeps `history.state`, and the app then opens a sheet left
  // there again, over what the kit clicks next (MtgEngine#1203).
  if (page.url() !== 'about:blank') await page.evaluate(() => history.replaceState(null, ''));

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
  return api;
}
