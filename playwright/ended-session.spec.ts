import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Locator, type Page, type TestInfo } from '@playwright/test';
import {
  capture,
  ctlHeight,
  expect,
  fonts,
  noCutText,
  noHorizontalScroll,
  openRoute,
  resize,
  settleLayout,
  test,
  textScale,
} from './support/kit';
import { panelInView } from './support/panel-in-view';
import { edgeContrast } from './support/edge';
import { exploreApi, PAGES } from './support/explore-api';
import { FORUM_POST, forumPost } from './support/forum-post';
import { submitLogin } from './support/login-form';
import { FIXTURE_USER, fixtureToken } from './support/session';

const OTHER = 'fixture-sliver';

/** Every write is refused, and so is the refresh: the session has ended. */
async function endSessionOnWrites(page: Page, write: string) {
  await page.route('**/api/auth/refresh', (r) => r.fulfill({ status: 401 }));
  await page.route('**/api/auth/logout', (r) => r.fulfill({ status: 204 }));
  await page.route(write, (r) =>
    r.request().method() === 'GET' ? r.fallback() : r.fulfill({ status: 401 }),
  );
}

/**
 * The one Sign in button, with the keyboard on it; then at 320 px and 200% text. `was` is the
 * control the panel replaced: its words start where that stood. A dialog's panel ends in one
 * row, Cancel and then Sign in.
 */
async function offered(page: Page, info: TestInfo, words: string, name: string, was?: number) {
  const panel = page.locator('app-load-error:visible');
  const button = panel.getByRole('button', { name: 'Sign in' });
  await expect(panel.locator('.empty-title')).toHaveText(words);
  await expect(panel.locator('button')).toHaveText(
    was === undefined ? ['Cancel', 'Sign in'] : ['Sign in'],
  );
  if (was !== undefined) {
    const left = (await panel.locator('.empty-title').boundingBox())!.x;
    expect(Math.abs(left - was), 'words start where the button did').toBeLessThanOrEqual(1);
  }
  await expect(page.getByText(/please retry|Failed to copy|did not go through/i)).toHaveCount(0);
  await expect(button).toBeFocused();
  // Explore's controls take the form's edge, 3:1 against what is behind them (WCAG 1.4.11).
  if (new URL(page.url()).pathname.startsWith('/explore'))
    for (const one of await panel.locator('button').all())
      expect(await edgeContrast(one), await one.innerText()).toBeGreaterThanOrEqual(3);
  async function picture(file: string) {
    await settleLayout(page);
    await expect(button).toBeInViewport({ ratio: 0.99 });
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(
      ctlHeight(!!info.project.use.hasTouch, page.viewportSize()!.width),
    );
    await noHorizontalScroll(page, file);
    await noCutText(page, 'app-load-error .le-text', { where: file });
    await capture(page, file);
  }
  await picture(name);
  if (info.project.name === 'se-375') {
    await resize(page, { width: 320, height: 568 });
    await textScale(page, 2);
    await button.scrollIntoViewIfNeeded();
    await picture(name + '-320-double');
  }
}

