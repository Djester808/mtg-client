import { type BrowserContext, type Locator, type Page } from '@playwright/test';
import {
  test,
  expect,
  openRoute,
  routeFixtures,
  settleLayout,
  sweep,
  capture,
  fonts,
  noCutText,
  noOverlappingText,
} from './support/kit';
import { openInsights, DECK_READY } from './support/deck-page';
import fixture from './fixtures/deck-detail.json';

const panel = 'app-deck-insights';
const card = panel + ' [data-section="colorBalance"]';

/** Two colors needed, and four more that are only made, one card of each. */
function colors(deck: typeof fixture, cost = '{R}{G}{G}', made = ['R', 'G', 'W', 'U', 'B', 'C']) {
  for (const entry of deck.cards) {
    const details = entry.cardDetails as Record<string, unknown>;
    Object.assign(details, { manaCost: '', oracleText: '', producedMana: [] });
  }
  Object.assign(deck.cards[0].cardDetails, { manaCost: cost });
  Object.assign(deck.cards[1].cardDetails, { producedMana: made });
}

async function start(
  page: Page,
  context: BrowserContext,
  prepare: (deck: typeof fixture) => void = colors,
) {
  await routeFixtures(page);
  const deck = structuredClone(fixture);
  prepare(deck);
  await page.route('**/api/decks/' + deck.id, (r) => r.fulfill({ json: deck }));
  await openRoute(page, context, {
    id: 'deck-detail',
    path: '/deck/' + deck.id,
    ready: DECK_READY,
    signedIn: true,
  });
  await openInsights(page);
  await expect(page.locator(card)).toBeVisible({ timeout: 5000 });
  await settleLayout(page);
}

async function choose(page: Page, view: string) {
  await page.locator(card + ' app-view-menu button').click();
  await page.getByRole('menuitemradio', { name: view }).click();
  // The pointer is left over the drawing, whose hover hint is not part of the layout.
  await page.mouse.move(0, 0);
  await settleLayout(page);
}

const box = (locator: Locator) => locator.evaluate((e) => e.getBoundingClientRect().toJSON());

/** Hybrid symbols on one copy: Red 12.5 and Green 13.5 needed, two-digit numbers made. */
function halves(deck: typeof fixture) {
  colors(deck, '{R/G}'.repeat(25) + '{G}');
  deck.cards[0].quantity = 1;
}

/** Linux draws the system stack as DejaVu Sans, so a face's name does not say how wide it is. */
const wideFace = (page: Page) =>
  page.evaluate(() => {
    const ctx = document.createElement('canvas').getContext('2d')!;
    const width = (font: string) => ((ctx.font = '40px ' + font), ctx.measureText('mmWil').width);
    return width(getComputedStyle(document.body).fontFamily) >= width("'DejaVu Sans'");
  });

/** Every amount broken by chance. A narrow card sets the share under its count on purpose. */
const broken = (page: Page) =>
  page.locator(card + ' tbody tr:not(.rest) td').evaluateAll((cells) =>
    cells
      .filter((cell) => {
        const count = cell.querySelector('b')!.getBoundingClientRect();
        const under = cell.querySelector('span')!;
        const share = under.getBoundingClientRect();
        if (getComputedStyle(under).display === 'block') return false;
        return count.bottom <= share.top || share.bottom <= count.top;
      })
      .map((cell) => cell.textContent!.trim()),
  );

for (const [face, deck, prepare] of [
  ['system', 'whole counts', colors],
  ['dejavu', 'whole counts', colors],
  ['system', 'half counts', halves],
  ['dejavu', 'half counts', halves],
] as const) {
  const title = `the rings and their key fit at every size and text size in ${face}, ${deck}`;
  test(title, async ({ page, context }, info) => {
    test.skip(!['desktop-1280', 'se-375'].includes(info.project.name));
    test.setTimeout(240000);
    await fonts(page, face);
    await start(page, context, prepare);
    const roomy = deck === 'whole counts' && !(await wideFace(page));
    await sweep(page, {
      widths:
        info.project.name === 'se-375'
          ? [320, 375, { width: 667, height: 375 }]
          : [{ width: 1280, height: 800 }],
      scales: [1, 1.6, 2],
      each: async ({ where, scale = 1, width }) => {
        const ring = await box(page.locator(card + ' .pc-wrap'));
        const table = await box(page.locator(card + ' table'));
        const beside = ring.right <= table.left;
        // One under the other where they are not beside each other, never over each other.
        expect(beside || ring.bottom <= table.top, where).toBe(true);
        // The panel and a full sheet have the room; a wider font or a short phone sheet may not.
        // Half counts are wider, and may send the table under the ring.
        if (roomy && scale === 1 && (width === 1280 || width === 375))
          expect(beside, where).toBe(true);
        expect(await broken(page), where).toEqual([]);
        const inside = await box(page.locator(card));
        expect(table.right, where).toBeLessThanOrEqual(inside.right);
        // The numbers stay near their names: no more than a column's room between them.
        const gap = await page
          .locator(card + ' tbody tr')
          .first()
          .evaluate((row) => {
            const ink = (node: Element) => {
              const range = document.createRange();
              range.selectNodeContents(node);
              return range.getBoundingClientRect();
            };
            const name = row.querySelector('th span')!;
            const needed = row.querySelector('td b')!;
            return ink(needed).left - ink(name).right;
          });
        if (beside) expect(gap, where).toBeLessThan(90 * scale);
        await noCutText(page, card, { where });
        await noOverlappingText(page, card, { where });
        expect(
          await page.locator('.insights-body').evaluate((e) => e.scrollWidth - e.clientWidth),
          where,
        ).toBe(0);
        for (const view of ['Split bar', 'Table', 'Donut']) {
          await choose(page, view);
          expect(await broken(page), where + ' ' + view).toEqual([]);
          await noCutText(page, card, { where: where + ' ' + view });
          await noOverlappingText(page, card, { where: where + ' ' + view });
          await capture(
            page,
            'balance-' +
              face +
              '-' +
              deck.split(' ')[0] +
              '-' +
              view +
              '-' +
              where.replace(/\W+/g, '-'),
          );
        }
      },
    });
  });
}

