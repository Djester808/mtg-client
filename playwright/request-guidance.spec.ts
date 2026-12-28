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
} from './support/kit';
import deck from './fixtures/deck-detail.json';

const wait = 'Too many requests. Try again in 60 seconds.';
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
              headers: { 'Retry-After': '60' },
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
      expect.soft(await panel.locator('.le-text').innerText()).toContain(wait);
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

for (const commander of [true, false]) {
  test(
    (commander ? 'Commander' : 'Deck') + ' suggestions name the AI service',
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
        await r.fulfill({ status: commander ? 502 : 504, json: { title } });
      });
      if (commander) {
        await openRoute(page, context, { ...COMMANDER_ROUTE, ready: '.ai-suggest-btn' });
        await page.locator('.ai-suggest-btn').click();
      } else {
        await openRoute(page, context, {
          id: 'deck',
          path: '/deck/' + deck.id,
          ready: '.tool-btn--suggest',
          signedIn: true,
        });
        await page.locator('.tool-btn--suggest').first().click();
        await page.locator('.sugg-generate-btn').click();
      }
      await expect(
        page.locator(commander ? '.suggest-error .empty-sub' : '.sugg-error'),
      ).toHaveText(
        commander
          ? 'The AI service is unavailable — please retry'
          : 'The AI service timed out — please retry',
      );
      expect(requests).toEqual([(commander ? 'GET ' : 'POST ') + path]);
    },
  );
}