test('the add dialog says what signing in shows when the decks are refused', async ({
  page,
  context,
}) => {
  await exploreApi(page);
  await page.route('**/api/auth/refresh', (r) => r.fulfill({ status: 401 }));
  await page.route('**/api/auth/logout', (r) => r.fulfill({ status: 204 }));
  await page.route('**/api/decks', (r) => r.fulfill({ status: 401 }));
  await openRoute(page, context, {
    id: 'explore-decks',
    path: PAGES.commander,
    ready: '.add-card',
    signedIn: true,
  });
  await page.getByRole('button', { name: 'Add Sol Ring to a deck' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add to a deck' });
  await expect(dialog.locator('.empty-title')).toHaveText('Sign in to see your decks');
});

/** The dialog's space inside its border: above the heading, left, right and below the buttons. */
function dialogEdges(dialog: Locator) {
  return dialog.evaluate((el) => {
    const box = (s: string) => el.querySelector(s)!.getBoundingClientRect();
    const outer = el.getBoundingClientRect();
    const border = el.clientTop;
    const last = box('footer .main-action, .le-action');
    return [
      box('h2').top - outer.top - border + el.scrollTop,
      box('h2').left - outer.left - border,
      // Inside the border and before a scrollbar.
      outer.left + border + el.clientWidth - last.right,
      el.scrollHeight - (last.bottom - outer.top - border + el.scrollTop),
    ].map(Math.round);
  });
}

// The session renews and the read is refused all the same, so it keeps its 401. (A renewal for
// another account starts the page again instead: two-accounts.spec.ts.)
for (const [name, path] of [
  ['the decks list', '/deck'],
  ['a deck page', '/deck/d0000000-0000-4000-8000-000000000001'],
  ['a binder', '/collection/c0000000-0000-4000-8000-000000000001'],
]) {
  test(name + ' says to sign in, not to check the connection', async ({ page, context }, info) => {
    await page.route('**/api/auth/refresh', (r) =>
      r.fulfill({ json: { token: fixtureToken(FIXTURE_USER), username: FIXTURE_USER } }),
    );
    await page.route('**/api/preferences', (r) => r.fulfill({ json: {} }));
    await page.route('**/api/collections/owned-oracle-ids', (r) => r.fulfill({ json: [] }));
    await page.route(/\/api\/decks(\/d[0-9a-f-]+)?$/, (r) => r.fulfill({ status: 401 }));
    await page.route(/\/api\/collections\/c[0-9a-f-]+(\/[^?]*)?(\?.*)?$/, (r) =>
      r.fulfill({ status: 401 }),
    );
    await openRoute(page, context, { id: name, path, ready: 'app-load-error', signedIn: true });
    const panel = page.locator('app-load-error:visible');
    await expect(panel.locator('.empty-title')).toHaveText('Sign in to see this');
    await expect(panel.locator('button')).toHaveText(['Sign in']);
    await panelInView(page, info, name, 'Sign in');
  });
}

for (const face of ['dejavu', 'system'] as const) {
  test(
    'adding a card from Explore offers Sign in (' + face + ')',
    async ({ page, context }, info) => {
      await fonts(page, face);
      await exploreApi(page);
      await endSessionOnWrites(page, '**/api/decks/*/cards');
      await openRoute(page, context, {
        id: 'explore-add',
        path: PAGES.commander,
        ready: '.add-card',
        signedIn: true,
      });
      await page.getByRole('button', { name: 'Add Sol Ring to a deck' }).click();
      const dialog = page.getByRole('dialog', { name: 'Add to a deck' });
      await dialog.locator('.asm-btn').click();
      await page.getByRole('option', { name: 'Goblin Avalanche' }).click();
      expect(await dialogEdges(dialog), 'edges with the fields').toEqual([16, 16, 16, 16]);
      await dialog.getByRole('button', { name: 'Add card' }).click();
      await offered(page, info, 'Sign in to add this card', 'add-' + face);
      await expect(dialog.getByRole('button', { name: 'Add card' })).toHaveCount(0);
      // 16 px from the words to the buttons, 8 px between them, also where they stack
      // (the phone ends this at 320 px and 200% text).
      await settleLayout(page);
      const gaps = await dialog.locator('app-load-error').evaluate((el) => {
        const box = (s: string) => el.querySelector(s)!.getBoundingClientRect();
        const [one, two] = [box('.le-second'), box('.le-action')];
        return [
          box('.le-actions').top - box('.le-text').bottom,
          one.top === two.top ? two.left - one.right : two.top - one.bottom,
        ].map(Math.round);
      });
      expect(gaps).toEqual([16, 8]);
      expect(await dialogEdges(dialog), 'edges with the panel').toEqual([16, 16, 16, 16]);
      // The message stands one step under the card's name.
      const step = await dialog.evaluate(
        (el) =>
          el.querySelector('.le-text')!.getBoundingClientRect().top -
          el.querySelector('h2 + p')!.getBoundingClientRect().bottom,
      );
      expect(Math.round(step), 'card name to message').toBe(16);
      await capture(page, 'add-edges-' + face);
      // Closing hands the keyboard to what stands where the card's button was.
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog).toHaveCount(0);
      await expect(page.locator('a.add-card:focus')).toHaveCount(1);
    },
  );

  test('copying an average deck offers Sign in (' + face + ')', async ({ page, context }, info) => {
    await fonts(page, face);
    await exploreApi(page);
    await endSessionOnWrites(page, '**/average/copy');
    await openRoute(page, context, {
      id: 'explore-average',
      path: PAGES.average,
      ready: '.copy-deck',
      signedIn: true,
    });
    const was = (await page.locator('.copy-deck').boundingBox())!.x;
    await page.getByRole('button', { name: 'Copy to my decks' }).click();
    await offered(page, info, 'Sign in to copy this deck', 'copy-average-' + face, was);
    await expect(page.locator('.copy-deck')).toHaveCount(0);
  });

  for (const action of ['copy', 'hide', 'report'] as const) {
    test(
      action + ' on a shared deck offers Sign in (' + face + ')',
      async ({ page, context }, info) => {
        await fonts(page, face);
        await page.route('**/api/forum/' + FORUM_POST + '*', (r) =>
          r.fulfill({ json: JSON.parse(forumPost()) }),
        );
        await page.route('**/api/preferences', (r) => r.fulfill({ json: {} }));
        const write = {
          copy: '**/api/decks',
          hide: '**/api/safety/hidden/**',
          report: '**/api/safety/reports',
        };
        await endSessionOnWrites(page, write[action]);
        await openRoute(page, context, {
          id: 'forum-post',
          path: '/forum/' + FORUM_POST,
          ready: '.post-menu',
          signedIn: true,
        });
        const was = (await page.locator('.copy-deck-btn').boundingBox())!.x;
        if (action === 'copy') await page.locator('.copy-deck-btn').click();
        else {
          await page.locator('.post-menu .content-menu-btn').click();
          await page.getByRole('menuitem', { name: new RegExp(action, 'i') }).click();
        }
        if (action === 'report') {
          await page.locator('.report-reason').first().click();
          await page.getByRole('button', { name: 'Send report' }).click();
        }
        await offered(
          page,
          info,
          'Sign in to ' + action + ' this deck',
          'shared-' + action + '-' + face,
          was,
        );
        await expect(page.locator('.header-title')).toHaveText('Orb and Chill');
      },
    );
  }
}

for (const where of ['a shared deck', 'a profile'] as const) {
  test('block on ' + where + ' offers Sign in', async ({ page, context }, info) => {
    await page.route('**/api/forum/' + FORUM_POST + '*', (r) =>
      r.fulfill({ json: JSON.parse(forumPost()) }),
    );
    await page.route('**/api/preferences', (r) => r.fulfill({ json: {} }));
    await endSessionOnWrites(page, '**/api/safety/blocks/**');
    const deck = where === 'a shared deck';
    const { profile } = JSON.parse(
      readFileSync(join(__dirname, 'fixtures', 'my-profile.json'), 'utf8'),
    ) as { profile: Record<string, unknown> };
    await page.route('**/api/safety/blocks', (r) => r.fulfill({ json: [] }));
    await page.route('**/api/users/other-player', (r) =>
      r.fulfill({ json: { ...profile, username: 'other-player' } }),
    );
    await page.route('**/api/users/other-player/comments*', (r) =>
      r.fulfill({ json: { items: [], total: 0, page: 1, pageSize: 20 } }),
    );
    await openRoute(page, context, {
      id: where,
      path: deck ? '/forum/' + FORUM_POST : '/u/other-player',
      ready: '.content-menu-btn',
      signedIn: true,
    });
    await page.locator('.content-menu-btn').first().click();
    await page.getByRole('menuitem', { name: /block/i }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Block', exact: true }).click();
    const panel = page.locator('app-load-error:visible').filter({ hasText: 'block' });
    await expect(panel.locator('.empty-title')).toHaveText('Sign in to block this player');
    await expect(panel.getByRole('button', { name: 'Sign in' })).toBeFocused();
    // The question fades out over the page: not the picture.
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await settleLayout(page);
    await capture(page, 'block-' + (deck ? 'deck' : 'profile') + '-' + info.project.name);
  });
}

test('unblock on a profile offers Sign in', async ({ page, context }) => {
  const { profile } = JSON.parse(
    readFileSync(join(__dirname, 'fixtures', 'my-profile.json'), 'utf8'),
  ) as { profile: Record<string, unknown> };
  await page.route('**/api/preferences', (r) => r.fulfill({ json: {} }));
  await endSessionOnWrites(page, '**/api/safety/blocks/**');
  await page.route('**/api/safety/blocks', (r) =>
    r.fulfill({ json: [{ username: 'other-player', blockedAt: '2026-06-09T12:00:00Z' }] }),
  );
  await page.route('**/api/users/other-player', (r) =>
    r.fulfill({ json: { ...profile, username: 'other-player' } }),
  );
  await page.route('**/api/users/other-player/comments*', (r) =>
    r.fulfill({ json: { items: [], total: 0, page: 1, pageSize: 20 } }),
  );
  await openRoute(page, context, {
    id: 'unblock',
    path: '/u/other-player',
    ready: '.up-blocked',
    signedIn: true,
  });
  await page.locator('.content-menu-btn').first().click();
  await page.getByRole('menuitem', { name: /unblock/i }).click();
  const panel = page.locator('app-load-error:visible').filter({ hasText: 'block' });
  await expect(panel.locator('.empty-title')).toHaveText('Sign in to unblock this player');
  await expect(panel.getByRole('button', { name: 'Sign in' })).toBeFocused();
  // One 16 px step above and below what the panel draws: its words and its button, which
  // share a line where they fit.
  await settleLayout(page);
  const gaps = await panel.evaluate((el) => {
    const box = (e: Element) => e.getBoundingClientRect();
    const drawn = [el.querySelector('.empty-title')!, el.querySelector('button')!].map(box);
    return [
      Math.min(...drawn.map((d) => d.top)) - box(el.previousElementSibling!).bottom,
      box(el.nextElementSibling!).top - Math.max(...drawn.map((d) => d.bottom)),
    ].map(Math.round);
  });
  expect(gaps).toEqual([16, 16]);
});

// Forty comments down, the refused action answers where the reader is.
test('hide on a far comment stays at that comment', async ({ page, context }) => {
  const post = JSON.parse(forumPost());
  post.comments = Array.from({ length: 40 }, (_, i) => ({
    id: 'c' + i,
    authorUsername: 'commenter-' + i,
    content: 'Comment number ' + i,
    createdAt: '2026-06-09T12:00:00Z',
    updatedAt: '2026-06-09T12:00:00Z',
  }));
  await page.route('**/api/forum/' + FORUM_POST + '*', (r) => r.fulfill({ json: post }));
  await page.route('**/api/preferences', (r) => r.fulfill({ json: {} }));
  await endSessionOnWrites(page, '**/api/safety/hidden/**');
  await openRoute(page, context, {
    id: 'far-comment',
    path: '/forum/' + FORUM_POST,
    ready: '.comment-menu',
    signedIn: true,
  });
  const comment = page.locator('[data-comment="c35"]');
  await comment.locator('.content-menu-btn').click();
  await page.getByRole('menuitem', { name: /hide/i }).click();
  await expect(comment.locator('.empty-title')).toHaveText('Sign in to hide this comment');
  await expect(comment.getByRole('button', { name: 'Sign in' })).toBeInViewport({ ratio: 0.99 });
});

/** Explore's card search, typed by a signed-in reader whose session then ends. */
async function endedSearch(page: Page) {
  await exploreApi(page);
  await page.route('**/api/auth/refresh', (r) => r.fulfill({ status: 401 }));
  await page.route('**/api/auth/logout', (r) => r.fulfill({ status: 204 }));
  await page.route('**/api/explore/search?*', (r) =>
    r.request().headers()['authorization'] === 'Bearer ' + fixtureToken(FIXTURE_USER) ||
    !r.request().headers()['authorization']
      ? r.fulfill({ status: 401 })
      : r.fulfill({ json: [] }),
  );
}

const EXPLORE = '/community/explore?sort=name';
const field = (page: Page) => page.locator('.explore-search input');

async function searchUntilRefused(page: Page) {
  await field(page).fill('Sol Ring');
  await page.locator('.explore-search button[type="submit"]').click();
  await expect(page.locator('app-load-error:visible .empty-title')).toHaveText('Sign in to search');
}

async function pressSignIn(page: Page) {
  await page.locator('app-load-error:visible').getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('#username')).toBeVisible();
}

test('one press of Back after signing in leaves the page', async ({ page, context }) => {
  await endedSearch(page);
  await openRoute(page, context, {
    id: 'explore',
    path: EXPLORE,
    ready: '.explore-search input',
    signedIn: true,
  });
  await searchUntilRefused(page);
  await pressSignIn(page);
  await submitLogin(page, FIXTURE_USER);
  await expect(page).toHaveURL(EXPLORE);
  await expect(field(page)).toHaveValue('Sol Ring');
  await page.goBack();
  await expect(page).toHaveURL('about:blank');
});

test('another account after a reload of the sign-in page gets Home', async ({ page, context }) => {
  await endedSearch(page);
  // Seeded once: `signIn` would write the first account again at every load.
  await context.addInitScript(
    ([token, name]) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('auth_token', token);
      localStorage.setItem('auth_username', name);
    },
    [fixtureToken(FIXTURE_USER), FIXTURE_USER] as const,
  );
  await openRoute(page, context, {
    id: 'explore',
    path: EXPLORE,
    ready: '.explore-search input',
    signedIn: false,
  });
  await searchUntilRefused(page);
  await pressSignIn(page);
  await page.reload();
  await page.locator('.intro-skip').press('Enter');
  await submitLogin(page, OTHER);
  await expect(page).toHaveURL('/');
});

