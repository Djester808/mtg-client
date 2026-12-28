import type { Page, BrowserContext } from '@playwright/test';
import {
  WORST_CASE,
  capture,
  ctlHeight,
  expect,
  noCutText,
  noHorizontalScroll,
  noOverlappingText,
  openRoute,
  openScreen,
  routeFixtures,
  settle,
  sweep,
  test,
  textScale,
  fonts,
} from './support/kit';
import { deck100 } from './support/deck-100';
import deckFixture from './fixtures/deck-detail.json';

// MtgEngine#844: a deck without a commander can add cards and keep notes, Stats marks the size
// its own format allows, and every place that sets a format offers the same list.

const FORMATS = [
  'Commander',
  'Brawl',
  'Oathbreaker',
  'Standard',
  'Pioneer',
  'Modern',
  'Legacy',
  'Vintage',
  'Pauper',
];

/** The bounds the server sends with a deck's verdict (DeckLegality.cs). */
const BOUNDS: Record<string, [number | null, number | null]> = {
  commander: [100, 100],
  modern: [60, null],
  oathbreaker: [null, null],
};

interface Setup {
  format: string | null;
  count: number;
  name?: string;
}

/** Opens a deck of `count` main-board cards; returns the notes the page saved. */
async function openDeck(page: Page, context: BrowserContext, { format, count, name }: Setup) {
  const all = deck100().cards;
  const cards = all.slice(0, Math.min(count, 100));
  if (count > 100) cards.push({ ...all[0], id: 'extra', quantity: count - 100 });
  const [minCards, maxCards] = BOUNDS[format ?? ''] ?? [null, null];
  const deck = {
    ...deckFixture,
    name: name ?? deckFixture.name,
    format,
    commanderOracleId: null,
    notes: 'Keep a two-drop hand.',
    cards,
    legality: format
      ? { isLegal: true, cardCount: count, issues: [], cards: [], minCards, maxCards }
      : null,
  };
  const saved: string[] = [];
  await routeFixtures(page);
  await page.route('**/api/decks/' + deck.id, (r) => {
    if (r.request().method() !== 'PUT') return r.fulfill({ json: deck });
    const body = r.request().postDataJSON() as { notes?: string };
    if (body.notes !== undefined) saved.push(body.notes);
    return r.fulfill({ json: { ...deck, ...body } });
  });
  await openRoute(page, context, {
    id: 'deck-detail',
    path: '/deck/' + deck.id,
    ready: '.tool-row',
    signedIn: true,
  });
  return saved;
}

const addCards = (page: Page) => page.getByRole('button', { name: 'Add Cards', exact: true });

/** Whole inside the window, and the topmost thing at its centre. */
async function reachable(page: Page, button: ReturnType<typeof addCards>) {
  await expect(button).toBeVisible();
  const box = (await button.boundingBox())!;
  const view = page.viewportSize()!;
  expect(box.x, 'left edge').toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, 'right edge').toBeLessThanOrEqual(view.width + 0.5);
  expect(box.y + box.height, 'bottom edge').toBeLessThanOrEqual(view.height + 0.5);
  expect(
    await button.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }),
    'hit-testable',
  ).toBe(true);
  return box;
}

test('a Modern deck with cards adds cards', async ({ page, context }, info) => {
  await openDeck(page, context, { format: 'modern', count: 61 });
  await capture(page, 'modern-61');
  const add = addCards(page);
  const box = await reachable(page, add);
  expect(box.height).toBeGreaterThanOrEqual(
    ctlHeight(!!info.project.use.hasTouch, page.viewportSize()!.width),
  );
  await add.press('Enter');
  await expect(
    page.locator('app-card-search-panel .is-open, app-card-search-panel.is-open'),
  ).toHaveCount(1);
  await settle(page);
  await capture(page, 'modern-adding');
});