test('a needed slice filters the board; a made one offers nothing', async ({ page, context }) => {
  await start(page, context);
  const outer = page.locator(card + ' circle.outer').first();
  const inner = page.locator(card + ' circle.inner').first();
  expect(await inner.evaluate((e) => getComputedStyle(e).cursor)).not.toBe('pointer');
  expect(await outer.evaluate((e) => getComputedStyle(e).cursor)).toBe('pointer');
  const count = await page.locator('.visual-card').count();
  expect(count).toBeGreaterThan(1);
  // A point on each ring, at the top, where the first slice starts.
  const ring = await box(page.locator(card + ' .pc-wrap svg'));
  const x = ring.x + ring.width / 2 + 4;
  await page.mouse.click(x, ring.y + (ring.height * (90 - 48)) / 180);
  await expect(page.locator('.filter-token')).toHaveCount(0);
  await page.mouse.click(x, ring.y + (ring.height * (90 - 76)) / 180);
  await expect(page.locator('.filter-token')).toHaveCount(1);
  await expect(page.locator(card + ' tbody th [role=button]').first()).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(await page.locator('.visual-card').count()).toBeLessThan(count);
});

test('the keyboard goes from the view to the colors and presses one', async ({ page, context }) => {
  await start(page, context);
  await page.locator(card + ' app-view-menu button').focus();
  await page.keyboard.press('Tab');
  const marks = page.locator(card + ' tbody th [role=button]');
  await expect(marks.first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(marks.nth(1)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(marks.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Enter');
  await expect(marks.nth(1)).toHaveAttribute('aria-pressed', 'false');
  await expect(marks.nth(1)).toBeFocused();
});

test('the chosen view is read back after a reload and Clear keeps it', async ({
  page,
  context,
}) => {
  let views: Record<string, string> = {};
  await start(page, context);
  await page.route('**/api/preferences', (r) => {
    if (r.request().method() === 'PUT')
      views = { ...views, ...r.request().postDataJSON().insightViews };
    return r.fulfill({ json: { insightViews: views } });
  });
  for (const [name, saved] of [
    ['Split bar', 'splitBar'],
    ['Table', 'table'],
  ]) {
    await choose(page, name);
    await expect.poll(() => views['colorBalance']).toBe(saved);
    await page.reload();
    await page.locator(DECK_READY).waitFor();
    // A phone keeps the sheet open across the reload.
    if (page.viewportSize()!.width >= 900) await openInsights(page);
    const trigger = page.locator(card + ' app-view-menu button');
    await expect(trigger).toHaveAttribute('aria-label', 'Color balance view, ' + name);
    await page.locator(card + ' tbody th [role=button]', { hasText: 'Red' }).click();
    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    await expect(trigger).toHaveAttribute('aria-label', 'Color balance view, ' + name);
  }
});

test('one color is a full ring, and a deck with no cards has no card', async ({
  page,
  context,
}) => {
  await start(page, context, (deck) => colors(deck, '{R}', ['R']));
  for (const ring of ['outer', 'inner'])
    await expect(page.locator(card + ' circle.' + ring)).toHaveAttribute(
      'stroke-dasharray',
      '100 0',
    );
  await capture(page, 'balance-one-color');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await routeFixtures(page);
  const empty = { ...structuredClone(fixture), cards: [] };
  await page.route('**/api/decks/' + empty.id, (r) => r.fulfill({ json: empty }));
  await page.reload();
  await page.locator(DECK_READY).waitFor();
  if (page.viewportSize()!.width >= 900) await openInsights(page);
  await expect(page.locator(panel)).toContainText('Insights appear once cards are added.');
  await expect(page.locator(card)).toHaveCount(0);
});

test('forced colours draw both rings in the system text colour', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'forced-colors');
  await start(page, context);
  const strokes = await page
    .locator(card + ' circle')
    .evaluateAll((all) => all.map((e) => getComputedStyle(e).stroke));
  expect(strokes.length).toBeGreaterThan(2);
  expect(new Set(strokes).size).toBe(1);
  await capture(page, 'balance-forced');
});
