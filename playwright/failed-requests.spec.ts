import type { Page } from '@playwright/test';
import {
  test,
  expect,
  capture,
  fonts,
  openRoute,
  routeFixtures,
  routeCommanderPage,
  COMMANDER_ROUTE,
  COMMANDER_PAGE,
  openScreen,
  resize,
  textScale,
  noCutText,
  noHorizontalScroll,
  ctlHeight,
  readInk,
  faintInks,
} from './support/kit';
import { FORUM_POST, forumPost } from './support/forum-post';
import deck from './fixtures/deck-detail.json';
import { signetCard } from './support/arcane-signet';

async function advance(page: Page) {
  await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);
}

// The second failure must keep the actual keyboard target, including across a pending response.
async function failures(page: Page, path: string | RegExp, answer: unknown) {
  const requests: string[] = [];
  await page.route(path, async (r) => {
    requests.push(r.request().url());
    if (requests.length < 3) await r.fulfill({ status: 503, json: {} });
    else await r.fulfill({ json: answer });
  });
  return requests;
}

async function recover(
  page: Page,
  name: string,
  requests: string[],
  heading: string,
  target: string,
) {
  const panel = page.locator('app-load-error:visible').filter({ hasText: heading });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('alert')).toContainText(heading);
  const button = panel.getByRole('button', { name: 'Try again' });
  await button.focus();
  expect(
    await button.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
  ).toBeGreaterThanOrEqual(12);
  await button.scrollIntoViewIfNeeded();
  await expect(button).toBeInViewport();
  if (name === 'home-more') {
    await expect(panel.locator('.empty-title')).toBeInViewport({ ratio: 1, timeout: 2000 });
  }
  const info = test.info();
  const width = page.viewportSize()!.width;
  expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(
    ctlHeight(info.project.use.hasTouch, width),
  );
  await noCutText(page, 'app-load-error', { where: name });
  await noHorizontalScroll(page, name);
  await capture(page, name + '-' + width + '-' + info.title.split(' ').pop());
  const { inks, unread } = await readInk(page, 'app-load-error', { skip: ['.sr-only'] });
  expect(unread).toEqual([]);
  expect(inks.length).toBeGreaterThan(0);
  expect(faintInks(inks)).toEqual([]);
  await button.press('Enter');
  await advance(page);
  await expect.poll(() => requests.length).toBe(2);
  await expect(button).toBeEnabled();
  await expect(button).toBeFocused();
  await button.press('Enter');
  await advance(page);
  await expect(panel).toHaveCount(0);
  await expect(page.locator(target)).toBeFocused();
  expect(requests).toEqual([requests[0], requests[0], requests[0]]);
}

