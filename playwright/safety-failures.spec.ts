import type { Page } from '@playwright/test';
import { FORUM_POST, forumPost } from './support/forum-post';
import {
  capture,
  expect,
  fonts,
  noCutText,
  noHorizontalScroll,
  openRoute,
  test,
  textScale,
} from './support/kit';

// MtgEngine#1059: a hide or report the server refused said "check your connection". It now says
// the server's reason. The longest reasons must fit the toast and the dialog on the smallest
// phones at 200% text, be said once, and leave focus on the control that was used.

// The longest sentence the API sends for these, and the longest the client writes itself.
const LIMIT = 'Too many requests. Try again in 86400 seconds.';
const OFFLINE = 'That did not go through. Check your connection and try again.';

const refuse = (page: Page, url: string) =>
  page.route(url, (r) =>
    r.fulfill({ status: 429, contentType: 'application/problem+json', json: { detail: LIMIT } }),
  );

for (const size of [
  { width: 375, height: 667 },
  { width: 320, height: 568 },
]) {
  test(`a refused hide and report say why at ${size.width}x${size.height}, 200% text`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'se-375', 'the sizes are set here, so one project is enough');
    await page.setViewportSize(size);
    const post = JSON.parse(forumPost()) as { comments: unknown[] };
    post.comments = [
      {
        id: 'c1',
        authorUsername: 'mono-green-mike',
        content: 'Orb into Static is the whole plan.',
        createdAt: '2026-06-12T19:00:00Z',
        updatedAt: '2026-06-12T19:00:00Z',
      },
    ];
    await page.route('**/api/preferences', (r) => r.fulfill({ json: {} }));
    await page.route(`**/api/forum/${FORUM_POST}*`, (r) => r.fulfill({ json: post }));
    await refuse(page, '**/api/safety/hidden/Comment/c1');
    await refuse(page, '**/api/safety/reports');
    await fonts(page, 'dejavu');
    await openRoute(page, context, {
      id: 'forum-post',
      path: `/forum/${FORUM_POST}`,
      ready: '.comment-menu .content-menu-btn',
      signedIn: true,
    });
    await textScale(page, 2);

    const trigger = page.locator('.comment-menu .content-menu-btn');
    const toasts = page.locator('.toast');
    const hide = async () => {
      await trigger.click();
      await page.getByRole('menuitem', { name: 'Hide this comment' }).click();
    };
    const toastSays = async (text: string, picture: string) => {
      await expect(toasts.first()).toBeVisible();
      await capture(page, `${picture}-${size.width}`);
      await expect(toasts).toHaveText([new RegExp(text)]);
      await noCutText(page, '.toast-stack', { where: picture });
      await noHorizontalScroll(page, picture);
      const box = (await toasts.boundingBox())!;
      expect(box.x, 'toast left edge').toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, 'toast right edge').toBeLessThanOrEqual(size.width);
      expect(box.y + box.height, 'toast bottom').toBeLessThanOrEqual(size.height);
      await expect(trigger).toBeFocused();
    };

    // The report first: the lost connection at the end puts the app's offline line up.
    await trigger.click();
    await page.getByRole('menuitem', { name: 'Report comment' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByText('Spam', { exact: true }).click();
    const send = dialog.getByRole('button', { name: 'Send report' });
    await send.focus();
    await page.keyboard.press('Enter');
    const alert = dialog.getByRole('alert');
    await expect(alert).toBeVisible();
    await capture(page, `report-limit-${size.width}`);
    await expect(alert).toHaveText(LIMIT);
    await expect.soft(send).toBeFocused();
    await noCutText(page, '.report-error', { where: 'report' });
    await noHorizontalScroll(page, 'report');
    const line = (await alert.boundingBox())!;
    const body = (await dialog.locator('.report-body').boundingBox())!;
    expect.soft(line.y, 'reason below the top of the body').toBeGreaterThanOrEqual(body.y - 0.5);
    expect
      .soft(line.y + line.height, 'reason above the foot of the body')
      .toBeLessThanOrEqual(body.y + body.height + 0.5);
    const button = (await send.boundingBox())!;
    // Its 2px ring sits 2px outside it, so 4px of body stays under the button.
    expect
      .soft(button.y + button.height, 'the focused button and its ring')
      .toBeLessThanOrEqual(body.y + body.height - 4);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    await hide();
    await toastSays(LIMIT, 'hide-limit');
    // Again with the server gone: the new reason replaces the old one.
    await page.route('**/api/safety/hidden/Comment/c1', (r) => r.abort());
    await hide();
    await expect(toasts).toHaveText([new RegExp(OFFLINE)]);
    await toastSays(OFFLINE, 'hide-offline');
  });
}
