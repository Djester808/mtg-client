// MtgEngine#1200 step A: sign in, create account, reset password and the window titles. One
// purple button, nothing moves when an error comes, Sign in stays on the first screen also with
// the keyboard up, Tab keeps its order, and the terms open in a window. No request leaves the
// test: a route answers, and no real password is typed.
import { type Page } from '@playwright/test';
import {
  test,
  expect,
  fonts,
  textScale,
  resize,
  noHorizontalScroll,
  capture,
  openDialog,
  openScreen,
  routeFixtures,
  sweepFixtures,
} from './support/kit';
import { openRoute } from './support/open-route';
import { ROUTES } from './routes';

const route = (id: string) => ROUTES.find((r) => r.id === id)!;
const RECOVER = { id: 'recover', path: '/recover-account', ready: 'app-account-recovery h1' };

test.beforeEach(async ({ page }, info) => {
  test.skip(
    !['se-375', 'desktop-1280', 'phone-landscape', 'fold-344'].includes(info.project.name),
    'the sign-in pages at two phones, a phone held sideways and a desktop',
  );
  await fonts(page, 'dejavu');
});

const refuseLogin = (page: Page) =>
  page.route('**/api/auth/login', (r) =>
    r.fulfill({
      status: 401,
      contentType: 'application/problem+json',
      json: { status: 401, title: 'Unauthorized', detail: 'Invalid credentials.' },
    }),
  );

/** Every drawn button or link in the page and its top bar that is filled with the accent. */
const purple = (page: Page) =>
  page.evaluate(() => {
    const probe = document.createElement('i');
    probe.style.color = 'var(--accent)';
    document.body.append(probe);
    const accent = getComputedStyle(probe).color;
    probe.remove();
    return (
      Array.from(document.querySelectorAll<HTMLElement>('button, a'))
        .filter((n) => n.getClientRects().length > 0 && n.checkVisibility())
        // The skip link waits above the screen until Tab reaches it.
        .filter((n) => n.getBoundingClientRect().bottom > 0)
        .filter((n) => getComputedStyle(n).backgroundColor === accent)
        .map((n) => n.textContent!.trim() || n.getAttribute('aria-label'))
    );
  });

const boxOf = async (page: Page, selector: string) =>
  (await page.locator(selector).first().boundingBox())!;

async function buttonOnFirstScreen(page: Page, when: string) {
  const button = await boxOf(page, 'app-login .submit-btn');
  expect(button.y + button.height, `${when}: Sign in ends inside the screen`).toBeLessThanOrEqual(
    page.viewportSize()!.height,
  );
  await expect(page.locator('app-login .submit-btn'), when).toBeInViewport({ ratio: 1 });
}

test('sign in: the button is on the first screen, also with the keyboard up and an error', async ({
  page,
  context,
}, info) => {
  await openRoute(page, context, route('login'));
  await refuseLogin(page);
  const heights = info.project.name === 'se-375' ? [667, 407] : [page.viewportSize()!.height];
  for (const height of heights) {
    await resize(page, { width: page.viewportSize()!.width, height });
    await page.reload();
    await page.locator('.intro-skip').press('Enter');
    await expect(page.locator('.brand-intro')).toHaveCount(0);
    // Held sideways the screen is 375 high: the page scrolls there, as every page does.
    if (info.project.name !== 'phone-landscape') await buttonOnFirstScreen(page, `${height} empty`);
    await page.locator('#username').fill('nissa_revane');
    await page.locator('#password').fill('fixture-only-1');
    await page.locator('#password').press('Enter');
    await expect(page.locator('#password-note')).toHaveText('That username or password is wrong.');
    if (info.project.name !== 'phone-landscape') await buttonOnFirstScreen(page, `${height} error`);
    await capture(page, `signin-error-${height}`);
  }
});

/** The height of the space between the bottom of one part and the top of the next. */
const gap = async (page: Page, above: string, below: string) => {
  const a = await boxOf(page, above);
  return Math.round((await boxOf(page, below)).y - (a.y + a.height));
};

