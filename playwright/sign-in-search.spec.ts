import { type Locator, type Page, type TestInfo } from '@playwright/test';
import deck from './fixtures/deck-detail.json';
import {
  capture,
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
import { FORUM_POST, forumPost } from './support/forum-post';
import { FIXTURE_USER, fixtureToken } from './support/session';

const details = deck.cards[0].cardDetails;
const card = { ...details, cardId: details.oracleId };
const token = fixtureToken(FIXTURE_USER);
const password = 'fixture-password';

async function login(page: Page) {
  await page.route('**/api/auth/login', (r) => {
    expect(r.request().method()).toBe('POST');
    expect(r.request().postDataJSON()).toEqual({
      username: FIXTURE_USER,
      password,
      rememberMe: true,
    });
    return r.fulfill({ json: { token, username: FIXTURE_USER } });
  });
  await page.locator('#username').fill(FIXTURE_USER);
  await page.locator('#password').fill(password);
  await page.locator('app-login button[type=submit]').click();
}

/** A button below the first screen is reached with Tab alone, and by a plain scroll. */
async function reach(page: Page, button: Locator, file: string) {
  await expect(button).not.toBeInViewport();
  await page.locator('app-forum-list input').first().focus();
  for (let presses = 0; presses < 30; presses++) {
    if (await button.evaluate((el) => el === document.activeElement)) break;
    await page.keyboard.press('Tab');
  }
  await expect(button).toBeFocused();
  await expect(button).toBeInViewport({ ratio: 0.99 });
  await page.locator('main').evaluate((main) => main.scrollTo(0, 0));
  await expect(button).not.toBeInViewport();
  await page.mouse.move(12, 300);
  await page.mouse.wheel(0, 2000);
  await expect(button).toBeInViewport({ ratio: 0.99 });
  await capture(page, file + '-scrolled');
}

/** The message as it stands and, on the phone, at 320 px with 200% text. */
async function pictures(page: Page, info: TestInfo, name: string) {
  const button = page.locator('app-load-error:visible button');
  async function picture(file: string) {
    await settleLayout(page);
    await capture(page, file);
    // Sideways, the forum's heading and filters fill the window before any answer.
    if (info.project.name === 'phone-landscape' && name === 'forum')
      await reach(page, button, file);
    await expect(button).toBeInViewport({ ratio: 0.99 });
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(
      info.project.use.hasTouch ? 44 : 36,
    );
    await noHorizontalScroll(page, file);
    await noCutText(page, 'app-load-error .le-text', { where: file });
  }
  await picture(name + '-sign-in');
  if (info.project.name === 'se-375') {
    await resize(page, { width: 320, height: 568 });
    await textScale(page, 2);
    await button.scrollIntoViewIfNeeded();
    await picture(name + '-320-double');
  }
}

for (const list of ['commanders', 'forum']) {
  test('the ' + list + ' list asks a guest to sign in', async ({ page, context }, info) => {
    await fonts(page, 'dejavu');
    await page.route(new RegExp('/api/' + list + '(\\?.*)?$'), (r) => r.fulfill({ status: 401 }));
    await openRoute(page, context, {
      id: list,
      path: '/community/' + list,
      ready: 'app-load-error .le-action',
      signedIn: false,
    });
    const panel = page.locator('app-load-error:visible');
    await expect(panel.locator('.empty-title')).toHaveText('Sign in to see this');
    await expect(panel.locator('button')).toHaveText(['Sign in']);
    await pictures(page, info, list);
    await panel.locator('button').click();
    await expect(page.locator('#username')).toBeVisible();
    expect(new URL(page.url()).searchParams.get('returnUrl')).toBe('/community/' + list);
  });
}

/** Home waits on `debounceTime`, which reads the clock openRoute holds still. Move it on. */
async function passDebounce(page: Page) {
  await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);
}