test('another account does not get the words a second tab was open beside', async ({
  page,
  context,
}) => {
  await endedSearch(page);
  await openRoute(page, context, {
    id: 'explore',
    path: '/',
    ready: 'app-home .search-input',
    signedIn: false,
  });
  // The first tab: signed in as the first account.
  await page.evaluate(
    ([token, name]) => {
      localStorage.setItem('auth_token', token);
      localStorage.setItem('auth_username', name);
    },
    [fixtureToken(FIXTURE_USER), FIXTURE_USER] as const,
  );
  await page.goto(EXPLORE);
  await page.locator('.intro-skip').press('Enter');
  await field(page).fill('Sol Ring');
  // The second tab: another account signs in, and storage is both tabs'.
  const second = await context.newPage();
  await second.goto('/login');
  await second.evaluate(
    ([token, name]) => {
      localStorage.setItem('auth_token', token);
      localStorage.setItem('auth_username', name);
    },
    [fixtureToken(OTHER), OTHER] as const,
  );
  await page.bringToFront();
  await page.locator('.explore-search button[type="submit"]').click();
  await pressSignIn(page);
  await submitLogin(page, OTHER);
  await expect(page).toHaveURL('/');
  await expect(page.locator('app-home .search-input')).toHaveValue('');
  await second.close();
});

