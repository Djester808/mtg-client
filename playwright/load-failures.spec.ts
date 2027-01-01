import {
  test,
  expect,
  capture,
  fonts,
  openRoute,
  routeCommanderPage,
  COMMANDER_ROUTE,
  textScale,
  noCutText,
  noHorizontalScroll,
  routeFixtures,
  openDialog,
  resize,
} from './support/kit';
import { panelInView } from './support/panel-in-view';
import { FORUM_POST } from './support/forum-post';

const SIZES = [
  { width: 320, height: 568 },
  { width: 375, height: 667 },
  { width: 667, height: 375 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
];

const PAGES = [
  { id: 'deck', path: '/deck', api: /\/api\/decks(\?.*)?$/, signedIn: true },
  { id: 'collections', path: '/collection', api: /\/api\/collections(\?.*)?$/, signedIn: true },
  { id: 'profile', path: '/account', api: /\/api\/profile\/me(\?.*)?$/, signedIn: true },
  { id: 'players', path: '/community/players', api: /\/api\/users(\?.*)?$/, signedIn: false },
  { id: 'userprofile', path: '/u/bob', api: /\/api\/users\/bob(\?.*)?$/, signedIn: false },
];

const FAULT = 'The server had a fault. Try again in a moment.';

// MtgEngine#1010: the panel says what happened and Try again is on the first view.
for (const screen of PAGES) {
  for (const scale of [1, 2] as const) {
    test(`${screen.id}: a failed load says why and keeps Try again in view at ${scale * 100}%`, async ({
      page,
      context,
    }) => {
      await page.route(screen.api, (r) => r.fulfill({ status: 500, json: {} }));
      // The profile page reads its upload limits beside the profile.
      await page.route(/\/api\/profile\/me\/avatar\/limits/, (r) =>
        r.fulfill({ json: { maxBytes: 1_000_000, maxDimension: 1024 } }),
      );
      await openRoute(page, context, {
        id: screen.id,
        path: screen.path,
        ready: 'app-load-error',
        signedIn: screen.signedIn,
      });
      // The panel is the one message: no error toast says it a second time.
      await expect(page.locator('app-toast-container')).not.toContainText('Something went wrong');
      for (const size of SIZES) {
        await page.setViewportSize(size);
        await textScale(page, scale);
        const where = `${screen.id} ${size.width}x${size.height} ${scale * 100}%`;
        const panel = page.locator('app-load-error');
        await expect(panel.locator('.empty-sub')).toHaveText(FAULT);
        await page.evaluate(() => {
          document.querySelectorAll('*').forEach((el) => (el.scrollTop = 0));
          scrollTo(0, 0);
        });
        await capture(page, `${screen.id}-${size.width}x${size.height}-${scale * 100}`);
        await noHorizontalScroll(page, where);
        await noCutText(page, 'app-load-error', { where });
        const retry = panel.getByRole('button', { name: 'Try again' });
        const button = (await retry.boundingBox())!;
        // 100% text: Try again is on the first view. At 200% the page's own header can fill a
        // phone, so the whole panel has to fit one screen instead, and the button comes into it.
        if (scale === 1 || size.height > 1000) {
          expect(button.y, `${where}: button top`).toBeGreaterThanOrEqual(0);
          expect(button.y + button.height, `${where}: button bottom`).toBeLessThanOrEqual(
            size.height,
          );
        } else if (size.height >= 568) {
          expect((await panel.boundingBox())!.height, `${where}: panel`).toBeLessThanOrEqual(
            size.height,
          );
        }
        await retry.scrollIntoViewIfNeeded();
        await expect(retry).toBeInViewport({ ratio: 1 });
      }
    });
  }
}

for (const [name, path, api] of [
  ['deck page', '/deck/d0000000-0000-4000-8000-000000000001', /\/api\/decks\/d[0-9a-f-]+$/],
  [
    'binder',
    '/collection/c0000000-0000-4000-8000-000000000001',
    /\/api\/collections\/c[0-9a-f-]+(\/[^?]*)?(\?.*)?$/,
  ],
  ['shared deck', '/forum/' + FORUM_POST, '**/api/forum/' + FORUM_POST + '*'],
] as const) {
  test(
    name + ': a failed load keeps Try again on the first screen',
    async ({ page, context }, info) => {
      await routeFixtures(page);
      await page.route('**/api/preferences', (r) => r.fulfill({ json: {} }));
      await page.route(api, (r) => r.fulfill({ status: 500, json: {} }));
      await openRoute(page, context, { id: name, path, ready: 'app-load-error', signedIn: true });
      await panelInView(page, info, 'failed-' + name, 'Try again');
    },
  );
}

test('a 429 holds Try again for the wait it names', async ({ page, context }) => {
  let calls = 0;
  await page.route(/\/api\/users(\?.*)?$/, (r) => {
    calls++;
    return r.fulfill({
      status: 429,
      json: { detail: 'Too many requests. Try again in 3 seconds.' },
    });
  });
  await openRoute(page, context, {
    id: 'players',
    path: '/community/players',
    ready: 'app-load-error',
  });
  const panel = page.locator('app-load-error');
  await expect(panel.locator('.empty-sub')).toHaveText(
    'Too many requests. Try again in 3 seconds.',
  );
  const button = panel.getByRole('button', { name: 'Try again' });
  await expect(button).toHaveAttribute('aria-disabled', 'true');
  await capture(page, 'players-429-held');
  await button.press('Enter');
  expect(calls).toBe(1);
  await expect(button).not.toHaveAttribute('aria-disabled', 'true', { timeout: 6000 });
  await button.press('Enter');
  await expect.poll(() => calls).toBe(2);
});

// MtgEngine#1000: no mana symbol is cut on the similar-commander cards.
for (const scale of [1, 2] as const) {
  test(`similar commanders keep every mana symbol whole at ${scale * 100}%`, async ({
    page,
    context,
  }) => {
    await routeCommanderPage(page);
    await openRoute(page, context, COMMANDER_ROUTE);
    // The wider of the two faces, as CI and Android draw the system stack.
    await fonts(page, 'dejavu');
    for (const width of [320, 375]) {
      await page.setViewportSize({ width, height: 700 });
      await textScale(page, scale);
      const cards = page.locator('.similar-card');
      await expect(cards).toHaveCount(3);
      await cards.first().scrollIntoViewIfNeeded();
      await capture(page, `similar-${width}-${scale * 100}`, page.locator('.similar-grid'));
      const over = await cards.evaluateAll((els) =>
        els.flatMap((card) => {
          // The card's inner edge, or the screen's when the card itself runs off it.
          const edge = Math.min(
            card.getBoundingClientRect().right -
              parseFloat(getComputedStyle(card).borderRightWidth),
            document.documentElement.clientWidth,
          );
          return Array.from(card.querySelectorAll('.similar-pips i'))
            .map((pip) => Math.round((pip.getBoundingClientRect().right - edge) * 10) / 10)
            .filter((past) => past > 0);
        }),
      );
      expect(over, `px past the card edge at ${width}`).toEqual([]);
    }
  });
}

// MtgEngine#982: the location line in Filters takes its own row and holds Try again.
test('the location line in Filters says what failed, below the button', async ({
  page,
  context,
}) => {
  await routeFixtures(page);
  await page.route('**/api/preferences', (r) => r.fulfill({ json: {} }));
  await page.route('**/api/storage-locations', (r) =>
    r.fulfill({ status: 429, json: { detail: 'Too many requests. Try again in 37 seconds.' } }),
  );
  await openRoute(page, context, {
    id: 'binder',
    path: '/collection/c0000000-0000-4000-8000-000000000001',
    ready: '.card-wrap',
    signedIn: true,
  });
  await openDialog(page, 'Filters');
  const line = page.locator('.location-problem');
  await expect(line).toContainText('Locations could not load. Too many requests.');
  await expect(line.locator('button')).toHaveAttribute('aria-disabled', 'true');
  // A short landscape screen moves the filter bar into the header rail, and the way back moves it
  // out; either turn closes Filters (MtgEngine#573). The line is asked about only once the bar is
  // where this size puts it, or the answer is about the bar that is on its way out.
  const railBar = page.locator('app-collection-tools app-card-grid-filters');
  for (const [size, inRail] of [
    [SIZES[1], 0],
    [SIZES[2], 1],
    [SIZES[4], 0],
  ] as const) {
    await resize(page, size);
    await expect(railBar).toHaveCount(inRail);
    if (!(await line.isVisible())) await openDialog(page, 'Filters');
    await line.scrollIntoViewIfNeeded();
    const trigger = (await page.locator('.location-field app-select-menu').boundingBox())!;
    expect((await line.boundingBox())!.y).toBeGreaterThanOrEqual(trigger.y + trigger.height);
    await capture(page, `filters-location-${size.width}x${size.height}`);
  }
});