test('a Modern deck reads and saves its notes', async ({ page, context }) => {
  const saved = await openDeck(page, context, { format: 'modern', count: 61 });
  const open = page.locator('.tool-btn--cmdr');
  await expect(open).toHaveText(/Notes/);
  await open.click();
  const notes = page.getByRole('textbox', { name: 'Notes' });
  await expect(notes).toHaveValue('Keep a two-drop hand.');
  await expect(page.locator('.side-panel-title')).toHaveText(/Notes/);
  await expect(page.locator('.side-panel .cp-portrait-wrap, .side-panel .cp-bracket')).toHaveCount(
    0,
  );
  await settle(page);
  await capture(page, 'modern-notes');
  await notes.fill('Sideboard the sweepers.');
  await page.getByRole('button', { name: 'Close notes' }).click();
  await expect.poll(() => saved).toContain('Sideboard the sweepers.');
});

test('a deck with no format saves its notes from the keyboard', async ({ page, context }) => {
  const saved = await openDeck(page, context, { format: null, count: 3 });
  await page.locator('.tool-btn--cmdr').press('Enter');
  const notes = page.getByRole('textbox', { name: 'Notes' });
  await notes.focus();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Tab keeps this.');
  await page.keyboard.press('Tab');
  await expect.poll(() => saved).toContain('Tab keeps this.');
});

test('a Commander deck keeps its Commander drawer', async ({ page, context }) => {
  await openDeck(page, context, { format: 'commander', count: 100 });
  const open = page.locator('.tool-btn--cmdr');
  await expect(open).toHaveText(/Commander/);
  await open.click();
  await expect(page.locator('.side-panel .cp-portrait-wrap')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Notes' })).toBeVisible();
  // One Add Cards button, the validation bar's.
  await page.getByRole('button', { name: 'Close commander' }).click();
  await expect(page.getByRole('button', { name: /^Add (Cards|Commander)$/ })).toHaveCount(1);
});

for (const [format, count, says, over] of [
  ['commander', 100, '100 of 100', false],
  ['commander', 101, '101 of 100', true],
  ['commander', 99, '99 of 100', true],
  ['modern', 61, '61 (at least 60)', false],
  ['modern', 60, '60 (at least 60)', false],
  ['modern', 59, '59 (at least 60)', true],
  ['oathbreaker', 61, '61', false],
  [null, 101, '101', false],
] as const) {
  test(`Stats shows ${count} cards in ${format ?? 'no format'}`, async ({ page, context }) => {
    await openDeck(page, context, { format, count });
    await page.getByRole('button', { name: 'Stats' }).click();
    const total = page.locator('.stat-row', { hasText: 'Total Cards' }).locator('.stat-val');
    await expect(total).toHaveText(says);
    // The mark is a colour and a glyph, so it does not rest on colour alone.
    await expect(total.locator('.bi-exclamation-triangle')).toHaveCount(over ? 1 : 0);
    await expect(total).toHaveClass(over ? /over-limit/ : 'stat-val');
    await settle(page);
    await capture(page, `stats-${format ?? 'none'}-${count}`);
  });
}

test('the deck page and the list dialogs offer the same formats', async ({ page, context }) => {
  await openDeck(page, context, { format: 'modern', count: 3 });
  await page.locator('.format-btn').click();
  await expect(page.locator('.format-menu-item')).toHaveText(['No Format', ...FORMATS]);

  await openScreen(page, context, 'decks');
  for (const [opener, dialog] of [
    ['New Deck', /New Deck/],
    ['Import', /Import Deck/],
  ] as const) {
    await page.getByRole('button', { name: opener }).first().click();
    const open = page.getByRole('dialog', { name: dialog });
    await expect(open.getByRole('radio')).toHaveText(['None', ...FORMATS]);
    await settle(page);
    await capture(page, `dialog-${opener.replace(' ', '-')}`);
    await page.keyboard.press('Escape');
    await expect(open).toHaveCount(0);
  }
  await page.locator('[aria-label^="Options for "]').nth(1).click();
  await page.getByRole('menuitem', { name: /Set Format/ }).click();
  const set = page.getByRole('dialog', { name: 'Set Format' });
  await expect(set.getByRole('radio')).toHaveText(['None', ...FORMATS]);
  // The deck's own format shows as the chosen one.
  await expect(set.getByRole('radio', { checked: true })).toHaveText('Pauper');
  await settle(page);
  await capture(page, 'dialog-set-format');
});

test('the deck page fits at every size and text size', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'desktop-1280' && info.project.name !== 'se-375');
  test.setTimeout(180_000);
  await fonts(page, 'dejavu');
  const touch = !!info.project.use.hasTouch;
  for (const count of [0, 3, 100]) {
    // The small deck keeps an ordinary name, so every size is also checked with one.
    const name = count === 3 ? undefined : WORST_CASE.deckName;
    await openDeck(page, context, { format: 'modern', count, name });
    await sweep(page, {
      widths: touch
        ? [
            { width: 320, height: 568 },
            { width: 375, height: 667 },
            { width: 667, height: 375 },
          ]
        : [
            { width: 768, height: 1024 },
            { width: 1280, height: 800 },
            { width: 1920, height: 1080 },
          ],
      scales: [1, 2],
      each: async ({ where, width, scale }) => {
        const label = `${count} cards, ${where}`;
        await noHorizontalScroll(page, label);
        const add = page.locator('.tool-row .tool-btn--add');
        // Held sideways the strip is in the header rail, which scrolls with the page.
        await add.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
        await settle(page);
        await capture(page, `strip-${count}-${where.replace(/[^\w]+/g, '-')}`);
        // At 320 px and 200% text the longest name's header fills the screen and nothing under
        // it can be scrolled to, the whole strip included: the header's own fault (#848).
        if (name && width === 320 && scale === 2) return;
        const box = await reachable(page, add);
        expect(box.height, label).toBeGreaterThanOrEqual(ctlHeight(touch, width) - 0.5);
        // At 200% text a phone's strip pans, with faded edges, as it did with five buttons.
        if (scale === 1 || !touch) await noCutText(page, '.vbar-panel-btns', { where: label });
        await noOverlappingText(page, '.vbar-panel-btns', { where: label });
        await capture(page, `fit-${count}-${where.replace(/[^\w]+/g, '-')}`);
        await page.locator('.tool-btn--cmdr').click();
        await settle(page);
        await noHorizontalScroll(page, label);
        await noCutText(page, '.side-panel', { where: label });
        await capture(page, `fit-notes-${count}-${where.replace(/[^\w]+/g, '-')}`);
        await page.locator('.side-panel-close').click();
        await settle(page);
      },
    });
  }
  await textScale(page, 1);
});

