import type { BrowserContext, Page } from '@playwright/test';
import { DECK } from './support/deck-layout-dialogs';
import { DECK_READY, openInsights } from './support/deck-page';
import { pickDeckLayout } from './support/deck-view';
import { capture, expect, openRoute, routeFixtures, settle, test } from './support/kit';

// MtgEngine#1086: a board that scrolls sideways pans its end column out from under a pointer
// held at the edge, and the card went back to where it was.

const board = (page: Page) => page.locator('.groups-list.is-free');
const cols = (page: Page) => board(page).locator('.free-col');
const counts = (page: Page) =>
  cols(page).evaluateAll((all) => all.map((c) => c.querySelectorAll('.free-card').length));

/** Free arrange with `extra` empty columns after the deck's own two. */
async function open(page: Page, context: BrowserContext, extra: number) {
  await routeFixtures(page);
  await openRoute(page, context, { id: 'deck', path: DECK, ready: DECK_READY, signedIn: true });
  await pickDeckLayout(page, 'Free arrange');
  for (let i = 0; i < extra; i++) await page.locator('.add-col-btn').click();
  await expect(cols(page)).toHaveCount(2 + extra);
  await board(page).evaluate((b) => b.scrollIntoView({ block: 'start', inline: 'nearest' }));
  await settle(page);
}

const scrollTo = async (page: Page, side: 'start' | 'end') => {
  await board(page).evaluate((b, to) => (b.scrollLeft = to === 'end' ? b.scrollWidth : 0), side);
  await settle(page);
};

/** Presses the top of the first card of column `from`; returns the pointer's height. */
async function pick(page: Page, from: number) {
  const card = (await cols(page).nth(from).locator('.free-card').first().boundingBox())!;
  const x = Math.min(Math.max(card.x + card.width / 2, 40), page.viewportSize()!.width - 40);
  await page.mouse.move(x, card.y + 8);
  await page.mouse.down();
  return card.y + 8;
}

/** Holds the pointer at `x` until the board has panned as far as it goes. */
async function hold(page: Page, x: number, y: number, side: 'start' | 'end') {
  await page.mouse.move(x, y, { steps: 6 });
  await expect
    .poll(() =>
      board(page).evaluate(
        (b, to) =>
          to === 'end' ? b.scrollWidth - b.clientWidth - b.scrollLeft : Math.abs(b.scrollLeft),
        side,
      ),
    )
    .toBeLessThan(1);
  await settle(page);
}

/** An x in the board's right or left margin, past the end column, still on screen. */
const past = async (page: Page, side: 'start' | 'end') => {
  const b = (await board(page).boundingBox())!;
  return side === 'end' ? b.x + b.width - 4 : b.x - 6;
};

const phones = (project: string) => ['se-375', 'phone-landscape'].includes(project);

test('Free arrange shows options before a touch and offers rename and remove', async ({
  page,
  context,
}, info) => {
  test.skip(!info.project.use.hasTouch);
  await open(page, context, 0);
  await capture(page, 'free-controls');
  const button = cols(page).first().locator('.col-options');
  await expect(button).toBeInViewport();
  await expect(button).toHaveCSS('opacity', '1');
  await button.tap();
  for (const name of ['Rename', 'Remove column'])
    await expect(page.getByRole('menuitem', { name })).toBeVisible();
});

for (const width of [320, 375]) {
  test(`a card held at either edge lands in the end column, ${width} px`, async ({
    page,
    context,
  }, info) => {
    test.skip(!phones(info.project.name));
    const landscape = info.project.name === 'phone-landscape';
    test.skip(landscape && width === 320, 'landscape has one width');
    if (!landscape) await page.setViewportSize({ width, height: 667 });
    await open(page, context, landscape ? 4 : 2);
    const before = await counts(page);
    const last = before.length - 1;

    let y = await pick(page, 0);
    await hold(page, await past(page, 'end'), y, 'end');
    await expect(cols(page).last()).toHaveClass(/is-drag-over/);
    await page.mouse.up();
    await expect
      .poll(() => counts(page))
      .toEqual(before.map((n, i) => (i === 0 ? n - 1 : i === last ? n + 1 : n)));
    await settle(page);

    await scrollTo(page, 'end');
    y = await pick(page, last);
    await hold(page, await past(page, 'start'), y, 'start');
    await expect(cols(page).first()).toHaveClass(/is-drag-over/);
    await page.mouse.up();
    await expect.poll(() => counts(page)).toEqual(before);
  });
}

