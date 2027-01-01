import type { Page, BrowserContext, Locator } from '@playwright/test';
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
  wideFace,
} from './support/kit';
import { deck100 } from './support/deck-100';
import deckFixture from './fixtures/deck-detail.json';
import {
  openDeckFormat,
  DECK_READY,
  moreItem,
  openCommander,
  openInsights,
  pickMore,
} from './support/deck-page';
import { openDeckView } from './support/deck-view';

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
  tags?: string[];
}

/** Opens a deck of `count` main-board cards; returns the notes the page saved. */
async function openDeck(page: Page, context: BrowserContext, { format, count, name, tags }: Setup) {
  const all = deck100().cards;
  const cards = all.slice(0, Math.min(count, 100));
  if (count > 100) cards.push({ ...all[0], id: 'extra', quantity: count - 100 });
  const [minCards, maxCards] = BOUNDS[format ?? ''] ?? [null, null];
  const deck = {
    ...deckFixture,
    name: name ?? deckFixture.name,
    format,
    tags: tags ?? [],
    commanderOracleId: null,
    notes: 'Keep a two-drop hand.',
    cards,
    legality: format
      ? {
          isLegal: true,
          cardCount: count,
          issues: [] as string[],
          cards: [],
          minCards,
          maxCards,
        }
      : null,
  };
  const saved: string[] = [];
  // As the server judges it: outside the bounds is not legal, and says why.
  if (
    deck.legality &&
    ((minCards !== null && count < minCards) || (maxCards !== null && count > maxCards))
  )
    deck.legality = { ...deck.legality, isLegal: false, issues: ['DeckSize'] };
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
    ready: DECK_READY,
    signedIn: true,
  });
  return saved;
}

const addCards = (page: Page) => page.getByRole('button', { name: 'Add cards', exact: true });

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
  await pickMore(page, 'Notes');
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

// MtgEngine#1158: one panel for every format; a format without commanders has no Commander tab.
test('the panel of a Modern deck offers Rules and Insights only', async ({ page, context }) => {
  await openDeck(page, context, { format: 'modern', count: 61 });
  await openInsights(page);
  await expect(page.locator('.side-panel .panel-tabs [role=tab]')).toHaveText([
    'Rules',
    'Insights',
  ]);
  await settle(page);
  await capture(page, 'modern-insights-tabs');
});

test('a deck with no format saves its notes from the keyboard', async ({ page, context }) => {
  const saved = await openDeck(page, context, { format: null, count: 3 });
  await page.locator('.deck-more-btn').press('Enter');
  await moreItem(page.locator('#deck-more-menu'), 'Notes').press('Enter');
  const notes = page.getByRole('textbox', { name: 'Notes' });
  await notes.focus();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Tab keeps this.');
  await page.keyboard.press('Tab');
  await expect.poll(() => saved).toContain('Tab keeps this.');
});

