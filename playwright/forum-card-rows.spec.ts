import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { FORUM_POST, forumPost } from './support/forum-post';
import { noUnansweredApi, openRoute } from './support/open-route';

// The forum post's card list rows are tap targets (MtgEngine#551): each opens the card modal.
// They were 27 px tall by touch. Touch is read from the project's `hasTouch`, never its name.
// 44 px ($tap-min) on touch or below $bp-phone (640 px); with a mouse on a wide window the
// compact row is a deliberate density choice and stays as it was.

const MOUSE_ROW_MAX = 30;
// The deck's text row holds the --ctl-h (36 px) - and + buttons, and is no taller (MtgEngine#586).
const DECK_MOUSE_ROW_MAX = 36;

async function openPost(page: Page, context: Parameters<typeof openRoute>[1]) {
  await page.route(`**/api/forum/${FORUM_POST}*`, (r) =>
    r.fulfill({ contentType: 'application/json', body: forumPost() }),
  );
  await page.route('**/api/preferences', (r) =>
    r.fulfill({ contentType: 'application/json', body: '{}' }),
  );
  return openRoute(page, context, {
    id: 'forum-post',
    path: `/forum/${FORUM_POST}`,
    ready: '.card-list-section .card-row',
    signedIn: true,
  });
}

test('every card row is a 44 px tap target by touch or below the phone breakpoint', async ({
  page,
  context,
}, info) => {
  const api = await openPost(page, context);
  const { hasTouch, viewport } = info.project.use;
  const compact = !hasTouch && (viewport?.width ?? 1280) >= 640;

  const heights = await page
    .locator('.card-list-section .card-row')
    .evaluateAll((rows) => rows.map((r) => r.getBoundingClientRect().height));
  expect(heights.length, 'rows on the page').toBeGreaterThan(0);
  if (compact) {
    for (const h of heights)
      expect(h, 'mouse row stays compact').toBeLessThanOrEqual(MOUSE_ROW_MAX);
  } else {
    for (const h of heights) expect(h, 'touch row height').toBeGreaterThanOrEqual(44);
  }
  noUnansweredApi(api);
});

// A long name and a two-digit count at 200% text: the name ellipsizes inside the page instead of
// holding the column wider than the phone (which pushed the mana cost off the right edge), and the
// count keeps its own column instead of running into the name.
test('a long name and a two-digit count keep the mana cost on screen and the count clear of the name', async ({
  page,
  context,
}) => {
  await page.route(`**/api/forum/${FORUM_POST}*`, (r) => {
    const post = JSON.parse(forumPost()) as {
      cards: { quantity: number; cardDetails: { name: string } }[];
    };
    post.cards[0].quantity = 12;
    post.cards[0].cardDetails.name =
      'Jace, Vryn’s Prodigy // Jace, Telepath Unbound, Elspeth Sun’s Champion';
    r.fulfill({ contentType: 'application/json', body: JSON.stringify(post) });
  });
  await page.route('**/api/preferences', (r) =>
    r.fulfill({ contentType: 'application/json', body: '{}' }),
  );
  await openRoute(page, context, {
    id: 'forum-post',
    path: `/forum/${FORUM_POST}`,
    ready: '.card-list-section .card-row',
    signedIn: true,
  });
  // CI draws both font tokens in DejaVu Sans, about 18% wider than Segoe UI.
  await page.evaluate(() => {
    const root = document.documentElement.style;
    root.setProperty('--text-scale', '2');
    root.setProperty('--font-body', '"DejaVu Sans", sans-serif');
    root.setProperty('--font-display', '"DejaVu Sans", sans-serif');
  });
  await page.evaluate(() => document.fonts.ready);
  await page.setViewportSize({ width: 360, height: 667 });
  const rows = await page.locator('.card-list-section .card-row').evaluateAll((els) =>
    els.map((el) => {
      const box = (s: string) => el.querySelector(s)?.getBoundingClientRect();
      const qty = el.querySelector('.card-qty')!;
      return {
        qtyRight: box('.card-qty')!.left + qty.scrollWidth,
        nameLeft: box('.card-name')!.left,
        costRight: box('.card-cost')?.right ?? 0,
        viewport: window.innerWidth,
      };
    }),
  );
  for (const r of rows) {
    expect(r.costRight, 'mana cost inside the viewport').toBeLessThanOrEqual(r.viewport);
    expect(r.qtyRight, 'count clear of the name').toBeLessThanOrEqual(r.nameLeft);
  }
});

test('the centre of a card row hits that row', async ({ page, context }) => {
  await openPost(page, context);
  const rows = page.locator('.card-list-section .card-row');
  const n = await rows.count();
  for (let i = 0; i < n; i++) {
    const row = rows.nth(i);
    await row.scrollIntoViewIfNeeded();
    const hit = await row.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return !!top && el.contains(top);
    });
    expect(hit, `row ${i} centre hits the row`).toBe(true);
  }
});

// The deck's text list wears the same `.card-row` class and was 24 px tall by touch, so it
// takes the same floor. Its Text list toggle sits in the Filters sheet on a phone, so the
// style is switched through the component, as the toggle does.
test('the deck text list rows follow the same floor', async ({ page, context }, info) => {
  const deck = JSON.parse(
    readFileSync(join(__dirname, 'fixtures', 'deck-detail.json'), 'utf8'),
  ) as { id: string };
  await page.route('**/api/preferences', (r) =>
    r.fulfill({ contentType: 'application/json', body: '{"deckLayout":"list"}' }),
  );
  await openRoute(page, context, {
    id: 'deck-detail',
    path: '/deck/' + deck.id,
    ready: '.card-row',
    signedIn: true,
  });
  await page.evaluate(() => {
    const host = document.querySelector('app-deck-detail')!;
    const ng = (window as unknown as { ng: Record<string, (el: Element) => unknown> }).ng;
    (ng['getComponent'](host) as { setTextStyle(on: boolean): void }).setTextStyle(true);
    ng['applyChanges'](host);
  });
  await expect(page.locator('.card-row.list-row').first()).toBeVisible();
  const { hasTouch, viewport } = info.project.use;
  const compact = !hasTouch && (viewport?.width ?? 1280) >= 640;
  const heights = await page
    .locator('.card-row.list-row')
    // Layout height: the rows animate in (a scale), which a bounding box would include.
    .evaluateAll((rows) => rows.map((r) => (r as HTMLElement).offsetHeight));
  for (const h of heights) {
    if (compact) expect(h, 'mouse row stays compact').toBeLessThanOrEqual(DECK_MOUSE_ROW_MAX);
    else expect(h, 'touch row height').toBeGreaterThanOrEqual(44);
  }
});
