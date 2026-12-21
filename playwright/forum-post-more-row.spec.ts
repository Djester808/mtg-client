import type { Page } from '@playwright/test';
import { FORUM_POST, forumPost } from './support/forum-post';
import {
  capture,
  ctlHeight,
  expect,
  fonts,
  noClippedControls,
  noCutText,
  noHorizontalScroll,
  noOverlappingText,
  openRoute,
  settle,
  sweep,
  test,
  type SweepStep,
  type TextScale,
} from './support/kit';

// MtgEngine#697: on a forum post at 320 to 375 px with 160% or 200% text, "Copy to My Decks"
// took the whole row (it wraps its label inside, MtgEngine#575) and the post's More menu fell
// to a row of its own under it: a control alone on a row with 228 px of empty row beside it.
// The action row keeps the primary action and More on one line at every size the app draws.
//
// MtgEngine#717: the author's row was the other half. Copy to My Decks and a Delete Post button
// wrapped, so Delete Post sat alone under Copy (two stacked buttons of different widths) up to
// 620 px at 200% text. The author now has the same row as the reader: Copy and the More menu,
// which holds Edit deck (MtgEngine#733) and Delete post, which still asks first.

const json = (body: string) => ({ contentType: 'application/json', body });
const SCOPE = 'app-forum-detail .detail-header';
const SCALES: TextScale[] = [1, 1.6, 2];
const SIZES = [320, 375, { width: 667, height: 375 }, 1280];

// The second action: the More menu's trigger.
const SECOND = '.header-actions .post-menu .content-menu-btn';

async function onOneRow(
  page: Page,
  { where, width, scale }: SweepStep,
  touch: boolean,
): Promise<void> {
  const copy = await page.locator('.header-actions .copy-deck-btn').boundingBox();
  const more = await page.locator(SECOND).boundingBox();
  const header = await page.locator('.detail-header').boundingBox();
  expect(copy, `Copy to My Decks at ${where}`).not.toBeNull();
  expect(more, `More at ${where}`).not.toBeNull();
  // One row: More sits beside Copy, centred on it (the same top while Copy is one line tall,
  // centred on its two lines once the label wraps), and not under it.
  expect(
    Math.abs(more!.y + more!.height / 2 - (copy!.y + copy!.height / 2)),
    `More centred on Copy's row at ${where}`,
  ).toBeLessThanOrEqual(1);
  expect(more!.x, `More after Copy at ${where}`).toBeGreaterThan(copy!.x + copy!.width);
  // More is a control like Copy (MtgEngine#732): the `--ctl-h` square, 44 px on touch and below
  // the 640 px phone breakpoint, 36 px with a mouse. At 100% text, while Copy's label is one line,
  // both are the same height.
  const ctl = ctlHeight(touch, width);
  expect(more!.width, `More width at ${where}`).toBeCloseTo(ctl, 1);
  expect(more!.height, `More height at ${where}`).toBeCloseTo(ctl, 1);
  // The label's lines, counted from its text: a Copy that grew for any other reason still fails.
  const lines = await page.locator('.header-actions .copy-deck-btn').evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(
      Array.from(el.childNodes).find((n) => n.nodeType === 3 && n.textContent!.trim())!,
    );
    return new Set(Array.from(range.getClientRects(), (r) => Math.round(r.top))).size;
  });
  if (scale === 1 && lines === 1)
    expect(more!.height, `More as tall as Copy at ${where}`).toBeCloseTo(copy!.height, 1);
  // Both stay inside the header.
  expect(more!.x + more!.width, `More inside the header at ${where}`).toBeLessThanOrEqual(
    header!.x + header!.width,
  );
  expect(copy!.x, `Copy inside the header at ${where}`).toBeGreaterThanOrEqual(header!.x);
  // The colour pips stay inside the text column, short of the 24 px gutter.
  const column = await page.locator('.detail-header .header-text').boundingBox();
  for (const pip of await page.locator('.header-pips .ms').all()) {
    const box = await pip.boundingBox();
    expect(box!.x + box!.width, `pip inside the column at ${where}`).toBeLessThanOrEqual(
      column!.x + column!.width + 0.5,
    );
  }
  await noCutText(page, SCOPE, { where });
  await noClippedControls(page, SCOPE, { where });
  await noOverlappingText(page, SCOPE, { where });
  await noHorizontalScroll(page, where);
}

// The fixture viewer is fixture-planeswalker: that name as the author makes the post theirs.
const VIEWERS = [
  { as: 'a reader', author: 'stax' },
  { as: 'the author', author: 'fixture-planeswalker' },
];

