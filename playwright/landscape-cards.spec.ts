import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { FORUM_POST, forumPost } from './support/forum-post';
import { setLook, type Look } from './support/look';
import { noUnansweredApi, openRoute } from './support/open-route';
import { settle } from './support/settle';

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

/** CI's face on every machine: Linux draws both system-ui stacks in DejaVu Sans, about 18%
 * wider than Segoe UI, and at 932 x 430 the deck's header wrapped there and nowhere else. */
const DEJAVU = "'DejaVu Sans'";

/** Default text in CI's face: every page, at every size. */
const DEFAULT_LOOK: Look = { font: DEJAVU, scale: 1 };

/**
 * Default text, then 200% text in CI's face and in the system one. At 200% the deck's board
 * switch stacked three rows high and its five drawer buttons took a row each beside the rail,
 * so it opened on no card (MtgEngine#555). The project's own size is checked at default text.
 */
const LARGE_TEXT_LOOKS: Look[] = [DEFAULT_LOOK, { font: DEJAVU, scale: 2 }, { font: '', scale: 2 }];

/**
 * A text size as the app's own setting applies it (services/ui-preferences.service): the
 * scale, and from 125% the large-text flag, which widens the header rail.
 */
async function applyLook(page: Page, look: Look): Promise<void> {
  await setLook(page, look);
  await page.evaluate(
    (scale) => document.documentElement.toggleAttribute('data-large-text', scale >= 1.25),
    look.scale,
  );
}

interface Host {
  name: string;
  /** A card on the page, in reading order. */
  card: string;
  /** What a tap on that card opens. */
  open: (page: Page) => ReturnType<Page['getByRole']>;
  /** How a mouse opens it: the deck's single click shows the card's text instead. */
  mouseOpen: 'click' | 'dblclick';
  visit: (page: Page, context: BrowserContext) => ReturnType<typeof openRoute>;
  /** The looks it is opened in at the landscape sizes. 200% text on the binder and the forum
   * post is MtgEngine#573 and #574. */
  looks: Look[];
  /** Controls that make room for the cards by moving off their column: each must stay
   * reachable, scrolled to and not covered. */
  controls?: string;
}

const binder = fixture('collection-detail');
const deck = fixture('deck-detail');

const HOSTS: Host[] = [
  {
    name: 'collection',
    card: 'app-card-tile .ct-art',
    open: (page) => page.getByRole('dialog', { name: binder.cards[0].cardDetails.name }),
    mouseOpen: 'click',
    looks: [DEFAULT_LOOK],
    visit: async (page, context) => {
      for (const [url, json] of [
        ['**/api/collections/*/rows', binder.cards],
        ['**/api/collections/*/cards/*/metadata*', { language: 'en', condition: 'NM', tags: [] }],
      ] as const)
        await page.route(url, (r) => r.fulfill({ json }));
      return openRoute(page, context, {
        id: 'collection-detail',
        path: '/collection/' + binder.id,
        ready: '.detail-header .back-btn',
        signedIn: true,
      });
    },
  },
  {
    name: 'deck',
    card: 'app-card-tile.visual-card .ct-art',
    open: (page) => page.getByRole('dialog', { name: deck.cards[0].cardDetails.name }),
    mouseOpen: 'dblclick',
    looks: LARGE_TEXT_LOOKS,
    // The three boards and the five drawer buttons, wherever the page puts them.
    controls: 'app-deck-detail :is(.board-row, .detail-header) :is(.board-tab, .tool-btn)',
    visit: (page, context) =>
      openRoute(page, context, {
        id: 'deck-detail',
        path: '/deck/' + deck.id,
        ready: '.detail-header .back-btn',
        signedIn: true,
      }),
  },
  {
    name: 'forum',
    card: '.card-list-section :is(.card-row, .visual-card-wrap, .text-row)',
    open: (page) => page.getByRole('dialog', { name: deck.cards[0].cardDetails.name }),
    mouseOpen: 'click',
    looks: [DEFAULT_LOOK],
    visit: async (page, context) => {
      await page.route(`**/api/forum/${FORUM_POST}*`, (r) =>
        r.fulfill({ contentType: 'application/json', body: forumPost() }),
      );
      return openRoute(page, context, {
        id: 'forum-post',
        path: `/forum/${FORUM_POST}`,
        ready: '.copy-deck-btn',
        signedIn: true,
      });
    },
  },
];

/** What the card modal asks for, on every host: its printings, rulings and owned counts. */
async function answerCardModal(page: Page) {
  const printings = new Map<string, unknown>(
    [...binder.cards, ...deck.cards].map(
      (c: { oracleId: string; scryfallId: string; cardDetails: object }) => [
        c.oracleId,
        { ...c.cardDetails, scryfallId: c.scryfallId },
      ],
    ),
  );
  await page.route('**/api/cards/*/printings', (r) => {
    const oracleId = new URL(r.request().url()).pathname.split('/')[3];
    return r.fulfill({ json: printings.has(oracleId) ? [printings.get(oracleId)] : [] });
  });
  for (const [url, json] of [
    ['**/api/preferences', {}],
    ['**/api/cards/*/rulings', []],
    ['**/api/collections/owned', []],
    ['**/api/collections/owned-oracle-ids', []],
  ] as const)
    await page.route(url, (r) => r.fulfill({ json }));
  for (const url of ['**/api/explore/cards/*', '**/api/cards/by-name*'])
    await page.route(url, (r) => r.fulfill({ status: 404, json: {} }));
}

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
  // Measure the settled layout, not a frame of the resize: every transition ended, then two
  // frames for what a ResizeObserver writes back (the board row's height). On CI only the
  // reduced-motion project, whose transitions end at once, saw the deck's real 932 x 430 layout.
  await settle(page);
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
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

/**
 * Every control the selector names is drawn, and once scrolled to it is on screen with its
 * centre uncovered: making room for the cards hides nothing (MtgEngine#555).
 */
async function controlsReachable(page: Page, selector: string, where: string) {
  const controls = page.locator(selector);
  // Three boards and five drawer buttons.
  await expect(controls, `controls drawn at ${where}`).toHaveCount(8);
  for (const control of await controls.all()) {
    const name = (await control.textContent())!.trim().replace(/\s+/g, ' ');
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
    await answerCardModal(page);
    const api = await host.visit(page, context);
    const own = page.viewportSize()!;
    const views = [{ size: own, look: DEFAULT_LOOK }];
    // Touch is the project's own setting (hasTouch), never inferred from its name.
    if (info.project.use.hasTouch)
      for (const size of LANDSCAPE) for (const look of host.looks) views.push({ size, look });
    for (const { size, look } of views) {
      await page.setViewportSize(size);
      await applyLook(page, look);
      const where = `${size.width} x ${size.height}, ${look.scale * 100}% text in ${look.font ? 'DejaVu Sans' : 'the system face'}`;
      await firstCardShows(page, host, where);
      // On its name line, where it was shown: the rest of a deck card is under the next one.
      const first = page.locator(host.card).first();
      const box = (await first.boundingBox())!;
      const position = { x: box.width / 2, y: 8 };
      if (info.project.use.hasTouch) await first.tap({ position });
      else await first[host.mouseOpen]({ position });
      await expect(host.open(page), `${host.name}'s first card opens at ${where}`).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(host.open(page)).toBeHidden();
      if (host.controls) await controlsReachable(page, host.controls, where);
    }
    noUnansweredApi(api);
  });
}
