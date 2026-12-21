import type { Page } from '@playwright/test';
import { FORUM_POST, forumPost } from './support/forum-post';
import {
  capture,
  expect,
  fonts,
  noClippedControls,
  noCutText,
  noHorizontalScroll,
  noOverlappingText,
  openRoute,
  sweep,
  test,
  type SweepStep,
  type TextScale,
} from './support/kit';

// MtgEngine#697: on a forum post at 320 to 375 px with 160% or 200% text, "Copy to My Decks"
// took the whole row (it wraps its label inside, MtgEngine#575) and the post's More menu fell
// to a row of its own under it: a control alone on a row with 228 px of empty row beside it.
// The action row keeps the primary action and More on one line at every size the app draws.

const json = (body: string) => ({ contentType: 'application/json', body });
const SCOPE = 'app-forum-detail .detail-header';
const SCALES: TextScale[] = [1, 1.6, 2];
const SIZES = [320, 375, { width: 667, height: 375 }, 1280];

async function onOneRow(page: Page, { where }: SweepStep): Promise<void> {
  const copy = await page.locator('.header-actions .copy-deck-btn').boundingBox();
  const more = await page.locator('.header-actions .post-menu .content-menu-btn').boundingBox();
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
  // The tap target keeps its floor.
  expect(more!.width, `More width at ${where}`).toBeGreaterThanOrEqual(44);
  expect(more!.height, `More height at ${where}`).toBeGreaterThanOrEqual(44);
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

for (const scale of SCALES) {
  for (const size of SIZES) {
    const label = typeof size === 'number' ? `${size} px` : `${size.width} x ${size.height}`;
    test(`the More menu shares a row with Copy to My Decks at ${label}, ${scale * 100}% text`, async ({
      page,
      context,
    }) => {
      await page.route('**/api/preferences', (r) => r.fulfill(json('{}')));
      await page.route(`**/api/forum/${FORUM_POST}*`, (r) => r.fulfill(json(forumPost('stax'))));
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
            `forum-post-more-${step.where.replace(/\W+/g, '-')}`,
            page.locator(SCOPE),
          );
          await onOneRow(page, step);
        },
      });
    });
  }
}