for (const variant of ['normal', 'large', '320', '320large']) {
  test.describe(variant, () => {
    test.beforeAll(async ({}, info) => {
      if (variant.startsWith('320')) test.skip(info.project.name !== 'se-375');
      if (variant === 'large') test.skip(!['se-375', 'desktop-1280'].includes(info.project.name));
    });
    test.beforeEach(async ({ page }, info) => {
      if (variant.startsWith('320')) await resize(page, { width: 320, height: 667 });
      if (!['se-375', 'desktop-1280', 'forced-colors'].includes(info.project.name))
        test.skip(!info.title.startsWith('/forum/'));
      await fonts(page, 'dejavu');
      await routeFixtures(page);
    });
    const scale = (page: Page) => textScale(page, variant.endsWith('large') ? 2 : 1);

    for (const [path, url, heading, empty] of [
      ['/community/players', '**/api/users', "Players didn't load", 'No players found'],
      ['/community/forum', '**/api/forum?*', "Decks didn't load", 'No decks match your filters.'],
      ['/forum/' + FORUM_POST, '**/api/forum/' + FORUM_POST + '*', "This post didn't load", ''],
      ['/deck/' + deck.id, '**/api/decks/' + deck.id, "This deck didn't load", ''],
    ]) {
      test(path + ' ' + variant, async ({ page, context }) => {
        const post = path.startsWith('/forum/');
        const isDeck = path.startsWith('/deck/');
        const calls = await failures(
          page,
          url,
          post ? JSON.parse(forumPost()) : isDeck ? deck : [],
        );
        await openRoute(page, context, {
          id: 'failure',
          path,
          ready: post ? 'app-forum-detail' : isDeck ? 'app-deck-detail' : 'main h1',
          signedIn: isDeck,
        });
        await scale(page);
        await recover(
          page,
          post ? 'post' : isDeck ? 'deck' : path.split('/').pop()!,
          calls,
          heading,
          'main h1',
        );
        if (empty) await expect(page.getByText(empty, { exact: true })).toBeVisible();
      });
    }

    test('missing post ' + variant, async ({ page, context }) => {
      await page.route('**/api/forum/' + FORUM_POST + '*', (r) =>
        r.fulfill({ status: 404, json: {} }),
      );
      await openRoute(page, context, {
        id: 'missing',
        path: '/forum/' + FORUM_POST,
        ready: 'app-forum-detail',
      });
      await scale(page);
      await expect(page.locator('app-load-error')).toContainText('Post not found');
      await capture(page, 'post-missing-' + variant);
      await page.getByRole('button', { name: 'Back to Community Decks' }).press('Enter');
      await expect(page).toHaveURL(/community\/forum/);
    });

    test('rules ' + variant, async ({ page, context }) => {
      const calls = await failures(page, '**/api/rules/search*', { hits: [], total: 0 });
      await openRoute(page, context, { id: 'rules', path: '/kb', ready: '.kb-tabs' });
      await scale(page);
      await page.locator('.kb-sidebar input').fill('flying');
      await advance(page);
      if (variant === 'normal') {
        const error = page.locator('app-load-error');
        await expect(error.getByRole('alert')).toHaveText('Search didn’t work');
        await context.setOffline(true);
        await page.evaluate(() => window.dispatchEvent(new Event('offline')));
        await expect(page.getByText(/You’re offline/)).toBeVisible();
        await expect(error).not.toContainText(/offline|connection/i);
        await capture(page, 'offline-rules');
        await context.setOffline(false);
      }
      await recover(page, 'rules', calls, 'Search didn’t work', '.kb-sidebar input');
      await expect(page.locator('.kb-sidebar')).toContainText('No matches for “flying”');
    });

    test('commander ' + variant, async ({ page, context }) => {
      await routeCommanderPage(page);
      const calls = [];
      for (const part of ['profile', 'cards', 'decks', 'suggestions'] as const) {
        calls.push(
          await failures(
            page,
            '**/api' + COMMANDER_ROUTE.path + (part === 'profile' ? '' : '/' + part + '*'),
            COMMANDER_PAGE[part],
          ),
        );
      }
      await openRoute(page, context, { ...COMMANDER_ROUTE, ready: '.commander-detail-page' });
      await scale(page);
      await recover(page, 'commander', calls[0], "This commander didn't load", '.cd-name');
      await recover(page, 'community-cards', calls[1], "Cards didn't load", '.cd-cards-section h2');
      await recover(page, 'community-decks', calls[2], "Decks didn't load", '.cd-decks-section h2');
      await page.locator('.ai-suggest-btn').click();
      await recover(
        page,
        'recommendations',
        calls[3],
        "Recommendations didn't load",
        '.cd-suggestions h2',
      );
    });

    for (const add of [false, true]) {
      test((add ? 'add' : 'home') + ' ' + variant, async ({ page, context }) => {
        const scope = add ? 'app-card-search-panel.is-open' : 'app-home';
        const host = page.locator(scope);
        const field = scope + ' .search-input';
        if (add) {
          await openScreen(page, context, 'binder');
          await page.locator('.header-actions .add-btn').click();
        } else await openRoute(page, context, { id: 'home', path: '/', ready: field });
        await scale(page);
        const sets = await failures(page, '**/api/cards/sets?*', []);
        const count = add ? 20 : 60;
        const rows = Array.from({ length: count }, (_, i) => ({
          ...signetCard(),
          cardId: 'card-' + i,
        }));
        const calls = await failures(page, '**/api/cards/search*', rows);
        await page.locator(field).fill('signet');
        await advance(page);
        await recover(page, add ? 'add' : 'home', calls, 'Search didn’t work', field);
        const pages = await failures(page, '**/api/cards/search*', []);
        await host.locator('.load-more-btn').click();
        await recover(page, add ? 'add-more' : 'home-more', pages, "More cards didn't load", field);
        expect(new URL(pages[0]).searchParams.get('offset')).toBe(String(count));
        await expect(host.locator(add ? '.result-cell, .result-row' : '.card-tile')).toHaveCount(
          count,
        );
        const toggle = host.locator('.fx-toggle[aria-expanded=false]');
        if (!(await host.locator('.set-trigger').isVisible()) && (await toggle.isVisible()))
          await toggle.click();
        await host.locator('.set-trigger').click();
        await recover(
          page,
          add ? 'add-sets' : 'home-sets',
          sets,
          "Sets didn't load",
          scope + ' .set-search-input',
        );
        await expect(host.locator('.set-no-results')).toHaveText('No sets to show');
      });
    }

    test('rulings ' + variant, async ({ page, context }) => {
      const calls = await failures(page, '**/api/cards/*/rulings', []);
      await page.route('**/api/cards/search*', (r) => r.fulfill({ json: [signetCard()] }));
      await openRoute(page, context, { id: 'home', path: '/', ready: 'app-home .search-input' });
      await scale(page);
      await page.locator('app-home .search-input').fill('signet');
      await advance(page);
      await page.locator('.card-tile').first().click();
      await page.getByRole('tab', { name: 'Rulings' }).click();
      await recover(
        page,
        'rulings',
        calls,
        "Rulings didn't load",
        '.modal-info-tabs [aria-selected=true]',
      );
      await expect(page.locator('.modal-rulings-empty')).toHaveText('No rulings for this card.');
    });

    test('show more ' + variant, async ({ page, context }) => {
      const first = deck.cards[0];
      await page.route('**/api/decks/' + deck.id, (r) =>
        r.fulfill({ json: { ...deck, format: 'commander', commanderOracleId: first.oracleId } }),
      );
      await page.route('**/api/decks/suggestions/stream', (r) =>
        r.fulfill({
          contentType: 'text/event-stream',
          body: 'event: final\ndata: ' + JSON.stringify(COMMANDER_PAGE.suggestions) + '\n\n',
        }),
      );
      const calls = await failures(page, '**/api/cards/candidates*', { cards: [], total: 0 });
      await openRoute(page, context, {
        id: 'deck',
        path: '/deck/' + deck.id,
        ready: '.tool-btn--suggest',
        signedIn: true,
      });
      await scale(page);
      await page.locator('.tool-btn--suggest').first().click();
      await page.locator('.sugg-generate-btn').click();
      // Enter, not click: at 200% text on 1280x800 the drawer's sticky category header
      // covers this button (MtgEngine#940), which is about the drawer, not the retry.
      await page.locator('.sugg-more-btn').first().press('Enter');
      await recover(page, 'suggestions', calls, "Cards didn't load", '.sugg-more-search input');
      await expect(page.locator('.sugg-more-status')).toHaveText('No cards match those filters.');
    });
  });
}
