import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { FORUM_POST, forumPost } from './support/forum-post';
import { expect, fonts, openRoute, routeFixtures, sweep, test } from './support/kit';

// A phone held sideways is in the baseline (MtgEngine#534). At 667 x 375 by touch the binder's
// header, five actions, search field and Filters row filled the whole height under the
// navbar, so the page opened on no card at all; the deck and the forum post opened the same
// way. Each page that lists cards is opened at the project's own size and, by touch, at the
// landscape phones: 667 x 375 (iPhone SE), 844 x 390 (iPhone 12-15) and 932 x 430 (the Pro
// Max, wider than $bp-nav). As it opens, the
// first card has to be on screen and uncovered, and a tap on it has to open its card modal.

const fixture = (name: string) =>
  JSON.parse(readFileSync(join(__dirname, 'fixtures', name + '.json'), 'utf8'));

const LANDSCAPE = [
  { width: 667, height: 375 },
  { width: 844, height: 390 },
  // Past $bp-nav: the forum post opened on its banner here while the other two did not.
  { width: 932, height: 430 },
];

const binder = fixture('collection-detail');
const deck = fixture('deck-detail');

const HOSTS = [
  {
    name: 'collection',
    card: 'app-card-tile .ct-art',
    title: binder.cards[0].cardDetails.name,
    mouseOpen: 'click',
    route: {
      id: 'collection-detail',
      path: '/collection/' + binder.id,
      ready: '.detail-header .back-btn',
    },
  },
  {
    name: 'deck',
    card: 'app-card-tile.visual-card .ct-art',
    title: deck.cards[0].cardDetails.name,
    // The deck's single click shows the card's text instead.
    mouseOpen: 'dblclick',
    route: { id: 'deck-detail', path: '/deck/' + deck.id, ready: '.detail-header .back-btn' },
  },
  {
    name: 'forum',
    card: '.card-list-section :is(.card-row, .visual-card-wrap, .text-row)',
    title: deck.cards[0].cardDetails.name,
    mouseOpen: 'click',
    route: { id: 'forum-post', path: `/forum/${FORUM_POST}`, ready: '.copy-deck-btn' },
  },
] as const;
type Host = (typeof HOSTS)[number];

/** A thumb's width (styles/_breakpoints $tap-min): the least of a card that counts as shown. */
const TAP_MIN = 44;

/**
 * What a tap on the card's name line lands on: null for the card itself, else what covers it.
 * The name line, because a deck column stacks the next card over the rest of this one.
 */
const covering = (card: Locator) =>
  card.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint((r.left + r.right) / 2, Math.max(r.top, 0) + 8);
    if (hit && el.contains(hit)) return null;
    return hit ? `${hit.tagName.toLowerCase()}.${hit.className}` : 'nothing';
  });

/**
 * The page as it arrives, nothing scrolled: the first card shows at least a thumb's height
 * on screen, and nothing is drawn over its name line.
 */
async function firstCardShows(page: Page, host: Host, where: string) {
  await page.evaluate(() => {
    document.querySelectorAll('*').forEach((el) => el.scrollTop && (el.scrollTop = 0));
  });
  const card = page.locator(host.card).first();
  await expect(card, `${host.name} draws a card at ${where}`).toBeVisible();
  // A list row shorter than a thumb counts when all of it shows.
  const { shown, height } = await card.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return {
      shown: Math.round(Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)),
      height: Math.round(r.height),
    };
  });
  expect(
    shown,
    `px of ${host.name}'s first card on screen as it opens at ${where}`,
  ).toBeGreaterThanOrEqual(Math.min(TAP_MIN, height));
  expect(await covering(card), `${host.name}'s first card is covered at ${where}`).toBeNull();
}

for (const host of HOSTS) {
  test(`the ${host.name} page shows its cards and opens the first one`, async ({
    page,
    context,
  }, info) => {
    await routeFixtures(page);
    await page.route(`**/api/forum/${FORUM_POST}*`, (r) =>
      r.fulfill({ contentType: 'application/json', body: forumPost() }),
    );
    await openRoute(page, context, { ...host.route, signedIn: true });
    // CI's face on every machine: at 932 x 430 the deck's header wrapped there and nowhere else.
    await fonts(page, 'dejavu');
    const dialog = page.getByRole('dialog', { name: host.title });
    // Touch is the project's own setting (hasTouch), never inferred from its name.
    const touch = info.project.use.hasTouch;
    await sweep(page, {
      widths: [page.viewportSize()!, ...(touch ? LANDSCAPE : [])],
      each: async ({ where }) => {
        await firstCardShows(page, host, where);
        // On its name line, where it was shown: the rest of a deck card is under the next one.
        const first = page.locator(host.card).first();
        const position = { x: (await first.boundingBox())!.width / 2, y: 8 };
        if (touch) await first.tap({ position });
        else await first[host.mouseOpen]({ position });
        await expect(dialog, `${host.name}'s first card opens at ${where}`).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
      },
    });
  });
}
