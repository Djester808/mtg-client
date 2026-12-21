import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { FORUM_POST, forumPost } from './support/forum-post';
import { noClippedControls } from './support/layout-checks';
import { openRoute } from './support/open-route';
import { settle } from './support/settle';
import { resize } from './support/sweep';

// MtgEngine#575: at 320 px with 200% text in DejaVu Sans (CI's system font) the binder's
// Insights button started left of x=0, the forum post's back button read "Community Dec", "Copy
// to My Decks" ran past the right edge, and the binder's sort button read "N..". An action is
// never clipped: its whole label is on screen, so it reflows, stacks or shortens its visible
// text (and keeps the full name for assistive technology).
//
// One project sweeps the widths itself. Every button and link in the page's header and its
// filter bar is measured, not a hand-picked few, so a control added later is covered too.

const BINDER = 'c0000000-0000-4000-8000-000000000001';
const detail = readFileSync(join(__dirname, 'fixtures', 'collection-detail.json'), 'utf8');
const json = (body: string) => ({ contentType: 'application/json', body });
const DEJAVU = "'DejaVu Sans'";

const WIDTHS = [320, 375, 414];
const SCALES = [1, 2];

interface Surface {
  name: string;
  /** Where the controls under test live. */
  scope: string;
  open: (page: Page, context: BrowserContext) => Promise<void>;
}

const SURFACES: Surface[] = [
  {
    name: 'binder',
    scope: 'app-collection-detail',
    open: async (page, context) => {
      await page.route(`**/api/collections/${BINDER}/query`, (r) => r.fulfill(json(detail)));
      await page.route(`**/api/collections/${BINDER}/export/limits`, (r) => r.fulfill(json('[]')));
      await page.route('**/api/preferences', (r) => r.fulfill(json('{}')));
      await page.route('**/api/cards/sets', (r) => r.fulfill(json('[]')));
      await openRoute(page, context, {
        id: 'collection-detail',
        path: `/collection/${BINDER}`,
        ready: '.card-wrap',
        signedIn: true,
      });
    },
  },
  {
    name: 'forum post, as a reader',
    scope: 'app-forum-detail',
    open: async (page, context) => {
      await page.route('**/api/preferences', (r) => r.fulfill(json('{}')));
      await page.route(`**/api/forum/${FORUM_POST}*`, (r) => r.fulfill(json(forumPost('stax'))));
      await openRoute(page, context, {
        id: 'forum-post',
        path: `/forum/${FORUM_POST}`,
        ready: '.copy-deck-btn',
        signedIn: true,
      });
    },
  },
  {
    name: 'forum post, as its author',
    scope: 'app-forum-detail',
    open: async (page, context) => {
      await page.route('**/api/preferences', (r) => r.fulfill(json('{}')));
      await page.route(`**/api/forum/${FORUM_POST}*`, (r) =>
        r.fulfill(json(forumPost('fixture-planeswalker'))),
      );
      await openRoute(page, context, {
        id: 'forum-post',
        path: `/forum/${FORUM_POST}`,
        ready: '.post-menu .content-menu-btn',
        signedIn: true,
      });
    },
  },
];

/** What the probe does not measure. Card tiles are the page's content, not its header. */
const SKIP = [
  '.card-wrap, .card-grid, .col-groups, .post-comments, .comment',
  // The Add cards drawer is parked off screen until it opens.
  'app-card-search-panel:not(.is-open)',
  // The title's own toggle belongs to the title column, which MtgEngine#486 and #499 lay out
  // (mtg-client#189 owns the title rules); "Show full name" is measured there.
  'app-name-clamp-toggle',
];

/** The text setting and the font CI draws: both faces in DejaVu Sans (CLAUDE.md, CI font note). */
function setType(page: Page, scale: number): Promise<void> {
  return page.evaluate(
    async ([s, font]) => {
      const root = document.documentElement.style;
      root.setProperty('--font-body', font as string);
      root.setProperty('--font-display', font as string);
      root.setProperty('--text-scale', String(s));
      await document.fonts.ready;
    },
    [scale, DEJAVU],
  );
}

/** Both measures the issue names, plus the page itself: nothing scrolls sideways. */
async function expectWhole(page: Page, surface: Surface): Promise<void> {
  await noClippedControls(page, surface.scope, { skip: SKIP });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow, 'page overflow').toBeLessThanOrEqual(0);
}

// A tall viewport, so the capture shows the filter bar under the header as well, even when the
// header is five stacked actions tall (320 px, 200% text).
const HEIGHT = 1500;

for (const surface of SURFACES) {
  for (const width of WIDTHS) {
    for (const scale of SCALES) {
      test(`${surface.name}: no control is clipped at ${width} px, ${scale * 100}% text, DejaVu Sans`, async ({
        page,
        context,
      }) => {
        await surface.open(page, context);
        await resize(page, { width, height: HEIGHT });
        await setType(page, scale);
        await settle(page);
        await page.screenshot({
          path: join(
            process.env['CAPTURE_DIR'] ?? 'test-results',
            `${surface.name.replace(/\W+/g, '-')}-${width}-${scale * 100}.png`,
          ),
        });
        await expectWhole(page, surface);
      });
    }
  }

  // The layouts change at widths nobody listed: every 20 px from 320 to 480, at the largest
  // text, in one page.
  test(`${surface.name}: no control is clipped at any width from 320 to 480 px, 200% text`, async ({
    page,
    context,
  }) => {
    await surface.open(page, context);
    await setType(page, 2);
    for (let width = 320; width <= 480; width += 20) {
      await resize(page, { width, height: HEIGHT });
      await settle(page);
      await noClippedControls(page, surface.scope, { where: `${width} px`, skip: SKIP });
    }
  });
}
