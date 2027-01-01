import { type BrowserContext, type Page, type TestInfo } from '@playwright/test';
import deckRows from './fixtures/decks.json';
import myProfile from './fixtures/my-profile.json';
import { capture, expect, openRoute, test } from './support/kit';
import { FIXTURE_USER, fixtureToken } from './support/session';

// Two tabs share one sign-in storage and one refresh cookie (MtgEngine#1206, #1208). The server
// below keeps the API's rules: the cookie names the session that signed in last, a sign-out
// revokes the cookie's session AND the bearer's, and clears the cookie.
const A = FIXTURE_USER;
const B = 'fixture-sliver';
const COOKIE = 'compleat_refresh';

/** A renewed access token for the same account: another string, the same subject. */
const renewed = (user: string) => fixtureToken(user) + '2';

interface Server {
  expired: Set<string>;
  revoked: Set<string>;
  /** Every deck written, by the account the server filed it under. */
  written: string[];
  /** Every create attempt, by the account whose token signed it. */
  attempts: string[];
  /** Whether each sign-out reached the server. */
  signedOut: number;
}

const userOf = (bearer: string | undefined): string | undefined =>
  [A, B].find((user) => bearer?.startsWith('Bearer ' + fixtureToken(user)));

const cookie = (user: string, maxAge?: number) =>
  `${COOKIE}=${user}; Path=/api/auth; HttpOnly; SameSite=Strict` +
  (maxAge === undefined ? '' : `; Max-Age=${maxAge}`);

async function cookieUser(headers: Record<string, string>): Promise<string | undefined> {
  return new RegExp(COOKIE + '=([^;]+)').exec(headers['cookie'] ?? '')?.[1];
}

async function serve(page: Page, server: Server): Promise<void> {
  await page.route('**/api/preferences', (r) => r.fulfill({ json: {} }));
  await page.route('**/api/profile/me', async (r) => {
    const user = userOf((await r.request().allHeaders())['authorization'])!;
    const profile = { ...myProfile.profile, username: user, displayName: user };
    return r.fulfill({ json: { ...myProfile, profile } });
  });
  await page.route('**/api/collections/owned-oracle-ids', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/auth/login', (r) => {
    const user = r.request().postDataJSON().username as string;
    server.revoked.delete(user);
    return r.fulfill({
      headers: { 'set-cookie': cookie(user) },
      json: { token: fixtureToken(user), username: user },
    });
  });
  await page.route('**/api/auth/refresh', async (r) => {
    const user = await cookieUser(await r.request().allHeaders());
    if (!user || server.revoked.has(user)) return r.fulfill({ status: 401 });
    return r.fulfill({
      headers: { 'set-cookie': cookie(user) },
      json: { token: renewed(user), username: user },
    });
  });
  await page.route('**/api/auth/logout', async (r) => {
    const headers = await r.request().allHeaders();
    const held = await cookieUser(headers);
    const bearer = userOf(headers['authorization']);
    for (const user of [held, bearer]) if (user) server.revoked.add(user);
    server.signedOut++;
    return r.fulfill({ status: 204, headers: { 'set-cookie': cookie('', 0) } });
  });
  await page.route('**/api/decks', async (r) => {
    const auth = (await r.request().allHeaders())['authorization'];
    const user = userOf(auth);
    const write = r.request().method() === 'POST';
    if (write) server.attempts.push(user ?? 'guest');
    const over = !user || server.revoked.has(user) || server.expired.has(auth!.slice(7));
    if (over) return r.fulfill({ status: 401 });
    if (write) {
      server.written.push(user);
      return r.fulfill({ status: 201, json: { ...deckRows[0], name: 'Written' } });
    }
    return r.fulfill({ json: [{ ...deckRows[0], name: user + ' deck' }] });
  });
}

/** Tab 1: A signed in (storage and cookie), on the decks list. */
async function firstTab(page: Page, context: BrowserContext): Promise<Server> {
  const server: Server = {
    expired: new Set(),
    revoked: new Set(),
    written: [],
    attempts: [],
    signedOut: 0,
  };
  await serve(page, server);
  await context.addCookies([
    { name: COOKIE, value: A, domain: 'localhost', path: '/api/auth', httpOnly: true },
  ]);
  // Seeded once: a reload must find what the tabs left in storage.
  await context.addInitScript(
    ([token, name]) => {
      if (localStorage.getItem('seeded')) return;
      localStorage.setItem('seeded', '1');
      localStorage.setItem('auth_token', token);
      localStorage.setItem('auth_username', name);
    },
    [fixtureToken(A), A] as const,
  );
  await openRoute(page, context, { id: 'decks', path: '/deck', ready: '.deck-card' });
  await expect(page.getByText(A + ' deck')).toBeVisible();
  return server;
}

