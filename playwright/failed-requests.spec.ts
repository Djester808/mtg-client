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
import { DECK_READY, openDeckDrawer } from './support/deck-page';
import { openDeckView } from './support/deck-view';
import posts from './fixtures/forum-posts.json';
import deck from './fixtures/deck-detail.json';
import { signetCard } from './support/arcane-signet';

async function advance(page: Page) {
  await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);
}

// A failure's live region is full for one second only, which a slow run can miss between two looks,
// so the page notes on each region what it has held. The observer is outside the fake clock.
function noteAlerts() {
  new MutationObserver(() => {
    const regions = document.querySelectorAll<HTMLElement>('app-load-error [role=alert]');
    for (const region of Array.from(regions)) {
      const text = region.textContent?.trim();
      if (text) region.dataset['held'] = text;
    }
  }).observe(document, { subtree: true, childList: true, characterData: true });
}

// What a 503 with no reason of its own says under each heading (MtgEngine#1010).
const UNAVAILABLE = 'The server is unavailable. Try again in a moment.';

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

// A short Add cards drawer scrolls as one panel. A taller one scrolls just the list.
function scrollPosition(el: Element) {
  for (let box = el.parentElement; box; box = box.parentElement) {
    const max = box.scrollHeight - box.clientHeight;
    if (max > 0 && /auto|scroll/.test(getComputedStyle(box).overflowY)) {
      return { top: box.scrollTop, max };
    }
  }
  throw new Error('Expected a scrollable page of results');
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
  await expect(panel.locator('.empty-title')).toHaveText(heading);
  const button = panel.getByRole('button', { name: 'Try again' });
  await button.focus();
  await expect(button).toHaveAccessibleName('Try again');
  if (name === 'add') {
    const alert = panel.getByRole('alert');
    // Empty is also how the region starts: read only once it has been full and emptied again.
    await expect(alert).toHaveAttribute('data-held', heading + ' ' + UNAVAILABLE);
    await expect(alert).toBeEmpty();
    const tree = await panel.ariaSnapshot();
    for (const phrase of [heading, UNAVAILABLE]) {
      expect(tree.split(phrase).length - 1, tree).toBe(1);
    }
    await expect(panel.locator('.le-text')).not.toHaveAttribute('aria-hidden', 'true');
  }
  expect(
    await button.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
  ).toBeGreaterThanOrEqual(12);
  await button.scrollIntoViewIfNeeded();
  await expect(button).toBeInViewport();
  if (name === 'home-more') {
    // With the reason under it (#1010) the title and button need not share a 200% phone screen;
    // at normal text they do.
    const large = test.info().title.endsWith('large');
    if (large) await panel.locator('.empty-title').scrollIntoViewIfNeeded();
    // 0.99: a scroll can leave a fraction of a pixel of the line box outside.
    await expect(panel.locator('.empty-title')).toBeInViewport({ ratio: 0.99, timeout: 2000 });
    if (large) await button.scrollIntoViewIfNeeded();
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
  const paging = ['add-more', 'home-more', 'next-decks'].includes(name);
  const before = paging ? await button.evaluate(scrollPosition) : null;
  await button.press('Enter');
  await advance(page);
  await expect(panel).toHaveCount(0);
  await expect(page.locator(target)).toBeFocused();
  if (before) {
    const after = await page.locator(target).evaluate(scrollPosition);
    expect(before.top).toBeGreaterThan(0);
    // A reader at the end of the list may stay at its end: the browser anchors there when the
    // cards that replace the panel are a little taller than it was.
    const atEnd = before.top >= before.max - 1 && after.top >= after.max - 1;
    const drift = atEnd ? Math.abs(after.max - before.max) : 0;
    expect(Math.abs(after.top - Math.min(before.top, after.max))).toBeLessThanOrEqual(1 + drift);
  }
  if (name === 'add' || name === 'home') {
    await expect(page.locator('.search-hist-menu')).toHaveCount(0);
    await capture(page, name + '-recovered-' + info.title.split(' ').pop());
  }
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
      await page.addInitScript(noteAlerts);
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

    for (const more of [false, true]) {
      test((more ? 'next decks ' : 'cached decks ') + variant, async ({ page, context }) => {
        const url = '**/api/forum?*';
        const decks = Array.from({ length: 51 }, (_, i) => ({
          ...posts[i % posts.length],
          id: FORUM_POST.slice(0, -3) + String(i + 1).padStart(3, '0'),
          publishedAt: new Date(Date.UTC(2026, 5, 12, 0, 0, -i)).toISOString(),
        }));
        await page.route(url, (r) => r.fulfill({ json: decks.slice(0, 50) }));
        await page.route('**/api/forum/' + FORUM_POST + '*', (r) =>
          r.fulfill({ json: JSON.parse(forumPost()) }),
        );
        await openRoute(page, context, {
          id: 'cached',
          path: '/community/forum',
          ready: '.post-card',
        });
        await scale(page);
        const cards = page.locator('.post-card');
        await expect(cards).toHaveCount(50);
        const calls = await failures(page, url, more ? decks.slice(50) : decks.slice(0, 50));
        if (more) await page.getByRole('button', { name: 'Load more decks' }).click();
        else {
          await cards.first().locator('.post-deck-name').click();
          await expect(page.locator('app-forum-detail')).toBeVisible();
          await page.goBack();
        }
        const error = page.locator('app-load-error');
        await expect(error).toBeVisible();
        await expect(cards).toHaveCount(50);
        await error.scrollIntoViewIfNeeded();
        await capture(page, (more ? 'next-decks-' : 'cached-decks-') + variant);
        // One reading of the drawn page, repeated until the page has settled.
        await expect(async () => {
          const seen = await error.evaluate((el, next) => {
            const all = document.querySelectorAll('.post-card');
            const box = el.getBoundingClientRect();
            const card = all[next ? all.length - 1 : 0].getBoundingClientRect();
            const button = el.querySelector('button')!.getBoundingClientRect();
            return {
              gap: next ? box.top - card.bottom : card.top - box.bottom,
              rows: box.height / button.height,
            };
          }, more);
          expect(seen.gap).toBeGreaterThanOrEqual(more ? 0 : 8);
          // A row beside the decks that did load, not the full-page panel that pushes them away.
          // Title, reason and button: at 200% text the reason alone takes three lines (#1010).
          expect(seen.rows).toBeLessThan(variant.endsWith('large') ? 7 : 4);
        }).toPass({ timeout: 5_000 });
        await recover(
          page,
          more ? 'next-decks' : 'cached-decks',
          calls,
          more ? "More decks didn't load" : "Decks didn't load",
          more ? '.post-card:nth-child(51)' : 'main h1',
        );
        expect(new URL(calls[0]).search).toBe('?offset=' + (more ? 50 : 0) + '&limit=50');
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
        await expect(error.locator('.empty-title')).toBeVisible();
        await context.setOffline(true);
        await page.evaluate(() => window.dispatchEvent(new Event('offline')));
        await expect(page.getByText(/You’re offline/)).toBeVisible();
        await expect(error).not.toContainText(/offline|connection/i);
        await capture(page, 'offline-rules');
        await context.setOffline(false);
      }
      await recover(page, 'rules', calls, "Search didn't work", '.kb-search-results');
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
          await context.addInitScript(() =>
            localStorage.setItem('mtg-search-history', JSON.stringify(['Arcane Signet'])),
          );
          await openScreen(page, context, 'binder');
          await page.locator('.header-actions .add-btn').click();
        } else await openRoute(page, context, { id: 'home', path: '/', ready: field });
        await scale(page);
        const sets = await failures(page, '**/api/cards/sets?*', []);
        const count = add ? 20 : 60;
        const rows = Array.from({ length: count + 6 }, (_, i) => ({
          ...signetCard(),
          cardId: 'card-' + i,
          oracleId: 'card-' + i,
        }));
        const calls = await failures(page, '**/api/cards/search*', rows.slice(0, count));
        await page.locator(field).fill('signet');
        await advance(page);
        if (add) await expect(host.locator('.search-hist-menu')).toBeVisible();
        await recover(
          page,
          add ? 'add' : 'home',
          calls,
          "Search didn't work",
          scope + ' .results-count',
        );
        expect(new URL(calls[0]).searchParams.get('q')).toBe('(name:"signet" or o:"signet")');
        const pages = await failures(page, '**/api/cards/search*', rows.slice(count));
        await host.locator('.load-more-btn').click();
        const newCard = add ? '.result-row, .result-cell' : '.card-tile';
        await recover(
          page,
          add ? 'add-more' : 'home-more',
          pages,
          "More cards didn't load",
          // A Home tile's keyboard stop is its open button (MtgEngine#1114), not the tile.
          scope +
            ' :is(' +
            newCard +
            '):nth-child(' +
            (count + 1) +
            ')' +
            (add ? '' : ' .card-open'),
        );
        expect(new URL(pages[0]).searchParams.get('offset')).toBe(String(count));
        await expect(host.locator(add ? '.result-cell, .result-row' : '.card-tile')).toHaveCount(
          rows.length,
        );
        const toggle = host.locator('.fx-toggle[aria-expanded=false]');
        const picker = host.locator('app-set-picker .asm-btn');
        if (!(await picker.isVisible()) && (await toggle.isVisible())) await toggle.click();
        await picker.click();
        await recover(
          page,
          add ? 'add-sets' : 'home-sets',
          sets,
          "Sets didn't load",
          '.asm-menu .choices',
        );
        await expect(page.locator('.asm-menu .app-menu-empty')).toHaveText('No sets to show');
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
        ready: DECK_READY,
        signedIn: true,
      });
      await scale(page);
      await openDeckDrawer(page, 'suggest');
      await page.locator('.sugg-generate-btn').click();
      // Enter, not click: at 200% text on 1280x800 the drawer's sticky category header
      // covers this button (MtgEngine#940), which is about the drawer, not the retry.
      await page.locator('.sugg-more-btn').first().press('Enter');
      await recover(page, 'suggestions', calls, "Cards didn't load", '.sugg-more-list');
      await expect(page.locator('.sugg-more-status')).toHaveText('No cards match those filters.');
    });

    test('next cards in Build ' + variant, async ({ page, context }) => {
      const rows = Array.from({ length: 20 }, (_, i) => ({
        ...signetCard(),
        cardId: 'card-' + i,
        oracleId: 'card-' + i,
      }));
      await page.route('**/api/cards/search*', (r) =>
        new URL(r.request().url()).searchParams.get('offset') === '0'
          ? r.fulfill({ json: rows })
          : r.fulfill({ status: 503, json: {} }),
      );
      await openRoute(page, context, {
        id: 'deck',
        path: '/deck/' + deck.id,
        ready: DECK_READY,
        signedIn: true,
      });
      await scale(page);
      await (await openDeckView(page)).getByRole('button', { name: 'Build' }).click();
      const results = page.locator('app-deck-build .results');
      await page.getByRole('textbox', { name: 'Search cards' }).fill('signet');
      await advance(page);
      await results.getByRole('button', { name: 'Load more' }).click();
      const error = results.locator('app-load-error');
      await expect(error.locator('.empty-title')).toHaveText("More cards didn't load");
      await error.scrollIntoViewIfNeeded();
      await capture(page, 'build-next-' + page.viewportSize()!.width + '-' + variant);
      // Its own full row under the tiles, not a narrow cell beside the last one.
      const room = await error.evaluate((el) => {
        const list = el.parentElement!;
        const box = el.getBoundingClientRect();
        const style = getComputedStyle(list);
        const items = list.querySelectorAll('app-deck-build-row');
        return {
          short:
            list.clientWidth -
            parseFloat(style.paddingLeft) -
            parseFloat(style.paddingRight) -
            box.width,
          gap: box.top - items[items.length - 1].getBoundingClientRect().bottom,
        };
      });
      expect(Math.abs(room.short)).toBeLessThanOrEqual(1);
      expect(room.gap).toBeGreaterThanOrEqual(0);
    });
  });
}
