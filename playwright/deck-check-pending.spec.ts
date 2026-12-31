import type { BrowserContext, Page, Route, TestInfo } from '@playwright/test';
import {
  capture,
  fonts,
  tokenDump,
  expect,
  noCutText,
  noHorizontalScroll,
  openRoute,
  routeFixtures,
  settleLayout,
  sweep,
  test,
  textScale,
} from './support/kit';
import deckFixture from './fixtures/deck-detail.json';
import { openDeckFormat, DECK_READY, openRules } from './support/deck-page';
import { ruleDeck, measureVerdict } from './support/rule-deck';
import { pickDeckLayout, openDeckView, closeDeckView } from './support/deck-view';

// MtgEngine#1024: while the server has not judged a deck, nothing on the page reads as a result,
// and a check that fails is said and can be run again.

test.beforeEach(({}, info) => {
  if (info.title.includes('857') && info.project.name === 'forced-colors') return;
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'two sizes are enough');
});

const [sprite, land] = deckFixture.cards;

const judged = (over: Record<string, unknown> = {}) => ({
  isLegal: true,
  isComplete: true,
  cardCount: 60,
  issues: [] as string[],
  cards: [] as unknown[],
  minCards: 60,
  maxCards: null as number | null,
  ...over,
});

const tooMany = judged({
  isLegal: false,
  cards: [
    {
      oracleId: sprite.oracleId,
      name: sprite.cardDetails.name,
      copies: 5,
      issues: ['TooManyCopies'],
      outsideColors: [],
      limit: 4,
    },
  ],
});

const asCommander = judged({
  isLegal: false,
  issues: ['DeckSize', 'NoCommander'],
  minCards: 100,
  maxCards: 100,
});

const deck = (legality = judged()) => ({
  ...deckFixture,
  format: 'modern',
  legality,
  cards: [
    { ...sprite, quantity: 5 },
    { ...land, quantity: 55 },
  ],
});

/** Requests held until the test answers them. */
function held() {
  const waiting: Route[] = [];
  return {
    hold: (route: Route) => void waiting.push(route),
    async next(): Promise<Route> {
      await expect.poll(() => waiting.length).toBeGreaterThan(0);
      return waiting.shift()!;
    },
  };
}

async function open(page: Page, context: BrowserContext, legality = judged(), format = 'modern') {
  const answer = { ...deck(legality), format };
  const saves = held();
  const checks = held();
  await routeFixtures(page);
  await page.route('**/api/decks/' + answer.id, (r) =>
    r.request().method() === 'PUT' ? saves.hold(r) : r.fulfill({ json: answer }),
  );
  await page.route('**/api/decks/' + answer.id + '/legality', checks.hold);
  await page.route('**/api/decks/' + answer.id + '/cards/*', (r) =>
    r.fulfill({ json: { ...answer.cards[0], quantity: 4 } }),
  );
  await openRoute(page, context, {
    id: 'deck-detail',
    path: '/deck/' + answer.id,
    ready: DECK_READY,
    signedIn: true,
  });
  return { answer, saves, checks };
}

const status = (page: Page) => page.locator('.deck-status-btn');
const ticks = (page: Page) =>
  page.locator('.deck-status-btn .bi-check-circle-fill, .status-check .bi-check-circle-fill');

async function toCommander(page: Page) {
  await openDeckFormat(page);
  await page.getByRole('menuitemradio', { name: 'Commander', exact: true }).click();
  await page.locator('.side-panel-close').click();
}

/** The status button's size and the header's height: neither moves what is under it. The wide
 * header's title line draws no box of its own (MtgEngine#1098), so the header is measured. */
const place = (page: Page) =>
  status(page).evaluate((el) => ({
    width: el.getBoundingClientRect().width,
    line: el.closest('.detail-header')!.getBoundingClientRect().height,
  }));

