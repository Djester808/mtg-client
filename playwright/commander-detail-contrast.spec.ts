import type { Page } from '@playwright/test';
import {
  capture,
  COMMANDER_PAGE,
  COMMANDER_ROUTE,
  expect,
  faintInks,
  fonts,
  noOverlappingText,
  openRoute,
  readInk,
  routeCommanderPage,
  routeFixtures,
  settle,
  sweep,
  test,
} from './support/kit';

// MtgEngine#739: the commander page and its charts drew their small text in
// `rgba(230, 220, 195, 0.3 to 0.55)`, 2.1 to 4.4:1 on the page, under the 4.5:1 WCAG 2.2 AA asks
// of it. Every text, icon and placeholder is read as drawn, in every state the page has: full
// data, each choice made, each control under the pointer, still loading, empty, failed, and in
// forced colours.

// The hero's art lies under its text at 18% opacity. White is the lightest art there is, so what
// holds here holds over every commander's: pale art took the tag counts to 4.29:1 (Avacyn).
const HERO_ART = [{ host: '.cd-hero', layer: '.cd-hero-bg', grey: 255 }];

type Answers = Parameters<typeof routeCommanderPage>[1];
type Context = Parameters<typeof openRoute>[1];

async function open(page: Page, context: Context, answers: Answers = {}, ready = '.cd-hero') {
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  await routeCommanderPage(page, answers);
  await openRoute(page, context, { ...COMMANDER_ROUTE, ready });
}

/** Every ink in `scope` holds its contrast, and `scope` drew at least `least` of them. */
async function holds(page: Page, where: string, least: number, scope = '.commander-detail-page') {
  // A colour or the card's glyph halfway through its fade is not what anyone reads.
  await settle(page);
  const { inks, unread } = await readInk(page, scope, { pictures: HERO_ART });
  expect(inks.length, `${where}: texts and icons read`).toBeGreaterThanOrEqual(least);
  expect.soft(unread, `${where}: drawn over a picture nobody measured`).toEqual([]);
  expect.soft(faintInks(inks), `${where}: ink under its contrast`).toEqual([]);
  return inks;
}

const askForSuggestions = (page: Page) =>
  page.getByRole('button', { name: /Get AI Recommendations/ }).click();

// One phone and one desktop: the others draw the same rules.
test.beforeEach(({}, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'one phone and one desktop');
});

test('every text and icon on the full page holds its contrast, 320 to 1280 px, 100% and 200% text', async ({
  page,
  context,
}, info) => {
  await open(page, context);
  await askForSuggestions(page);
  await expect(page.locator('.suggest-card').first()).toBeVisible();
  await sweep(page, {
    widths: info.project.use.hasTouch ? [320, 375] : [1280],
    scales: [1, 2],
    each: async ({ where, scale }) => {
      const inks = await holds(page, where, 100);
      const floor = 12 * scale!;
      const small = inks.filter(
        (i) => /cd-stat-label|suggest-card-reason/.test(i.what) && i.px < floor,
      );
      expect.soft(small, `${where}: stat labels and reasons under ${floor} px`).toEqual([]);
      for (const part of ['.cd-hero', '.cd-suggestions', '.charts-section', '.cd-community-row'])
        await capture(
          page,
          `commander-detail${part}-${where}`.replace(/\W+/g, '-'),
          page.locator(part),
        );
    },
  });
});

test('every choice on the page holds its contrast once made', async ({ page, context }) => {
  await open(page, context);
  const choices = page.locator(
    'app-chart-type-toggle button, .cd-type-tab, .cd-sort-btn, .deck-chip',
  );
  await expect(choices.first()).toBeVisible();
  for (const choice of await choices.all()) {
    await choice.click();
    await holds(page, `after "${await choice.innerText()}"`, 60);
  }
  // The field's own text and its clear button only show once something is typed.
  await page.locator('.deck-search').fill('nothing like this');
  await holds(page, 'a deck search with no match', 60);
});