test('Sign in from the menu on the password reset page leads Home', async ({
  page,
  context,
}, info) => {
  test.skip(!info.project.name.startsWith('desktop'), 'the menu link is in the bar on a desktop');
  await openRoute(page, context, {
    id: 'reset',
    path: '/recover-account?token=fixture',
    ready: 'app-account-recovery',
    signedIn: false,
  });
  await page.getByRole('link', { name: 'Sign In', exact: true }).click();
  await expect(page).toHaveURL('/login');
  await submitLogin(page, FIXTURE_USER);
  await expect(page).toHaveURL('/');
});

for (const [name, path, input] of [
  ['Rules', '/kb', 'app-kb input'],
  ['Players', '/community/players', '.pf-search-wrap input'],
  ['Commanders', '/community/commanders', '.clf-search-wrap input'],
]) {
  test(
    'signing in comes back to ' + name + ' with its words, once',
    async ({ page, context }, info) => {
      test.skip(
        !info.project.name.startsWith('desktop'),
        'the menu link is in the bar on a desktop',
      );
      await page.route('**/api/rules/search*', (r) => r.fulfill({ json: { hits: [], total: 0 } }));
      await openRoute(page, context, { id: name, path, ready: input, signedIn: false });
      // Rules and Commanders take the words after a wait, on a clock openRoute holds still:
      // their search request says that they have them. Players filters as each key lands.
      const asked =
        name === 'Players' ? null : page.waitForRequest((r) => r.url().includes('/search'));
      await page.locator(input).first().fill('Atraxa');
      await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);
      await asked;
      await page.getByRole('link', { name: 'Sign In' }).click();
      await submitLogin(page, FIXTURE_USER);
      await expect(page).toHaveURL(new RegExp(path));
      await expect(page.locator(input).first()).toHaveValue('Atraxa');
      await page.goBack();
      await expect(page).toHaveURL('about:blank');
    },
  );
}
