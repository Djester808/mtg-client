import type { BrowserContext, Page } from '@playwright/test';
import deck from './fixtures/deck-detail.json';
import { DECK } from './support/deck-layout-dialogs';
import { DECK_READY, openCommander, openMore, openRules } from './support/deck-page';
import {
  capture,
  expect,
  fonts,
  openRoute,
  routeFixtures,
  settle,
  test,
  textScale,
} from './support/kit';

// Renaming, the menus and the header's edges on the new deck page (MtgEngine#848).

const NAME = 'Commander Faeries of the Long Name';
const TAGS = ['flyers', 'budget', 'tribal synergy', 'control', 'casual kitchen table', 'tempo'];

async function openDeck(page: Page, context: BrowserContext, over: object = {}) {
  await routeFixtures(page);
  await page.route('**/api/decks/' + deck.id, (route) =>
    route.fulfill({ json: { ...deck, name: NAME, tags: TAGS, ...over } }),
  );
  await openRoute(page, context, { id: 'deck', path: DECK, ready: DECK_READY, signedIn: true });
  await settle(page);
}

const boardTop = async (page: Page) =>
  (await page.locator('app-deck-detail app-board-switch').first().boundingBox())!.y;

for (const [width, height] of [
  [375, 667],
  [320, 667],
  [667, 375],
] as const) {
  for (const scale of [1, 2] as const) {
    test(`Rename from More at ${width} x${scale}`, async ({ page, context }, info) => {
      test.skip(info.project.name !== 'se-375');
      await page.setViewportSize({ width, height });
      await openDeck(page, context);
      await textScale(page, scale);
      const menu = await openMore(page);
      await menu.getByRole('menuitem', { name: 'Rename' }).click();
      const field = page.locator('.rename-input');
      await expect(field).toBeFocused();
      expect(
        await field.evaluate((i: HTMLInputElement) =>
          i.value.slice(i.selectionStart!, i.selectionEnd!),
        ),
      ).toBe(NAME);
      await settle(page);
      await capture(page, `rename-${width}-x${scale}`);
      const box = (await field.boundingBox())!;
      const more = (await page.locator('.deck-more-btn').boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      // Beside More it ends before it; a field on a line of its own stands clear of it.
      const apart =
        box.x + box.width <= more.x ||
        box.y >= more.y + more.height ||
        box.y + box.height <= more.y;
      expect(apart, `field ${JSON.stringify(box)} more ${JSON.stringify(more)}`).toBe(true);
      await field.press('Enter');
      await expect(field).toBeHidden();
      await expect(page.locator('.deck-more-btn')).toBeFocused();
    });
  }
}

test('a tap elsewhere closes the rename field', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'se-375');
  await openDeck(page, context);
  const menu = await openMore(page);
  await menu.getByRole('menuitem', { name: 'Rename' }).click();
  await expect(page.locator('.rename-input')).toBeFocused();
  // The field lies over the name and its facts, so the tap goes to the board.
  await page.locator('.group-header').first().tap();
  await expect(page.locator('.rename-input')).toBeHidden();
});

for (const name of ['Elf', 'Goblin warband']) {
  test(`the rename field keeps clear of Format with the name ${name}`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'desktop-1280');
    await openDeck(page, context, { name, tags: [] });
    await page.getByRole('button', { name: 'Rename deck' }).click();
    await settle(page);
    await capture(page, 'rename-short-' + name.length);
    const field = (await page.locator('.rename-input').boundingBox())!;
    const format = (await page.locator('.format-btn').boundingBox())!;
    expect(format.y, 'one row').toBeLessThan(field.y + field.height);
    expect(field.x + field.width).toBeLessThanOrEqual(format.x);
  });
}

