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
  resize,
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
  // The named element is the alert, or (the sign-in frame's field note) holds it.
  const error = page.locator(`#${id}[role=alert], #${id} [role=alert]`);
  await expect(error).toHaveText(sentence);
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

/** In a window a field takes the window's whole line, on every screen (MtgEngine#1200). */
async function filled(field: Locator) {
  const line = await field.evaluate((n) => n.parentElement!.getBoundingClientRect().width);
  expect(await widthOf(field), 'fills the line').toBe(Math.round(line));
}

/** Opens the window behind a row's button, once it has grown in. */
async function openWindow(page: Page, which: 'username' | 'password' | 'email' | 'delete') {
  await page.locator(which === 'delete' ? '.delete-account' : `.change-${which}`).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await settle(page);
}

const noteOf = (page: Page, id: string) => page.locator(`#${id}-note [role=alert]`);

test('a refused password change is said under the current password', async ({ page, context }) => {
  await security(page, context);
  await refuse(page, '**/api/account/password', 'Current password is incorrect.');
  await openWindow(page, 'password');
  await page.locator('#current-password').fill('fixture-only-1');
  await page.locator('#new-password').fill('fixture-only-2');
  await page.locator('#new-password').press('Enter');
  await saidUnder(page, page.locator('#current-password'), 'Current password is incorrect.');
  await expect(page.locator('#current-password'), 'typed text stays').toHaveValue('fixture-only-1');
  await filled(page.locator('#current-password'));
  await filled(page.locator('#new-password'));
});

