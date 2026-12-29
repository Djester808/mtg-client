import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import {
  test,
  expect,
  capture,
  openRoute,
  routeCommanderPage,
  COMMANDER_ROUTE,
  textScale,
  noCutText,
  noHorizontalScroll,
  routeFixtures,
  openDialog,
} from './support/kit';
import { openFirstCard } from './support/open-card-modal';

// MtgEngine#1035: a load that fails says so, with the reason and a Try again, where it failed.

const FAULT = 'The server had a fault. Try again in a moment.';

/** Answers 500 until `mend`, then lets the fixtures answer (or `body`). */
async function broken(page: Page, url: string | RegExp, body?: unknown) {
  let down = true;
  await page.route(url, (r) =>
    down
      ? r.fulfill({ status: 500, json: {} })
      : body === undefined
        ? r.fallback()
        : r.fulfill({ json: body }),
  );
  return () => (down = false);
}

/** The panel, whole and readable, at the project's size and at 200% text. */
async function judge(page: Page, heading: string, name: string) {
  const panel = page.locator('app-load-error', { hasText: heading });
  await expect(panel.locator('.empty-title')).toHaveText(heading);
  await expect(panel.locator('.empty-sub')).toHaveText(FAULT);
  for (const scale of [1, 2] as const) {
    await textScale(page, scale);
    await panel.scrollIntoViewIfNeeded();
    await capture(page, `${name}-${scale * 100}`);
    await noHorizontalScroll(page, name);
    await noCutText(page, 'app-load-error', { where: name });
    const retry = panel.getByRole('button', { name: 'Try again' });
    await retry.scrollIntoViewIfNeeded();
    // 0.99: a sub-pixel of layout rounding (375.16 of 375 on phone-landscape) is not cut off.
    await expect(retry).toBeInViewport({ ratio: 0.99 });
  }
  await textScale(page, 1);
  return panel;
}

test('a rules section that does not open says why', async ({ page, context }) => {
  const mend = await broken(page, /\/api\/rules\/groups\/\d+/, {
    number: 100,
    title: 'General',
    rules: [],
  });
  await openRoute(page, context, { id: 'rules', path: '/kb', ready: '.kb-tabs' });
  await page.locator('.kb-sidebar .sidebar-item').first().press('Enter');
  const panel = await judge(page, "That section didn't load", 'rules-section');
  mend();
  await panel.getByRole('button', { name: 'Try again' }).press('Enter');
  await expect(panel).toHaveCount(0);
  await expect(page.locator('.kb-detail h2')).toBeFocused();
});

test('the commander charts say which part did not load', async ({ page, context }) => {
  await routeCommanderPage(page);
  const history = await broken(page, /\/api\/commanders\/[^/]+\/history/);
  await broken(page, /\/api\/commanders\/[^/]+\/similar/);
  await openRoute(page, context, COMMANDER_ROUTE);
  await judge(page, "Similar commanders didn't load", 'commander-similar');
  const panel = await judge(page, "Popularity history didn't load", 'commander-history');
  history();
  await panel.getByRole('button', { name: 'Try again' }).press('Enter');
  await expect(panel).toHaveCount(0);
});

test('a profile whose older comments do not load says why', async ({ page, context }) => {
  const { profile } = JSON.parse(
    readFileSync(join(__dirname, 'fixtures', 'my-profile.json'), 'utf8'),
  );
  const comment = {
    commentId: 'a',
    forumPostId: 'p',
    deckId: 'd',
    deckName: 'Atraxa superfriends',
    content: 'The mana base looks right to me.',
    createdAt: '2026-06-01T00:00:00Z',
    edited: false,
  };
  await page.route('**/api/users/other-player', (r) =>
    r.fulfill({
      json: {
        ...profile,
        username: 'other-player',
        commentCount: 2,
        recentComments: [comment],
      },
    }),
  );
  await broken(page, '**/api/users/other-player/comments*');
  await openRoute(page, context, {
    id: 'profile',
    path: '/u/other-player',
    ready: 'app-user-profile h1',
  });
  await page.locator('.up-tab', { hasText: 'Comments' }).press('Enter');
  await page.locator('.up-more').press('Enter');
  await judge(page, "More comments didn't load", 'profile-comments');
  await expect(page.locator('.up-more')).toHaveCount(0);
});

test('privacy settings keep focus through Try again', async ({ page, context }) => {
  const mend = await broken(page, '**/api/account/deck-privacy', { hideProfileDecks: false });
  await page.route('**/api/account/sessions', (r) => r.fulfill({ json: [] }));
  for (const path of ['blocks', 'hidden'])
    await page.route(`**/api/safety/${path}`, (r) => r.fulfill({ json: [] }));
  await openRoute(page, context, {
    id: 'security',
    path: '/account/security',
    ready: 'app-load-error',
    signedIn: true,
  });
  const panel = await judge(page, "Privacy settings didn't load", 'privacy');
  mend();
  await panel.getByRole('button', { name: 'Try again' }).press('Enter');
  await expect(page.locator('#deck-privacy')).toBeFocused();
});

test('a card whose price history or printings do not load says so', async ({ page, context }) => {
  await routeFixtures(page);
  await broken(page, '**/api/cards/printings/*/price-history*');
  await openFirstCard(page, context, 'collection');
  await page.getByRole('tab', { name: 'Prices' }).press('Enter');
  await judge(page, "Price history didn't load", 'card-price-history');
  await page.keyboard.press('Escape');
  await expect(page.locator('.card-modal')).toHaveCount(0);
  await broken(page, '**/api/cards/*/printings');
  await page.locator('.ct-art .card-open').nth(1).press('Enter');
  await judge(page, "Printings didn't load", 'card-printings');
});

test('the Filters location line shows that Try again was pressed', async ({ page, context }) => {
  await routeFixtures(page);
  await page.route('**/api/preferences', (r) => r.fulfill({ json: {} }));
  let answer = () => {};
  let asked = 0;
  await page.route('**/api/storage-locations', async (r) => {
    if (asked++ === 0) return r.fulfill({ status: 500, json: {} });
    await new Promise<void>((done) => (answer = done));
    return r.fulfill({ json: [] });
  });
  await openRoute(page, context, {
    id: 'binder',
    path: '/collection/c0000000-0000-4000-8000-000000000001',
    ready: '.card-wrap',
    signedIn: true,
  });
  await openDialog(page, 'Filters');
  const line = page.locator('.location-problem');
  await expect(line).toContainText(FAULT);
  await line.scrollIntoViewIfNeeded();
  await capture(page, 'filters-location-failed');
  await line.getByRole('button', { name: 'Try again' }).press('Enter');
  const busy = line.getByRole('button', { name: 'Trying again…' });
  await expect(busy).toHaveAttribute('aria-busy', 'true');
  await expect(page.locator('.location-field')).not.toContainText('Loading locations…');
  await capture(page, 'filters-location-busy');
  answer();
  await expect(line).toHaveCount(0);
  await expect(page.locator('.location-field button').first()).toBeFocused();
});