test('a Commander deck keeps its Commander drawer', async ({ page, context }) => {
  await openDeck(page, context, { format: 'commander', count: 100 });
  await openCommander(page);
  await expect(page.locator('.side-panel [role=tab][aria-selected=true]')).toHaveText('Commander');
  await expect(page.locator('.side-panel .cp-portrait-wrap')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Notes' })).toBeVisible();
  // One button that adds cards, the header's.
  await page.getByRole('button', { name: 'Close commander' }).click();
  await expect(page.getByRole('button', { name: /^Add (cards|commander)$/ })).toHaveCount(1);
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
    await openInsights(page);
    const total = page.locator('app-deck-insights .stat-val');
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
  await openDeckFormat(page);
  await expect(page.locator('.format-menu-item')).toHaveText(['No Format', ...FORMATS]);

  await openScreen(page, context, 'decks');
  for (const [opener, dialog] of [
    ['New Deck', /New Deck/],
    ['Import', /Import deck/],
  ] as const) {
    await page.getByRole('button', { name: opener }).first().click();
    const open = page.getByRole('dialog', { name: dialog });
    // A list opened while the window still slides in can close again under a late scroll.
    await settle(open);
    const first = opener === 'Import' ? 'From the list' : 'No format';
    await formatButton(open, first).click();
    await expect(page.getByRole('option')).toHaveText([first, ...FORMATS]);
    await settle(page);
    await capture(page, `dialog-${opener.replace(' ', '-')}`);
    // Escape closes the list first, then the dialog.
    await page.keyboard.press('Escape');
    await expect(page.getByRole('option')).toHaveCount(0);
    await expect(open).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(open).toHaveCount(0);
  }
  await page.locator('[aria-label^="Options for "]').nth(1).click();
  await page.getByRole('menuitem', { name: /Set Format/ }).click();
  const set = page.getByRole('dialog', { name: 'Set Format' });
  // The deck's own format shows as the chosen one.
  await formatButton(set, 'Pauper').click();
  await expect(page.getByRole('option')).toHaveText(['No format', ...FORMATS]);
  await expect(page.getByRole('option', { selected: true })).toHaveText('Pauper');
  await settle(page);
  await capture(page, 'dialog-set-format');
});

/** The dialogs' Format dropdown, which names the format it shows. */
const formatButton = (dialog: Locator, chosen: string) =>
  dialog.getByRole('combobox', { name: `Format: ${chosen}`, exact: true });

/** Chooses `label` in the deck page's format menu. */
async function chooseFormat(page: Page, label: string) {
  await openDeckFormat(page);
  await page.getByRole('menuitemradio', { name: label, exact: true }).click();
}

for (const fails of [false, true]) {
  test(`a new format is not judged by the old limits ${fails ? 'and a refused save restores them' : 'while the save is out'}`, async ({
    page,
    context,
  }) => {
    await openDeck(page, context, { format: 'commander', count: 61 });
    await page.route('**/api/decks/' + deckFixture.id, async (r) => {
      if (r.request().method() !== 'PUT') return r.fallback();
      if (fails) await r.abort();
      // Held: never answered.
    });
    await chooseFormat(page, 'Modern');
    await page.locator('.side-panel-close').click();
    await openInsights(page);
    const total = page.locator('app-deck-insights .stat-val');
    if (fails) {
      // The deck is Commander again, so Commander's limit is the right one.
      await expect(page.locator('.deck-status-btn')).toHaveText(/Commander/);
      await expect(total).toHaveText('61 of 100');
      return;
    }
    await expect(total).toHaveText('61');
    await expect(total).toHaveClass('stat-val');
  });
}

test('changing format from Notes switches to Rules and keeps focus on Format', async ({
  page,
  context,
}, info) => {
  // A finger's drawer covers the header, so the format cannot be changed under it.
  test.skip(!!info.project.use.hasTouch);
  await openDeck(page, context, { format: 'modern', count: 3 });
  await pickMore(page, 'Notes');
  await chooseFormat(page, 'Pauper');
  await expect(page.locator('.side-panel.is-open .format-btn')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.outerHTML.slice(0, 160)))
    .toContain('format-btn');
});

for (const format of ['modern', 'commander']) {
  test(`offline, the ${format} search panel can still be closed`, async ({
    page,
    context,
  }, info) => {
    await openDeck(page, context, { format, count: 61 });
    await addCards(page).click();
    await context.setOffline(true);
    const close = page.getByRole('button', { name: 'Close', exact: true });
    await expect(close).toBeEnabled();
    // A finger's panel covers the button; its own X closes it there.
    if (info.project.use.hasTouch) await page.getByRole('button', { name: 'Close search' }).click();
    else await close.click();
    // Closed, it needs the connection again, and does not react to a pointer over it.
    await expect(addCards(page)).toBeDisabled();
    const paint = () => addCards(page).evaluate((el) => getComputedStyle(el).backgroundColor);
    await page.mouse.move(0, 0);
    await settle(page);
    const resting = await paint();
    await addCards(page).hover({ force: true });
    await settle(page);
    expect(await paint()).toBe(resting);
  });
}

test('Add Cards keeps its width, and takes focus back from the search panel', async ({
  page,
  context,
}) => {
  await openDeck(page, context, { format: 'modern', count: 61 });
  const button = page.locator('.header-add-btn');
  const width = (await button.boundingBox())!.width;
  await button.click();
  await expect(button).toHaveAccessibleName('Close');
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  expect((await button.boundingBox())!.width).toBeCloseTo(width, 0);
  await page.getByRole('button', { name: 'Close search' }).press('Enter');
  await expect(button).toBeFocused();
});

