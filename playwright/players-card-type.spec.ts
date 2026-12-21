import type { Page } from '@playwright/test';
import {
  capture,
  expect,
  fonts,
  openRoute,
  readInk,
  routeFixtures,
  sweep,
  test,
  tokenDump,
} from './support/kit';

// MtgEngine#713: the Players card drew its tagline in `rgba(230, 220, 195, 0.5)` over `#111113`
// (4.2:1, under the 4.5:1 floor for text), its tagline and "Since" line at 11 px, and the tagline
// in a literal 'Inter'. Every text node on the page is measured the way a reader meets it: the
// colour the browser computes, through every opacity above it, over the backgrounds stacked
// behind it; its drawn size; and its face. In DejaVu Sans for both font tokens (the face CI
// draws), at 320, 375 and 1280 px, at 100% and 200% text, and under forced colours.

/** WCAG 1.4.3 for text under 24 px (or 18.66 px bold). */
const TEXT_MIN_RATIO = 4.5;
/** The smallest text the app draws, `--type-min`. */
const TYPE_MIN_PX = 12;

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

async function openPlayers(page: Page, context: Parameters<typeof openRoute>[1]) {
  await routeFixtures(page);
  await page.route('**/api/users', (r) => r.fulfill({ json: PLAYERS }));
  await openRoute(page, context, { id: 'players', path: '/community/players', ready: '.pl-card' });
  await fonts(page, 'dejavu');
}

for (const forced of [false, true]) {
  test(`players: every text node reads at ${TEXT_MIN_RATIO}:1, is ${TYPE_MIN_PX} px or more and draws a font token${forced ? ', under forced colours' : ''}, at 320, 375 and 1280 px, 100% and 200% text`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'se-375', 'one phone project sets every size itself');
    if (forced) await page.emulateMedia({ forcedColors: 'active' });
    await openPlayers(page, context);
    expect(
      await page.evaluate(() => matchMedia('(forced-colors: active)').matches),
      'forced colours are on',
    ).toBe(forced);
    const failures: string[] = [];
    await sweep(page, {
      widths: [320, 375, 1280],
      height: 667,
      scales: [1, 2],
      each: async ({ where, scale }) => {
        // The avatar's initial is aria-hidden and sized to its avatar, not to the text setting; its
        // contrast is MtgEngine#727.
        const texts = async (scope: string) => {
          const { inks, unread } = await readInk(page, scope, { skip: ['[aria-hidden="true"]'] });
          expect(unread, `${where}: drawn over a picture nobody measured`).toEqual([]);
          return inks.filter((i) => i.what.startsWith('text'));
        };
        for (const n of await texts('app-players-list')) {
          if (n.ratio < TEXT_MIN_RATIO)
            failures.push(
              `${where}: ${n.what} "${n.text}" is ${n.ratio.toFixed(2)}:1, under ${TEXT_MIN_RATIO}:1`,
            );
          if (n.px + 0.01 < TYPE_MIN_PX)
            failures.push(`${where}: ${n.what} "${n.text}" is ${n.px} px, under ${TYPE_MIN_PX} px`);
        }
        const inCard = await texts('.pl-card');
        expect(inCard.length, `card texts at ${where}`).toBeGreaterThan(8);
        for (const n of inCard) {
          // The card's text follows the reader's text size: never under the floor times it.
          if (n.px + 0.01 < TYPE_MIN_PX * scale!)
            failures.push(
              `${where}: ${n.what} "${n.text}" is ${n.px} px, under ${TYPE_MIN_PX * scale!} px at this text size`,
            );
          // Both font tokens draw this face here (`fonts` checks it), so any other is a literal.
          if (n.family !== 'DejaVu Sans')
            failures.push(`${where}: ${n.what} "${n.text}" draws "${n.family}", not a font token`);
        }
        await capture(
          page,
          `players-713-${forced ? 'forced-' : ''}${where}`.replace(/\W+/g, '-'),
          page.locator('app-players-list .pl-card').first(),
        );
        if (!forced && scale === 1 && where.startsWith('375'))
          await tokenDump(
            page.locator('app-players-list .pl-card').first().locator('*'),
            'players-713-card',
          );
      },
    });
    expect(failures, 'players page text').toEqual([]);
  });
}
