// MtgEngine#893: the account forms follow CLAUDE.md "Text fields, dropdowns and lists". What
// field-rules.spec.ts cannot see is checked here: where a failure is said, how wide a box is,
// the screens it does not open, and what a password manager reads.
import { expect, type Locator, type Page } from '@playwright/test';
import {
  test,
  openRoute,
  routeFixtures,
  sweepFixtures,
  settle,
  fonts,
  textScale,
} from './support/kit';

test.beforeEach(async ({ page }, info) => {
  test.skip(
    !['se-375', 'desktop-1280'].includes(info.project.name),
    'one phone and one mouse width',
  );
  await fonts(page, 'dejavu');
  await routeFixtures(page);
});

const phone = (page: Page) => page.viewportSize()!.width < 640;

const refuse = (page: Page, url: string, detail: string) =>
  page.route(url, (r) =>
    r.fulfill({
      status: 400,
      contentType: 'application/problem+json',
      json: { status: 400, title: 'Bad Request', detail },
    }),
  );

async function security(page: Page, context: Parameters<typeof openRoute>[1]) {
  await sweepFixtures(page, 'security');
  await openRoute(page, context, {
    id: 'security',
    path: '/account/security',
    ready: '#deck-privacy',
    signedIn: true,
  });
}

/** The sentence is the next thing under its field, on the same edge, and the field names it. */
async function saidUnder(page: Page, field: Locator, sentence: string) {
  await expect(field, 'the field names its error').toHaveAttribute('aria-describedby', /.+/);
  const id = await field.getAttribute('aria-describedby');
  const error = page.locator('#' + id);
  await expect(error).toHaveText(sentence);
  await expect(error).toHaveAttribute('role', 'alert');
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(error.locator('i.bi'), 'an icon, not colour alone').toBeVisible();
  const [f, e] = [(await field.boundingBox())!, (await error.boundingBox())!];
  expect(Math.round(e.y - (f.y + f.height)), 'under the field').toBe(8);
  expect(Math.round(e.x - f.x), 'on its left edge').toBe(0);
}

const widthOf = async (field: Locator) => Math.round((await field.boundingBox())!.width);

/** 88 for a code, 260 for a password or a name, 320 for an address; a phone takes the line. */
async function sized(page: Page, field: Locator, desktop: number) {
  if (phone(page) && desktop !== 88) {
    const line = await field.evaluate((n) => n.parentElement!.getBoundingClientRect().width);
    expect(await widthOf(field), 'fills the line').toBe(Math.round(line));
  } else expect(await widthOf(field)).toBe(desktop);
}

test('a refused password change is said under the current password', async ({ page, context }) => {
  await security(page, context);
  await refuse(page, '**/api/account/password', 'Current password is incorrect.');
  await page.locator('#current-password').fill('fixture-only-1');
  await page.locator('#new-password').fill('fixture-only-2');
  await page.locator('#new-password').press('Enter');
  await saidUnder(page, page.locator('#current-password'), 'Current password is incorrect.');
  await expect(page.locator('#current-password'), 'typed text stays').toHaveValue('fixture-only-1');
  await sized(page, page.locator('#current-password'), 260);
  await sized(page, page.locator('#new-email'), 320);
});

test('a field says its own rule once it is left', async ({ page, context }) => {
  await security(page, context);
  await page.locator('#new-password').fill('short');
  await expect(page.locator('#new-password-error'), 'not while still typing').toHaveCount(0);
  await page.locator('#new-password').blur();
  await saidUnder(page, page.locator('#new-password'), 'Use at least 8 characters.');
  await page.locator('#new-email').fill('nope');
  await page.locator('#new-email').blur();
  await saidUnder(
    page,
    page.locator('#new-email'),
    'Enter a full email address, like you@example.com.',
  );
});

test('recovery says a wrong code under the code', async ({ page, context }) => {
  await openRoute(page, context, {
    id: 'recovery',
    path: '/recover-account',
    ready: '#recovery-email',
  });
  await page.route('**/api/auth/password/forgot', (r) => r.fulfill({ status: 204 }));
  await refuse(
    page,
    '**/api/auth/password/reset',
    'That code is incorrect or expired. Request a new code.',
  );
  await sized(page, page.locator('#recovery-email'), 320);
  await page.locator('#recovery-email').fill('nissa@example.test');
  await page.locator('#recovery-email').press('Enter');
  await page.locator('#reset-code').fill('123456');
  await page.locator('#reset-password').fill('fixture-only-1');
  await page.locator('#reset-password').press('Enter');
  await saidUnder(
    page,
    page.locator('#reset-code'),
    'That code is incorrect or expired. Request a new code.',
  );
  await sized(page, page.locator('#reset-code'), 88);
  await sized(page, page.locator('#reset-password'), 260);
});