for (const viewer of VIEWERS)
  for (const scale of SCALES) {
    for (const size of SIZES) {
      const label = typeof size === 'number' ? `${size} px` : `${size.width} x ${size.height}`;
      test(`${viewer.as}: the More menu shares a row with Copy to My Decks at ${label}, ${scale * 100}% text`, async ({
        page,
        context,
      }, info) => {
        const touch = !!info.project.use.hasTouch;
        await page.route('**/api/preferences', (r) => r.fulfill(json('{}')));
        await page.route(`**/api/forum/${FORUM_POST}*`, (r) =>
          r.fulfill(json(forumPost(viewer.author))),
        );
        await fonts(page, 'dejavu');
        await openRoute(page, context, {
          id: 'forum-post',
          path: `/forum/${FORUM_POST}`,
          ready: '.copy-deck-btn',
          signedIn: true,
        });
        await sweep(page, {
          widths: [size],
          scales: [scale],
          height: 900,
          each: async (step) => {
            await capture(
              page,
              `forum-post-more-${viewer.as.replace(/\W+/g, '-')}-${step.where.replace(/\W+/g, '-')}`,
              page.locator(SCOPE),
            );
            await onOneRow(page, step, touch);
          },
        });
      });
    }
  }

// The author's menu holds Edit deck, then Delete post (MtgEngine#733). Both are reachable from the
// keyboard; Delete post asks before it deletes and gives focus back to the menu's trigger when
// the question is turned down.
test.describe("the author's More menu", () => {
  async function openMenu(page: Page, context: Parameters<typeof openRoute>[1]) {
    await page.route('**/api/preferences', (r) => r.fulfill(json('{}')));
    await page.route(`**/api/forum/${FORUM_POST}*`, (r) =>
      r.fulfill(json(forumPost('fixture-planeswalker'))),
    );
    await openRoute(page, context, {
      id: 'forum-post',
      path: `/forum/${FORUM_POST}`,
      ready: '.copy-deck-btn',
      signedIn: true,
    });
    const trigger = page.locator(SECOND);
    await trigger.focus();
    await page.keyboard.press('Enter');
    const items = page.getByRole('menu').getByRole('menuitem');
    await expect(items).toHaveText(['Edit deck', 'Delete post']);
    // The keyboard starts on the first item.
    await expect(items.first()).toBeFocused();
    await settle(page);
    await capture(page, 'author-menu-open');
    return { trigger, items };
  }

  async function open(page: Page, context: Parameters<typeof openRoute>[1]) {
    const { trigger, items } = await openMenu(page, context);
    await page.keyboard.press('ArrowDown');
    await expect(items.nth(1)).toBeFocused();
    await page.keyboard.press('Enter');
    return { trigger, dialog: page.getByRole('alertdialog') };
  }

  test('Edit deck, from the keyboard, opens the deck in the deck builder', async ({
    page,
    context,
  }) => {
    const deckId = (JSON.parse(forumPost()) as { deckId: string }).deckId;
    let asked = false;
    // The deck builder is a different screen: that it asked for this deck shows the menu got
    // there; the rest of its load is not this test's business.
    await page.route(`**/api/decks/${deckId}*`, (r) => {
      asked = true;
      return r.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
    });
    await page.route('**/api/collections/owned-oracle-ids', (r) => r.fulfill(json('[]')));
    await openMenu(page, context);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/deck/${deckId}$`));
    await expect.poll(() => asked).toBe(true);
  });

  test('keyboard opens the menu and asks first; Escape keeps the post and refocuses More', async ({
    page,
    context,
  }) => {
    const deletes: string[] = [];
    page.on('request', (r) => r.method() === 'DELETE' && deletes.push(r.url()));
    const { trigger, dialog } = await open(page, context);
    await expect(dialog).toContainText('Delete post?');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    expect(deletes, 'nothing was deleted').toEqual([]);
  });

  // The post is gone, so focus cannot go back to More: it lands on the forum's heading, where
  // the next Tab continues, rather than dropping to <body>.
  test('confirming sends the delete and moves focus to the forum heading', async ({
    page,
    context,
  }) => {
    await page.route(`**/api/forum/${FORUM_POST}`, (r) =>
      r.request().method() === 'DELETE' ? r.fulfill({ status: 204 }) : r.fallback(),
    );
    await page.route(/\/api\/forum(\?.*)?$/, (r) => r.fulfill(json('[]')));
    const { dialog } = await open(page, context);
    const sent = page.waitForRequest((r) => r.method() === 'DELETE');
    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('button', { name: 'Delete post' })).toBeFocused();
    await page.keyboard.press('Enter');
    expect((await sent).url()).toContain(FORUM_POST);
    await expect(page).toHaveURL(/\/community\/forum$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Community Decks' })).toBeFocused();
  });
});