test('a field says its own rule once it is left', async ({ page, context }) => {
  await security(page, context);
  await openWindow(page, 'password');
  await page.locator('#new-password').fill('short');
  await expect(noteOf(page, 'new-password'), 'not while still typing').toHaveText('');
  await page.locator('#new-password').blur();
  await saidUnder(page, page.locator('#new-password'), 'Use at least 8 characters.');
  await page.keyboard.press('Escape');
  await openWindow(page, 'email');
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
  // A desktop card is 384 px: 350 px of field inside its padding and border.
  await sized(page, page.locator('#recovery-email'), 350);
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
  // Full width like its sister fields (the owner's decision, MtgEngine#1200).
  await sized(page, page.locator('#reset-password'), 350);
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
    ready: '.enter-code',
    signedIn: true,
  });
  await page.locator('.enter-code').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await settle(page);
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
  const id = 'password-note';
  await expect(page.locator('#password')).toHaveAttribute('aria-describedby', id);
  await expect(page.locator(`#${id} .field-error`)).toBeVisible();
  const [field, error] = [
    (await page.locator('#password').boundingBox())!,
    (await page.locator(`#${id} .field-error`).boundingBox())!,
  ];
  expect(error.y - (field.y + field.height)).toBeGreaterThan(0);
  expect(error.y - (field.y + field.height)).toBeLessThanOrEqual(16);
  if (phone(page)) {
    // The keyboard is up: the card must start inside the page, not above it, and the button
    // must be reachable.
    await resize(page, { width: 375, height: 407 });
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

// --- A press is not lost to a sentence that appears under the finger -------

/** Down, a pause long enough to render, up: what a hand does, and what `click()` hides. */
async function press(page: Page, target: Locator) {
  await target.scrollIntoViewIfNeeded();
  await settle(page);
  const box = (await target.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(150);
  await page.mouse.up();
}

const unverified = (page: Page, username = 'fixture-planeswalker') =>
  page.route('**/api/account', (r) =>
    r.fulfill({
      json: {
        id: 'u',
        username,
        email: 'nissa@example.test',
        emailVerified: false,
        createdAt: '2025-03-02T15:00:00Z',
      },
    }),
  );

test('Send new code takes a press that leaves half a code behind', async ({ page, context }) => {
  await sweepFixtures(page, 'security');
  await unverified(page);
  let sent = 0;
  await page.route('**/api/account/verify-email/resend', (r) => {
    sent++;
    return r.fulfill({ json: { sent: true, retryAfterSeconds: 60 } });
  });
  await openRoute(page, context, {
    id: 'verify',
    path: '/account/security',
    ready: '.enter-code',
    signedIn: true,
  });
  await page.locator('.enter-code').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await settle(page);
  await page.locator('#verification-code').fill('12');
  const resend = page.locator('.verification-resend');
  // A finger moves focus on the emulated mousedown, after its own pointerup: tap for real.
  if (phone(page)) {
    await resend.scrollIntoViewIfNeeded();
    await settle(page);
    const box = (await resend.boundingBox())!;
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  } else await press(page, resend);
  await expect.poll(() => sent).toBe(1);
});

test('the terms box takes a press that leaves a short password behind', async ({
  page,
  context,
}) => {
  await openRoute(page, context, { id: 'register', path: '/register', ready: 'app-register form' });
  await page.locator('#password').fill('short');
  const terms = page.locator('input[formcontrolname=acceptedTerms]');
  await press(page, terms);
  await expect(terms).toBeChecked();
  await expect(
    page.locator('#password-note .field-error'),
    'said once the press is over',
  ).toBeVisible();
});

test('Cancel takes a press that leaves a short name behind', async ({ page, context }) => {
  await security(page, context);
  await openWindow(page, 'username');
  await page.locator('#new-username').fill('ab');
  // The sentence grows the window under the finger.
  await press(page, page.getByRole('button', { name: 'Cancel' }));
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('the keyboard hears the sentence as it leaves the field', async ({ page, context }) => {
  await security(page, context);
  await openWindow(page, 'password');
  await page.locator('#new-password').fill('short');
  await page.keyboard.press('Tab');
  await expect(noteOf(page, 'new-password')).toHaveText('Use at least 8 characters.', {
    timeout: 1000,
  });
});

test('a server answer leaves when its field is typed in again', async ({ page, context }) => {
  await security(page, context);
  await page.route('**/api/account/username-available*', (r) =>
    r.fulfill({ json: { available: false } }),
  );
  await refuse(page, '**/api/account/password', 'Current password is incorrect.');
  await openWindow(page, 'username');
  const name = page.locator('#new-username');
  await name.fill('taken_name');
  await page.getByRole('button', { name: 'Check availability' }).click();
  await expect(noteOf(page, 'new-username')).toHaveText('That username is taken.');
  await name.fill('free_name');
  await expect(noteOf(page, 'new-username')).toHaveText('');
  await expect(name).not.toHaveAttribute('aria-invalid', 'true');
  await page.keyboard.press('Escape');

  await openWindow(page, 'password');
  const current = page.locator('#current-password');
  await current.fill('fixture-only-1');
  await page.locator('#new-password').fill('fixture-only-2');
  await page.locator('#new-password').press('Enter');
  await expect(noteOf(page, 'current-password')).toHaveText('Current password is incorrect.');
  await current.fill('fixture-only-3');
  await expect(noteOf(page, 'current-password')).toHaveText('');
  await expect(current).not.toHaveAttribute('aria-invalid', 'true');
});

for (const username of ['a+b', 'C++', 'nissa (r)']) {
  test(`the account named ${username} can be confirmed for deletion`, async ({ page, context }) => {
    await sweepFixtures(page, 'security');
    await unverified(page, username);
    const thrown: string[] = [];
    page.on('console', (m) => m.type() === 'error' && thrown.push(m.text()));
    await openRoute(page, context, {
      id: 'security',
      path: '/account/security',
      ready: '.delete-account',
      signedIn: true,
    });
    await openWindow(page, 'delete');
    await page.locator('#delete-password').fill('fixture-only-1');
    const confirm = page.locator('#delete-confirmation');
    await confirm.fill('someone else');
    await confirm.blur();
    await expect(noteOf(page, 'delete-confirmation')).toHaveText(
      `Type ${username} exactly, capitals included.`,
    );
    await confirm.fill(username);
    await expect(noteOf(page, 'delete-confirmation')).toHaveText('');
    await expect(page.getByRole('button', { name: 'Delete my account' })).toBeEnabled();
    expect(thrown).toEqual([]);
  });
}

// --- 200% text ---------------------------------------------------------------

test('at 200% text register keeps every error and its heading in the card', async ({
  page,
  context,
}) => {
  await openRoute(page, context, { id: 'register', path: '/register', ready: 'app-register form' });
  await page.setViewportSize(
    phone(page) ? { width: 320, height: 568 } : { width: 1280, height: 800 },
  );
  await textScale(page, 2);
  await page.locator('#username').fill('a b');
  await page.locator('#email').fill('nope');
  await page.locator('#email').blur();
  await expect(page.locator('#email-note .field-error')).toBeVisible();
  await settle(page);
  const out = await page.locator('app-register > div').evaluate((wrap) => {
    const card = wrap.firstElementChild!.getBoundingClientRect();
    const bad: string[] = [];
    for (const n of Array.from(wrap.querySelectorAll('h1, .field-error, .field-error span'))) {
      const box = n.getBoundingClientRect();
      if (box.left < card.left - 0.5 || box.right > card.right + 0.5) bad.push(n.textContent!);
      if (n.scrollWidth > n.clientWidth + 1 && n.clientWidth) bad.push('spills: ' + n.textContent);
    }
    let sideways = 0;
    for (let e: Element | null = wrap; e; e = e.parentElement)
      sideways = Math.max(sideways, e.scrollWidth - e.clientWidth);
    return { bad, sideways };
  });
  expect(out).toEqual({ bad: [], sideways: 0 });
});

test('at 200% text the photo button stays in its card', async ({ page, context }) => {
  test.skip(!phone(page), 'the narrow phone');
  await sweepFixtures(page, 'account');
  await openRoute(page, context, {
    id: 'account',
    path: '/account',
    ready: '.pe-input',
    signedIn: true,
  });
  await page.setViewportSize({ width: 320, height: 568 });
  await textScale(page, 2);
  await settle(page);
  const button = page.locator('.pe-avatar-actions .pe-btn').first();
  const card = (await page.locator('.pe-card', { has: button }).boundingBox())!;
  const box = (await button.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(card.x + card.width);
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
  expect(await contract(page), 'no password field until one is asked for').toEqual([]);
  const windows: string[] = [];
  for (const which of ['username', 'password', 'email', 'delete'] as const) {
    await openWindow(page, which);
    windows.push(...(await contract(page)));
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  expect(windows).toEqual([
    'new-username||username|username',
    'username-password|password|password|current-password',
    'current-password|password|currentPassword|current-password',
    'new-password|password|newPassword|new-password',
    'new-email|email|email|email',
    'email-password|password|currentPassword|current-password',
    'delete-password|password|deletePassword|current-password',
  ]);
});

// MtgEngine#1200: the e-mail example reads as the message under it does, and is never cut.
// DejaVu is the widest face the app is drawn in.
test('the e-mail example is shown whole or not at all', async ({ page, context }) => {
  await openRoute(page, context, { id: 'register', path: '/register', ready: '#email' });
  const email = page.locator('#email');
  await expect(email).toHaveAttribute('placeholder', 'you@example.com');
  const shown: Record<string, boolean> = {};
  for (const width of [320, 375, 1280]) {
    for (const scale of [1, 1.25, 1.5, 1.6, 2] as const) {
      await page.setViewportSize({ width, height: 700 });
      await textScale(page, scale);
      await settle(page);
      const m = await email.evaluate((n: HTMLInputElement) => {
        const drawn = getComputedStyle(n, '::placeholder');
        const ink = document.createElement('canvas').getContext('2d')!;
        ink.font = `${drawn.fontWeight} ${drawn.fontSize} ${drawn.fontFamily}`;
        const box = getComputedStyle(n);
        // From the border box: an input's `clientWidth` is not its padding box here.
        const room = [
          box.borderLeftWidth,
          box.borderRightWidth,
          box.paddingLeft,
          box.paddingRight,
        ].reduce((left, side) => left - parseFloat(side), n.offsetWidth);
        return {
          visible: drawn.color !== 'rgba(0, 0, 0, 0)',
          need: ink.measureText(n.placeholder).width,
          room,
        };
      });
      const where = `${width} px at ${scale}`;
      if (m.visible) expect.soft(m.need, `cut at ${where}`).toBeLessThanOrEqual(m.room);
      shown[where] = m.visible;
    }
  }
  expect(shown['320 px at 1'], 'shown where it fits').toBe(true);
  expect(shown['375 px at 1.5'], 'shown where it fits').toBe(true);
  expect(shown['1280 px at 2'], 'shown where it fits').toBe(true);
});