test('sign in: no empty row, a message stands 8 px under its field', async ({ page, context }) => {
  await openRoute(page, context, route('login'));
  await page.waitForFunction(() => document.getAnimations().length === 0);
  await refuseLogin(page);
  const step = page.viewportSize()!.height <= 540 ? 12 : 16;
  const nextLabel = 'label[for="password"]';
  expect(await gap(page, 'label[for="username"]', '#username'), 'label to field').toBe(6);
  expect(await gap(page, '#username', nextLabel), 'field to field').toBe(step);
  expect(await gap(page, '#password', '.auth-split'), 'field to the next row').toBe(step);
  expect(await gap(page, '.auth-split', 'app-login .submit-btn'), 'row to button').toBe(step);
  await page.locator('app-login .submit-btn').click();
  await expect(page.locator('#username-note')).toHaveText('Enter your email or username.');
  await expect(page.locator('#password-note')).toHaveText('Enter your password.');
  await expect(page.locator('#username'), 'focus goes to the first one').toBeFocused();
  await expect(page.locator('#username')).toHaveAttribute('aria-invalid', 'true');
  expect(await gap(page, '#username', '#username-note'), 'field to message').toBe(8);
  expect(await gap(page, '#username-note', nextLabel), 'message to the next field').toBe(step);
  await page.locator('#username').fill('nissa_revane');
  await page.locator('#password').fill('fixture-only-1');
  await page.locator('#password').press('Enter');
  await expect(page.locator('#password-note')).toHaveText('That username or password is wrong.');
  await expect(page.locator('#password')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#password')).toHaveAttribute('aria-describedby', 'password-note');
  expect(await gap(page, '#password', '#password-note'), 'field to message').toBe(8);
});

test('reset password: a step before each main button', async ({ page, context }) => {
  await page.route('**/api/auth/password/forgot', (r) => r.fulfill({ status: 204 }));
  await openRoute(page, context, RECOVER);
  await page.waitForFunction(() => document.getAnimations().length === 0);
  const step = page.viewportSize()!.height <= 540 ? 12 : 16;
  expect(await gap(page, '#recovery-email', '.submit-btn'), 'field to button').toBe(step);
  await page.locator('#recovery-email').fill('nissa@example.test');
  await page.locator('#recovery-email').press('Enter');
  await expect(page.locator('#reset-code')).toBeVisible();
  expect(await gap(page, '#reset-password-note', 'form ~ form .submit-btn'), 'hint to button').toBe(
    step,
  );
});

for (const screen of ['login', 'register', 'recover'] as const)
  test(`${screen}: no connection is said over the main button, with a next step`, async ({
    page,
    context,
  }) => {
    await openRoute(page, context, screen === 'recover' ? RECOVER : route(screen));
    await page.route('**/api/auth/**', (r) => r.abort('internetdisconnected'));
    if (screen === 'login') {
      await page.locator('#username').fill('nissa_revane');
      await page.locator('#password').fill('fixture-only-1');
      await page.locator('#password').press('Enter');
    } else if (screen === 'register') {
      await page.locator('#username').fill('nissa_revane');
      await page.locator('#email').fill('nissa@example.test');
      await page.locator('#password').fill('fixture-only-1');
      await page.locator('#confirmPassword').fill('fixture-only-1');
      await page.locator('[formcontrolname="acceptedTerms"]').check();
      await page.locator('#confirmPassword').press('Enter');
    } else {
      await page.locator('#recovery-email').fill('nissa@example.test');
      await page.locator('#recovery-email').press('Enter');
    }
    await expect(page.locator('#form-note')).toHaveText(
      'Cannot reach the server. Try again in a moment.',
    );
    const step = page.viewportSize()!.height <= 540 ? 12 : 16;
    expect(await gap(page, '#form-note', '.submit-btn'), 'message to button').toBe(step);
    await capture(page, `${screen}-offline`);
  });

test('create account on a phone: the link to Sign in stands whole', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375', '375 × 667');
  for (const face of ['dejavu', 'system'] as const) {
    await fonts(page, face);
    await openRoute(page, context, route('register'));
    await page.waitForFunction(() => document.getAnimations().length === 0);
    const bottom = await page.evaluate(() => {
      const words = document.createRange();
      words.selectNodeContents(document.querySelector('app-register .auth-link a')!);
      return words.getBoundingClientRect().bottom;
    });
    expect(bottom, face).toBeLessThanOrEqual(667);
  }
});