for (const mode of ['home', 'explore', 'expired']) {
  test(mode + ' returns to the filtered search after sign-in', async ({ page, context }, info) => {
    const explore = mode === 'explore';
    const expired = mode === 'expired';
    const path = explore ? '/community/explore?sort=name' : '/';
    const ready = explore ? '.explore-search input' : 'app-home .search-input';
    const field = page.locator(ready);
    await fonts(page, 'dejavu');
    let refreshed = 0;
    await page.route('**/api/auth/refresh', (r) => {
      refreshed++;
      return r.fulfill({ status: 401 });
    });
    await page.route('**/api/auth/logout', (r) => r.fulfill({ status: 204 }));
    await page.route('**/api/explore/commanders', (r) =>
      r.fulfill({ json: { commanders: [], fetchedAt: '2026-06-15T17:00:00Z' } }),
    );
    let signed = false;
    const calls: Record<string, string>[] = [];
    await page.route(explore ? '**/api/explore/search?*' : '**/api/cards/search?*', (r) => {
      const params = Object.fromEntries(new URL(r.request().url()).searchParams);
      calls.push(params);
      // An ended session asks with its token once, then again as a guest.
      expect(r.request().headers()['authorization']).toBe(
        signed || (expired && calls.length === 1) ? 'Bearer ' + token : undefined,
      );
      if (!signed) return r.fulfill({ status: 401 });
      if (!params['q']?.trim()) return r.fulfill({ json: [] });
      return r.fulfill({
        json: explore ? [{ name: card.name, card, kind: 'card', quantity: 1 }] : [card],
      });
    });
    if (!expired && !explore) {
      await page.route('**/api/cards/sets*', (r) =>
        signed ? r.fallback() : r.fulfill({ status: 401 }),
      );
    }
    await openRoute(page, context, { id: mode, path, ready, signedIn: expired });
    if (explore) {
      await page.locator('.explore-search .asm-btn').click();
      await page.getByRole('option', { name: 'Cards', exact: true }).click();
    } else await page.getByRole('button', { name: 'Match case' }).click();
    await field.fill('Sprite');
    if (explore) await page.locator('.explore-search button[type="submit"]').click();
    else await passDebounce(page);
    const panel = page.locator('app-load-error:visible');
    const button = panel.locator('button');
    await expect(panel.locator('.empty-title')).toHaveText('Sign in to search');
    await expect(button).toHaveText(['Sign in']);
    await expect(field).toHaveValue('Sprite');
    expect(refreshed).toBe(expired ? 1 : 0);
    const expected = explore
      ? { q: 'Sprite', kind: 'card' }
      : {
          q: '(name:"Sprite" or o:"Sprite")',
          limit: '60',
          offset: '0',
          sortBy: 'name',
          sortDir: 'asc',
          matchCase: 'true',
          matchWord: 'false',
          useRegex: 'false',
        };
    expect(calls.at(-1)).toEqual(expected);
    await pictures(page, info, mode);
    await button.click();
    await expect(page.locator('app-login h1')).toBeFocused();
    await expect(page.locator('#username')).toBeVisible();
    expect(new URL(page.url()).searchParams.get('returnUrl')).toBe(path);
    signed = true;
    await login(page);
    await expect(page).toHaveURL(path);
    await expect(field).toHaveValue('Sprite');
    if (!explore) await passDebounce(page);
    await expect(
      page.locator(
        explore
          ? '[aria-label="View Spellstutter Sprite"]'
          : '.card-tile[title="Spellstutter Sprite"]',
      ),
    ).toBeVisible();
    expect(calls.at(-1)).toEqual(expected);
    if (explore) await expect(page.locator('.explore-search .asm-btn')).toHaveText('Cards');
    else
      await expect(page.getByRole('button', { name: 'Match case' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
  });
}

test('a failed retry can require sign-in instead, and outside return addresses stay local', async ({
  page,
  context,
}) => {
  await fonts(page, 'dejavu');
  let status = 500;
  await page.route('**/api/cards/search?*', (r) =>
    r.fulfill({ status, json: { status }, contentType: 'application/problem+json' }),
  );
  await openRoute(page, context, {
    id: 'home',
    path: '/',
    ready: 'app-home .search-input',
    signedIn: false,
  });
  await page.locator('app-home .search-input').fill('Sprite');
  await passDebounce(page);
  const panel = page.locator('app-load-error:visible');
  await expect(panel.locator('.empty-title')).toHaveText("Search didn't work");
  status = 401;
  await panel.getByRole('button', { name: 'Try again' }).click();
  await expect(panel.locator('button')).toHaveText(['Sign in']);
  await openRoute(page, context, {
    id: 'login',
    path: '/login?returnUrl=%2F%2Foutside.invalid',
    ready: '#username',
    signedIn: false,
  });
  await login(page);
  await expect(page).toHaveURL('/');
});

test('a shared deck stays open when the session ends on it', async ({ page, context }) => {
  // The server's answers: anyone reads a shared deck, the preferences need an account.
  const reads: boolean[] = [];
  await page.route('**/api/forum/' + FORUM_POST + '*', (r) => {
    reads.push('authorization' in r.request().headers());
    return r.fulfill({ json: JSON.parse(forumPost()) });
  });
  await page.route('**/api/preferences', (r) => r.fulfill({ status: 401 }));
  await page.route('**/api/auth/refresh', (r) => r.fulfill({ status: 401 }));
  await page.route('**/api/auth/logout', (r) => r.fulfill({ status: 204 }));
  await openRoute(page, context, {
    id: 'forum-post',
    path: '/forum/' + FORUM_POST,
    ready: 'app-forum-detail',
    signedIn: true,
  });
  await expect(page.locator('.sign-in-prompt')).toBeVisible();
  await expect(page.locator('.header-title')).toHaveText('Orb and Chill');
  await expect(page.locator('app-load-error')).toHaveCount(0);
  expect([reads[0], reads.at(-1)]).toEqual([true, false]);
});
