import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { FORUM_POST, forumPost } from './support/forum-post';
import {
  capture,
  expect,
  fonts,
  openRoute,
  routeFixtures,
  sweep,
  test,
  type Face,
  type TextScale,
} from './support/kit';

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

/** A face and a text size, as the reader's settings and CI's runner draw them. */
interface Look {
  face: Face;
  scale: TextScale;
}

/**
 * Default text in CI's face, on every page at every size: Linux draws both system-ui stacks in
 * DejaVu Sans, about 18% wider than Segoe UI, and at 932 x 430 the deck's header wrapped there
 * and nowhere else.
 */
const DEFAULT_LOOK: Look = { face: 'dejavu', scale: 1 };

/**
 * Default text, then 200% text in CI's face and in the system one. At 200% the deck's board
 * switch stacked three rows high and its five drawer buttons took a row each beside the rail,
 * so it opened on no card (MtgEngine#555). The project's own size is checked at default text.
 */
const LARGE_TEXT_LOOKS: Look[] = [
  DEFAULT_LOOK,
  { face: 'dejavu', scale: 2 },
  { face: 'system', scale: 2 },
];

const binder = fixture('collection-detail');
const deck = fixture('deck-detail');

interface Host {
  name: string;
  /** A card on the page, in reading order. */
  card: string;
  /** The card modal's name: what a tap on that card opens. */
  title: string;
  /** How a mouse opens it. */
  mouseOpen: 'click' | 'dblclick';
  route: { id: string; path: string; ready: string };
  /** The looks it is opened in at the landscape sizes. 200% text on the forum post is
   * MtgEngine#574. */
  looks: Look[];
  /** Controls that make room for the cards by moving off their column, and how many: each
   * must stay reachable, scrolled to and not covered. */
  controls?: { selector: string; count: number };
  /** A whole card that must be on screen as the page opens: the binder's tiles stand side by
   * side, so one shows whole or the page opened on the header (MtgEngine#573). */
  wholeCard?: string;
  /** A control that must be wholly on screen and uncovered as the page opens, nothing
   * scrolled: the binder's search, its first way to a card (MtgEngine#573 review). */
  onArrival?: string;
}

const HOSTS: Host[] = [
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
    // At 932 x 430 and 200% text its desktop header filled the screen (MtgEngine#573).
    looks: LARGE_TEXT_LOOKS,
    wholeCard: 'app-card-tile',
    onArrival: 'app-collection-detail app-card-grid-filters input.filter-input',
    // The search field, Filters, View and Select, wherever the page puts the bar.
    controls: {
      selector:
        'app-collection-detail app-card-grid-filters :is(input.filter-input, .filters-trigger, .view-trigger, .collection-select)',
      count: 4,
    },
  },
  {
    name: 'deck',
    card: 'app-card-tile.visual-card .ct-art',
    title: deck.cards[0].cardDetails.name,
    // The deck's single click shows the card's text instead.
    mouseOpen: 'dblclick',
    route: { id: 'deck-detail', path: '/deck/' + deck.id, ready: '.detail-header .back-btn' },
    looks: LARGE_TEXT_LOOKS,
    // The three boards, wherever the page puts them, and the header's Insights and More.
    controls: {
      selector: 'app-deck-detail :is(.board-tab, .deck-insights-btn, .deck-more-btn)',
      count: 5,
    },
  },
  {
    name: 'forum',
    card: '.card-list-section :is(.card-row, .visual-card-wrap, .text-row)',
    title: deck.cards[0].cardDetails.name,
    mouseOpen: 'click',
    route: { id: 'forum-post', path: `/forum/${FORUM_POST}`, ready: '.copy-deck-btn' },
    looks: [DEFAULT_LOOK],
  },
];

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
  if (host.wholeCard) await wholeCardShows(page, host.wholeCard, where);
  if (host.onArrival) {
    const box = await page
      .locator(host.onArrival)
      .first()
      .evaluate((el) => {
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
        const whole = r.top >= 0 && r.bottom <= innerHeight && !!hit && el.contains(hit);
        return whole ? null : `${Math.round(r.top)}..${Math.round(r.bottom)} of ${innerHeight}`;
      });
    expect.soft(box, `${host.onArrival} on screen as the page opens at ${where}`).toBeNull();
  }
}

/**
 * The page as it arrives: at least one card is wholly inside the screen, art and name, with
 * its middle uncovered. Measured on the first card, which is the topmost of its row.
 */
async function wholeCardShows(page: Page, selector: string, where: string) {
  const first = await page
    .locator(selector)
    .first()
    .evaluate((el) => {
      const r = el.getBoundingClientRect();
      const inside = r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth;
      const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
      return {
        box: `${Math.round(r.top)}..${Math.round(r.bottom)} of ${innerHeight}`,
        whole: inside && !!hit && el.contains(hit),
      };
    });
  // Soft, so one run reports every size and text setting that fails.
  expect
    .soft(first.whole, `a whole card on screen as it opens at ${where} (first card ${first.box})`)
    .toBe(true);
}

/**
 * Every control the selector names is drawn, and once scrolled to it is on screen with its
 * centre uncovered: making room for the cards hides nothing (MtgEngine#555).
 */
async function controlsReachable(page: Page, host: Host, where: string) {
  const controls = page.locator(host.controls!.selector);
  await expect(controls, `controls drawn at ${where}`).toHaveCount(host.controls!.count);
  for (const control of await controls.all()) {
    // A field has no text: its label names it.
    const name =
      (await control.getAttribute('aria-label')) ??
      (await control.textContent())!.trim().replace(/\s+/g, ' ');
    const blocked = await control.evaluate((el) => {
      el.scrollIntoView({ block: 'center' });
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.top < 0 || r.bottom > innerHeight) return 'off screen';
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (hit && el.contains(hit)) return null;
      return hit ? `covered by ${hit.tagName.toLowerCase()}.${hit.classList[0] ?? ''}` : 'nothing';
    });
    expect(blocked, `${name} at ${where}`).toBeNull();
  }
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
    const dialog = page.getByRole('dialog', { name: host.title });
    // Touch is the project's own setting (hasTouch), never inferred from its name.
    const touch = info.project.use.hasTouch;
    const views = [{ size: page.viewportSize()!, look: DEFAULT_LOOK }];
    if (touch)
      for (const size of LANDSCAPE) for (const look of host.looks) views.push({ size, look });
    for (const { size, look } of views) {
      await fonts(page, look.face);
      const face = look.face === 'dejavu' ? 'DejaVu Sans' : 'the system face';
      await sweep(page, {
        widths: [size],
        scales: [look.scale],
        each: async (step) => {
          const where = `${step.where} in ${face}`;
          await capture(
            page,
            `landscape-${host.name}-${step.width}x${step.height}-${look.scale * 100}-${look.face}`,
          );
          await firstCardShows(page, host, where);
          // On its name line, where it was shown: the rest of a deck card is under the next one.
          const first = page.locator(host.card).first();
          const position = { x: (await first.boundingBox())!.width / 2, y: 8 };
          if (touch) await first.tap({ position });
          else await first[host.mouseOpen]({ position });
          await expect(dialog, `${host.name}'s first card opens at ${where}`).toBeVisible();
          await page.keyboard.press('Escape');
          await expect(dialog).toBeHidden();
          if (host.controls) {
            await controlsReachable(page, host, where);
            await capture(
              page,
              `landscape-${host.name}-${step.width}x${step.height}-${look.scale * 100}-${look.face}-controls`,
            );
          }
        },
      });
    }
  });
}