test('a selection of two held at the edge lands in the end column', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375');
  await open(page, context, 2);
  const before = await counts(page);
  await page.evaluate(() => {
    const host = document.querySelector('app-deck-detail')!;
    const ng = (window as unknown as { ng: Record<string, (e: Element) => unknown> }).ng;
    const deck = ng['getComponent'](host) as {
      freeColumns: { id: string; cardIds: string[] }[];
      selectedCardSlots: Map<string, string>;
    };
    const col = deck.freeColumns[0];
    deck.selectedCardSlots = new Map([0, 1].map((i) => [`${col.id}/${i}`, col.cardIds[i]]));
    ng['applyChanges'](host);
  });
  const y = await pick(page, 0);
  await hold(page, await past(page, 'end'), y, 'end');
  await page.mouse.up();
  await expect.poll(() => counts(page)).toEqual([before[0] - 2, before[1], 0, 2]);
});

test('a board that does not scroll ignores a release beside its columns', async ({
  page,
  context,
}, info) => {
  // Wide enough that two columns leave no overflow.
  test.skip(info.project.name !== 'phone-landscape');
  await open(page, context, 0);
  // Unsaved columns fill the board (MtgEngine#1098), so the test leaves the margin itself.
  await board(page).evaluate((b) => (b.style.paddingInlineEnd = '48px'));
  await settle(page);
  expect(await board(page).evaluate((b) => b.scrollWidth - b.clientWidth)).toBeLessThan(1);
  const before = await counts(page);
  const y = await pick(page, 0);
  const x = await past(page, 'end');
  const lastCol = (await cols(page).last().boundingBox())!;
  expect(x).toBeGreaterThan(lastCol.x + lastCol.width);
  await page.mouse.move(x, y, { steps: 6 });
  await page.mouse.up();
  await settle(page);
  expect(await counts(page)).toEqual(before);
});

for (const where of ['above', 'below', 'after Escape'] as const) {
  test(`a release at the edge ${where} moves nothing`, async ({ page, context }, info) => {
    test.skip(info.project.name !== 'se-375');
    await open(page, context, 2);
    // A shorter board leaves page under it for the pointer.
    await board(page).evaluate((b) => (b.style.maxHeight = '300px'));
    const before = await counts(page);
    const y = await pick(page, 0);
    const x = await past(page, 'end');
    await hold(page, x, y, 'end');
    const b = (await board(page).boundingBox())!;
    if (where === 'above') await page.mouse.move(x, b.y - 8);
    if (where === 'below') await page.mouse.move(x, b.y + b.height + 8);
    if (where === 'after Escape') await page.keyboard.press('Escape');
    await expect(board(page).locator('.free-col.is-drag-over')).toHaveCount(0);
    await page.mouse.up();
    await settle(page);
    expect(await counts(page)).toEqual(before);
    await expect(page.locator('.card-modal, [role="dialog"]:visible')).toHaveCount(0);
  });
}

test('a release over an open drawer moves nothing', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await open(page, context, 6);
  await openInsights(page);
  await settle(page);
  const before = await counts(page);
  const y = await pick(page, 0);
  const drawer = (await page.locator('.side-panel.is-open').boundingBox())!;
  // Pan to the end at the panel's edge, then carry the card on over the panel, past the last
  // column (MtgEngine#1158: the panel lies over the board and does not pan it).
  await hold(page, drawer.x - 8, y, 'end');
  await page.mouse.move(drawer.x + 20, y, { steps: 6 });
  await settle(page);
  await expect(board(page).locator('.free-col.is-drag-over')).toHaveCount(0);
  await page.mouse.up();
  await settle(page);
  expect(await counts(page)).toEqual(before);
});

test('a finger held at the edge lands the card in the end column', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375');
  await open(page, context, 2);
  const before = await counts(page);
  const card = (await cols(page).first().locator('.free-card').first().boundingBox())!;
  const y = card.y + 8;
  const cdp = await context.newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: x === undefined ? [] : [{ x, y }],
    });
  const from = card.x + card.width / 2;
  const to = await past(page, 'end');
  await touch('touchStart', from);
  for (let i = 1; i <= 8; i++) await touch('touchMove', from + ((to - from) * i) / 8);
  await expect
    .poll(() => board(page).evaluate((b) => b.scrollWidth - b.clientWidth - b.scrollLeft))
    .toBeLessThan(1);
  await touch('touchEnd');
  await expect.poll(() => counts(page)).toEqual([before[0] - 1, before[1], 0, 1]);
});

test('drag into the last column behind Insights', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await open(page, context, 8);
  const before = await counts(page);
  await openInsights(page);
  await settle(page);
  const edge = (await page.locator('.side-panel').boundingBox())!.x;
  expect((await board(page).boundingBox())!.width).toBeGreaterThan(1150);
  const y = await pick(page, 0);
  await hold(page, edge - 8, y, 'end');
  await expect(cols(page).last()).toHaveClass(/is-drag-over/);
  await page.mouse.up();
  await expect
    .poll(() => counts(page))
    .toEqual(before.map((n, i) => (i === 0 ? n - 1 : i === 9 ? n + 1 : n)));
});