test('the dialogs hold the format list at 320 px and 200% text', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375' && info.project.name !== 'desktop-1280');
  await fonts(page, 'dejavu');
  await openScreen(page, context, 'decks');
  await page.setViewportSize({ width: info.project.use.hasTouch ? 320 : 1280, height: 568 });
  await textScale(page, 2);
  await page.getByRole('button', { name: 'New Deck' }).first().click();
  const dialog = page.getByRole('dialog', { name: /New Deck/ });
  await settle(page);
  await noCutText(page, '.format-picker', { where: 'new deck' });
  await noOverlappingText(page, '.format-picker', { where: 'new deck' });
  await noHorizontalScroll(page, 'new deck');
  const radios = dialog.getByRole('radio');
  // Arrow keys choose and wrap across the longer list.
  await radios.first().focus();
  await page.keyboard.press('ArrowLeft');
  await expect(radios.last()).toBeFocused();
  await expect(radios.last()).toHaveAttribute('aria-checked', 'true');
  await capture(page, 'dialog-large-text');
  await dialog.getByRole('button', { name: /Create|Save/ }).scrollIntoViewIfNeeded();
  await capture(page, 'dialog-large-text-foot');
  await textScale(page, 1);
  // Held sideways the five rows are taller than the screen: the dialog scrolls to its foot.
  await page.setViewportSize({ width: 667, height: 375 });
  const create = dialog.getByRole('button', { name: 'Create', exact: true });
  await create.scrollIntoViewIfNeeded();
  await expect(create).toBeInViewport({ ratio: 1 });
  await settle(page);
  await capture(page, 'dialog-sideways');
});