/** Every width and text size the owner judges a state at, each with its picture. */
async function looks(page: Page, info: TestInfo, state: string) {
  const widths =
    info.project.name === 'se-375'
      ? [
          { width: 375, height: 667 },
          { width: 320, height: 568 },
        ]
      : [{ width: 1280, height: 800 }];
  await sweep(page, {
    widths,
    scales: [2, 1],
    each: async ({ width, scale, where }) => {
      await capture(page, `${state}-${width}-${(scale ?? 1) * 100}`);
      await noHorizontalScroll(page, where);
      await noCutText(page, '.side-panel.is-open app-deck-status-panel', { where });
    },
  });
}

test('a format change says Checking, with no tick, until the server answers', async ({
  page,
  context,
}, info) => {
  // A wide face, so the longest label is as wide here as under CI's Linux fonts.
  await fonts(page, 'dejavu');
  const { answer, saves } = await open(page, context);
  await expect(status(page)).toHaveText(/ · Legal$/);
  const before = await place(page);

  await toCommander(page);
  const save = await saves.next();
  await capture(page, 'format-checking');
  await expect(status(page)).toHaveText(/ · Checking…$/);
  await expect(ticks(page)).toHaveCount(0);
  const after = await place(page);
  // A phone has no width to reserve for the longest label; a wider header holds its place.
  if (info.project.name !== 'se-375') expect(after.width).toBe(before.width);

  const panel = await openRules(page);
  await expect(panel.locator('.status-check')).toHaveCount(5);
  await expect(panel.locator('.status-check .bi-dash-circle')).toHaveCount(5);
  await expect(ticks(page)).toHaveCount(0);
  await looks(page, info, 'format-checking-rules');

  // The new format may bring a Commander button, which can add a line of its own; the
  // verdict arriving moves nothing.
  const checking = await place(page);
  await save.fulfill({ json: { ...answer, format: 'commander', legality: asCommander } });
  await expect(status(page)).toHaveText(/ · 2 to fix$/);
  expect((await place(page)).line, 'what is under the header does not move').toBe(checking.line);
  await expect(panel.locator('.status-check .bi-check-circle-fill')).not.toHaveCount(0);
});

test('857 a failed format change restores the format and its verdict', async ({
  page,
  context,
}) => {
  await fonts(page, 'dejavu');
  const { saves } = await open(page, context);
  const before = await status(page).innerText();
  await toCommander(page);
  const save = await saves.next();
  await expect(status(page)).toHaveText(/ · Checking…$/);
  await save.fulfill({ status: 500, json: {} });

  await expect(status(page)).toHaveText(before);
  await expect(status(page)).toContainText('Modern');
});

test('a check that fails is said, shows no tick and runs again', async ({
  page,
  context,
}, info) => {
  const { checks } = await open(page, context, tooMany);
  await expect(status(page)).toHaveText(/ · 1 to fix$/);
  const panel = await openRules(page);
  await panel.getByRole('button', { name: 'Keep 4: ' + sprite.cardDetails.name }).click();

  const first = await checks.next();
  await capture(page, 'card-checking');
  await expect(status(page)).toHaveText(/ · Checking…$/);
  await expect(ticks(page)).toHaveCount(0);
  await first.fulfill({ status: 500, json: {} });

  await expect(status(page)).toHaveText(/ · Not checked$/);
  await expect(ticks(page)).toHaveCount(0);
  await expect(panel.locator('.empty-title')).toHaveText("Deck check didn't finish");
  await looks(page, info, 'check-failed-rules');

  await panel.getByRole('button', { name: 'Try again' }).click();
  const second = await checks.next();
  await expect(status(page)).toHaveText(/ · Checking…$/);
  await second.fulfill({ json: judged() });
  await expect(status(page)).toHaveText(/ · Legal$/);
});

