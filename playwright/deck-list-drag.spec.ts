import type { BrowserContext, Page } from '@playwright/test';
import deck from './fixtures/deck-detail.json';
import { DECK } from './support/deck-layout-dialogs';
import { DECK_READY } from './support/deck-page';
import { pickDeckLayout } from './support/deck-view';
import { capture, expect, openRoute, routeFixtures, settle, test } from './support/kit';

// Dragging a List row to a new place, with rows in equal columns or in one (MtgEngine#848).

const card = (n: number, name: string, manaValue: number) => ({
  ...deck.cards[0],
  id: `f0000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`,
  quantity: 1,
  cardDetails: { ...deck.cards[0].cardDetails, name, manaValue },
});
const CARDS = [...'ABCDEFG']
  .map((letter, i) => card(i, `Card ${letter}`, 2))
  .concat([...'XYZ'].map((letter, i) => card(10 + i, `Card ${letter}`, 3)));

async function openList(page: Page, context: BrowserContext) {
  await routeFixtures(page);
  await page.route('**/api/decks/' + deck.id, (route) =>
    route.fulfill({ json: { ...deck, cards: CARDS } }),
  );
  await openRoute(page, context, { id: 'deck', path: DECK, ready: DECK_READY, signedIn: true });
  await pickDeckLayout(page, 'List');
  await settle(page);
}

const names = (page: Page, group = 0) =>
  page
    .locator('.list-drag-group')
    .nth(group)
    .locator('.card-name')
    .allInnerTexts()
    .then((all) => all.map((name) => name.replace('Card ', '')).join(''));

/** A point in the half of a row that stands before or after it. */
async function half(page: Page, index: number, side: 'before' | 'after', oneColumn: boolean) {
  const box = (await page.locator('.list-drag-row').nth(index).boundingBox())!;
  const part = side === 'before' ? 0.25 : 0.75;
  return oneColumn
    ? { x: box.x + box.width / 2, y: box.y + box.height * part }
    : { x: box.x + box.width * part, y: box.y + box.height / 2 };
}

/** Where the drop mark stands: the row and its edge in columns, the line's gap in one. */
const mark = (page: Page) =>
  page
    .locator('.list-drag-group')
    .first()
    .evaluate((list) => {
      const rows = Array.from(list.querySelectorAll('.card-row'));
      const lines = Array.from(list.querySelectorAll('.drop-line'));
      const line = lines.findIndex((l) => l.classList.contains('active'));
      if (getComputedStyle(lines[0]).display !== 'none') return `gap ${line}`;
      return rows
        .map((row, i) => {
          const shadow = getComputedStyle(row).boxShadow;
          if (!shadow.includes('inset')) return '';
          return `${i} ${shadow.includes(' -3px ') ? 'right' : 'left'}`;
        })
        .filter(Boolean)
        .join(',');
    });

interface Move {
  what: string;
  from: number;
  /** The row the pointer is let go on, and which half of it. */
  to: [number, 'before' | 'after'];
  order: string;
  /** The mark in columns, and the line's gap in one column. */
  columns: string;
  gap: number;
}

const MOVES: Move[] = [
  {
    what: 'first to third place',
    from: 0,
    to: [2, 'after'],
    order: 'BCADEFG',
    columns: '2 right',
    gap: 3,
  },
  {
    what: 'last to first',
    from: 6,
    to: [0, 'before'],
    order: 'GABCDEF',
    columns: '0 left',
    gap: 0,
  },
  {
    what: 'on to another row',
    from: 1,
    to: [4, 'after'],
    order: 'ACDEBFG',
    columns: '4 right',
    gap: 5,
  },
  {
    what: 'back to a row start',
    from: 5,
    to: [3, 'before'],
    order: 'ABCFDEG',
    columns: '3 left',
    gap: 3,
  },
  {
    what: 'on to another group',
    from: 1,
    to: [8, 'after'],
    order: 'ACDEFGB',
    columns: '6 right',
    gap: 7,
  },
];

for (const [project, width, height] of [
  ['desktop-1280', 1280, 800],
  ['se-375', 375, 1200],
] as const) {
  const oneColumn = width === 375;

  async function move(
    page: Page,
    { from, order, columns, gap }: Move,
    point: () => Promise<{ x: number; y: number }>,
    picture: string,
  ) {
    const start = (await page.locator('.list-drag-row').nth(from).boundingBox())!;
    await page.mouse.move(start.x + 20, start.y + start.height / 2);
    await page.mouse.down();
    await page.mouse.move(start.x + 40, start.y + start.height / 2);
    const end = await point();
    await page.mouse.move(end.x, end.y, { steps: 8 });
    await settle(page.locator('.list-drag-group').first());
    expect.soft(await mark(page), 'mark').toBe(oneColumn ? `gap ${gap}` : columns);
    await capture(page, picture);
    await page.mouse.up();
    const ghost = await page.evaluate(() => {
      const moved = document.querySelector<HTMLElement>('.drag-ghost')!.style.transform;
      return moved.match(/-?[\d.]+(?=px)/g)!.map(Number);
    });
    await expect(page.locator('.drag-ghost')).toHaveCount(0);
    await expect.poll(() => names(page)).toBe(order);
    await page.mouse.move(0, 0);
    await settle(page);
    // The ghost settled on the thumbnail of the place the card now has.
    const landed = order.indexOf('ABCDEFG'[from]);
    const thumb = (await page.locator('.card-thumb').nth(landed).boundingBox())!;
    expect.soft(Math.abs(ghost[0] - thumb.x), 'ghost x').toBeLessThanOrEqual(4);
    expect.soft(Math.abs(ghost[1] - thumb.y), 'ghost y').toBeLessThanOrEqual(4);
  }

  test.describe(`List drag at ${width}`, () => {
    test.beforeEach(async ({ page, context }, info) => {
      test.skip(info.project.name !== project);
      await page.setViewportSize({ width, height });
      await openList(page, context);
      expect(await names(page)).toBe('ABCDEFG');
    });

    for (const each of MOVES) {
      test(`moves ${each.what}`, async ({ page }) => {
        await move(
          page,
          each,
          () => half(page, each.to[0], each.to[1], oneColumn),
          'drag-' + each.what.replaceAll(' ', '-'),
        );
        expect(await names(page, 1)).toBe('XYZ');
        // The order is the page's own: it holds through another layout and back.
        await pickDeckLayout(page, 'Grid');
        await pickDeckLayout(page, 'List');
        expect(await names(page)).toBe(each.order);
      });
    }

    test('moves to the empty place after the last card', async ({ page }) => {
      const empty = async () => {
        const last = (await page.locator('.list-drag-row').nth(6).boundingBox())!;
        const above = (await page.locator('.list-drag-row').nth(2).boundingBox())!;
        return oneColumn
          ? { x: last.x + last.width / 2, y: last.y + last.height + 4 }
          : { x: above.x + above.width / 2, y: last.y + last.height / 2 };
      };
      const after = { what: '', from: 0, to: MOVES[0].to, order: 'BCDEFGA' };
      await move(page, { ...after, columns: '6 right', gap: 7 }, empty, 'drag-after-last');
    });
  });
}