test('each deck’s badge and its bracket filter wear one colour, a different one per bracket', async ({
  page,
  context,
}) => {
  await open(page, context);
  const look = (selector: string) =>
    page
      .locator(selector)
      .first()
      .evaluate((e) => {
        const { color, backgroundColor, borderTopColor } = getComputedStyle(e);
        return [color, backgroundColor, borderTopColor].join(' ');
      });
  const inks = new Set<string>();
  for (const n of [1, 2, 3, 4]) {
    const badge = await look(`.cd-bracket-badge.bracket-${n}`);
    await page.locator(`.deck-chip.bracket-${n}`).click();
    await expect.poll(() => look(`.deck-chip.bracket-${n}`), `filter B${n}`).toBe(badge);
    await page.locator('.deck-chip', { hasText: 'All' }).click();
    inks.add(badge);
  }
  expect(inks.size, 'colours for four brackets').toBe(4);
});

test('a control under the pointer changes, and holds its contrast', async ({
  page,
  context,
}, info) => {
  test.skip(!!info.project.use.hasTouch, 'a touch device has no hover');
  await open(page, context);
  await page.locator('.deck-search').fill('a');
  for (const [i, sel] of [
    '.back-link',
    '.ai-suggest-btn',
    '.cd-type-tab:not(.active)',
    '.cd-sort-btn:not(.active)',
    '.cd-zoom-btn',
    'app-chart-type-toggle button[aria-checked=false]',
    '.deck-chip[aria-checked="false"]',
    '.deck-search-clear',
    '.cd-card-row',
  ].entries()) {
    // Named, so the element stays the one measured whatever its hover changes.
    await page
      .locator(sel)
      .first()
      .evaluate((e, n) => e.setAttribute('data-probe', `${n}`), i);
    const control = page.locator(`[data-probe="${i}"]`);
    const look = () =>
      control.evaluate((e) => {
        const { color, backgroundColor, borderTopColor } = getComputedStyle(e);
        return [color, backgroundColor, borderTopColor].join(' ');
      });
    await page.mouse.move(0, 0);
    const rest = await look();
    await control.hover();
    await expect.poll(look, `${sel}: hover looks like rest`).not.toBe(rest);
    await holds(page, `${sel} hovered`, 1, `[data-probe="${i}"]`);
  }
});

test('the glyph over the commander’s card reads on the palest card', async ({
  page,
  context,
}, info) => {
  test.skip(!!info.project.use.hasTouch, 'a touch device has no hover');
  await open(page, context);
  // The card itself, as pale as a card gets.
  await page
    .locator('.cd-card-img.no-cover')
    .evaluate((e) => ((e as HTMLElement).style.background = '#fff'));
  await page.locator('.cd-card-wrap').hover();
  const hint = page.locator('.cd-card-hover-hint');
  await expect(hint).toHaveCSS('opacity', '1');
  await hint.evaluate((e) => ((e.parentElement as HTMLElement).style.background = '#fff'));
  await holds(page, 'the card under the pointer', 1, '.cd-card-hover-hint');
});

test('each mana curve bar is its share of the tallest, with its count above it and off every label', async ({
  page,
  context,
}, info) => {
  // One spell at 1 and forty at 3: the least bar a real curve draws, beside a full one.
  const [one, , , three] = COMMANDER_PAGE.cards.cards;
  await open(page, context, {
    cards: { totalDecks: 1234, cards: [one, ...Array<typeof three>(40).fill(three), one, one] },
  });
  await sweep(page, {
    widths: info.project.use.hasTouch ? [320, 375] : [1280],
    scales: [1, 2],
    each: async ({ where }) => {
      const cols = await page.locator('.bar-col').evaluateAll((els) =>
        els.map((col) => {
          const box = (s: string) => col.querySelector(s)!.getBoundingClientRect();
          return {
            count: Number(col.querySelector('.bar-value')!.textContent),
            height: box('.bar-fill').height,
            gap: box('.bar-fill').top - box('.bar-value').bottom,
            inside: box('.bar-value').top >= col.getBoundingClientRect().top - 0.5,
          };
        }),
      );
      expect(cols.map((c) => c.count)).toEqual([3, 40]);
      const [low, high] = cols;
      // 3 of 40 rounds to 8%.
      expect.soft(low.height / high.height, `${where}: 3 beside 40`).toBeCloseTo(0.08, 2);
      expect.soft(low.gap, `${where}: the count stands on its bar`).toBeCloseTo(0, 0);
      expect.soft(high.inside, `${where}: the tallest bar's count is in the chart`).toBe(true);
      await noOverlappingText(page, '.bar-chart', { where });
      await capture(
        page,
        `commander-curve-${where}`.replace(/\W+/g, '-'),
        page.locator('.chart-card').first(),
      );
    },
  });
});

