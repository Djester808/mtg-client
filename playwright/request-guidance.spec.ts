import {
  test,
  expect,
  fonts,
  capture,
  routeFixtures,
  openRoute,
  sweep,
  noHorizontalScroll,
  noCutText,
  routeCommanderPage,
  COMMANDER_ROUTE,
  readInk,
  faintInks,
  ctlHeight,
  type TextScale,
} from './support/kit';
import { DECK_READY, openDeckDrawer } from './support/deck-page';
import deck from './fixtures/deck-detail.json';

// Short, because Try again is held for the wait it names (MtgEngine#982).
const wait = 'Too many requests. Try again in 3 seconds.';
const title = 'An error occurred while processing your request.';

for (const [screen, endpoint] of [
  ['players', '/api/users'],
  ['forum', '/api/forum?offset=0&limit=50'],
]) {
  test(
    screen + ' explains each failure and keeps the retry on one line',
    async ({ page, context }, info) => {
      await fonts(page, 'dejavu');
      await routeFixtures(page);
      const panel = page.locator('app-load-error');
      const button = panel.locator('button');
      const calls: string[] = [];
      let resume!: () => void;
      const pending = new Promise<void>((resolve) => (resume = resolve));
      await page.route(
        (url) => url.pathname === endpoint.split('?')[0],
        async (route) => {
          const url = new URL(route.request().url());
          calls.push(route.request().method() + ' ' + url.pathname + url.search);
          if (calls.length === 1) {
            await route.fulfill({
              status: 429,
              headers: { 'Retry-After': '3' },
              json:
                screen === 'players'
                  ? { status: 429, title: 'Too many requests', detail: wait }
                  : { title },
            });
          } else {
            if (calls.length === 2) await pending;
            await route.fulfill({ status: calls.length === 2 ? 502 : 504, json: { title } });
          }
        },
      );
      await openRoute(page, context, {
        id: screen,
        path: '/community/' + screen,
        ready: 'app-load-error',
      });
      await expect(panel.locator('[role=alert]')).toHaveCount(1);
      const sizes = ['se-375', 'desktop-1280'].includes(info.project.name)
        ? [page.viewportSize()!, { width: 320, height: 667 }]
        : [page.viewportSize()!];
      const rest = new Map<string, number>();
      for (const busy of [false, true]) {
        if (busy) {
          await expect(button).not.toHaveAttribute('aria-disabled', 'true');
          await button.press('Enter');
          await expect(button).toHaveText('Trying again…');
          await expect(button).toBeFocused();
        }
        await sweep(page, {
          widths: sizes,
          scales: [1, 2],
          each: async ({ where, width, scale }) => {
            await button.evaluate((el) => el.scrollIntoView({ block: 'center' }));
            // Sentence case at every text size, as every other button (MtgEngine#944).
            const drawn = await button.evaluate((el) => {
              const s = getComputedStyle(el);
              return [s.textTransform, s.letterSpacing];
            });
            expect.soft(drawn, where).toEqual(['none', 'normal']);
            if (scale === 1) {
              expect
                .soft((await button.boundingBox())!.height, where)
                .toBeCloseTo(ctlHeight(!!info.project.use.hasTouch, width), 0);
            }
            const key = screen + '-' + width + '-' + scale;
            await capture(page, key + (busy ? '-busy' : '-failed'));
            const height = (await button.boundingBox())!.height;
            if (!busy) rest.set(key, height);
            else {
              expect.soft(height, where).toBe(rest.get(key));
              expect
                .soft(
                  await button.evaluate((el) => {
                    const range = document.createRange();
                    range.selectNodeContents(el.querySelector('span')!);
                    return range.getClientRects().length;
                  }),
                  where,
                )
                .toBe(1);
            }
            await noHorizontalScroll(page, where);
            await noCutText(page, 'app-load-error', { where });
          },
        });
      }
      // The wait is over by now, or still running on a fast machine; the panel says which.
      expect
        .soft(await panel.locator('.le-text').innerText())
        .toMatch(/Too many requests\. (Try again in 3 seconds|You can try again now)\./);
      const { inks, unread } = await readInk(page, 'app-load-error', { skip: ['.sr-only'] });
      expect(unread).toEqual([]);
      expect(inks.length).toBeGreaterThan(0);
      expect(faintInks(inks)).toEqual([]);
      resume();
      await expect(button).toBeEnabled();
      await expect(button).toBeFocused();
      expect
        .soft(await panel.locator('.le-text').innerText())
        .toContain('The server is unavailable. Try again in a moment.');
      await button.press('Enter');
      await expect.poll(() => calls.length).toBe(3);
      await expect(button).toBeEnabled();
      await expect(panel.locator('.empty-sub')).toHaveText(
        'The server took too long. Try again in a moment.',
      );
      expect(calls).toEqual(Array(3).fill('GET ' + endpoint));
    },
  );
}

