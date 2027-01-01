// MtgEngine#1200: Account & security as rows, each change in a window of its own. The layout
// and the keyboard are checked here, in both fonts, at every width the issue names.
import { expect, type Page } from '@playwright/test';
import {
  test,
  openRoute,
  routeFixtures,
  sweepFixtures,
  fonts,
  textScale,
  resize,
  ctlHeight,
  settle,
  capture,
  noClippedControls,
  noCutText,
  noHorizontalScroll,
  noOverlappingText,
} from './support/kit';

const SESSIONS = [
  [
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36',
    true,
  ],
  [
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
    false,
  ],
].map(([deviceLabel, current], index) => ({
  id: `session-${index}`,
  deviceLabel,
  createdAt: '2026-06-01T10:00:00Z',
  lastUsedAt: '2026-06-14T18:42:00Z',
  expiresAt: '2026-07-14T18:42:00Z',
  current,
}));

const ACCOUNT = {
  id: '00000000-0000-0000-0000-000000000001',
  username: 'fixture-planeswalker',
  email: 'fixture-planeswalker@example.test',
  emailVerified: false,
  createdAt: '2025-03-02T15:00:00Z',
};

const DIALOGS = [
  ['username', '.change-username'],
  ['password', '.change-password'],
  ['email', '.change-email'],
  ['code', '.enter-code'],
  ['delete', '.delete-account'],
] as const;

const SIZES = [
  [375, 667],
  [320, 568],
  [667, 375],
  [768, 1024],
  [1280, 800],
] as const;

test.beforeEach(async ({ page }, info) => {
  test.skip(info.project.name !== 'se-375' && info.project.name !== 'desktop-1280', 'two pointers');
  await routeFixtures(page);
});

async function open(page: Page, context: Parameters<typeof openRoute>[1], path = '') {
  await sweepFixtures(page, 'security');
  await page.route('**/api/account', (r) => r.fulfill({ json: ACCOUNT }));
  await page.route('**/api/account/sessions', (r) => r.fulfill({ json: SESSIONS }));
  await openRoute(page, context, {
    id: 'security',
    path: '/account/security' + path,
    ready: '#deck-privacy',
    signedIn: true,
  });
}

async function fits(page: Page, what: string, scope: string) {
  await settle(page);
  await capture(page, what);
  await noHorizontalScroll(page, what);
  await noCutText(page, scope, { where: what });
  await noOverlappingText(page, scope, { where: what });
  await noClippedControls(page, scope, { where: what });
}

for (const face of ['dejavu', 'system'] as const)
  for (const scale of [100, 200] as const)
    test(`the page and its windows fit, ${face} at ${scale}%`, async ({ page, context }, info) => {
      test.slow();
      const phone = info.project.name === 'se-375';
      await fonts(page, face);
      await open(page, context);
      if (scale === 200) await textScale(page, 2);
      for (const [width, height] of SIZES) {
        if (phone !== width < 700) continue;
        await resize(page, { width, height });
        await fits(page, `security-${face}-${scale}-${width}x${height}`, '.account-security');
        for (const [name, button] of DIALOGS) {
          await page.locator(button).press('Enter');
          const dialog = page.getByRole('dialog');
          await expect(dialog).toBeVisible();
          await fits(page, `${name}-${face}-${scale}-${width}x${height}`, '[role=dialog]');
          await page.keyboard.press('Escape');
          await expect(dialog).toHaveCount(0);
          await expect(page.locator(button), 'focus goes back').toBeFocused();
          // The window's history entry is given back a moment later.
          await page.waitForFunction(() => !history.state?.accountDialog);
        }
      }
    });

test('every control of the page and the windows is a full target', async ({
  page,
  context,
}, info) => {
  await open(page, context);
  const target = ctlHeight(info.project.use.hasTouch, page.viewportSize()!.width);
  const short = async (scope: string) =>
    page
      .locator(scope)
      .evaluateAll(
        (nodes, min) =>
          nodes
            .filter((n) => n.getBoundingClientRect().height < min - 0.5)
            .map((n) => `${n.className} ${n.getBoundingClientRect().height}`),
        target,
      );
  expect(await short('.account-page section button, .account-page section a')).toEqual([]);
  for (const [, button] of DIALOGS) {
    await page.locator(button).click();
    // The window grows in; it is measured once it stands still.
    await settle(page);
    expect(await short('[role=dialog] button, [role=dialog] input')).toEqual([]);
    await page.keyboard.press('Escape');
  }
});

test('a window keeps the keyboard, empties on close and closes on Back', async ({
  page,
  context,
}) => {
  await open(page, context);
  await page.locator('.change-password').press('Enter');
  await expect(page.locator('#current-password'), 'starts at the first field').toBeFocused();
  await page.keyboard.type('fixture-only-1');
  await page.keyboard.press('Tab');
  await expect(page.locator('#new-password')).toBeFocused();
  // Cancel, the button, Close, then the first field again: Tab never leaves the window.
  for (let i = 0; i < 4; i++) await page.keyboard.press('Tab');
  await expect(page.locator('#current-password')).toBeFocused();
  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(/\/account\/security$/);
  await expect(page.locator('.change-password')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#current-password'), 'the password is gone').toHaveValue('');
});

test('a window keeps the steps: 16 between blocks, 6 under a label, 8 between buttons', async ({
  page,
  context,
}) => {
  await open(page, context);
  await page.locator('.change-password').click();
  await settle(page);
  const gaps = await page.getByRole('dialog').evaluate((dialog) => {
    const box = (selector: string) => dialog.querySelector(selector)!.getBoundingClientRect();
    const round = Math.round;
    return {
      leadToLabel: round(box('label[for=current-password]').top - box('.account-lead').bottom),
      labelToField: round(box('#current-password').top - box('label[for=current-password]').bottom),
      fieldToLabel: round(box('label[for=new-password]').top - box('#current-password').bottom),
      betweenButtons: round(box('.account-submit').left - box('.account-cancel').right),
    };
  });
  expect(gaps).toEqual({ leadToLabel: 16, labelToField: 6, fieldToLabel: 16, betweenButtons: 8 });
});

test('a press with nothing typed marks the first field and sends nothing', async ({
  page,
  context,
}) => {
  await open(page, context);
  await page.locator('.change-password').click();
  await page.getByRole('button', { name: 'Change password', exact: true }).last().click();
  await expect(page.locator('#current-password')).toBeFocused();
  await expect(page.locator('#current-password')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#current-password-note [role=alert]')).toHaveText(
    'Enter your current password.',
  );
});

test('the banner link lands on the code row', async ({ page, context }) => {
  await open(page, context, '#email-verification');
  await expect(page.locator('.enter-code')).toBeFocused();
  await expect(page.locator('.enter-code')).toBeInViewport();
});
