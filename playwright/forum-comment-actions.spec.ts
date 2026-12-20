import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { noUnansweredApi, openRoute } from './support/open-route';

// A comment's own Edit and Delete are tap targets (MtgEngine#532): `--ctl-h` tall and wide,
// 44 px on touch or at phone width and 36 px with a mouse. They were 27 x 16 and 40 x 16.
// Touch is read from the project's `hasTouch`, never from its name.

const FORUM_POST = 'f0000000-0000-4000-8000-000000000001';
const json = (body: string) => ({ contentType: 'application/json', body });
const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name), 'utf8');

/** A post with one comment by the signed-in fixture user, so Edit and Delete render. */
function forumPost(): string {
  const deck = JSON.parse(fixture('deck-detail.json')) as {
    cards: { board: string; [k: string]: unknown }[];
  };
  const main = deck.cards.slice(0, 3).map((c) => ({ ...c, board: 'main' }));
  return JSON.stringify({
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
    cards: main,
    comments: [
      {
        id: 'c0000000-0000-4000-8000-000000000001',
        authorUsername: 'fixture-planeswalker',
        content: 'Rule of law is the best card in the list.',
        createdAt: '2026-06-12T19:00:00Z',
        updatedAt: '2026-06-12T19:00:00Z',
      },
      {
        id: 'c0000000-0000-4000-8000-000000000002',
        authorUsername: 'tolarian-scholar',
        content: 'Agreed, and the sideboard is tidy.',
        createdAt: '2026-06-12T20:00:00Z',
        updatedAt: '2026-06-12T20:00:00Z',
      },
    ],
  });
}

async function openPost(page: Page, context: Parameters<typeof openRoute>[1]) {
  await page.route(`**/api/forum/${FORUM_POST}*`, (r) => r.fulfill(json(forumPost())));
  await page.route('**/api/preferences', (r) => r.fulfill(json('{}')));
  return openRoute(page, context, {
    id: 'forum-post',
    path: `/forum/${FORUM_POST}`,
    ready: '.comment-actions',
    signedIn: true,
  });
}

test('Edit and Delete are control-height tap targets, Edit before Delete', async ({
  page,
  context,
}, info) => {
  const api = await openPost(page, context);
  // 44 px on touch or at phone width (below $bp-phone, 640 px), 36 px with a mouse.
  const { hasTouch, viewport } = info.project.use;
  const want = hasTouch || (viewport?.width ?? 1280) < 640 ? 44 : 36;

  const edit = page.locator('.comment-actions').getByRole('button', { name: 'Edit', exact: true });
  const del = page.locator('.comment-actions').getByRole('button', { name: 'Delete', exact: true });
  const e = (await edit.boundingBox())!;
  const d = (await del.boundingBox())!;
  expect({ w: e.width >= want, h: e.height }, 'Edit').toEqual({ w: true, h: want });
  expect({ w: d.width >= want, h: d.height }, 'Delete').toEqual({ w: true, h: want });
  expect(e.x + e.width, 'Edit ends before Delete starts').toBeLessThanOrEqual(d.x);
  noUnansweredApi(api);
});

test('Delete is set apart from Edit and its hover keeps the danger text colour', async ({
  page,
  context,
}, info) => {
  test.skip(!!info.project.use.hasTouch, 'hover needs a mouse');
  await openPost(page, context);
  const del = page.locator('.comment-actions').getByRole('button', { name: 'Delete', exact: true });
  const edit = page.locator('.comment-actions').getByRole('button', { name: 'Edit', exact: true });
  const danger = await page.evaluate(() => {
    const probe = document.createElement('i');
    probe.style.color = 'var(--danger-text)';
    document.body.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  });
  const colour = (l: typeof del) => l.evaluate((n) => getComputedStyle(n).color);
  await edit.hover();
  expect(await colour(edit), 'Edit hover is not the danger colour').not.toBe(danger);
  await del.hover();
  await expect.poll(() => colour(del)).toBe(danger);
});

// The time sits next to the author's name on every comment (MtgEngine#540). It floated to the
// middle of the row on other members' comments, because the time and the menu both took the
// free space with `margin-left: auto`.
for (const [author, label] of [
  ['fixture-planeswalker', 'your own comment'],
  ['tolarian-scholar', "another member's comment"],
] as const) {
  test(`the time sits beside the author name on ${label}`, async ({ page, context }) => {
    await openPost(page, context);
    const header = page.locator('.comment-header').filter({ hasText: author });
    const name = (await header.locator('.comment-author').boundingBox())!;
    const time = (await header.locator('.comment-time').boundingBox())!;
    // One 8 px gap, not the free space of the row.
    expect(time.x - (name.x + name.width), 'gap between name and time').toBeLessThanOrEqual(8.5);
    expect(time.x, 'time starts after the name').toBeGreaterThan(name.x);
  });
}
