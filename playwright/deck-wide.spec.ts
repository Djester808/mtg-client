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
  await page.route('**/api/cards/by-name**', (r) => r.fulfill({ json: deck.cards[1].cardDetails }));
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
    await expect(page.locator(button)).toHaveAccessibleName('Wide panel');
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
  await expect(width).toHaveAccessibleName('Narrow panel');

  const view = page.locator('[data-section="manaCurve"] app-view-menu button');
  await view.click();
  await expect(page.getByRole('menuitemradio').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menuitemradio')).toHaveCount(0);
  await expect(width).toHaveAccessibleName('Narrow panel');

  await page.keyboard.press('Escape');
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
  await page.locator(button).focus();
  await resize(page, { width: 899, height: 800 });
  await expect(page.locator(button)).toHaveCount(0);
  await expect(page.locator('.side-panel.is-wide')).toHaveCount(0);
  await expect(page.locator('.side-panel-close'), 'focus stays in the drawer').toBeFocused();
  await resize(page, { width: 1280, height: 800 });
  await expect(page.locator(button)).toHaveAccessibleName('Wide panel');
  expect((await measure(page)).width).toBe(360);
});

test('removing the last main-board card while wide narrows the drawer', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await start(page, context, 1);
  // The server's deck is empty once the row is deleted.
  const deck = wideDeck(1);
  await page.route('**/api/decks/*/cards/**', async (r) => {
    await page.route('**/api/decks/' + deck.id, (g) => g.fulfill({ json: { ...deck, cards: [] } }));
    await r.fulfill({ status: 204 });
  });
  await page.route('**/api/decks/*/legality', (r) =>
    r.fulfill({ json: { isLegal: true, issues: [], cards: [] } }),
  );
  await press(page);
  const card = page.locator('.groups-list app-card-tile').first();
  await card.hover();
  await page
    .getByRole('button', { name: /^Remove one / })
    .first()
    .click();
  const message = page.getByText('Insights appear once cards are added.');
  await expect(message).toBeVisible();
  await expect(page.locator('.side-panel.is-wide')).toHaveCount(0);
  await expect(page.locator('.side-panel-close')).toBeFocused();
  await page.waitForTimeout(400);
  await settleLayout(page);
  const [words, panel] = await Promise.all(
    [message, page.locator(drawer)].map((l) => l.boundingBox()),
  );
  expect(panel!.width).toBe(360);
  // At the drawer's left edge, under its head: not in a second column.
  expect(words!.x - panel!.x).toBeLessThan(40);
  await capture(page, 'emptied-1280');
  await page.keyboard.press('Escape');
  await expect(page.locator(drawer)).toHaveCount(0);
});

test('a card the keyboard reaches under the wide drawer brings it back to narrow', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await start(page, context);
  // Widened from the keyboard: what follows is a keyboard's focus.
  await page.locator(button).focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  await settleLayout(page);
  // The last column's card cannot be panned clear of 1048 px of drawer.
  const card = page.locator('.groups-list app-card-tile').last().locator('button').first();
  await card.focus();
  await expect(card).toBeFocused();
  // In view: left of the drawer once it has drawn back.
  await expect
    .poll(async () => {
      const [box, panel] = await Promise.all(
        [card, page.locator(drawer)].map((l) => l.boundingBox()),
      );
      return Math.round(box!.x + box!.width - panel!.x);
    })
    .toBeLessThanOrEqual(0);
  await expect(page.locator(button)).toHaveAccessibleName('Wide panel');
});

