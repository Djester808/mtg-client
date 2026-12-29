// A comment that fails to post is not lost (MtgEngine#1090): the text stays through a 500 and a
// dropped connection, Post is busy while it is on its way, and the retry posts it once.
import type { Page, Route } from '@playwright/test';
import { capture, ctlHeight, expect, openRoute, test, textScale } from './support/kit';

const FORUM_POST = 'f0000000-0000-4000-8000-000000000001';
const TEXT = 'Cut two lands for more card draw, and try Rhystic Study.';
const EDITED = 'Rule of law is the best card in the list, by a long way.';
const json = (body: unknown) => ({
  contentType: 'application/json',
  body: JSON.stringify(body),
});
const comment = (id: string, content: string) => ({
  id,
  authorUsername: 'fixture-planeswalker',
  content,
  createdAt: '2026-06-12T19:00:00Z',
  updatedAt: '2026-06-12T19:00:00Z',
});
const post = {
  id: FORUM_POST,
  deckId: 'd0000000-0000-4000-8000-000000000101',
  authorUsername: 'stax-enjoyer',
  deckName: 'Orb and Chill',
  deckCoverUri: null,
  deckFormat: 'commander',
  commanderOracleId: null,
  commanderImageUri: null,
  commanderName: null,
  description: 'Prison that actually wins.',
  colorIdentity: ['W', 'U'],
  publishedAt: '2026-06-12T18:00:00Z',
  updatedAt: '2026-06-12T18:00:00Z',
  cards: [],
  comments: [comment('c1', 'Rule of law is the best card in the list.')],
};

test.beforeEach(({}, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'phone and desktop');
});

/** Holds each request until the test answers it. */
async function holdRequests(page: Page, url: string, method: string) {
  const held: Route[] = [];
  await page.route(url, (r) =>
    r.request().method() === method ? void held.push(r) : r.fallback(),
  );
  return async (n: number) => {
    await expect.poll(() => held.length).toBe(n);
    return held[n - 1];
  };
}

/** The pictures the review looks at: each width, then twice the text size. */
async function pictures(page: Page, name: string, form: string, phone: boolean) {
  if (!process.env['CAPTURE_DIR']) return;
  const sizes = phone
    ? [
        { width: 375, height: 667 },
        { width: 320, height: 568 },
      ]
    : [{ width: 1280, height: 800 }];
  for (const size of sizes) {
    await page.setViewportSize(size);
    for (const scale of [1, 2] as const) {
      await textScale(page, scale);
      await page.locator(form).evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await capture(page, `${name}-${size.width}-${scale * 100}`);
    }
  }
  await textScale(page, 1);
  await page.setViewportSize(sizes[0]);
}

async function open(page: Page, context: Parameters<typeof openRoute>[1]) {
  await page.route(`**/api/forum/${FORUM_POST}*`, (r) => r.fulfill(json(post)));
  await page.route('**/api/preferences', (r) => r.fulfill(json({})));
  await openRoute(page, context, {
    id: 'forum-post',
    path: `/forum/${FORUM_POST}`,
    ready: '.comment-form',
    signedIn: true,
  });
}

test('a comment survives a 500 and a dropped connection, then posts once', async ({
  page,
  context,
}, info) => {
  await open(page, context);
  const next = await holdRequests(page, `**/api/forum/${FORUM_POST}/comments`, 'POST');
  const phone = info.project.name === 'se-375';
  const box = page.locator('.comment-form textarea');
  const button = page.locator('.comment-form button');

  const want = ctlHeight(info.project.use.hasTouch, info.project.use.viewport?.width ?? 1280);
  expect((await button.boundingBox())!.height, 'Post').toBe(want);
  await box.fill(TEXT);
  await button.focus();
  await page.keyboard.press('Enter');
  const first = await next(1);
  await expect(button).toHaveText('Posting…');
  await expect(button).toHaveAttribute('aria-busy', 'true');
  await expect(button).toHaveCSS('opacity', '1');
  await expect(box).toHaveValue(TEXT);
  await page.keyboard.press('Enter');
  await button.click({ force: true });
  await pictures(page, 'busy', '.comment-form', phone);

  await first.fulfill({ status: 500, body: '' });
  await expect(button).toHaveText('Post Comment');
  await expect(box).toHaveValue(TEXT);
  await pictures(page, 'failed', '.comment-form', phone);

  await button.click();
  await (await next(2)).abort('internetdisconnected');
  await expect(button).toHaveText('Post Comment');
  await expect(box).toHaveValue(TEXT);
  await expect(button).toBeFocused();
  await pictures(page, 'offline', '.comment-form', phone);

  await button.click();
  const third = await next(3);
  expect(third.request().postDataJSON()).toEqual({ content: TEXT });
  await third.fulfill(json(comment('c2', TEXT)));
  await expect(box).toHaveValue('');
  await expect(page.locator('.comment-body').filter({ hasText: TEXT })).toHaveCount(1);
  await expect(button).toHaveAttribute('aria-disabled', 'true');
});

test('an edited comment survives a failure and saves on the retry', async ({
  page,
  context,
}, info) => {
  await open(page, context);
  const next = await holdRequests(page, `**/api/forum/${FORUM_POST}/comments/c1`, 'PUT');
  const phone = info.project.name === 'se-375';
  const edit = page.locator('.comment-actions').getByRole('button', { name: 'Edit' });
  const box = page.locator('.comment-edit textarea');
  const save = page.locator('.comment-edit .comment-submit-btn');

  await edit.click();
  const want = ctlHeight(info.project.use.hasTouch, info.project.use.viewport?.width ?? 1280);
  for (const b of [save, page.locator('.comment-edit .comment-cancel-btn')])
    expect((await b.boundingBox())!.height, 'Save and Cancel').toBe(want);
  await box.fill(EDITED);
  await save.click();
  const first = await next(1);
  await expect(save).toHaveText('Saving…');
  await expect(box).toHaveValue(EDITED);
  await pictures(page, 'edit-busy', '.comment-edit', phone);

  await first.fulfill({ status: 500, body: '' });
  await expect(save).toHaveText('Save');
  await expect(box).toHaveValue(EDITED);
  await pictures(page, 'edit-failed', '.comment-edit', phone);

  await save.click();
  await (await next(2)).fulfill(json(comment('c1', EDITED)));
  await expect(box).toHaveCount(0);
  await expect(page.locator('.comment-body')).toHaveText(EDITED);
  await expect(edit).toBeFocused();
});
