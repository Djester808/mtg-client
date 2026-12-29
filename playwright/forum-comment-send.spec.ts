// A comment that fails to post is not lost (MtgEngine#1090): the text stays through a 500 and a
// dropped connection, Post is busy while it is on its way, and the retry posts it once.
import type { Page, Route } from '@playwright/test';
import {
  capture,
  ctlHeight,
  expect,
  noClippedControls,
  noCutText,
  openRoute,
  test,
  textScale,
} from './support/kit';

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
  const projects = ['se-375', 'phone-landscape', 'desktop-1280'];
  test.skip(!projects.includes(info.project.name), 'phone, landscape and desktop');
});

test('at twice the text size no button is cut, and saving does not move the row', async ({
  page,
  context,
}, info) => {
  const full = {
    ...post,
    comments: Array.from({ length: 50 }, (_, i) => comment(`c${i + 1}`, `Comment ${i + 1}`)),
  };
  await open(page, context, full);
  await holdRequests(page, `**/api/forum/${FORUM_POST}/comments/c1`, 'PUT');
  const phone = info.project.name === 'se-375';
  const sizes = phone
    ? [
        { width: 320, height: 568 },
        { width: 375, height: 667 },
      ]
    : [info.project.use.viewport!];
  const more = page.getByRole('button', { name: 'Load more comments' });
  const save = page.locator('.comment-edit .comment-submit-btn');
  const cancel = page.locator('.comment-edit .comment-cancel-btn');
  const boxes = async () => [(await save.boundingBox())!, (await cancel.boundingBox())!];

  await page.locator('.comment-actions').first().getByRole('button', { name: 'Edit' }).click();
  for (const size of sizes) {
    await page.setViewportSize(size);
    await textScale(page, 2);
    const where = `${size.width} at 200%`;
    await noCutText(page, '.comments-block .comment-form', { where });
    await noCutText(page, '.comments-block .comment-edit-actions', { where });
    await noClippedControls(page, '.detail-content');
    const cut = await page.locator('.detail-content button:visible').evaluateAll((all) =>
      all
        .filter((b) => {
          const r = b.getBoundingClientRect();
          const column = b.closest('.panel-block')?.getBoundingClientRect();
          return (
            b.matches('[class*="comment-"]') &&
            (b.scrollWidth > b.clientWidth || (!!column && r.right > column.right))
          );
        })
        .map((b) => b.textContent!.trim()),
    );
    expect(cut, where).toEqual([]);
    const form = (await page.locator('.comment-form').boundingBox())!;
    const load = (await more.boundingBox())!;
    expect(Math.round(form.y - load.y - load.height), `gap, ${where}`).toBe(8);
    await more.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await capture(page, `load-more-${size.width}-200`);
  }

  // A row that wraps does not, and one that does not wrap stretches both to the taller: each
  // button is measured at its own height.
  await page.locator('.comment-edit-actions').evaluate((el) => (el.style.alignItems = 'start'));
  const before = await boxes();
  expect(before[1].height, 'Cancel as tall as Save').toBe(before[0].height);
  await save.click();
  await expect(save).toHaveAttribute('aria-busy', 'true');
  const after = await boxes();
  expect(after.map((b) => [b.width, b.height])).toEqual(before.map((b) => [b.width, b.height]));
  expect(after[1].y - after[0].y, 'Cancel stays put').toBe(before[1].y - before[0].y);
  await capture(page, 'edit-saving-row-200');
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
    : [page.viewportSize()!];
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

async function open(page: Page, context: Parameters<typeof openRoute>[1], body = post) {
  await page.route(`**/api/forum/${FORUM_POST}*`, (r) => r.fulfill(json(body)));
  await page.route('**/api/preferences', (r) => r.fulfill(json({})));
  await openRoute(page, context, {
    id: 'forum-post',
    path: `/forum/${FORUM_POST}`,
    ready: '.comment-form',
    signedIn: true,
  });
}

test('after a reload, an unanswered comment warns and an older edit is not put back', async ({
  page,
  context,
}, info) => {
  await open(page, context);
  const next = await holdRequests(page, `**/api/forum/${FORUM_POST}/comments`, 'POST');
  const phone = info.project.name === 'se-375';
  const box = page.locator('.comment-form textarea');
  const line = page.locator('.comment-form [role="status"]');
  const editor = page.locator('.comment-edit textarea');
  const edit = page.locator('.comment-actions').first().getByRole('button', { name: 'Edit' });

  await box.fill(TEXT);
  await page.locator('.comment-form button').click();
  await next(1);
  await edit.click();
  await editor.fill(EDITED);
  const changed = { ...post, comments: [comment('c1', 'Changed on another device.')] };
  await page.route(`**/api/forum/${FORUM_POST}*`, (r) => r.fulfill(json(changed)));
  await page.reload();

  await expect(box).toHaveValue(TEXT);
  await expect(line).toHaveText('This may already be posted. Check the comments first.');
  await edit.click();
  await expect(editor).toHaveValue('Changed on another device.');
  await expect(page.locator('.comment-older')).toHaveText(EDITED);
  await pictures(page, 'maybe-posted', '.comment-form', phone);
  await pictures(page, 'older-edit', '.comment-edit', phone);
  if (phone) await page.setViewportSize({ width: 320, height: 568 });
  await textScale(page, 2);
  await noCutText(page, '.comments-block .comment-form', { where: 'the warning at 200%' });
  await noCutText(page, '.comments-block .comment-edit', { where: 'the older edit at 200%' });
  await noClippedControls(page, '.detail-content');
});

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
