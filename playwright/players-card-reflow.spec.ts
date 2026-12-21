import type { Page } from '@playwright/test';
import {
  capture,
  expect,
  fonts,
  noCutText,
  noHorizontalScroll,
  noOverlappingText,
  openRoute,
  routeFixtures,
  sweep,
  test,
} from './support/kit';

// MtgEngine#690: on /community/players at 320 px with 200% text in DejaVu Sans, each player card
// kept the avatar and the deck and comment counts at full width and left the text column 30 px,
// so "Stax Enjoyer" read "S." and "Since Jan 2026" ran out of its box. The text takes the card's
// width first: the counts move under the text when they would squeeze it, and a name wraps
// between words. Measured in DejaVu Sans for both font tokens (the face CI draws).

/** Real-looking players: short and long names, a name with no display name, non-Latin, big counts. */
const PLAYERS = [
  {
    username: 'stax-enjoyer',
    displayName: 'Stax Enjoyer',
    tagline: 'Winter Orb is a lifestyle',
    avatarUrl: null,
    joinedAt: '2026-01-08T21:10:00Z',
    deckCount: 14,
    commentCount: 48,
  },
  {
    username: 'archivist',
    displayName: 'Grand Archivist of the Forgotten Library',
    tagline: 'Collecting every printing of every Llanowar Elves since Alpha, one binder at a time',
    avatarUrl: null,
    joinedAt: '2025-03-02T15:00:00Z',
    deckCount: 1234,
    commentCount: 9876,
  },
  {
    username: 'mox-collector',
    displayName: null,
    tagline: null,
    avatarUrl: null,
    joinedAt: '2025-11-20T09:30:00Z',
    deckCount: 0,
    commentCount: 0,
  },
  {
    username: 'sakura',
    displayName: '渡辺 さくら',
    tagline: 'シミックのランプが好きです',
    avatarUrl: null,
    joinedAt: '2024-07-14T12:00:00Z',
    deckCount: 1,
    commentCount: 1,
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

/** A name line is never narrower than this many characters of its own type (or the whole name). */
const MIN_NAME_CH = 8;

/**
 * Each card's name: the width its box has, that width in characters of the name's own type
 * (the width of "0"), and how wide the whole name is on one line.
 */
function nameRoom(page: Page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('app-players-list .pl-username')).map(
      (el) => {
        const css = getComputedStyle(el);
        const probe = document.createElement('span');
        probe.style.cssText = `position:absolute;visibility:hidden;white-space:nowrap;font:${css.font};letter-spacing:${css.letterSpacing}`;
        document.body.append(probe);
        probe.textContent = '0';
        const ch = probe.getBoundingClientRect().width;
        probe.textContent = el.textContent!.trim();
        const whole = probe.getBoundingClientRect().width;
        probe.remove();
        const width = el.getBoundingClientRect().width;
        return { name: el.textContent!.trim(), width, chars: width / ch, whole };
      },
    ),
  );
}

test('players: each card gives the name its width and keeps every word on screen at 320, 375, 414, 667 x 375 and 1280 px, 100% to 200% text', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375', 'one phone project sets every size itself');
  await routeFixtures(page);
  await page.route('**/api/users', (r) => r.fulfill({ json: PLAYERS }));
  await openRoute(page, context, { id: 'players', path: '/community/players', ready: '.pl-card' });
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
      // The longest name and the issue's own, one card each: a tall grid does not fit one frame.
      for (const [i, who] of ['longest', 'stax'].entries())
        await capture(
          page,
          `players-${who}-${where}`.replace(/\W+/g, '-'),
          page.locator('app-players-list .pl-card').nth(i),
        );
      // The Sort control in the filter bar above the cards is wider than a 320 px phone at 200%
      // text; MtgEngine#638 redraws it. The cards are held inside the screen below all the same.
      if (where !== '320 x 667 at 200% text')
        await check(() => noHorizontalScroll(page, `at ${where}`));
      await check(async () => {
        const past = await page.evaluate(() =>
          Array.from(document.querySelectorAll('app-players-list .pl-card'))
            .map((c) => c.getBoundingClientRect().right - document.documentElement.clientWidth)
            .filter((over) => over > 0.5),
        );
        expect(past, `cards past the screen at ${where}`).toEqual([]);
      });
      await check(async () => {
        // One list, one layout: every card has its counts beside the text, or every card under it.
        const under = await page.evaluate(() =>
          Array.from(document.querySelectorAll('app-players-list .pl-card')).map(
            (c) =>
              c.querySelector('.pl-stats')!.getBoundingClientRect().top >=
              c.querySelector('.pl-info')!.getBoundingClientRect().bottom,
          ),
        );
        expect(new Set(under).size, `cards laid out two ways at ${where}: ${under}`).toBe(1);
      });
      await check(() => noCutText(page, 'app-players-list .pl-grid', { where }));
      await check(() => noOverlappingText(page, 'app-players-list .pl-grid', { where }));
      await check(async () => {
        const squeezed = (await nameRoom(page)).filter(
          (n) => n.chars < MIN_NAME_CH && n.width + 0.5 < n.whole,
        );
        expect(squeezed, `names squeezed under ${MIN_NAME_CH} characters at ${where}`).toEqual([]);
      });
    },
  });
  expect(failures, 'player cards').toEqual([]);
});