test('create account: an error takes its hint’s row, so the fields under it stay', async ({
  page,
  context,
}) => {
  await openRoute(page, context, route('register'));
  const parts = ['#username', '#email', '#password', '#confirmPassword'];
  // The place under the heading, so that focus scrolling the page moves nothing here.
  const inPage = () =>
    page.evaluate((list) => {
      const top = document.querySelector('app-register h1')!.getBoundingClientRect().top;
      return list.map((s) =>
        Math.round(document.querySelector(s)!.getBoundingClientRect().top - top),
      );
    }, parts);
  await page.waitForFunction(() => document.getAnimations().length === 0);
  const before = await inPage();
  await page.locator('app-register .submit-btn').click();
  await expect(page.locator('#username-note')).toHaveText(
    'Use 3–32 letters, numbers or underscores.',
  );
  await expect(page.locator('#confirmPassword-note')).toHaveText('Enter the password again.');
  await expect(page.locator('#terms-note')).toHaveText('Accept the terms to create an account.');
  await expect(page.locator('#username')).toBeFocused();
  expect(await inPage()).toEqual(before);
  await capture(page, 'create-errors');
});

for (const screen of ['login', 'register', 'recover'] as const)
  test(`${screen}: one purple button, the top bar's Create Account is quiet`, async ({
    page,
    context,
  }) => {
    await openRoute(page, context, screen === 'recover' ? RECOVER : route(screen));
    expect(await purple(page)).toHaveLength(1);
    await noHorizontalScroll(page, screen);
  });

test('the fields keep their names, types and autocomplete', async ({ page, context }) => {
  await openRoute(page, context, route('login'));
  const attrs = (ids: string[]) =>
    page.evaluate(
      (list) =>
        list.map((id) => {
          const n = document.getElementById(id) as HTMLInputElement;
          return [n.id, n.name, n.type, n.autocomplete, n.getAttribute('formcontrolname')];
        }),
      ids,
    );
  // No name attribute, as before: account-fields.spec.ts holds what a password manager reads.
  expect(await attrs(['username', 'password'])).toEqual([
    ['username', '', 'text', 'username', 'username'],
    ['password', '', 'password', 'current-password', 'password'],
  ]);
  await openRoute(page, context, route('register'));
  expect(await attrs(['username', 'email', 'password', 'confirmPassword'])).toEqual([
    ['username', '', 'text', 'username', 'username'],
    ['email', '', 'email', 'email', 'email'],
    ['password', '', 'password', 'new-password', 'password'],
    ['confirmPassword', '', 'password', 'new-password', 'confirmPassword'],
  ]);
});

/** What Tab stops on, from the page's heading down. */
async function tabStops(page: Page, count: number) {
  await page
    .locator('h1')
    .first()
    .evaluate((n: HTMLElement) => {
      n.tabIndex = -1;
      n.focus();
    });
  const stops: string[] = [];
  for (let i = 0; i < count; i++) {
    await page.keyboard.press('Tab');
    stops.push(
      await page.evaluate(() => {
        const n = document.activeElement as HTMLInputElement;
        return n.id || n.getAttribute('formcontrolname') || n.textContent!.trim();
      }),
    );
  }
  return stops;
}

test('Tab goes down the form, Forgot password after the password', async ({ page, context }) => {
  await openRoute(page, context, route('login'));
  expect(await tabStops(page, 6)).toEqual([
    'username',
    'password',
    'rememberMe',
    'Forgot password?',
    'Sign in',
    'Create one',
  ]);
  await openRoute(page, context, route('register'));
  expect(await tabStops(page, 8)).toEqual([
    'username',
    'email',
    'password',
    'confirmPassword',
    'acceptedTerms',
    'Read the terms',
    'Create account',
    'Sign in',
  ]);
});

test('the terms open in a window; Escape and Back close it and focus returns', async ({
  page,
  context,
}) => {
  await openRoute(page, context, route('register'));
  await page.locator('#username').fill('nissa_revane');
  const opener = page.getByRole('button', { name: 'Read the terms' });
  const dialog = page.getByRole('dialog', { name: 'Terms of use' });

  await opener.focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(dialog.locator(':focus'), 'Tab stays inside').toHaveCount(1);
  await expect(dialog).toContainText('Keep your password to yourself.');
  await capture(page, 'terms');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  await page.goBack();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\/register$/);
  await expect(page.locator('#username'), 'what was typed stays').toHaveValue('nissa_revane');
  await expect(opener).toBeFocused();

  await page.keyboard.press('Enter');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toHaveCount(0);
});