/** Tab 2: B signs in through the form, which takes the storage and the cookie. */
async function secondTab(context: BrowserContext, server: Server): Promise<Page> {
  const second = await context.newPage();
  await serve(second, server);
  await second.goto('/login');
  await second.locator('.intro-skip').press('Enter');
  // Not submitLogin: its own answer would leave the refresh cookie behind.
  await second.locator('#username').fill(B);
  await second.locator('#password').fill('fixture-password');
  await second.locator('app-login button[type=submit]').click();
  await expect(second).toHaveURL('/');
  await second.goto('/deck');
  await second.locator('.intro-skip').press('Enter');
  await expect(second.getByText(B + ' deck')).toBeVisible();
  return second;
}

const phone = (info: TestInfo) => info.project.name === 'se-375';

async function openMenu(page: Page, info: TestInfo) {
  await page.locator(phone(info) ? '.nav-toggle' : '[aria-controls="account-menu"]').click();
  return page.locator(phone(info) ? '#mobile-nav' : '#account-menu');
}

async function createDeck(page: Page) {
  await page.getByRole('button', { name: /New Deck/ }).click();
  const dialog = page.getByRole('dialog', { name: 'New Deck' });
  await dialog.locator('#create-deck-name').fill('Typed by A');
  await dialog.locator('button[type=submit]').click();
}

test.beforeEach(({}, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'phone floor and desktop');
});

test('a renewal for another account drops the first one’s lists and shows the new one’s', async ({
  page,
  context,
}, info) => {
  const server = await firstTab(page, context);
  const second = await secondTab(context, server);
  server.expired.add(fixtureToken(A));

  await page.bringToFront();
  await createDeck(page);

  // A's rows leave. The page starts again as B: the intro plays as it does on every load.
  await expect(page.getByText(A + ' deck')).toHaveCount(0);
  await page.locator('.intro-skip').press('Enter');
  await expect(page.getByText(B + ' deck')).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'New Deck' })).toHaveCount(0);
  await expect(page.getByText('Signed in as ' + B + ' in another tab.')).toBeVisible();
  await capture(page, 'switched-account');
  const menu = await openMenu(page, info);
  await expect(menu).toContainText(B);
  // A's write reached the server once, signed as A, and was never replayed as B.
  expect(server.attempts).toEqual([A]);
  expect(server.written).toEqual([]);
  await second.close();
});

test('a renewal for the same account keeps the page and what was typed', async ({
  page,
  context,
}) => {
  const server = await firstTab(page, context);
  server.expired.add(fixtureToken(A));
  await page.evaluate(() => ((window as unknown as { kept: boolean }).kept = true));

  await createDeck(page);

  // The write was replayed with the fresh token, in the same document.
  await expect.poll(() => server.written).toEqual([A]);
  expect(server.attempts).toEqual([A, A]);
  expect(await page.evaluate(() => (window as unknown as { kept?: boolean }).kept)).toBe(true);
  await expect(page.getByText(/in another tab/)).toHaveCount(0);
});

test('signing out on the first tab leaves the second account signed in', async ({
  page,
  context,
}, info) => {
  const server = await firstTab(page, context);
  const second = await secondTab(context, server);

  await page.bringToFront();
  const menu = await openMenu(page, info);
  await menu.getByRole('button', { name: 'Sign Out' }).click();

  await expect(page).toHaveURL('/login');
  await expect.poll(() => server.signedOut).toBe(1);
  expect([...server.revoked]).toEqual([A]);
  await second.reload();
  await second.locator('.intro-skip').press('Enter');
  await expect(second.getByText(B + ' deck')).toBeVisible();
  // B's refresh cookie survived: B can still renew.
  expect((await context.cookies('http://localhost/api/auth')).map((c) => c.value)).toEqual([B]);
  await second.close();
});