// The header is a row taller with Add Cards in it: what opens from under it must still fit.
test('the View panel still opens whole at 320 px and 200% text', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375');
  await fonts(page, 'dejavu');
  await openDeck(page, context, { format: 'modern', count: 61 });
  await page.setViewportSize({ width: 320, height: 667 });
  await textScale(page, 2);
  const panel = await openDeckView(page);
  await settle(page);
  await capture(page, 'view-320-200');
  const controls = await panel.locator('button:visible:enabled').all();
  expect(controls.length).toBeGreaterThan(3);
  for (const el of controls) {
    await el.evaluate((n) => n.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await reachable(page, el);
  }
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
        const add = page.locator('.header-add-btn');
        // Held sideways the header is a rail that scrolls with the page.
        await add.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
        await settle(page);
        await capture(page, `add-${count}-${where.replace(/[^\w]+/g, '-')}`);
        const box = await reachable(page, add);
        expect(box.height, label).toBeGreaterThanOrEqual(ctlHeight(touch, width) - 0.5);
        const actions =
          '.detail-header :is(.back-btn, .deck-insights-btn, .deck-more-btn, .publish-btn, .header-add-btn)';
        await noCutText(page, actions, { where: label });
        await noOverlappingText(page, '.detail-header', { where: label });
        // At 320 px and 200% text the longest name's header fills the screen and nothing under
        // it can be scrolled to, the whole strip included: the header's own fault (#848).
        if (name && width === 320 && scale === 2) return;
        await capture(page, `fit-${count}-${where.replace(/[^\w]+/g, '-')}`);
        await pickMore(page, 'Notes');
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

/** A press at the element's centre lands on it: on screen, uncut and not covered. */
const pressable = (el: Locator) =>
  el.evaluate((n) => {
    const r = n.getBoundingClientRect();
    return n.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  });

/** Words of the element's text that are drawn on more than one line. */
const brokenWords = (el: Locator) =>
  el.evaluate((n) => {
    const broken: string[] = [];
    const walk = document.createTreeWalker(n, NodeFilter.SHOW_TEXT);
    for (let text = walk.nextNode(); text; text = walk.nextNode())
      for (const m of Array.from((text.textContent ?? '').matchAll(/\S+/g))) {
        const range = document.createRange();
        range.setStart(text, m.index);
        range.setEnd(text, m.index + m[0].length);
        const lines = new Set(Array.from(range.getClientRects()).map((r) => Math.round(r.top)));
        if (lines.size > 1) broken.push(m[0]);
      }
    return broken;
  });

/** Scrolls the open list to its end as the reader would: a wheel, or a finger on a touch screen. */
async function scrollListToEnd(page: Page, touch: boolean) {
  const list = page.locator('.asm-menu .choices');
  const box = (await list.boundingBox())!;
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  if (touch) {
    // Raw touch events: Chromium's synthesized gesture does not scroll in headless.
    const cdp = await page.context().newCDPSession(page);
    const finger = (y: number) => [{ x: at.x, y }];
    const from = box.y + box.height - 10;
    for (let swipe = 0; swipe < 3; swipe++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: finger(from) });
      for (let y = from - 20; y > box.y; y -= 20)
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: finger(y) });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
    await cdp.detach();
  } else {
    await page.mouse.move(at.x, at.y);
    await page.mouse.wheel(0, 1500);
  }
}