test('a press on a tile partly under the narrow drawer is not lost to a pan', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await start(page, context);
  const writes: string[] = [];
  await page.route('**/api/decks/*/cards**', (r) => {
    if (r.request().method() !== 'GET') writes.push(r.request().method());
    return r.fulfill({ status: 204 });
  });
  // The last tile of the last stack, panned so its plus button straddles the drawer's edge.
  const tile = page.locator('.groups-list .visual-card:last-child').last();
  const plus = tile.getByRole('button', { name: /^Add one / });
  await tile.evaluate((e) => e.scrollIntoView({ block: 'center', inline: 'nearest' }));
  await tile.hover({ position: { x: 20, y: 20 } });
  await settleLayout(page);
  const edge = (await page.locator(drawer).boundingBox())!.x;
  const board = page.locator('.groups-area');
  const at = (await plus.boundingBox())!;
  await board.evaluate((e, by) => (e.scrollLeft += by), at.x + at.width / 2 - (edge - 4));
  await settleLayout(page);
  const button = (await plus.boundingBox())!;
  expect(button.x + button.width, 'the button reaches under the drawer').toBeGreaterThan(edge);
  expect(button.x, 'and part of it is free to press').toBeLessThan(edge - 6);
  const scroll = () => board.evaluate((e) => e.scrollLeft);
  const before = await scroll();
  await page.mouse.move(edge - 5, button.y + button.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(100);
  expect(await scroll(), 'the board holds still while the button is held').toBe(before);
  await page.mouse.up();
  await expect.poll(() => writes.length).toBeGreaterThan(0);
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

// The approved mock-up's details. Both faces: GitHub draws "system" as a wide one.
for (const face of ['system', 'dejavu'] as const)
  test('the wide drawer is drawn as the mock-up, ' + face, async ({ page, context }, info) => {
    test.skip(info.project.name !== 'desktop-1280');
    await page.setViewportSize({ width: 1600, height: 900 });
    await start(page, context);
    await fonts(page, face);
    await page.mouse.move(0, 0);
    const paint = () =>
      page.locator(button).evaluate((b) => {
        const s = getComputedStyle(b);
        return [s.backgroundColor, s.borderColor, s.boxShadow, s.color];
      });
    const resting = await paint();
    await press(page);
    await page.mouse.move(0, 0);
    await page.locator(button).evaluate((b) => (b as HTMLElement).blur());
    await expect.poll(paint, 'Narrow is not painted as on').toEqual(resting);

    const got = await page.evaluate(() => {
      const all = (selector: string) =>
        Array.from(document.querySelectorAll<HTMLElement>(selector), (e) =>
          e.getBoundingClientRect(),
        );
      const tabs = all('.side-panel .panel-tabs > button');
      const ring = all('[data-section="colorBalance"] app-pie-chart')[0];
      const table = all('[data-section="colorBalance"] table')[0];
      const price = document.querySelector('[data-section="priceByGroup"] app-view-menu')!;
      const word = price.querySelector('button span')!;
      const rows = new Map<number, number[]>();
      for (const card of all('app-insight-cards article'))
        rows.set(Math.round(card.top), [
          ...(rows.get(Math.round(card.top)) ?? []),
          Math.round(card.bottom),
        ]);
      const shown = getComputedStyle(word).display !== 'none';
      // What the button needs with its word, whatever the page decided.
      const span = word as HTMLElement;
      span.style.display = 'block';
      const needs = price.querySelector('button')!.getBoundingClientRect().width;
      span.style.display = '';
      return {
        gaps: tabs.slice(1).map((tab, i) => Math.round(tab.left - tabs[i].right)),
        beside: table.left >= ring.right && table.top < ring.bottom,
        room: price.querySelector('.frame')!.clientWidth,
        needs,
        word: shown,
        key: all('[data-section="deckRarity"] .key span').map((r) => [
          Math.round(r.left),
          Math.round(r.top),
          Math.round(r.height),
        ]),
        token: Math.round(all('[data-section="tokens"] app-tile-art')[0].width),
        uneven: Array.from(rows.values()).filter((bottoms) => new Set(bottoms).size > 1),
      };
    });
    expect(got.gaps).toEqual([32, 32]);
    expect(got.beside, 'the ring stands beside its key').toBe(true);
    // "Tiles" shows wherever it fits; a wide face can leave too little room.
    test.info().annotations.push({ type: 'Tiles', description: `${got.needs} in ${got.room}` });
    expect(got.word, `"Tiles" needs ${got.needs}px of ${got.room}px`).toBe(got.needs <= got.room);
    const [a, b, c, d] = got.key;
    expect([a[1], c[1], a[0], b[0]]).toEqual([b[1], d[1], c[0], d[0]]);
    expect(new Set(got.key.map((k) => k[2])).size).toBe(1);
    expect(got.token).toBe(140);
    expect(got.uneven).toEqual([]);

    await page.getByRole('radio', { name: 'Mana', exact: true }).click();
    await expect(page.locator('.mana-body .mana-section').first()).toBeVisible();
    await settleLayout(page);
    const mana = await page.locator('.mana-body .mana-section').evaluateAll((all) =>
      all.map((section) => {
        const box = section.getBoundingClientRect();
        return {
          top: Math.round(box.top),
          height: Math.round(box.height),
          radius: parseFloat(getComputedStyle(section).borderTopLeftRadius),
          words: section.querySelector('.mana-heading, .mana-meta-label')!.textContent!.trim(),
          text: section.textContent!.replace(/\s+/g, ' ').trim(),
        };
      }),
    );
    expect(mana.filter((s) => s.radius === 0)).toEqual([]);
    for (const section of mana)
      expect(mana.filter((s) => s.top === section.top).map((s) => s.height)).toEqual(
        mana.filter((s) => s.top === section.top).map(() => section.height),
      );
    const ai = mana.find((s) => s.words.startsWith('AI insight'))!;
    expect(ai.text.length, 'AI insight says something').toBeGreaterThan('AI insight'.length);
  });
