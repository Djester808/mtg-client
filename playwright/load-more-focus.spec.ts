import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import deck from './fixtures/deck-detail.json';
import { signetCard } from './support/arcane-signet';
import { DECK_READY } from './support/deck-page';
import { openDeckView } from './support/deck-view';
import { openScreen } from './support/dialogs';
import { capture, expect, openRoute, routeFixtures, test } from './support/kit';

// MtgEngine#1095: a "Load more" that fails is replaced by the failure. A reader who was on the
// button goes on from the "Try again" in its place, and from what arrives when that works.

test.beforeEach(async ({ page }, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'one phone and one desktop');
  await routeFixtures(page);
});

/** A next page that fails until `mend` is called. */
async function nextPage(page: Page, url: string, isNext: (query: URL) => boolean, body: unknown) {
  let mended = false;
  await page.route(url, (r) => {
    if (!isNext(new URL(r.request().url()))) return r.fallback();
    return mended ? r.fulfill({ json: body }) : r.fulfill({ status: 503, json: {} });
  });
  return () => {
    mended = true;
  };
}

// openRoute freezes Date.now; the search panels debounce.
async function tick(page: Page) {
  await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);
}

async function expectPlaceKept(page: Page, more: Locator, mend: () => void, arrived: Locator) {
  await more.focus();
  await more.press('Enter');
  await tick(page);
  const again = page.locator('app-load-error:visible').getByRole('button', { name: 'Try again' });
  await expect(again).toBeFocused();
  // The whole failure, not only its button. 0.99: a scroll can leave a fraction of a pixel out.
  await expect(page.locator('app-load-error:visible')).toBeInViewport({ ratio: 0.99 });
  await expect(again).toBeInViewport({ ratio: 0.99 });
  await capture(page, test.info().title.replace(/\W+/g, '-'));
  mend();
  await again.press('Enter');
  await tick(page);
  await expect(arrived).toBeFocused();
}

const cards = (count: number, from = 0) =>
  Array.from({ length: count }, (_, i) => ({
    ...signetCard(),
    cardId: 'card-' + (from + i),
    oracleId: 'card-' + (from + i),
  }));
const offset = (url: URL) => Number(url.searchParams.get('offset')) > 0;

test('Rules glossary', async ({ page, context }) => {
  const entry = (term: string) => ({ term, definition: 'A definition of ' + term + '.' });
  await page.route('**/api/rules/glossary?*', (r) =>
    r.fulfill({ json: { entries: [entry('Ability'), entry('Activate')], total: 3 } }),
  );
  const mend = await nextPage(
    page,
    '**/api/rules/glossary?*',
    (url) => url.searchParams.get('page') === '2',
    { entries: [entry('Banding')], total: 3 },
  );
  await openRoute(page, context, { id: 'kb', path: '/kb', ready: '.kb-tabs' });
  await page.getByRole('tab', { name: 'Glossary' }).click();
  await expectPlaceKept(
    page,
    page.locator('.kb-more'),
    mend,
    page.locator('.kb-sidebar .sidebar-item').filter({ hasText: 'Banding' }),
  );
});

test('a profile’s comments', async ({ page, context }) => {
  const { profile } = JSON.parse(
    readFileSync(join(__dirname, 'fixtures', 'my-profile.json'), 'utf8'),
  );
  const comment = (id: string) => ({
    commentId: id,
    forumPostId: 'p',
    deckId: 'd',
    deckName: 'Atraxa superfriends ' + id,
    content: 'The mana base looks right to me.',
    createdAt: '2026-06-01T00:00:00Z',
    edited: false,
  });
  await page.route('**/api/users/other-player', (r) =>
    r.fulfill({
      json: {
        ...profile,
        username: 'other-player',
        commentCount: 2,
        recentComments: [comment('a')],
      },
    }),
  );
  const mend = await nextPage(page, '**/api/users/other-player/comments*', () => true, {
    items: [comment('b')],
    total: 2,
    page: 2,
  });
  await openRoute(page, context, {
    id: 'profile',
    path: '/u/other-player',
    ready: 'app-user-profile h1',
  });
  await page.locator('.up-tab', { hasText: 'Comments' }).press('Enter');
  await expectPlaceKept(
    page,
    page.locator('.up-more'),
    mend,
    page.locator('.up-comment-row').nth(1),
  );
});

test('Community decks', async ({ page, context }) => {
  const post = (i: number) => ({
    id: 'post-' + i,
    deckId: 'deck-' + i,
    authorUsername: 'stax-enjoyer',
    deckName: 'Deck ' + i,
    deckCoverUri: null,
    deckFormat: 'commander',
    description: null,
    colorIdentity: ['W'],
    cardCount: 100,
    commentCount: 0,
    publishedAt: '2026-06-12T18:00:00Z',
  });
  await page.route('**/api/forum?*', (r) =>
    r.fulfill({ json: Array.from({ length: 50 }, (_, i) => post(i)) }),
  );
  await page.route('**/api/forum', (r) =>
    r.fulfill({ json: Array.from({ length: 50 }, (_, i) => post(i)) }),
  );
  const mend = await nextPage(page, '**/api/forum?*', offset, [post(50)]);
  await openRoute(page, context, { id: 'forum', path: '/community/forum', ready: 'main h1' });
  await expectPlaceKept(
    page,
    page.getByRole('button', { name: 'Load more decks' }),
    mend,
    page.locator('.post-card').nth(50),
  );
});

test('Home’s search results', async ({ page, context }) => {
  await page.route('**/api/cards/search*', (r) => r.fulfill({ json: cards(60) }));
  const mend = await nextPage(page, '**/api/cards/search*', offset, cards(1, 60));
  await openRoute(page, context, { id: 'home', path: '/', ready: 'app-home .search-input' });
  await page.locator('app-home .search-input').fill('signet');
  await tick(page);
  await expectPlaceKept(
    page,
    page.locator('app-home .load-more-btn'),
    mend,
    page.locator('app-home .card-tile').nth(60),
  );
});

test('the Add cards drawer', async ({ page, context }) => {
  await openScreen(page, context, 'binder');
  await page.route('**/api/cards/search*', (r) => r.fulfill({ json: cards(20) }));
  const mend = await nextPage(page, '**/api/cards/search*', offset, cards(1, 20));
  await page.locator('.header-actions .add-btn').click();
  const panel = page.locator('app-card-search-panel.is-open');
  await panel.locator('.search-input').fill('signet');
  await tick(page);
  await expectPlaceKept(
    page,
    panel.locator('.load-more-btn'),
    mend,
    panel.locator('.result-cell, .result-row').nth(20),
  );
});

test('Build’s search results', async ({ page, context }) => {
  await page.route('**/api/cards/search*', (r) => r.fulfill({ json: cards(20) }));
  const mend = await nextPage(page, '**/api/cards/search*', offset, cards(1, 20));
  await openRoute(page, context, {
    id: 'deck',
    path: '/deck/' + deck.id,
    ready: DECK_READY,
    signedIn: true,
  });
  await (await openDeckView(page)).getByRole('button', { name: 'Build' }).click();
  await page.getByRole('textbox', { name: 'Search cards' }).fill('signet');
  await tick(page);
  const results = page.locator('app-deck-build .results');
  await expectPlaceKept(
    page,
    results.getByRole('button', { name: 'Load more' }),
    mend,
    results.locator('app-deck-build-row').nth(20),
  );
});