for (const width of [1280, 900, 375]) {
  test(`a short name's rename field has room for a long one at ${width}px`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== (width === 375 ? 'se-375' : 'desktop-1280'));
    if (width !== 375) await page.setViewportSize({ width, height: 800 });
    await openDeck(page, context, { name: 'Elf', tags: [] });
    if (width === 375) {
      await openMore(page);
      await page.getByRole('menuitem', { name: 'Rename' }).click();
    } else await page.getByRole('button', { name: 'Rename deck' }).click();
    const input = page.locator('.rename-input');
    await input.fill('Goblins and friends of the Elf');
    await settle(page);
    await capture(page, `rename-long-${width}`);
    const field = (await input.boundingBox())!;
    const format = await page.locator('.format-btn:visible').first().boundingBox();
    // At 900 Format and the actions fill the row: no room, so only the clear check applies.
    // A phone's field runs from the cover to More: 16 px edges, Back and More 44 px, 8 px gaps.
    if (width !== 900)
      expect(field.width).toBeGreaterThanOrEqual(width === 375 ? 375 - 2 * 16 - 2 * (44 + 8) : 320);
    if (format && format.y < field.y + field.height && format.y + format.height > field.y)
      expect(field.x + field.width, 'clear of Format').toBeLessThanOrEqual(format.x);
  });
}

// A phone's field lies on the name block and may cover the cover, never Back or More.
const fieldKeepsClear = async (page: Page, where: string) => {
  const box = async (selector: string) => (await page.locator(selector).first().boundingBox())!;
  const input = await box('.rename-input');
  const wrap = await box('.header-rename-field');
  for (const selector of ['.back-btn', '.deck-more-btn']) {
    const b = await box(selector);
    for (const f of [input, wrap])
      expect
        .soft(
          f.x >= b.x + b.width ||
            f.x + f.width <= b.x ||
            f.y >= b.y + b.height ||
            f.y + f.height <= b.y,
          `${where}: field ${JSON.stringify(f)} crosses ${selector} ${JSON.stringify(b)}`,
        )
        .toBe(true);
    const onTop = await page
      .locator(selector)
      .first()
      .evaluate((el) => {
        const r = el.getBoundingClientRect();
        return [r.top + 2, r.bottom - 2].every((y) =>
          el.contains(document.elementFromPoint(r.left + r.width / 2, y)),
        );
      });
    expect.soft(onTop, `${where}: ${selector} is uncovered`).toBe(true);
  }
  const cover = page.locator('.detail-header .header-cover');
  if (await cover.isVisible()) {
    const c = (await cover.boundingBox())!;
    expect.soft(wrap.x, `${where}: cover's left`).toBeLessThanOrEqual(c.x + 0.5);
    expect.soft(wrap.y, `${where}: cover's top`).toBeLessThanOrEqual(c.y + 0.5);
    expect
      .soft(wrap.y + wrap.height, `${where}: cover's foot`)
      .toBeGreaterThanOrEqual(c.y + c.height - 0.5);
  }
};

for (const width of [375, 320])
  for (const scale of [1, 2] as const)
    for (const [lines, name] of [
      ['one-line', 'Elf'],
      ['two-line', 'Goblin warband of the east'],
      ['long', 'Commander Faeries of the Extraordinarily Long Winded Name'],
    ]) {
      test(`a phone's rename field keeps Back, ${lines} name at ${width} x${scale}`, async ({
        page,
        context,
      }, info) => {
        test.skip(info.project.name !== 'se-375');
        await page.setViewportSize({ width, height: 667 });
        await openDeck(page, context, { name, tags: [] });
        await page.route('**/api/**', (route) =>
          route.request().method() === 'GET'
            ? route.fallback()
            : route.fulfill({ status: 500, json: { detail: 'This name is already used.' } }),
        );
        await textScale(page, scale);
        const menu = await openMore(page);
        await menu.getByRole('menuitem', { name: 'Rename' }).click();
        const field = page.locator('.rename-input');
        await expect(field).toBeFocused();
        await settle(page);
        await capture(page, `phone-rename-${lines}-${width}-x${scale}`);
        await fieldKeepsClear(page, 'open');
        await field.fill('Taken');
        await field.press('Enter');
        await expect(page.getByRole('alert')).toBeVisible();
        await settle(page);
        await capture(page, `phone-rename-${lines}-${width}-x${scale}-failed`);
        await fieldKeepsClear(page, 'refused');
        await page.locator('.back-btn').tap({ timeout: 3000 });
        await expect(page).not.toHaveURL(new RegExp(`${deck.id}`));
      });
    }