test('saving keeps the button as wide, and sends once', async ({ page, context }) => {
  await openRoute(page, context, route('login'));
  let sent = 0;
  await page.route('**/api/auth/login', () => {
    sent++;
  });
  const button = page.locator('app-login .submit-btn');
  const width = (await boxOf(page, 'app-login .submit-btn')).width;
  await page.locator('#username').fill('nissa_revane');
  await page.locator('#password').fill('fixture-only-1');
  await page.locator('#password').press('Enter');
  await expect(button).toHaveClass(/is-loading/);
  await expect(button).toHaveAccessibleName('Signing in');
  expect((await boxOf(page, 'app-login .submit-btn')).width).toBe(width);
  await expect(page.locator('#password')).toHaveAttribute('readonly', '');
  await page.locator('#password').press('Enter');
  expect(sent).toBe(1);
  await capture(page, 'signin-saving');
});

test('200% text: no sideways scroll and no cut button word', async ({ page, context }) => {
  for (const screen of ['login', 'register', 'recover'] as const) {
    await openRoute(page, context, screen === 'recover' ? RECOVER : route(screen));
    await textScale(page, 2);
    await noHorizontalScroll(page, `${screen} at 200%`);
    const button = page.locator('.submit-btn').first();
    expect(
      await button.evaluate((n) => n.scrollWidth - n.clientWidth),
      `${screen}: the button holds its words`,
    ).toBeLessThanOrEqual(0);
    await capture(page, `${screen}-200`);
  }
});

test('window titles are in normal words', async ({ page, context }, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'phone and desktop');
  await routeFixtures(page);
  await openScreen(page, context, 'decks');
  await openDialog(page, 'New Deck');
  const title = page.locator('#create-deck-title');
  await expect(title).toHaveText('New deck');
  await expect(title).toHaveCSS('text-transform', 'none');
  await expect(title).toHaveCSS('letter-spacing', 'normal');
});

test('account pages: one column, sentence case, tabs at the same place', async ({
  page,
  context,
}, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'phone and desktop');
  await routeFixtures(page);
  await sweepFixtures(page, 'security');
  await sweepFixtures(page, 'account');
  const seen: string[] = [];
  for (const [path, ready] of [
    ['/account', 'app-profile-edit .pe-title'],
    ['/account/security', 'app-account-security h1'],
    ['/settings', 'app-settings h1'],
  ]) {
    await openRoute(page, context, { id: path, path, ready, signedIn: true });
    const tabs = await boxOf(page, 'app-account-nav nav');
    expect(tabs.width, `${path}: the column`).toBeLessThanOrEqual(640);
    seen.push(`${Math.round(tabs.x)},${Math.round(tabs.y)},${Math.round(tabs.width)}`);
    const words = await page
      .locator('app-account-nav a, main h1, main h2, main h3')
      .evaluateAll((list) =>
        list.map((n) => {
          const s = getComputedStyle(n);
          return `${s.textTransform} ${s.letterSpacing}`;
        }),
      );
    expect(words.length, path).toBeGreaterThan(3);
    expect(new Set(words), `${path}: no capitals, no spacing`).toEqual(new Set(['none normal']));
    await noHorizontalScroll(page, path);
    await capture(page, path.replace(/\//g, '') + '-page');
  }
  expect(new Set(seen).size, `tabs: ${seen.join(' | ')}`).toBe(1);
});

for (const screen of ['login', 'register', 'recover'] as const)
  test(`${screen}: on a desktop the card keeps its place when a message appears`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'the card is on a desktop');
    await openRoute(page, context, screen === 'recover' ? RECOVER : route(screen));
    for (const size of [
      { width: 1280, height: 800 },
      { width: 1920, height: 1080 },
    ]) {
      await resize(page, size);
      await page.reload();
      await page.locator('.intro-skip').press('Enter');
      await expect(page.locator('.brand-intro')).toHaveCount(0);
      // The sketch's card: 384 px wide, 9 % of the screen's height under the bar.
      const placed = async () => {
        const card = await boxOf(page, '.auth-card');
        const from = card.y - (await boxOf(page, '.auth-page')).y;
        return [Math.round(card.width), Math.round(from)];
      };
      const want = [384, Math.round(Math.max(24, size.height * 0.09))];
      await expect.poll(placed, `${size.height} empty`).toEqual(want);
      await page.locator('.submit-btn').click();
      await expect(page.locator('.auth-error').first()).toBeVisible();
      await expect.poll(placed, `${size.height} with a message`).toEqual(want);
    }
  });
