import type { Page } from '@playwright/test';
import { FORUM_POST, forumPost } from './support/forum-post';
import {
  capture,
  expect,
  fonts,
  noClippedControls,
  noCutText,
  noHorizontalScroll,
  openRoute,
  routeFixtures,
  sweep,
  test,
} from './support/kit';

// MtgEngine#669: on /community/forum at 320 px with 200% text in DejaVu Sans, "Community Decks"
// (56 px) set the header's narrowest width at 389 px, so the page scrolled sideways (413 px of
// content in 320) and "Commun" was cut at the right edge. A page title reflows: it wraps between
// words and, when one word is wider than the line, shrinks towards body text at the reader's
// setting before it breaks (`title-fit`). Every community page's header and the forum post's are
// measured, in DejaVu Sans for both font tokens (the face CI draws).

interface Surface {
  name: string;
  /** What the page asks for that the shared fixtures do not answer. */
  answer?: (page: Page) => Promise<unknown>;
  /** The header under test. */
  header: string;
  /**
   * A size at which something below the header, owned by another issue, still scrolls the page
   * sideways. The header itself is measured there all the same.
   */
  scrollsBelowHeaderAt?: string;
  route: { id: string; path: string; ready: string; signedIn?: boolean };
}

const PAGES: Surface[] = [
  {
    name: 'forum',
    header: 'app-forum-list .forum-header',
    // Signed in, so the header carries its Publish a Deck action too.
    route: { id: 'forum', path: '/community/forum', ready: '.publish-btn', signedIn: true },
  },
  {
    name: 'commanders',
    header: 'app-commander-list .cl-header',
    route: { id: 'commanders', path: '/community/commanders', ready: '.commander-card' },
  },
  {
    name: 'players',
    header: 'app-players-list .pl-header',
    // The Sort control in the filter bar is 291 px wide in a 270 px bar; MtgEngine#638 redraws
    // it and removes this exception.
    scrollsBelowHeaderAt: '320 x 667 at 200% text',
    route: { id: 'players', path: '/community/players', ready: '.pl-card' },
  },
  {
    name: 'explore',
    // The landing page's commander directory; an empty one leaves the header alone on top.
    answer: (page) =>
      page.route('**/api/explore/commanders', (r) =>
        r.fulfill({ json: { fetchedAt: '2026-06-15T00:00:00Z', commanders: [] } }),
      ),
    header: 'app-explore header',
    route: { id: 'explore', path: '/community/explore', ready: 'app-explore .explore-search' },
  },
  {
    name: 'forum post',
    answer: (page) =>
      page.route(`**/api/forum/${FORUM_POST}*`, (r) =>
        r.fulfill({ contentType: 'application/json', body: forumPost() }),
      ),
    header: 'app-forum-detail .detail-header',
    route: {
      id: 'forum-post',
      path: `/forum/${FORUM_POST}`,
      ready: '.copy-deck-btn',
      signedIn: true,
    },
  },
];

/** The sizes the issue names: three phones, a phone held sideways and a desktop. */
const SIZES: (number | { width: number; height: number })[] = [
  320,
  375,
  414,
  { width: 667, height: 375 },
  1280,
];

for (const p of PAGES) {
  test(`${p.name}: the header reflows inside the screen at 320, 375, 414, 667 x 375 and 1280 px, 100% to 200% text`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'se-375', 'one phone project sets every size itself');
    await routeFixtures(page);
    await p.answer?.(page);
    await openRoute(page, context, p.route);
    await fonts(page, 'dejavu');
    // Every failure at every size, not only the first, so one run shows the whole picture.
    const failures: string[] = [];
    const check = async (what: () => Promise<void>) => {
      try {
        await what();
      } catch (e) {
        failures.push((e as Error).message.split('\n').slice(0, 12).join('\n'));
      }
    };
    await sweep(page, {
      widths: SIZES,
      height: 667,
      scales: [1, 1.6, 2],
      each: async ({ where }) => {
        await capture(page, `${p.name}-${where}`.replace(/\W+/g, '-'));
        if (where !== p.scrollsBelowHeaderAt)
          await check(() => noHorizontalScroll(page, `at ${where}`));
        await check(() => noCutText(page, p.header, { where }));
        await check(() => noClippedControls(page, p.header, { where }));
      },
    });
    expect(failures, `${p.name} header`).toEqual([]);
  });
}
