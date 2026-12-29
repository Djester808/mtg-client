import type { BrowserContext, Locator, Page, TestInfo } from '@playwright/test';
import { deck100 } from './support/deck-100';
import { DECK } from './support/deck-layout-dialogs';
import { pickDeckLayout, viewTrigger } from './support/deck-view';
import {
  expect,
  openRoute,
  resize,
  routeFixtures,
  settle,
  sweepFixtures,
  test,
  textScale,
} from './support/kit';

const desktopOnly = (info: TestInfo) =>
  test.skip(!['desktop-1280', 'desktop-1920'].includes(info.project.name));

async function open(page: Page, context: BrowserContext, width: number, height: number) {
  const deck = deck100();
  // Green and colourless cards, so a colour filter has something to take away.
  deck.cards.forEach((c, i) => (c.cardDetails['colorIdentity'] = i % 2 ? ['G'] : []));
  await resize(page, { width, height });
  await routeFixtures(page);
  await sweepFixtures(page, 'deck-detail');
  // A commander deck wears the validation bar, which leaves the board its real height.
  const json = {
    ...deck,
    format: 'commander',
    commanderOracleId: deck.cards[1].oracleId,
    legality: {
      isLegal: false,
      cardCount: 100,
      issues: [],
      // One card breaks a rule, so the panel offers to show only those.
      cards: [
        {
          name: deck.cards[2].cardDetails['name'],
          oracleId: deck.cards[2].oracleId,
          issues: ['TooManyCopies'],
          outsideColors: [],
        },
      ],
    },
  };
  await page.route('**/api/decks/' + deck.id, (r) => r.fulfill({ json }));
  // Some cards are in a collection and some are not.
  await page.route('**/api/collections/owned-oracle-ids', (r) =>
    r.fulfill({ json: deck.cards.slice(0, 60).map((c) => c.oracleId) }),
  );
  await openRoute(page, context, {
    id: 'deck',
    path: DECK,
    ready: '.view-trigger',
    signedIn: true,
  });
}

const view = viewTrigger;

/** The old bar once drew its controls over the search field on a wide screen. */
for (const width of [1440, 1504, 1600, 1920, 2560])
  for (const scale of [1, 2] as const)
    test(`View holds the deck's controls at ${width}px, ${scale * 100}%`, async ({
      page,
      context,
    }, info) => {
      desktopOnly(info);
      await open(page, context, width, 1080);
      await textScale(page, scale);
      await settle(page);
      const groupBy = page.getByRole('combobox', { name: /^Group by/ });
      await expect(groupBy).toBeHidden();
      const covered = await page
        .getByRole('combobox', { name: 'Search cards in this deck' })
        .evaluate((input) => {
          const r = input.getBoundingClientRect();
          return [0.05, 0.25, 0.5].filter(
            (x) => document.elementFromPoint(r.x + r.width * x, r.y + r.height / 2) !== input,
          );
        });
      expect(covered, 'parts of the search field under something else').toEqual([]);
      await view(page).click();
      await expect(groupBy).toBeVisible();
      await expect(view(page)).toHaveAttribute('aria-expanded', 'true');
    });

for (const [width, height] of [
  [1280, 720],
  [1366, 650],
  [1280, 600],
  [1024, 768],
  [1024, 600],
  [900, 700],
] as const)
  test(`View stays on the screen at ${width}x${height}, 200%`, async ({ page, context }, info) => {
    desktopOnly(info);
    await open(page, context, width, height);
    await textScale(page, 2);
    await settle(page);
    await view(page).click();
    await settle(page);
    const box = (await page.locator('.view-panel').boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(height);
  });

// The token row makes the head taller. Unpinning it then took the bar, and the focus Done
// returns to it, above the window.
for (const [width, height, scale] of [
  [1280, 800, 2],
  [1280, 560, 1],
] as const)
  test(`a filter picked while scrolled keeps the bar at ${width}x${height}, ${scale * 100}%`, async ({
    page,
    context,
  }, info) => {
    desktopOnly(info);
    await open(page, context, width, height);
    await textScale(page, scale);
    await settle(page);
    const board = page.locator('.groups-area');
    await board.evaluate((el) => (el.scrollTop = 600));
    await settle(page);
    const trigger = page.locator('.filters-trigger');
    await expect(trigger).toBeInViewport({ ratio: 1 });
    await trigger.click();
    const panel = page.getByRole('dialog', { name: 'Filters' });
    await panel.locator('[data-chips="colors"]').getByRole('button', { name: 'Green' }).click();
    await settle(page);
    await panel.getByRole('button', { name: 'Done' }).click();
    await settle(page);
    await expect(trigger).toBeFocused();
    await expect(trigger).toBeInViewport({ ratio: 1 });
  });

test("the deck's own filter rows fit the panel at 200% text", async ({ page, context }, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name));
  const phone = info.project.name === 'se-375';
  await open(page, context, phone ? 375 : 1280, phone ? 667 : 800);
  await textScale(page, 2);
  await settle(page);
  await page.locator('.filters-trigger').click();
  const panel = page.getByRole('dialog', { name: 'Filters' });
  const rows = [
    ...(await panel
      .getByRole('radiogroup', { name: 'In your collection' })
      .getByRole('radio')
      .all()),
    panel.getByRole('switch', { name: 'Only cards that break a rule' }),
  ];
  expect(rows).toHaveLength(4);
  for (const row of rows) {
    await row.scrollIntoViewIfNeeded();
    await expect(row).toBeInViewport({ ratio: 1 });
    expect(await row.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  }
});

