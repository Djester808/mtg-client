import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import deck from './fixtures/deck-detail.json';
import { signetCard } from './support/arcane-signet';
import { DECK_READY, openCommander } from './support/deck-page';
import { openDeckView } from './support/deck-view';
import { openScreen } from './support/dialogs';
import { capture, expect, openRoute, routeFixtures, settle, test } from './support/kit';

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

/** A next page that stays on the way until `fail` is called. */
async function heldPage(page: Page, url: string, isNext: (query: URL) => boolean) {
  let fail!: () => void;
  const failed = new Promise<void>((resolve) => (fail = resolve));
  await page.route(url, async (r) => {
    if (!isNext(new URL(r.request().url()))) return r.fallback();
    await failed;
    return r.fulfill({ status: 503, json: {} });
  });
  return () => fail();
}

/** Where the list that holds `more` is scrolled to. */
const scrolled = (more: Locator) =>
  more.evaluate((el) => {
    let box = el.parentElement;
    while (box && !(box.scrollTop > 0)) box = box.parentElement;
    const top = (box ?? document.scrollingElement!) as HTMLElement;
    top.dataset['pwList'] = '';
    return top.scrollTop;
  });
const listTop = (page: Page) =>
  page.evaluate(() => document.querySelector('[data-pw-list]')!.scrollTop);

/** Where the list is once it has stood still for a quarter of a second. */
const listAtRest = (page: Page) =>
  page.evaluate(async () => {
    const list = document.querySelector('[data-pw-list]')!;
    let top = list.scrollTop;
    for (let since = performance.now(); performance.now() - since < 250; ) {
      await new Promise(requestAnimationFrame);
      if (list.scrollTop !== top) [top, since] = [list.scrollTop, performance.now()];
    }
    return top;
  });

/** Presses "Load more", leaves its place behind while it loads, and lets it fail. */
async function leaveAndFail(page: Page, more: Locator, fail: () => void, by: 'wheel' | 'PageUp') {
  await more.scrollIntoViewIfNeeded();
  const before = await scrolled(more);
  if (by === 'wheel') {
    await more.click();
    await tick(page);
    const box = (await page.locator('[data-pw-list]').boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, -2000);
  } else {
    await more.focus();
    await more.press('Enter');
    await tick(page);
    await page.keyboard.press('PageUp');
    await page.keyboard.press('PageUp');
  }
  await expect.poll(() => listTop(page)).toBeLessThan(before - 700);
  await settle(page);
  // PageUp and the wheel scroll smoothly, which is no animation that `settle` waits for.
  const left = await listAtRest(page);
  fail();
  await expect(page.locator('app-load-error')).toContainText('Try again');
  await settle(page);
  expect(await listTop(page), 'the page stays where the reader is').toBe(left);
}

const posts = (count: number, from = 0) =>
  Array.from({ length: count }, (_, i) => ({
    id: 'post-' + (from + i),
    deckId: 'deck-' + (from + i),
    authorUsername: 'stax-enjoyer',
    deckName: 'Deck ' + (from + i),
    deckCoverUri: null,
    deckFormat: 'commander',
    description: null,
    colorIdentity: ['W'],
    cardCount: 100,
    commentCount: 0,
    publishedAt: '2026-06-12T18:00:00Z',
  }));

async function serveForum(page: Page) {
  await page.route('**/api/forum?*', (r) => r.fulfill({ json: posts(50) }));
  await page.route('**/api/forum', (r) => r.fulfill({ json: posts(50) }));
}

for (const by of ['wheel', 'PageUp'] as const) {
  test(`Community decks: a failure after ${by} leaves the page`, async ({ page, context }) => {
    await serveForum(page);
    const fail = await heldPage(page, '**/api/forum?*', offset);
    await openRoute(page, context, { id: 'forum', path: '/community/forum', ready: 'main h1' });
    const more = page.getByRole('button', { name: 'Load more decks' });
    await leaveAndFail(page, more, fail, by);
    const again = page.locator('app-load-error').getByRole('button', { name: 'Try again' });
    if (by === 'wheel') await expect(again).not.toBeFocused();
    else await expect(again).toBeFocused();
  });
}

test('Home’s search: a failure after a wheel leaves the page', async ({ page, context }) => {
  await page.route('**/api/cards/search*', (r) => r.fulfill({ json: cards(60) }));
  const fail = await heldPage(page, '**/api/cards/search*', offset);
  await openRoute(page, context, { id: 'home', path: '/', ready: 'app-home .search-input' });
  await page.locator('app-home .search-input').fill('signet');
  await tick(page);
  await leaveAndFail(page, page.locator('app-home .load-more-btn'), fail, 'wheel');
});