test("the cover under a phone's open rename field is out of Tab's reach", async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375');
  await openDeck(page, context);
  const menu = await openMore(page);
  await menu.getByRole('menuitem', { name: 'Rename' }).click();
  await expect(page.locator('.rename-input')).toBeFocused();
  await expect(page.locator('.header-cover')).toBeHidden();
  // The cover stands before the name, so the way back is the way onto it.
  await page.keyboard.press('Shift+Tab');
  await expect(page.locator('.header-cover')).not.toBeFocused();
});

test('Enter on a computer returns focus to the pencil, and Escape saves nothing', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  let saves = 0;
  page.on('request', (r) => {
    if (r.method() !== 'GET' && r.url().includes('/api/decks/')) saves++;
  });
  await openDeck(page, context);
  const pencil = page.getByRole('button', { name: 'Rename deck' });
  await pencil.click();
  await page.locator('.rename-input').fill('Another name');
  await page.locator('.rename-input').press('Escape');
  await expect(pencil).toBeFocused();
  expect(saves).toBe(0);
  // Enter's own click must not reach the pencil it hands focus to.
  await pencil.press('Enter');
  await page.locator('.rename-input').press('Enter');
  await expect(pencil).toBeFocused();
  await expect(page.locator('.rename-input')).toBeHidden();
});

for (const project of ['se-375', 'desktop-1280']) {
  test(`opening More, Format or the tag field does not move the board on ${project}`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== project);
    await openDeck(page, context);
    const top = await boardTop(page);
    await openMore(page);
    await settle(page);
    await capture(page, 'more-open');
    expect(await boardTop(page), 'More').toBe(top);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /^Pauper/ }).click();
    await settle(page);
    expect(await boardTop(page), 'Format').toBe(top);
    if (project === 'desktop-1280') {
      await page.keyboard.press('Escape');
      await page.getByRole('textbox', { name: 'Add a tag' }).focus();
      await settle(page);
      expect(await boardTop(page), 'tag').toBe(top);
    }
  });
}

// The tags stand on the facts line (MtgEngine#1098), so that line is what starts at the edge.
test('the facts and tags start on the line of the rows above at 200% text', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await openDeck(page, context);
  // A Linux runner's face: with it the six tags do not fit on one line.
  await fonts(page, 'dejavu');
  await textScale(page, 2);
  await settle(page);
  await capture(page, 'tags-x2');
  const box = async (selector: string) =>
    (await page
      .locator('app-deck-detail ' + selector)
      .first()
      .boundingBox())!;
  // The count's box starts with its clipped separator, so the line gives the edge.
  const count = await box('.detail-header .deck-count');
  const tag = await box('.detail-header .deck-tag');
  expect((await box('.detail-header .deck-meta-line')).x).toBe((await box('.back-btn')).x);
  expect(tag.y + tag.height / 2, 'the first tag is on that line').toBeCloseTo(
    count.y + count.height / 2,
    0,
  );
});

test('a deck without tags keeps the tag field on the count’s line at 200% text', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await openDeck(page, context, { name: 'Pauper Faeries', tags: [] });
  await fonts(page, 'dejavu');
  await textScale(page, 2);
  await settle(page);
  await capture(page, 'no-tags-x2');
  const box = async (selector: string) =>
    (await page
      .locator('app-deck-detail ' + selector)
      .first()
      .boundingBox())!;
  const count = await box('.detail-header .deck-count');
  const input = await box('.detail-header .deck-tag-input');
  expect(input.x, 'beside the count').toBeGreaterThan(count.x + count.width);
  expect(input.y, 'on its line').toBeLessThan(count.y + count.height);
});