test('the Decks page says Checking while a new format saves', async ({ page, context }, info) => {
  const row = {
    id: deckFixture.id,
    name: 'Faeries',
    coverUri: null,
    format: 'modern',
    commanderOracleId: null,
    cardCount: 60,
    brokenRuleCount: 0,
    legalityComplete: true,
    createdAt: '2026-03-20T10:00:00Z',
    updatedAt: '2026-04-01T10:00:00Z',
  };
  const saves = held();
  await routeFixtures(page);
  await page.route('**/api/decks', (r) => r.fulfill({ json: [row] }));
  await page.route('**/api/decks/' + row.id, saves.hold);
  await openRoute(page, context, {
    id: 'decks',
    path: '/deck',
    ready: '.verdict',
    signedIn: true,
  });
  const verdict = page.locator('.verdict');
  await expect(verdict).toHaveText('Legal');
  await page.locator('[aria-label^="Options for "]').click();
  await page.getByRole('menuitem', { name: /Set Format/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Set Format' });
  await dialog.getByRole('combobox', { name: 'Format: Modern', exact: true }).click();
  await page.getByRole('option', { name: 'Standard', exact: true }).click();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await saves.next();

  await expect(verdict).toHaveText('Checking…');
  await expect(page.locator('.verdict .bi-check-circle')).toHaveCount(0);
  const widths =
    info.project.name === 'se-375'
      ? [
          { width: 375, height: 667 },
          { width: 320, height: 568 },
        ]
      : [{ width: 1280, height: 800 }];
  await sweep(page, {
    widths,
    scales: [2, 1],
    each: async ({ width, scale, where }) => {
      await verdict.scrollIntoViewIfNeeded();
      await capture(page, `decks-checking-${width}-${(scale ?? 1) * 100}`);
      await noHorizontalScroll(page, where);
      await noCutText(page, '.verdict', { where });
    },
  });
});

test('"Breaks a rule" never says no card breaks one before the check ends', async ({
  page,
  context,
}, info) => {
  // A commander deck, where the page marks the card with five copies.
  const [bad] = tooMany.cards as { limit: number }[];
  const verdict = judged({
    isLegal: false,
    cards: [{ ...bad, limit: 1 }],
    minCards: 100,
    maxCards: 100,
  });
  const { answer, saves, checks } = await open(page, context, verdict, 'commander');
  await page.getByRole('button', { name: /^Filters/ }).click();
  const filters = page.getByRole('dialog', { name: 'Filters' });
  await filters.getByRole('switch', { name: 'Only cards that break a rule' }).click();
  await filters.getByRole('button', { name: 'Done' }).click();
  const empty = page.locator('.empty-state');
  await expect(empty).toHaveCount(0);

  const widths = info.project.name === 'se-375' ? [{ width: 375, height: 667 }] : undefined;
  const shoot = (state: string) =>
    sweep(page, {
      widths: widths ?? [{ width: 1280, height: 800 }],
      scales: [2, 1],
      each: async ({ width, scale, where }) => {
        await empty.scrollIntoViewIfNeeded();
        await capture(page, `breaks-${state}-${width}-${(scale ?? 1) * 100}`);
        await noHorizontalScroll(page, where);
        await noCutText(page, '.empty-state', { where });
      },
    });

  // A new format whose card data rules nothing out has no list until the server answers.
  await openDeckFormat(page);
  await page.getByRole('menuitemradio', { name: 'Modern', exact: true }).click();
  await page.locator('.side-panel-close').click();
  const toModern = await saves.next();
  await expect(empty.locator('.empty-title')).toHaveText('Checking the deck…');
  // A rule with no card to list: the empty list says it, not that no card breaks one.
  const short = judged({ isLegal: false, issues: ['DeckSize'], minCards: 75 });
  await toModern.fulfill({ json: { ...answer, format: 'modern', legality: short } });
  await expect(status(page)).toHaveText(/ · 1 to fix$/);
  await expect(empty.locator('.empty-sub')).toHaveText(
    'Card count: 60 cards. Modern needs at least 75.',
  );
  await shoot('no-card');

  // Back in Commander there is no last list until the server answers.
  await toCommander(page);
  const save = await saves.next();
  await expect(empty.locator('.empty-title')).toHaveText('Checking the deck…');
  await shoot('checking');
  await save.fulfill({ json: { ...answer, format: 'commander', legality: verdict } });
  await expect(empty).toHaveCount(0);

  // The same format keeps its list until the check fails.
  const panel = await openRules(page);
  await panel.getByRole('button', { name: 'Keep 1: ' + sprite.cardDetails.name }).click();
  const check = await checks.next();
  await expect(empty).toHaveCount(0);
  await check.fulfill({ status: 500, json: {} });
  await page.locator('.side-panel.is-open .side-panel-close').click();
  await expect(empty.locator('.empty-title')).toHaveText("Deck check didn't finish");
  await expect(empty).not.toContainText('No card here breaks a rule');
  await shoot('failed');
  await empty.getByRole('button', { name: 'Try again' }).click();
  await checks.next();
  await expect(empty).toHaveCount(0);
});

test('Build says a failed check and offers it again', async ({ page, context }, info) => {
  const { checks } = await open(page, context, tooMany);
  const panel = await openRules(page);
  await panel.getByRole('button', { name: 'Keep 4: ' + sprite.cardDetails.name }).click();
  await (await checks.next()).fulfill({ status: 500, json: {} });
  await expect(status(page)).toHaveText(/ · Not checked$/);
  await page.locator('.side-panel.is-open .side-panel-close').click();
  const widths =
    info.project.name === 'se-375'
      ? [
          { width: 375, height: 667 },
          { width: 320, height: 568 },
        ]
      : [{ width: 1280, height: 800 }];
  await sweep(page, {
    widths,
    scales: [2, 1],
    each: async ({ width, scale, where }) => {
      await capture(page, `header-failed-${width}-${(scale ?? 1) * 100}`);
      await noHorizontalScroll(page, where);
      await noCutText(page, '.detail-header', { where });
    },
  });
  await page.route('**/api/cards/search*', (r) => r.fulfill({ json: [] }));
  await (await openDeckView(page)).getByRole('button', { name: 'Build' }).click();

  const failed = page.locator('app-deck-build').getByRole('button', { name: 'Deck check failed' });
  await expect(failed).toBeVisible();
  // Yellow like the header's, not the red of a broken rule.
  const inks = await failed.evaluate((el) => {
    const probe = el.appendChild(document.createElement('i'));
    probe.style.color = 'var(--warning-yellow)';
    const warning = getComputedStyle(probe).color;
    probe.remove();
    return [getComputedStyle(el).color, warning];
  });
  expect(inks[0]).toBe(inks[1]);
  // One voice for the check: Build's on a phone, where it is a dialog, and the page's otherwise.
  const phone = info.project.name === 'se-375';
  await expect(page.locator('app-deck-check-announcer')).toHaveCount(1);
  await expect(page.locator('app-deck-build app-deck-check-announcer')).toHaveCount(phone ? 1 : 0);
  if (phone) await expect(page.locator('app-deck-build .name [aria-live]')).toHaveText('59 cards');
  await capture(page, 'build-failed');
  await failed.click();
  const sheet = page.getByRole('dialog', { name: 'Rules' });
  await expect(sheet.locator('.empty-title')).toHaveText("Deck check didn't finish");
  await capture(page, 'build-failed-sheet');
  await sheet.getByRole('button', { name: 'Try again' }).click();
  await checks.next();
  await expect(sheet.getByText('Checking the deck…')).toBeVisible();
  expect(
    await sheet.evaluate((el) => el.contains(document.activeElement)),
    'focus stays in the sheet',
  ).toBe(true);
  await capture(page, `build-checking-${info.project.name}`);
});

test('857 Modern replaces old marks and lists all forty problems', async ({ page, context }) => {
  const modern = await ruleDeck(page);
  const saves = held();
  await page.route('**/api/decks/' + modern.id, (r) =>
    r.request().method() === 'PUT'
      ? saves.hold(r)
      : r.fulfill({
          json: {
            ...modern,
            format: 'legacy',
            legality: {
              ...modern.legality,
              cards: [{ ...modern.legality.cards[0], issues: ['Banned'] }],
            },
          },
        }),
  );
  await openRoute(page, context, {
    id: 'deck-detail',
    path: '/deck/' + modern.id,
    ready: DECK_READY,
    signedIn: true,
  });
  await pickDeckLayout(page, 'Stacks');
  const marks = page.locator('.rule-mark');
  await expect.soft(marks.first()).toHaveAttribute('aria-label', 'Banned', { timeout: 1000 });
  await openDeckFormat(page);
  await page.getByRole('menuitemradio', { name: 'Modern', exact: true }).click();
  await page.locator('.side-panel-close').click();
  const save = await saves.next();
  expect(save.request().postDataJSON().format).toBe('modern');
  await expect(status(page)).toHaveText(/ · Checking…$/);
  await expect(marks).toHaveCount(0);
  await measureVerdict(page, () => save.fulfill({ json: modern }));
  await expect(status(page)).toHaveText(/ · 40 to fix$/);
  for (const layout of ['Stacks', 'List'] as const) {
    if (layout === 'List') await pickDeckLayout(page, layout);
    await capture(page, 'modern-' + layout);
    await tokenDump(marks, 'marks-' + layout);
    if (layout === 'Stacks') {
      const icon = marks.first();
      await expect(icon).toHaveCSS('position', 'absolute');
      // The name and casting cost share the top strip of the scan.
      const clearance = await icon.evaluate((el) => {
        const tile = el.closest('app-card-tile')!.getBoundingClientRect();
        return (el.getBoundingClientRect().top - tile.top) / tile.width;
      });
      expect(clearance).toBeGreaterThanOrEqual(0.12);
      if (!(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)))
        await expect(icon).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    }
    await expect.soft(marks).toHaveCount(40, { timeout: 1000 });
    await expect.soft(marks.first()).toHaveAttribute('aria-label', 'Not legal', { timeout: 1000 });
    await noHorizontalScroll(page, layout);
  }
  const panel = await openRules(page);
  await expect(panel.locator('.status-problem')).toHaveCount(40);
  await capture(page, 'modern-panel');
  await panel.locator('.status-problem').last().scrollIntoViewIfNeeded();
  await expect(panel.locator('.status-problem').last()).toBeInViewport();
  await noHorizontalScroll(page, 'rules');
  if (page.viewportSize()?.width === 375) {
    await sweep(page, {
      widths: [320, 414, 744],
      scales: [2, 1],
      each: async ({ where, width, scale }) => {
        await noHorizontalScroll(page, where);
        await capture(page, 'modern-panel-' + width + '-' + scale);
      },
    });
  }
});
/** How a marked tile and its triangle are drawn. */
const measureMarks = (page: Page) =>
  page.locator('app-card-tile .rule-mark').evaluateAll((marks) =>
    marks.map((mark) => {
      const tile = mark.closest('app-card-tile')!;
      const box = mark.getBoundingClientRect();
      const card = tile.querySelector('.ct-art')!.getBoundingClientRect();
      const siblings = Array.from(tile.parentElement!.querySelectorAll(':scope > app-card-tile'));
      // The card stacked over this one: lower down in the same column, not a grid neighbour.
      const next = siblings
        .slice(siblings.indexOf(tile) + 1)
        .map((other) => other.getBoundingClientRect())
        .find(
          (other) => other.top > card.top + 1 && other.left < box.right && other.right > box.left,
        );
      return {
        inset: Math.round(card.right - box.right),
        // The title strip with the name and the cost ends about 0.15 card widths down.
        belowTitle: (box.top - card.top) / card.width,
        covered: next ? Math.round(box.bottom - next.top) : 0,
        outline: getComputedStyle(tile).outlineStyle,
      };
    }),
  );

// Commander once drew its own tints and frames, so both formats are held to the one look.
async function markedDeck(page: Page, format: 'modern' | 'commander') {
  const deck = await ruleDeck(page);
  if (format === 'modern') return deck;
  const kinds = [['TooManyCopies'], ['ColorIdentity'], ['TooManyCopies', 'ColorIdentity']];
  deck.legality.cards.forEach((card, i) => (card.issues = kinds[i % 3]));
  return { ...deck, format };
}

for (const [layout, density, format] of [
  ['Stacks', 'Half', 'modern'],
  ['Stacks', 'Name', 'modern'],
  ['Grid', 'Full card', 'modern'],
  ['Stacks', 'Half', 'commander'],
  ['Stacks', 'Name', 'commander'],
  ['Grid', 'Full card', 'commander'],
] as const) {
  test(`857 marks sit on the card with no box, ${format} ${layout} ${density}`, async ({
    page,
    context,
  }) => {
    const deck = await markedDeck(page, format);
    await page.route('**/api/decks/' + deck.id, (r) => r.fulfill({ json: deck }));
    await openRoute(page, context, {
      id: 'deck-detail',
      path: '/deck/' + deck.id,
      ready: DECK_READY,
      signedIn: true,
    });
    await pickDeckLayout(page, layout);
    const view = await openDeckView(page);
    await view.getByRole('radio', { name: density, exact: true }).click();
    await closeDeckView(page);
    await expect(page.locator('app-card-tile .rule-mark')).toHaveCount(40);
    await settleLayout(page);
    await capture(page, `marks-${format}-${layout}-${density.split(' ')[0]}`);
    const marks = await measureMarks(page);
    for (const mark of marks) {
      expect(mark.inset).toBeGreaterThanOrEqual(5);
      expect(mark.inset).toBeLessThanOrEqual(7);
      expect(mark.belowTitle).toBeGreaterThanOrEqual(0.155);
      expect(mark.covered).toBeLessThanOrEqual(0);
      expect(mark.outline).toBe('none');
    }
    // No tint over the card, and each mark reads once: a name and no description.
    const tints = await page
      .locator('app-card-tile:has(.rule-mark)')
      .evaluateAll((tiles) =>
        tiles.map(
          (tile) =>
            `${getComputedStyle(tile, '::after').backgroundColor} ${getComputedStyle(tile.querySelector('.ct-art')!, '::after').backgroundColor}`,
        ),
      );
    // Clear, whatever colour the clear is: forced colors reports a transparent white.
    for (const tint of tints) expect(tint).toMatch(/^rgba\([\d, ]+, 0\) rgba\([\d, ]+, 0\)$/);
    const first = page.locator('app-card-tile .rule-mark').first();
    await expect(first).toHaveRole('img');
    await expect(first).toHaveAccessibleName(
      format === 'modern' ? 'Not legal' : /^(Too many|Off color)/,
    );
    await expect(first).toHaveAccessibleDescription('');
  });
}

for (const format of ['modern', 'commander'] as const) {
  test(`857 a marked list row is drawn like every other row, ${format}`, async ({
    page,
    context,
  }) => {
    await fonts(page, 'dejavu');
    const deck = await markedDeck(page, format);
    await page.route('**/api/decks/' + deck.id, (r) => r.fulfill({ json: deck }));
    await openRoute(page, context, {
      id: 'deck-detail',
      path: '/deck/' + deck.id,
      ready: DECK_READY,
      signedIn: true,
    });
    await pickDeckLayout(page, 'List');
    await expect(page.locator('.card-row .rule-mark')).toHaveCount(40);
    // The View menu closed over the list: a resting pointer would give one row its hover look.
    await page.mouse.move(0, 0);
    const looks = () =>
      page.locator('.card-row').evaluateAll((rows) =>
        rows.map((row) => {
          const style = getComputedStyle(row);
          return `${style.outlineStyle} ${style.backgroundColor} ${style.borderTopColor}`;
        }),
      );
    // Polled: the row the pointer left takes 150 ms to lose its hover background.
    await expect.poll(async () => new Set(await looks()).size).toBe(1);
  });
}

test('857 marks sit on the card with no box, Stacks Name at 200% text', async ({
  page,
  context,
}) => {
  const deck = await ruleDeck(page);
  await page.route('**/api/decks/' + deck.id, (r) => r.fulfill({ json: deck }));
  await openRoute(page, context, {
    id: 'deck-detail',
    path: '/deck/' + deck.id,
    ready: DECK_READY,
    signedIn: true,
  });
  await pickDeckLayout(page, 'Stacks');
  const view = await openDeckView(page);
  await view.getByRole('radio', { name: 'Name', exact: true }).click();
  await closeDeckView(page);
  await textScale(page, 2);
  await expect(page.locator('app-card-tile .rule-mark')).toHaveCount(40);
  await settleLayout(page);
  await capture(page, 'marks-Stacks-Name-200');
  // The next card in the stack starts below the whole sign.
  for (const mark of await measureMarks(page)) expect(mark.covered).toBeLessThanOrEqual(0);
});

test('857 Free arrange marks the same cards', async ({ page, context }) => {
  const deck = await ruleDeck(page);
  await page.route('**/api/decks/' + deck.id, (r) => r.fulfill({ json: deck }));
  await openRoute(page, context, {
    id: 'deck-detail',
    path: '/deck/' + deck.id,
    ready: DECK_READY,
    signedIn: true,
  });
  await pickDeckLayout(page, 'Free arrange');
  await expect(page.locator('app-card-tile.free-card .rule-mark')).toHaveCount(40);
});

test('857 a mouse on a mark still reaches its card', async ({ page, context }, info) => {
  test.skip(!!info.project.use.hasTouch, 'no pointer to hover or drag with');
  const deck = await ruleDeck(page);
  await page.route('**/api/decks/' + deck.id, (r) => r.fulfill({ json: deck }));
  await openRoute(page, context, {
    id: 'deck-detail',
    path: '/deck/' + deck.id,
    ready: DECK_READY,
    signedIn: true,
  });
  await pickDeckLayout(page, 'Stacks');
  const tile = page.locator('app-card-tile:has(.rule-mark)').first();
  const mark = tile.locator('.rule-mark');
  await mark.scrollIntoViewIfNeeded();
  await settleLayout(page);
  const at = (await mark.boundingBox())!;
  const x = at.x + at.width / 2;
  const y = at.y + at.height / 2;
  // The mark is what the pointer is on, so its name can show.
  expect(
    await page.evaluate(
      ([px, py]) => !!document.elementFromPoint(px, py)?.closest('.rule-mark'),
      [x, y],
    ),
  ).toBe(true);
  await page.mouse.move(x, y);
  await expect(tile.locator('.card-bottom')).toHaveCSS('opacity', '1');
  await tile.evaluate((el) =>
    el.addEventListener('contextmenu', () => el.setAttribute('data-menu', ''), { once: true }),
  );
  await page.mouse.click(x, y, { button: 'right' });
  await expect(tile).toHaveAttribute('data-menu', '');
  await page.mouse.down();
  await page.mouse.move(x, y + 60, { steps: 6 });
  await expect(page.locator('app-card-tile.is-stack-dragging')).toHaveCount(1);
  await page.mouse.up();
  await mark.dblclick();
  await expect(page.locator('app-card-modal')).toBeVisible();
});

test('857 a phone reader can find out why a card is marked', async ({ page, context }, info) => {
  test.skip(!info.project.use.hasTouch, 'a mouse reads the name on the mark itself');
  const deck = await ruleDeck(page);
  await page.route('**/api/decks/' + deck.id, (r) => r.fulfill({ json: deck }));
  await openRoute(page, context, {
    id: 'deck-detail',
    path: '/deck/' + deck.id,
    ready: DECK_READY,
    signedIn: true,
  });
  await pickDeckLayout(page, 'Grid');
  await page.locator('app-card-tile:has(.rule-mark)').first().tap();
  const sheet = page.locator('.qty-sheet');
  await expect(sheet.locator('.rule-reason')).toHaveText('Not legal', { timeout: 2000 });
  await settleLayout(page);
  await capture(page, 'why-sheet');
  await sheet.getByRole('button', { name: 'Card details' }).tap();
  const window = page.locator('app-card-modal');
  await expect(window.locator('.rule-reason')).toBeVisible();
  await expect(window.locator('.rule-reason')).toHaveText('Not legal');
  await settleLayout(page);
  await capture(page, 'why-window');
  await noHorizontalScroll(page, 'card window');
});

test('857 offline hides a previously legal verdict', async ({ page, context }) => {
  await fonts(page, 'dejavu');
  await open(page, context);
  await expect(status(page)).toHaveText(/ · Legal$/);
  await context.setOffline(true);
  await expect(status(page)).toHaveText(/ · Not checked$/);
  await expect(ticks(page)).toHaveCount(0);
});