// What the API itself sends with its 502 and 504 (AiExceptionHandler); a gateway sends no detail.
const api502 = {
  status: 502,
  title: 'AI provider unavailable',
  detail: 'The AI provider could not be reached or returned an error. Please retry.',
};
const api504 = {
  status: 504,
  title: 'AI provider timed out',
  detail: 'The AI provider did not respond in time. Please retry.',
};

for (const [commander, fromApi] of [
  [true, false],
  [false, false],
  [true, true],
  [false, true],
]) {
  test(
    (commander ? 'Commander' : 'Deck') +
      ' suggestions ' +
      (fromApi ? 'show what the API says' : 'name the AI service'),
    async ({ page, context }) => {
      await routeFixtures(page);
      if (commander) await routeCommanderPage(page);
      const path = commander
        ? '/api' + COMMANDER_ROUTE.path + '/suggestions'
        : '/api/decks/suggestions/stream';
      const first = deck.cards[0];
      await page.route('**/api/decks/' + deck.id, (r) =>
        r.fulfill({ json: { ...deck, format: 'commander', commanderOracleId: first.oracleId } }),
      );
      const requests: string[] = [];
      await page.route('**' + path, async (r) => {
        const req = r.request();
        requests.push(req.method() + ' ' + new URL(req.url()).pathname);
        if (!commander) expect(req.postDataJSON().commanderOracleId).toBe(first.oracleId);
        const problem = commander ? api502 : api504;
        await r.fulfill({
          status: commander ? 502 : 504,
          json: fromApi ? problem : { title },
        });
      });
      if (commander) {
        await openRoute(page, context, { ...COMMANDER_ROUTE, ready: '.ai-suggest-btn' });
        await page.locator('.ai-suggest-btn').click();
      } else {
        await openRoute(page, context, {
          id: 'deck',
          path: '/deck/' + deck.id,
          ready: DECK_READY,
          signedIn: true,
        });
        await openDeckDrawer(page, 'suggest');
        await page.locator('.sugg-generate-btn').click();
      }
      await expect(
        page.locator(commander ? '.suggest-error .empty-sub' : '.sugg-error'),
      ).toHaveText(
        fromApi
          ? (commander ? api502 : api504).detail
          : commander
            ? 'The AI service is unavailable — please retry'
            : 'The AI service timed out — please retry',
      );
      expect(requests).toEqual([(commander ? 'GET ' : 'POST ') + path]);
    },
  );
}

