import { type BrowserContext, type Page } from '@playwright/test';
import {
  test,
  expect,
  openRoute,
  routeFixtures,
  settleLayout,
  capture,
  fonts,
  textScale,
  resize,
} from './support/kit';
import { openInsights, DECK_READY } from './support/deck-page';
import { deck100 } from './support/deck-100';

// MtgEngine#1159: the Wide button of the deck's Insights drawer.

const button = 'app-panel-width-button button:visible';
const drawer = '.side-panel.is-open';

/** 40 spells and 25 basic lands in two colors, priced: the mock-up's deck, all eight cards. */
function wideDeck(count = 65) {
  const deck = deck100();
  const rarities = ['common', 'common', 'uncommon', 'rare', 'mythic'];
  const usd = [0.25, 1.1, 2.4, 7.5, 19.15, 0.4];
  deck.cards = deck.cards.slice(0, 40).concat(deck.cards.slice(64, 89)).slice(0, count);
  deck.cards.forEach((card, i) => {
    const details = card.cardDetails;
    Object.assign(details, {
      rarity: rarities[i % 5],
      prices: i < 35 ? { usd: usd[i % 6] } : {},
      manaValue: (i % 7) + (i < 40 ? 1 : 0),
      manaCost: i % 5 === 4 ? '{1}{R}' : '{1}{G}',
      oracleText: i === 3 ? 'Create a 2/2 green Wolf creature token.' : '',
      producedMana: i % 3 === 0 ? ['R', 'G'] : i === 1 ? ['R', 'G'] : [],
      imageUriArtCrop: String(details['imageUriSmall']).replace('/small/', '/art_crop/'),
    });
    if (i >= 40)
      Object.assign(details, {
        cardTypes: ['Land'],
        supertypes: ['Basic'],
        subtypes: [i % 2 ? 'Forest' : 'Mountain'],
      });
  });
  return { ...deck, name: 'Layout check deck', format: 'commander' };
}

async function start(page: Page, context: BrowserContext, count = 65) {
  await routeFixtures(page);
  const deck = wideDeck(count);
  await page.route('**/api/decks/' + deck.id, (r) => r.fulfill({ json: deck }));
  await page.addInitScript(() => localStorage.setItem('deck-show-prices', 'true'));
  await openRoute(page, context, {
    id: 'deck-detail',
    path: '/deck/' + deck.id,
    ready: DECK_READY,
    signedIn: true,
  });
  await openInsights(page);
  await settleLayout(page);
}

async function press(page: Page) {
  await page.locator(button).click();
  // The width button's slide is 300 ms.
  await page.waitForTimeout(400);
  await settleLayout(page);
}

const measure = (page: Page) =>
  page.evaluate(() => {
    const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
    const panel = box('.side-panel');
    const cards = Array.from(document.querySelectorAll('app-insight-cards article'), (a) =>
      a.getBoundingClientRect(),
    );
    const rows = new Map<number, number>();
    for (const c of cards) rows.set(Math.round(c.top), (rows.get(Math.round(c.top)) ?? 0) + 1);
    const scroller = document.querySelector('app-deck-insights .cards')!;
    const head = ['app-deck-insights-tabs .insights-tabs', 'app-deck-insights .summary'].map(box);
    return {
      width: Math.round(panel.width),
      left: Math.round(panel.left),
      rows: Array.from(rows.values()),
      narrowest: Math.round(Math.min(...cards.map((c) => c.width))),
      scrolls: scroller.scrollHeight - scroller.clientHeight,
      sideways: scroller.scrollWidth - scroller.clientWidth,
      // The two halves of the head share a line.
      oneRow: head[0].top < head[1].bottom && head[1].top < head[0].bottom,
      stacks: Array.from(document.querySelectorAll('.groups-list .group-header')).filter((h) => {
        const r = h.getBoundingClientRect();
        return r.left >= 0 && r.right <= panel.left;
      }).length,
    };
  });

// width, height, text, face, panel width, cards per row, whole stacks left of the drawer
const SIZES = [
  [900, 700, 1, 'system', 668, [2, 2, 2, 2], 0],
  [1024, 768, 1, 'system', 792, [2, 2, 2, 2], 0],
  [1280, 800, 1, 'system', 1048, [3, 3, 2], 1],
  [1440, 900, 1, 'system', 1180, [4, 4], 1],
  [1600, 900, 1, 'system', 1180, [4, 4], 2],
  [1920, 1080, 1, 'system', 1180, [4, 4], 2],
  [1600, 900, 1, 'dejavu', 1180, [4, 4], 2],
  [1600, 900, 2, 'system', 1180, [2, 2, 2, 2], 1],
  [1600, 900, 2, 'dejavu', 1180, [2, 2, 2, 2], 1],
  [1280, 800, 2, 'system', 1048, [2, 2, 2, 2], 0],
  [900, 700, 2, 'system', 668, [1, 1, 1, 1, 1, 1, 1, 1], 0],
] as const;

test('wide lays the same cards several a row, at every size and text size', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  test.setTimeout(240_000);
  await start(page, context);
  for (const [width, height, scale, face, panel, rows] of SIZES) {
    const where = `${face} ${width}x${height} at ${scale * 100}%`;
    await fonts(page, face);
    await resize(page, { width, height });
    await textScale(page, scale);
    await settleLayout(page);
    await capture(page, `wide-${face}-${width}-${scale * 100}-narrow`);
    await press(page);
    const got = await measure(page);
    await capture(page, `wide-${face}-${width}-${scale * 100}-wide`);
    test.info().annotations.push({ type: where, description: JSON.stringify(got) });
    expect(got.width, where).toBe(panel);
    expect(got.rows, where).toEqual([...rows]);
    expect(got.narrowest, where).toBeGreaterThanOrEqual(270);
    expect(got.sideways, where).toBeLessThanOrEqual(0);
    expect(got.oneRow, where).toBe(true);
    if (width === 1600 && scale === 1) expect(got.scrolls, where).toBeLessThanOrEqual(0);
    await press(page);
    expect((await measure(page)).rows, where + ', narrow again').toHaveLength(
      width === 1600 && scale === 2 ? 4 : 8,
    );
  }
});