for (const [name, opener] of [
  [
    'New Deck',
    async (page: Page) => page.getByRole('button', { name: 'New Deck' }).first().click(),
  ],
  [
    'Import Deck',
    async (page: Page) => page.getByRole('button', { name: 'Import' }).first().click(),
  ],
  [
    'Set Format',
    async (page: Page) => {
      await page.locator('[aria-label^="Options for "]').first().click();
      await page.getByRole('menuitem', { name: /Set Format/ }).click();
    },
  ],
] as const) {
  test(`${name}: every format can be reached and chosen in the open list`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'se-375' && info.project.name !== 'desktop-1280');
    test.setTimeout(180_000);
    const touch = !!info.project.use.hasTouch;
    await fonts(page, 'dejavu');
    await openScreen(page, context, 'decks');
    for (const [width, height] of [
      [320, 568],
      [375, 667],
      [667, 375],
    ] as const) {
      for (const scale of [1, 2] as const) {
        const where = `${name} at ${width}x${height}, ${scale * 100}%`;
        const shot = `${name.replace(' ', '-')}-${width}x${height}-${scale}`;
        await page.setViewportSize({ width, height });
        await textScale(page, scale);
        await opener(page);
        const dialog = page.getByRole('dialog', { name });
        const button = dialog.getByRole('combobox', { name: /^Format:/ });
        await button.scrollIntoViewIfNeeded();
        expect((await button.boundingBox())!.height, where).toBeGreaterThanOrEqual(
          ctlHeight(touch, width) - 0.5,
        );
        await noCutText(page, '[role="dialog"]', { where });
        await capture(page, `closed-${shot}`);
        await button.click();
        const options = page.getByRole('option');
        const first = name === 'Import Deck' ? 'From the list' : 'No format';
        await expect(options, where).toHaveText([first, ...FORMATS]);
        await settle(page);
        await capture(page, `open-${shot}`);
        const panel = (await page.locator('.asm-menu section').boundingBox())!;
        expect(panel.x, `${where}: left`).toBeGreaterThanOrEqual(0);
        expect(panel.y, `${where}: top`).toBeGreaterThanOrEqual(0);
        expect(panel.x + panel.width, `${where}: right`).toBeLessThanOrEqual(width + 0.5);
        expect(panel.y + panel.height, `${where}: bottom`).toBeLessThanOrEqual(height + 0.5);
        await noHorizontalScroll(page, where);
        await noCutText(page, '.asm-menu', { where, skip: ['.choices'] });

        const last = options.last();
        const top = () => page.locator('.asm-menu .choices').evaluate((el) => (el.scrollTop = 0));
        await top();
        await scrollListToEnd(page, touch);
        await expect.poll(() => pressable(last), `${where}: last row by scrolling`).toBe(true);
        await top();
        await page.keyboard.press('Home');
        await expect.poll(() => pressable(options.first()), `${where}: Home`).toBe(true);
        await page.keyboard.press('End');
        await expect.poll(() => pressable(last), `${where}: End`).toBe(true);
        await capture(page, `open-end-${shot}`);
        await page.keyboard.press('Enter');
        await expect(options).toHaveCount(0);
        await expect(dialog, `${where}: the dialog stays`).toBeVisible();
        await expect(button).toHaveAccessibleName('Format: Pauper');
        await expect(button).toBeFocused();
        // The longest names are whole on the button: a line may break between words only.
        for (const label of [first, 'Commander', 'Oathbreaker']) {
          await button.click();
          await page.getByRole('option', { name: label, exact: true }).click();
          await expect(button).toHaveAccessibleName(`Format: ${label}`);
          // In a wide face at large text these two need 217 and 227 px of words, and a 240 px
          // button (CLAUDE.md "Dropdowns") holds 212. At 320 px the text is smaller and they fit.
          // With a mouse at 640 px and wider the letters are small enough for both to fit.
          const excused =
            scale === 2 && width > 320 && (touch || width < 640) && (await wideFace(page));
          const words = await brokenWords(button.locator('.asm-label'));
          expect(
            excused ? words.filter((w) => w !== 'Commander' && w !== 'Oathbreaker') : words,
            `${where}: ${label}`,
          ).toEqual([]);
          await capture(page, `chosen-${label.replace(' ', '-')}-${shot}`);
        }
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
      }
    }
    await textScale(page, 1);
  });
}

// ── A phone's header: Add cards ──────────────────────────────────────────────────────────

const LONG_NAME = 'A very long deck name that keeps going for quite a while indeed';

for (const { format, tags, name } of [
  { format: 'modern', tags: [] as string[], name: undefined },
  { format: 'oathbreaker', tags: ['aggro'], name: undefined },
  { format: null, tags: ['aggro', 'budget', 'burn', 'mono-red'], name: LONG_NAME },
  { format: 'commander', tags: ['aggro'], name: undefined },
]) {
  test(`the phone header keeps Add cards whole and in reading order: ${format ?? 'no format'}`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'se-375' && info.project.name !== 'desktop-1280');
    test.setTimeout(180_000);
    await fonts(page, 'dejavu');
    await openDeck(page, context, { format, count: 3, name, tags });
    const back = page.locator('.detail-header .back-btn');
    const add = page.locator('.header-add-btn');
    for (const width of [320, 360, 375, 430]) {
      for (const scale of [1, 2] as const) {
        const where = `${width} px, ${scale * 100}%`;
        await page.setViewportSize({ width, height: 667 });
        await textScale(page, scale);
        await capture(page, `header-${format ?? 'none'}-${width}-${scale}`);
        await noHorizontalScroll(page, where);
        await noCutText(
          page,
          '.detail-header :is(.back-btn, .deck-more-btn, .deck-insights-btn, .header-add-btn)',
          { where },
        );
        await noOverlappingText(page, '.detail-header', { where });
        await expect(add).toHaveAccessibleName(/^Add (cards|commander)$/);
        const a = await reachable(page, add);
        expect(a.height, where).toBeGreaterThanOrEqual(43.5);
        // Tab from Decks reaches Add cards in the order the eye reads: no stop goes back up.
        await back.focus();
        let previous = (await back.boundingBox())!.y;
        for (let stop = 0; stop < 20; stop++) {
          await page.keyboard.press('Tab');
          const at = await page.evaluate(() => {
            const r = document.activeElement!.getBoundingClientRect();
            return { top: r.top + scrollY, bottom: r.bottom + scrollY };
          });
          expect(
            at.bottom,
            `${where}: stop ${stop + 1} is not above the one before`,
          ).toBeGreaterThan(previous);
          previous = at.top;
          if (await add.evaluate((el) => el === document.activeElement)) break;
        }
        await expect(add, where).toBeFocused();
      }
    }
    await textScale(page, 1);
  });
}
