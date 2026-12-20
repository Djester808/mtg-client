import { expect, test, type Page } from '@playwright/test';
import { FORUM_POST, forumPost } from './support/forum-post';
import { noUnansweredApi, openRoute } from './support/open-route';
import { settle } from './support/settle';

// The shared confirm dialog's buttons are controls like any other (MtgEngine#541): `--ctl-h`
// tall, 44 px on touch or at phone width and 36 px with a mouse. They were a fixed 44 px, so
// a mouse saw taller buttons here than on every other control. Touch is read from the
// project's `hasTouch`, never from its name. The component is shared, so each caller is
// opened and measured: Delete collection, Delete post and Delete comment.

const json = (body: string) => ({ contentType: 'application/json', body });
type Context = Parameters<typeof openRoute>[1];

/** 44 px on touch or below $bp-phone (640 px), 36 px with a mouse. */
function wantHeight(info: {
  project: { use: { hasTouch?: boolean; viewport?: { width: number } | null } };
}) {
  const { hasTouch, viewport } = info.project.use;
  return hasTouch || (viewport?.width ?? 1280) < 640 ? 44 : 36;
}

async function expectActionHeights(page: Page, want: number) {
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toBeVisible();
  await settle(page);
  const heights = await dialog
    .locator('.confirm-cancel, .confirm-ok')
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
  // Cancel and the confirm button, both, and the same.
  expect(heights).toEqual([want, want]);
}

async function openPost(page: Page, context: Context, post: string) {
  await page.route(`**/api/forum/${FORUM_POST}*`, (r) => r.fulfill(json(post)));
  await page.route('**/api/preferences', (r) => r.fulfill(json('{}')));
  return openRoute(page, context, {
    id: 'forum-post',
    path: `/forum/${FORUM_POST}`,
    ready: '.copy-deck-btn',
    signedIn: true,
  });
}

test('Delete collection: the dialog buttons are control height', async ({
  page,
  context,
}, info) => {
  await openRoute(page, context, {
    id: 'collection-list',
    path: '/collection',
    ready: '[aria-label^="Options for "]',
    signedIn: true,
  });
  // A tap before the page's handlers are bound opens nothing: tap again until the menu is open.
  const item = page.getByRole('menuitem', { name: /Delete/ });
  await expect(async () => {
    await page.locator('[aria-label^="Options for "]').first().click();
    await expect(item).toBeVisible({ timeout: 2000 });
  }).toPass();
  await item.click();
  await expectActionHeights(page, wantHeight(info));
});

test('Delete post: the dialog buttons are control height', async ({ page, context }, info) => {
  const api = await openPost(page, context, forumPost('fixture-planeswalker'));
  await page.getByRole('button', { name: /Delete Post/ }).click();
  await expectActionHeights(page, wantHeight(info));
  noUnansweredApi(api);
});

test('Delete comment: the dialog buttons are control height', async ({ page, context }, info) => {
  const post = JSON.parse(forumPost('stax-enjoyer')) as { comments: unknown[] };
  post.comments = [
    {
      id: 'c0000000-0000-4000-8000-000000000001',
      authorUsername: 'fixture-planeswalker',
      content: 'Rule of law is the best card in the list.',
      createdAt: '2026-06-12T19:00:00Z',
      updatedAt: '2026-06-12T19:00:00Z',
    },
  ];
  await openPost(page, context, JSON.stringify(post));
  await page
    .locator('.comment-actions')
    .getByRole('button', { name: 'Delete', exact: true })
    .click();
  await expectActionHeights(page, wantHeight(info));
});
