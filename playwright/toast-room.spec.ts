import type { Locator, Page } from '@playwright/test';
import { FORUM_POST, forumPost } from './support/forum-post';
import {
  capture,
  expect,
  fonts,
  noCutText,
  noHorizontalScroll,
  openRoute,
  openScreen,
  resize,
  settle,
  test,
  textScale,
} from './support/kit';

// MtgEngine#1066: toast text was a fixed 11 px, and the toast sat on the comment box on a
// computer. It now grows with the reader's text, wraps, and keeps off the field in use and the
// page title.

// The longest sentence the client raises as a toast (the deck page's layout save).
const LONGEST = 'Could not save layout. Allow site storage or free up space and try again.';

/** One touch phone, one sideways phone and one mouse screen run every size. */
const PROJECTS = ['se-375', 'phone-landscape', 'desktop-1280'];

/** Raises the app's own toast through the component's service, which the dev build exposes. */
const raise = (page: Page, text = LONGEST) =>
  page.evaluate((message) => {
    type Container = { toastService: { show(m: string, k: string, ms: number): void } };
    const ng = (window as unknown as { ng: Record<string, (x: unknown) => unknown> }).ng;
    const host = ng['getComponent'](document.querySelector('app-toast-container')) as Container;
    host.toastService.show(message, 'error', 0);
    ng['applyChanges'](host);
  }, text);

test('three toasts on a sideways phone at 200% text stay on the screen', async ({
  page,
  context,
}, info) => {
  test.skip(!PROJECTS.includes(info.project.name), 'the size is set here');
  await page.route('**/api/preferences', (r) => r.fulfill({ json: {} }));
  await openRoute(page, context, {
    id: 'kb',
    path: '/kb',
    ready: 'app-kb .sidebar-item',
    signedIn: true,
  });
  await resize(page, { width: 667, height: 375 });
  await textScale(page, 2);
  for (const text of ['Profile saved', LONGEST, LONGEST]) await raise(page, text);
  await settle(page);
  await capture(page, 'three-667-2x');
  const drawn = page.locator('.toast:not(.is-queued)');
  await expect(drawn).toHaveCount(1);
  const box = (await drawn.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(375);
});

const apart = async (toast: Locator, other: Locator, what: string) => {
  const a = (await toast.boundingBox())!;
  const b = (await other.boundingBox())!;
  const across = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const down = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  expect(across > 0.5 && down > 0.5, `the toast covers ${what}`).toBe(false);
};

for (const [width, height, scale] of [
  [375, 667, 1],
  [375, 667, 2],
  [320, 568, 1],
  [320, 568, 2],
  [1280, 800, 1],
  [1280, 800, 2],
] as const) {
  test(`a long toast stays readable and out of the way at ${width}x${height}, ${scale}x`, async ({
    page,
    context,
  }, info) => {
    test.skip(!PROJECTS.includes(info.project.name), 'the sizes are set here');
    await page.route('**/api/preferences', (r) => r.fulfill({ json: {} }));
    await page.route(`**/api/forum/${FORUM_POST}*`, (r) =>
      r.fulfill({ contentType: 'application/json', body: forumPost() }),
    );
    await fonts(page, 'dejavu');
    await openRoute(page, context, {
      id: 'forum-post',
      path: `/forum/${FORUM_POST}`,
      ready: '.comment-form textarea',
      signedIn: true,
    });
    await resize(page, { width, height });
    await textScale(page, scale);
    const where = `${width}x${height} ${scale}x`;
    const toast = page.locator('.toast');
    const check = async (clearOf: Locator, what: string, picture: string) => {
      await raise(page);
      await expect(toast).toBeVisible();
      await settle(page);
      await capture(page, `${picture}-${width}-${scale}x`);
      await apart(toast, clearOf, what);
      await noCutText(page, '.toast-stack', { where });
      await noHorizontalScroll(page, where);
      const sizes = await toast.evaluate((el) =>
        Array.from(el.querySelectorAll('.toast-msg, .toast-icon, .toast-close'), (part) =>
          parseFloat(getComputedStyle(part).fontSize),
        ),
      );
      expect(Math.min(...sizes), where).toBeGreaterThanOrEqual(12 * scale);
      const close = (await toast.locator('.toast-close').boundingBox())!;
      expect(Math.min(close.width, close.height), where).toBeGreaterThanOrEqual(44);
      expect(close.y, where).toBeGreaterThanOrEqual(0);
      expect(close.y + close.height, where).toBeLessThanOrEqual(height);
      await toast.locator('.toast-close').click();
      await expect(toast).toHaveCount(0);
    };

    // The page as it opens: its title is what must stay readable.
    const title = page.locator('h1');
    await check(title, 'the page title', 'title');

    const box = page.locator('.comment-form textarea');
    await box.focus();
    await check(box, 'the comment box in use', 'comment');
  });
}

test('a binder Build error stays above Undo and clear of Insights and the name', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375');
  await fonts(page, 'dejavu');
  await openScreen(page, context, 'binder');
  await page.getByRole('button', { name: /^View:/ }).click();
  await page
    .getByRole('dialog', { name: 'View', exact: true })
    .getByRole('button', { name: 'Build', exact: true })
    .click();
  await page.locator('.side-list-row').first().waitFor();
  await settle(page);
  await page.evaluate(() => {
    const ng = (window as unknown as { ng: Record<string, (x: unknown) => unknown> }).ng;
    const host = ng['getComponent'](document.querySelector('app-collection-undo')) as {
      username(): string;
      undo: { show(change: object): void };
    };
    host.undo.show({
      kind: 'edit',
      owner: host.username(),
      token: 'edit',
      expires: Date.now() + 60000,
      collections: [location.pathname.split('/').pop()],
    });
    ng['applyChanges'](host);
  });
  const undo = page.locator('.collection-undo-banner');
  await expect(undo).toBeVisible();
  await settle(page);
  await raise(page, 'This card changed. Reload and try again.');
  const toast = page.locator('.toast');
  await expect(toast).toBeVisible();
  await settle(page);
  await capture(page, 'binder-build-error');
  await apart(toast, page.locator('main h1'), 'the binder name');
  await apart(toast, page.getByRole('button', { name: /Insights/ }).first(), 'Insights');
  const box = (await toast.boundingBox())!;
  expect(box.y + box.height).toBeCloseTo((await undo.boundingBox())!.y - 8, 0);
});