// No focus() here: focusing scrolls a clipped box, which hides a button nobody can reach.
test('the Rules retry button is on screen or a scroll away', async ({ page, context }, info) => {
  const sizes: Record<string, { width: number; height: number; scale: TextScale }[]> = {
    'se-375': [
      { width: 375, height: 667, scale: 2 },
      { width: 320, height: 568, scale: 1.6 },
    ],
    'phone-landscape': [
      { width: 667, height: 375, scale: 1 },
      { width: 844, height: 390, scale: 1 },
    ],
  };
  const cases = sizes[info.project.name];
  test.skip(!cases, 'phone sizes only');
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  await page.route(
    (url) => url.pathname === '/api/rules',
    (route) => route.fulfill({ status: 429, json: { detail: wait } }),
  );
  await openRoute(page, context, {
    id: 'rules',
    path: '/kb',
    ready: 'app-load-error',
    signedIn: true,
  });
  const panel = page.locator('app-load-error');
  const button = panel.locator('button');
  for (const { width, height, scale } of cases) {
    await sweep(page, {
      widths: [{ width, height }],
      scales: [scale],
      each: async ({ where }) => {
        await panel.evaluate((el) => (el.scrollTop = 0));
        await capture(page, 'rules-' + width + 'x' + height + '-' + scale);
        // The top is never cut off by the centring.
        const top = (await panel.boundingBox())!.y;
        expect(
          (await panel.locator('.empty-title').boundingBox())!.y,
          where,
        ).toBeGreaterThanOrEqual(top);
        // Sideways at normal text, the button needs no scroll at all.
        if (width === 667) await expect(button, where).toBeInViewport({ ratio: 1 });
        // Not hover(): it scrolls the panel into view, as focus() does.
        await page.mouse.move(width / 2, height - 24);
        await page.mouse.wheel(0, 2000);
        await expect(button, where).toBeInViewport({ ratio: 1 });
        await capture(page, 'rules-' + width + 'x' + height + '-' + scale + '-end');
      },
    });
  }
});

// The two failed pages the reviewer asked to see: the Rules index and the profile (MtgEngine#198).
for (const [name, path, endpoint, status, heading, said] of [
  ['rules', '/kb', '/api/rules', 429, "The rules didn't load", wait],
  [
    'profile',
    '/account',
    '/api/profile/me',
    502,
    "Your profile didn't load",
    'The server is unavailable. Try again in a moment.',
  ],
] as const) {
  test(name + ' says why it did not load', async ({ page, context }, info) => {
    test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'pictured at these sizes');
    await fonts(page, 'dejavu');
    await routeFixtures(page);
    // The profile page asks what a photo may be beside the profile itself.
    await page.route('**/api/profile/me/avatar/limits', (route) =>
      route.fulfill({
        json: { maxBytes: 5_000_000, maxDimension: 4096, acceptedContentTypes: ['image/png'] },
      }),
    );
    let resume!: () => void;
    const pending = new Promise<void>((resolve) => (resume = resolve));
    // The shell reads the profile too, so the retry is held by when it happens, not by a count.
    let retrying = false;
    await page.route(
      (url) => url.pathname === endpoint,
      async (route) => {
        if (retrying) await pending;
        await route.fulfill({ status, json: status === 429 ? { detail: said } : { title } });
      },
    );
    await openRoute(page, context, {
      id: name,
      path,
      ready: 'app-load-error',
      signedIn: true,
    });
    const panel = page.locator('app-load-error');
    await expect(panel.locator('.empty-title')).toHaveText(heading);
    await expect(panel.locator('.empty-sub')).toHaveText(said);
    const sizes =
      info.project.name === 'se-375'
        ? [page.viewportSize()!, { width: 320, height: 667 }]
        : [page.viewportSize()!];
    await sweep(page, {
      widths: sizes,
      scales: [1, 2],
      each: async ({ where, width, scale }) => {
        await noHorizontalScroll(page, where);
        await noCutText(page, 'app-load-error', { where });
        await capture(page, name + '-' + width + '-' + scale);
        // The page title above the Rules panel stays whole at large text.
        if (name === 'rules') await noCutText(page, 'header.kb-top', { where });
      },
    });
    const drawn = await panel.locator('.empty-sub').evaluate((el) => {
      const style = getComputedStyle(el);
      return [style.textTransform, style.animationName];
    });
    expect(drawn).toEqual(['none', 'none']);
    const { inks, unread } = await readInk(page, 'app-load-error', { skip: ['.sr-only'] });
    expect(unread).toEqual([]);
    expect(faintInks(inks)).toEqual([]);
    const button = panel.locator('button');
    await button.focus();
    retrying = true;
    await expect(button).not.toHaveAttribute('aria-disabled', 'true');
    await button.press('Enter');
    await expect(button).toHaveText('Trying again…');
    await expect(button).toBeFocused();
    resume();
    await expect(button).toHaveText('Try again');
  });
}