test('Community decks: a second press waits, the last page takes the focus', async ({
  page,
  context,
}) => {
  await serveForum(page);
  let asked = 0;
  let arrive!: () => void;
  const arrived = new Promise<void>((resolve) => (arrive = resolve));
  await page.route('**/api/forum?*', async (r) => {
    if (!offset(new URL(r.request().url()))) return r.fallback();
    asked++;
    await arrived;
    return r.fulfill({ json: posts(1, 50) });
  });
  await openRoute(page, context, { id: 'forum', path: '/community/forum', ready: 'main h1' });
  const more = page.getByRole('button', { name: 'Load more decks' });
  await more.press('Enter');
  await expect(more).toHaveAttribute('aria-disabled', 'true');
  await expect(more).toBeFocused();
  await more.press('Enter');
  const top = await scrolled(more);
  arrive();
  await expect(page.locator('.post-card').nth(50)).toBeFocused();
  expect(asked).toBe(1);
  // At the end of the list the button's own height goes with it.
  expect(Math.abs((await listTop(page)) - top), 'no scroll').toBeLessThan(100);
});

test('Rules glossary: the last page takes the focus', async ({ page, context }) => {
  const entry = (term: string) => ({ term, definition: 'A definition of ' + term + '.' });
  await page.route('**/api/rules/glossary?*', (r) => {
    const next = new URL(r.request().url()).searchParams.get('page') === '2';
    const entries = next ? [entry('Banding')] : [entry('Ability'), entry('Activate')];
    return r.fulfill({ json: { entries, total: 3 } });
  });
  await openRoute(page, context, { id: 'kb', path: '/kb', ready: '.kb-tabs' });
  await page.getByRole('tab', { name: 'Glossary' }).click();
  await page.locator('.kb-more').press('Enter');
  await expect(page.locator('.kb-sidebar .sidebar-item').nth(2)).toBeFocused();
});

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
    page.locator('app-home .card-tile .card-open').nth(60),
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
  // Build can already show a full page of popular cards when the search starts (#1108).
  const signet = '(name:"signet" or o:"signet")';
  const search = '**/api/cards/search*';
  await page.route(search, (route) => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get('q') === `cmc>=0 f:${deck.format}`)
      return route.fulfill({
        json: cards(20).map((card) => ({ ...card, name: 'Lightning Bolt' })),
      });
    expect(params.get('q')).toBe(signet);
    expect(params.get('limit')).toBe('20');
    expect(params.get('offset')).toBe('0');
    return route.fulfill({ json: cards(20) });
  });
  const mend = await nextPage(
    page,
    search,
    ({ searchParams }) => searchParams.get('q') === signet && searchParams.get('offset') === '20',
    cards(1, 20),
  );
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
  await expect(results.locator('app-deck-build-row .row-name').first()).toHaveText('Arcane Signet');
  await expectPlaceKept(
    page,
    results.getByRole('button', { name: 'Load more' }),
    mend,
    results.locator('app-deck-build-row').nth(20),
  );
});

// Find Commander draws its own rows: the last page has to know them too (MtgEngine#239).
test('Find Commander: the last page takes the focus', async ({ page, context }) => {
  await page.route('**/api/decks/' + deck.id, (r) =>
    r.fulfill({ json: { ...deck, format: 'commander' } }),
  );
  const found = (count: number, from = 0) =>
    cards(count, from).map((card, i) => ({
      ...card,
      name: 'Legend ' + (from + i),
      commanderFormats: ['commander'],
    }));
  await page.route('**/api/cards/search*', (r) =>
    r.fulfill({ json: offset(new URL(r.request().url())) ? found(2, 20) : found(20) }),
  );
  await openRoute(page, context, {
    id: 'deck',
    path: '/deck/' + deck.id,
    ready: DECK_READY,
    signedIn: true,
  });
  await openCommander(page);
  await page.locator('.cp-portrait-wrap :is(.change, button.cp-portrait)').click();
  const panel = page.locator('app-card-search-panel.is-open');
  const results = panel.locator('.commander-result');
  await expect
    .poll(async () => {
      await tick(page);
      return results.count();
    })
    .toBe(20);
  const more = panel.locator('.load-more-btn');
  await more.focus();
  await more.press('Enter');
  await expect(results).toHaveCount(22);
  await expect(more).toHaveCount(0);
  await expect(results.nth(20)).toBeFocused();
});