test('every row of few cards is filled, with no holes', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await page.setViewportSize({ width: 1600, height: 900 });
  await start(page, context, 3);
  await press(page);
  const short = await page.locator('app-deck-insights .cards').evaluate((cards) => {
    const across = cards.clientWidth - 2 * parseFloat(getComputedStyle(cards).paddingLeft);
    const rows = new Map<number, DOMRect[]>();
    for (const card of Array.from(cards.querySelectorAll('app-insight-cards article'))) {
      const box = card.getBoundingClientRect();
      rows.set(Math.round(box.top), [...(rows.get(Math.round(box.top)) ?? []), box]);
    }
    return Array.from(rows.values(), (row) =>
      Math.round(across - (row.at(-1)!.right - row[0].left)),
    ).filter((gap) => gap > 1);
  });
  expect(short).toEqual([]);
});

test('a chosen mark filters the board beside the wide drawer', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await page.setViewportSize({ width: 1600, height: 900 });
  await start(page, context);
  await press(page);
  await page.locator('[data-section="manaCurve"] .sc-vbar-col').nth(3).click();
  await page.mouse.move(0, 0);
  await expect(page.locator('.filter-token')).toHaveCount(1);
  await settleLayout(page);
  const { left, width, stacks } = await measure(page);
  expect([left, width]).toEqual([420, 1180]);
  expect(stacks).toBe(2);
  await capture(page, 'wide-chosen');
});

test('Filters and View open above the wide drawer', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await start(page, context);
  for (const [trigger, menu] of [
    ['.filters-trigger', '.binder-panel'],
    ['.view-trigger', '.view-panel'],
  ]) {
    await press(page);
    await page.locator(trigger).click();
    await expect(page.locator(menu)).toBeVisible();
    await settleLayout(page);
    const covered = await page.locator(menu).evaluate((e) => {
      const r = e.getBoundingClientRect();
      // Its corners and middle, one pixel in.
      return [
        [r.left + 8, r.top + 8],
        [r.right - 8, r.top + 8],
        [r.left + r.width / 2, r.top + r.height / 2],
        [r.left + 8, r.bottom - 8],
        [r.right - 8, r.bottom - 8],
      ].filter(([x, y]) => !e.contains(document.elementFromPoint(x, y))).length;
    });
    expect(covered, menu).toBe(0);
    await capture(page, 'wide-menu-' + trigger.slice(1));
    await page.keyboard.press('Escape');
    await expect(page.locator(menu)).toBeHidden();
    // Opening the drawer again starts it narrow.
    await page.locator('.deck-insights-btn').click();
    await openInsights(page);
    await expect(page.locator(button)).toHaveAttribute('aria-expanded', 'false');
  }
});

test('Escape narrows, then closes; a menu inside takes Escape first', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await start(page, context);
  const width = page.locator(button);
  await width.focus();
  await page.keyboard.press('Enter');
  await expect(width).toHaveAttribute('aria-expanded', 'true');
  await expect(width).toHaveAccessibleName('Narrow panel');

  const view = page.locator('[data-section="manaCurve"] app-view-menu button');
  await view.click();
  await expect(page.getByRole('menuitemradio').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menuitemradio')).toHaveCount(0);
  await expect(width).toHaveAttribute('aria-expanded', 'true');

  await page.keyboard.press('Escape');
  await expect(width).toHaveAttribute('aria-expanded', 'false');
  await expect(width).toHaveAccessibleName('Wide panel');
  await expect(width).toBeFocused();
  await expect(page.locator(drawer)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator(drawer)).toHaveCount(0);
});

test('a window with no room for Wide goes narrow and stays narrow', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await start(page, context);
  await press(page);
  await resize(page, { width: 899, height: 800 });
  await expect(page.locator(button)).toHaveCount(0);
  await expect(page.locator('.side-panel.is-wide')).toHaveCount(0);
  await resize(page, { width: 1280, height: 800 });
  await expect(page.locator(button)).toHaveAttribute('aria-expanded', 'false');
  expect((await measure(page)).width).toBe(360);
});

test('a card the keyboard reaches under the wide drawer brings it back to narrow', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await start(page, context);
  await press(page);
  // The last column's card cannot be panned clear of 1048 px of drawer.
  const card = page.locator('.groups-list app-card-tile').last().locator('button').first();
  await card.focus();
  await expect(card).toBeFocused();
  await expect(page.locator(button)).toHaveAttribute('aria-expanded', 'false');
});

test('with reduced motion the drawer only fades', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await start(page, context);
  // Read in the same task as the press: the fade lasts 100 ms.
  const frames = await page.locator('.side-panel').evaluate((panel) => {
    panel.querySelector<HTMLElement>('app-panel-width-button button')!.click();
    return panel
      .getAnimations()
      .flatMap((a) => (a.effect as KeyframeEffect).getKeyframes())
      .map((k) => [k['opacity'] ?? null, k['clipPath'] ?? null]);
  });
  expect(frames).toEqual([
    ['0', null],
    ['1', null],
  ]);
});

test('below 900 px there is no Wide', async ({ page, context }, info) => {
  test.skip(!['se-375', 'narrow-320'].includes(info.project.name));
  await start(page, context);
  await expect(page.locator('app-deck-insights .summary')).toBeVisible();
  await expect(page.locator(button)).toHaveCount(0);
});