for (const [width, scale] of [
  [375, 1],
  [320, 2],
] as const) {
  test(`a phone header names what it counts at ${width} x${scale}`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'se-375');
    await page.setViewportSize({ width, height: 667 });
    await openDeck(page, context);
    await textScale(page, scale);
    const count = page.locator('.deck-count');
    await expect(count).toHaveText('16 cards');
    const box = (await count.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(await count.evaluate((c) => c.scrollWidth - c.clientWidth)).toBeLessThanOrEqual(0);
    await capture(page, `count-${width}-x${scale}`);
  });
}

for (const project of ['se-375', 'desktop-1280']) {
  test(`the Second commander dropdown has the shared label size on ${project}`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== project);
    await openDeck(page, context, { format: 'commander' });
    await openCommander(page);
    const type = (selector: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((el) => {
          const label = [el, ...Array.from(el.querySelectorAll('*'))].find((node) =>
            Array.from(node.childNodes).some((c) => c.nodeType === 3 && c.textContent!.trim()),
          )!;
          const css = getComputedStyle(label);
          return `${css.fontSize} ${css.fontWeight}`;
        });
    expect(await type('app-secondary-commander app-select-menu button')).toBe(
      await type('.format-btn'),
    );
  });
}

const [first] = deck.cards;
const tooMany = {
  format: 'commander',
  commanderOracleId: null,
  legality: {
    isLegal: false,
    cardCount: 16,
    issues: ['NoCommander'],
    cards: [
      {
        oracleId: first.oracleId,
        name: first.cardDetails.name,
        copies: 4,
        issues: ['TooManyCopies'],
        outsideColors: [],
        limit: 1,
      },
    ],
    minCards: 100,
    maxCards: 100,
  },
};

const focusInDrawer = (page: Page) =>
  page.evaluate(() => !!document.activeElement?.closest('app-deck-detail .side-panel'));

test('the rules thumbnail keeps a card’s proportions', async ({ page, context }, info) => {
  await openDeck(page, context, tooMany);
  const panel = await openRules(page);
  const image = (await panel.locator('.status-thumb img').boundingBox())!;
  expect([Math.round(image.width), Math.round(image.height)], info.project.name).toEqual([36, 50]);
});

test('the commander fix leaves focus in the drawer it opens', async ({ page, context }) => {
  await openDeck(page, context, tooMany);
  const panel = await openRules(page);
  await panel.getByRole('button', { name: 'Choose commander' }).press('Enter');
  await expect(page.locator('app-secondary-commander')).toBeVisible();
  await expect.poll(() => focusInDrawer(page)).toBe(true);
});

for (const fix of ['Keep 1', 'To Maybe']) {
  test(`a double press on ${fix} leaves focus in the drawer`, async ({ page, context }) => {
    await openDeck(page, context, tooMany);
    const legal = { ...tooMany.legality, issues: [], cards: [] };
    let changed = false;
    await page.route('**/api/decks/' + deck.id + '/cards/**', async (route) => {
      changed = true;
      await route.fulfill({ json: { ...first, ...route.request().postDataJSON() } });
    });
    await page.route('**/api/decks/' + deck.id + '/legality', (route) =>
      route.fulfill({ json: legal }),
    );
    await page.route('**/api/decks/' + deck.id, (route) =>
      changed
        ? route.fulfill({ json: { ...deck, ...tooMany, legality: legal, cards: [] } })
        : route.fallback(),
    );
    const panel = await openRules(page);
    await panel.getByRole('button', { name: fix }).dblclick();
    await expect.poll(() => changed).toBe(true);
    await settle(page);
    expect(await focusInDrawer(page)).toBe(true);
  });
}

test('a phone stands the board switch 8 px under the header rule', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375');
  await openDeck(page, context);
  const header = (await page.locator('app-deck-detail .detail-header').boundingBox())!;
  expect((await boardTop(page)) - (header.y + header.height)).toBe(8);
});