test('the page still loading holds its contrast, first whole and then section by section', async ({
  page,
  context,
}) => {
  await open(page, context);
  const waits = { cards: 'never', decks: 'never', history: 'never', similar: 'never' } as const;
  await routeCommanderPage(page, { ...waits, suggestions: 'never', profile: 'never' });
  await page.locator('.similar-card').first().click();
  await expect(page.locator('.cd-loading')).toBeVisible();
  await holds(page, 'commander loading', 1, '.cd-loading');

  // Back to the first commander: its profile answers now, and every section under it waits.
  await routeCommanderPage(page, { ...waits, suggestions: 'never' });
  await page.goBack();
  await askForSuggestions(page);
  for (const waiting of ['.suggest-loading', '.chart-loading', '.cd-cards-loading'])
    await expect(page.locator(waiting).first()).toBeVisible();
  await holds(page, 'sections loading', 20);
});

test('the empty page and the failed suggestions hold their contrast', async ({ page, context }) => {
  await open(page, context, {
    cards: { totalDecks: 0, cards: [] },
    decks: [],
    history: [],
    similar: [],
    suggestions: 500,
  });
  await askForSuggestions(page);
  await expect(page.locator('.suggest-error')).toBeVisible();
  await expect(page.locator('.cd-cards-empty')).toHaveCount(2);
  await holds(page, 'empty page and failed suggestions', 20);
});

test('the icons that stand in for a commander’s missing art hold their contrast', async ({
  page,
  context,
}) => {
  await open(page, context, { profile: { ...COMMANDER_PAGE.profile, imageUriArtCrop: null } });
  await expect(page.locator('.cd-deck-img .bi-image')).toHaveCount(4);
  await holds(page, 'no art', 60);
});

test('the missing commander’s message holds its contrast', async ({ page, context }) => {
  await open(page, context, { profile: 404 }, '.cd-error');
  await holds(page, 'missing commander', 1, '.cd-error');
});

test('forced colours still draw every text and icon at its contrast', async ({ page, context }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await open(page, context);
  await askForSuggestions(page);
  await expect(page.locator('.suggest-card').first()).toBeVisible();
  const { inks } = await readInk(page, '.commander-detail-page', { pictures: HERO_ART });
  expect(inks.length).toBeGreaterThan(100);
  expect(faintInks(inks), 'forced colours: ink under its contrast').toEqual([]);
});

test('Community Cards and neighbouring links announce each name once with art', async ({
  page,
  context,
}) => {
  const { profile, cards, similar, suggestions } = COMMANDER_PAGE;
  const imageUri = profile.imageUriArtCrop;
  const entry = cards.cards[0];
  const card = { ...entry.card, imageUriArtCrop: imageUri, imageUriNormal: imageUri };
  await open(page, context, {
    profile: { ...profile, imageUri },
    cards: { ...cards, cards: [{ ...entry, card }] },
    similar: [{ ...similar[0], imageUri }],
    suggestions: {
      ...suggestions,
      latestSet: [{ ...suggestions.latestSet[0], name: card.name, card }],
    },
  });
  await askForSuggestions(page);
  await expect(page.locator('.cd-card-wrap')).toHaveAccessibleName(profile.name);
  const body = await page.locator('body').evaluate((el) => getComputedStyle(el).fontFamily);
  expect
    .soft(await page.locator('.deck-search').evaluate((el) => getComputedStyle(el).fontFamily))
    .toBe(body);
  await expect
    .soft(page.locator('.cd-card-row'))
    .toHaveAccessibleName(/^Sol Ring Artifact(?!.*Sol Ring)/);
  for (const selector of ['.cd-card-art', '.suggest-card-img', '.cd-deck-img', '.similar-img']) {
    await expect
      .soft(page.locator(selector + ' img').first())
      .toHaveAttribute('alt', '', { timeout: 1000 });
  }
});