test('one account in two tabs signs out of both', async ({ page, context }, info) => {
  const server = await firstTab(page, context);
  const second = await context.newPage();
  await serve(second, server);
  await second.goto('/deck');
  await second.locator('.intro-skip').press('Enter');
  await expect(second.getByText(A + ' deck')).toBeVisible();

  await page.bringToFront();
  const menu = await openMenu(page, info);
  await menu.getByRole('button', { name: 'Sign Out' }).click();

  await expect(page).toHaveURL('/login');
  await expect.poll(() => server.signedOut).toBe(1);
  expect([...server.revoked]).toEqual([A]);
  expect((await context.cookies('http://localhost/api/auth')).map((c) => c.value)).toEqual([]);
  await second.reload();
  await second.locator('.intro-skip').press('Enter');
  await expect(second).toHaveURL(/\/login/);
  await second.close();
});

test('a renewal that answers after Sign Out does not sign the page in again', async ({
  page,
  context,
}, info) => {
  const server = await firstTab(page, context);
  const second = await secondTab(context, server);
  server.expired.add(fixtureToken(A));
  let release!: () => void;
  const held = new Promise<void>((done) => (release = done));
  let asked = 0;
  // Registered last, so it runs first: the answer waits, then goes on as usual.
  await page.route('**/api/auth/refresh', async (r) => {
    asked++;
    await held;
    await r.fallback();
  });

  // A read with the expired token: it leaves no dialog in the way of Sign Out.
  await page.route('**/api/collections', (r) => r.fulfill({ status: 401 }));
  await page.bringToFront();
  const nav = await openMenu(page, info);
  if (phone(info)) await nav.getByRole('link', { name: 'Collection' }).click();
  else await page.locator('app-root nav a[href="/collection"]').first().click();
  await expect.poll(() => asked).toBe(1);
  if (!phone(info)) await page.keyboard.press('Escape');
  const menu = await openMenu(page, info);
  await menu.getByRole('button', { name: 'Sign Out' }).click();
  await expect(page).toHaveURL('/login');

  const answered = page.waitForResponse('**/api/auth/refresh');
  release();
  await answered;

  // Nothing to wait for when the answer is dropped: give the page the time to act on it.
  await page.waitForTimeout(1000);
  await expect(page).toHaveURL('/login');
  await expect(page.locator('#username')).toBeVisible();
  await expect(page.locator('[aria-controls="account-menu"]')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText(B);
  await capture(page, 'late-renewal-signed-out');
  await second.close();
});

test('one refused renewal signs out once, whatever the number of reads that wait', async ({
  page,
  context,
}, info) => {
  const server = await firstTab(page, context);
  const second = await secondTab(context, server);
  let refused = 0;
  let release!: () => void;
  const twoWait = new Promise<void>((done) => (release = done));
  // Every read with A's expired token is refused; the renewal waits for two of them.
  await page.route('**/api/**', async (r) => {
    const auth = (await r.request().allHeaders())['authorization'];
    if (r.request().url().includes('/api/auth/')) return r.fallback();
    if (auth !== 'Bearer ' + fixtureToken(A)) return r.fallback();
    await r.fulfill({ status: 401 });
    if (++refused === 2) release();
  });
  await page.route('**/api/auth/refresh', async (r) => {
    await twoWait;
    await r.fulfill({ status: 401 });
  });

  await page.bringToFront();
  // The binders' read waits for the renewal, and so does the decks' read after it.
  for (const path of ['/collection', '/deck']) {
    if (phone(info)) await (await openMenu(page, info)).locator(`a[href="${path}"]`).click();
    else await page.locator(`app-root nav a[href="${path}"]`).first().click();
    await expect.poll(() => refused).toBeGreaterThanOrEqual(path === '/deck' ? 2 : 1);
  }

  await expect(page).toHaveURL(/\/login/);
  await expect.poll(() => server.signedOut).toBeGreaterThan(0);
  await page.waitForTimeout(1000);
  expect(refused).toBeGreaterThanOrEqual(2);
  expect(server.signedOut).toBe(1);
  expect([...server.revoked]).toEqual([A]);
  await second.reload();
  await second.locator('.intro-skip').press('Enter');
  await expect(second.getByText(B + ' deck')).toBeVisible();
  await second.close();
});