test('the first group on a phone starts 12px under the token row', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375');
  await open(page, context, 375, 667);
  await page.locator('.filters-trigger').click();
  const panel = page.getByRole('dialog', { name: 'Filters' });
  await panel.locator('[data-chips="colors"]').getByRole('button', { name: 'Green' }).click();
  await panel.getByRole('button', { name: 'Done' }).click();
  await settle(page);
  const under = () =>
    page.evaluate(() => {
      const above = document.querySelector('.filters-trigger')!.getBoundingClientRect().bottom;
      const tokens = document.querySelector('.filter-tokens')?.getBoundingClientRect().bottom ?? 0;
      const group = document.querySelector('.groups-list')!.firstElementChild!;
      return Math.round(group.getBoundingClientRect().top - Math.max(above, tokens));
    });
  expect(await under()).toBeGreaterThanOrEqual(12);
});

/** The search field stopped at 860 px and Filters' panel opened under it (MtgEngine#1083). */
for (const width of [900, 1280, 1920, 2560])
  for (const scale of [1, 2] as const)
    test(`the search line and the Filters panel line up at ${width}px, ${scale * 100}%`, async ({
      page,
      context,
    }, info) => {
      desktopOnly(info);
      await open(page, context, width, 1080);
      await textScale(page, scale);
      const right = async (l: Locator) => {
        const b = (await l.boundingBox())!;
        return b.x + b.width;
      };
      const trigger = page.locator('.filters-trigger');
      for (const layout of ['Stacks', 'List', 'Free arrange'] as const) {
        await pickDeckLayout(page, layout);
        await settle(page);
        const field = await right(page.locator('.groups-area .filter-wrap'));
        // At 900 px and 200% one line would cut the field's words: the field takes a row.
        if (width === 900 && scale === 2)
          expect.soft(field, `${layout}: field ends`).toBeCloseTo(await right(view(page)), 0);
        else
          expect.soft((await trigger.boundingBox())!.x - field, `${layout}: gap`).toBeCloseTo(8, 0);
        const add = page.locator('.detail-header').getByRole('button', { name: 'Add cards' });
        // Large text folds the header, and Add cards no longer ends the line.
        if (scale === 1)
          expect
            .soft(await right(view(page)), `${layout}: View ends`)
            .toBeCloseTo(await right(add), 0);
        await trigger.click();
        const panel = page.getByRole('dialog', { name: 'Filters' });
        await settle(page);
        expect
          .soft(await right(panel), `${layout}: panel ends`)
          .toBeCloseTo(await right(trigger), 0);
        expect.soft((await panel.boundingBox())!.x).toBeGreaterThanOrEqual(0);
        await panel.getByRole('button', { name: 'Done' }).click();
      }
    });

test('the Filters panel stays with its button as cards disappear', async ({
  page,
  context,
}, info) => {
  desktopOnly(info);
  await open(page, context, 1280, 800);
  const board = page.locator('.groups-area');
  await board.evaluate((el) => (el.scrollTop = 300));
  await settle(page);
  const trigger = page.locator('.filters-trigger');
  await trigger.click();
  const panel = page.getByRole('dialog', { name: 'Filters' });
  await expect(panel).toBeVisible();
  await settle(page);
  const gap = async () => {
    const b = (await trigger.boundingBox())!;
    const p = (await panel.boundingBox())!;
    // The button ends at View and takes its count's room on the left, so its right edge holds.
    return [Math.round(p.y - b.y - b.height), Math.round(p.x + p.width - b.x - b.width)];
  };
  const before = await gap();
  await panel.locator('[data-chips="colors"]').getByRole('button', { name: 'Green' }).click();
  // Half are green; the commander among them is drawn apart from the groups.
  await expect(page.locator('.visual-card')).toHaveCount(49);
  await settle(page);
  await expect(panel).toBeVisible();
  await expect(trigger).toBeInViewport({ ratio: 1 });
  expect(await gap()).toEqual(before);
});