test('the email code is a small box with its error under it', async ({ page, context }) => {
  await sweepFixtures(page, 'security');
  await page.route('**/api/account', (r) =>
    r.fulfill({
      json: {
        id: 'u',
        username: 'fixture-planeswalker',
        email: 'nissa@example.test',
        emailVerified: false,
        createdAt: '2025-03-02T15:00:00Z',
      },
    }),
  );
  await refuse(page, '**/api/account/verify-email', 'That code is incorrect or expired.');
  await openRoute(page, context, {
    id: 'verify',
    path: '/account/security',
    ready: '#verification-code',
    signedIn: true,
  });
  const code = page.locator('#verification-code');
  await sized(page, code, 88);
  await code.fill('123456');
  await code.press('Enter');
  await saidUnder(page, code, 'That code is incorrect or expired.');
});

test('login says a refusal under the password and keeps its first line on screen', async ({
  page,
  context,
}) => {
  await openRoute(page, context, { id: 'login', path: '/login', ready: 'app-login form' });
  await page.route('**/api/auth/login', (r) =>
    r.fulfill({ status: 401, json: { title: 'Unauthorized' } }),
  );
  await page.locator('#username').fill('nissa');
  await page.locator('#password').fill('fixture-only-1');
  await page.locator('#password').press('Enter');
  const id = 'login-error';
  await expect(page.locator('#password')).toHaveAttribute('aria-describedby', id);
  const [field, error] = [
    (await page.locator('#password').boundingBox())!,
    (await page.locator('#' + id).boundingBox())!,
  ];
  expect(error.y - (field.y + field.height)).toBeGreaterThan(0);
  expect(error.y - (field.y + field.height)).toBeLessThanOrEqual(16);
  if (phone(page)) {
    // The keyboard is up: the card must start inside the page, not above it, and the button
    // must be reachable.
    await page.setViewportSize({ width: 375, height: 407 });
    await textScale(page, 2);
    await settle(page);
    // A card centred in a box too short for it hangs out of the top, where no scroll reaches.
    const over = await page
      .locator('app-login > div')
      .evaluate(
        (n) => n.firstElementChild!.getBoundingClientRect().top - n.getBoundingClientRect().top,
      );
    expect(over, 'the card starts inside its page').toBeGreaterThanOrEqual(0);
    const button = page.locator('app-login button[type=submit]');
    await button.scrollIntoViewIfNeeded();
    await expect(button).toBeInViewport({ ratio: 1 });
  }
});

test('the profile name takes a name box and a sentence takes the wide one', async ({
  page,
  context,
}) => {
  await sweepFixtures(page, 'account');
  await openRoute(page, context, {
    id: 'account',
    path: '/account',
    ready: '.pe-input',
    signedIn: true,
  });
  const name = page.locator('.pe-input').nth(0);
  if (phone(page)) {
    await sized(page, name, 0);
    await sized(page, page.locator('.pe-input').nth(1), 0);
  } else {
    expect(await widthOf(name)).toBe(260);
    expect(await widthOf(page.locator('.pe-input').nth(1))).toBeLessThanOrEqual(480);
  }
});

test('settings picks both choices from the shared dropdown and keeps the saved values', async ({
  page,
  context,
}) => {
  await sweepFixtures(page, 'settings');
  await openRoute(page, context, { id: 'settings', path: '/settings', ready: 'app-account-nav' });
  await expect(page.locator('.settings-page select')).toHaveCount(0);
  const search = page.getByRole('textbox', { name: 'Search settings' });
  const choose = async (query: string, menu: string, option: string) => {
    await search.fill(query);
    const button = page.getByRole('combobox', { name: new RegExp(menu) });
    await button.focus();
    await page.keyboard.press('Enter');
    await page.getByRole('option', { name: option, exact: true }).click();
    await expect(button).toContainText(option);
    await expect(button, 'focus comes back').toBeFocused();
  };
  await choose('Open on', 'Startup screen', 'Tools');
  await choose('Desktop navigation', 'Desktop navigation', 'Compact sidebar');
  const saved = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('compleat.ui.preferences')!),
  );
  expect(saved).toMatchObject({ startup: '/tools', navigation: 'compact' });
});

/** id, type, name and autocomplete: what a password manager goes by. A guard, not a change. */
const contract = (page: Page) =>
  page
    .locator('input[type=password], input[autocomplete]:not([autocomplete=off])')
    .evaluateAll((inputs) =>
      inputs.map((i) =>
        ['id', 'type', 'name', 'autocomplete'].map((a) => i.getAttribute(a) ?? '').join('|'),
      ),
    );

test('password managers still find every field', async ({ page, context }) => {
  await openRoute(page, context, { id: 'login', path: '/login', ready: 'app-login form' });
  expect(await contract(page)).toEqual([
    'username|text||username',
    'password|password||current-password',
  ]);
  await openRoute(page, context, { id: 'register', path: '/register', ready: 'app-register form' });
  expect(await contract(page)).toEqual([
    'username|text||username',
    'email|email||email',
    'password|password||new-password',
    'confirmPassword|password||new-password',
  ]);
  await security(page, context);
  expect(await contract(page)).toEqual([
    'new-username||username|username',
    'username-password|password|password|current-password',
    'current-password|password|currentPassword|current-password',
    'new-password|password|newPassword|new-password',
    'new-email|email|email|email',
    'delete-password|password|deletePassword|current-password',
  ]);
});
