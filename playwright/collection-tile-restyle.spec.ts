import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { openRoute } from './support/open-route';

// A fast scroll through the binder draws and releases card tiles (VirtualContentDirective).
// Each tile it draws must restyle that tile, not the page. Two :has() rules — the header's
// `:has(> :nth-child(5))` and a tile's `:has(.ct-flip) .card-bottom > …` — made Chromium
// restyle every drawn tile on each insertion: 543 elements a frame at 375 px, the slowest
// frames 240–280 ms on a phone (MtgEngine#552). The element count of each style recalc comes
// from the browser's own trace, so this holds on any machine speed.

const BINDER = 'c0000000-0000-4000-8000-000000000001';
const detail = JSON.parse(
  readFileSync(join(__dirname, 'fixtures', 'collection-detail.json'), 'utf8'),
) as { cards: { id: string; cardDetails: { name: string } }[]; pageData: object };

/** The fixture's two cards cloned into a 100-card page, numbered so each tile is distinct. */
function hundredCards() {
  const cards = Array.from({ length: 100 }, (_, i) => {
    const card = structuredClone(detail.cards[i % detail.cards.length]);
    card.id = `card-${i}`;
    card.cardDetails.name = `${card.cardDetails.name} ${i}`;
    return card;
  });
  return { ...detail, cards, pageData: { ...detail.pageData, pageSize: 100, totalRows: 100 } };
}

/** The largest number of elements one style recalc touched while `scroll` ran. */
async function largestRestyle(page: Page, scroll: () => Promise<void>): Promise<number> {
  const browser = page.context().browser()!;
  await browser.startTracing(page, { categories: ['devtools.timeline'] });
  await scroll();
  const trace = JSON.parse((await browser.stopTracing()).toString()) as {
    traceEvents: { name: string; args?: { elementCount?: number } }[];
  };
  const counts = trace.traceEvents
    .filter((e) => e.name === 'UpdateLayoutTree')
    .map((e) => e.args?.elementCount ?? 0);
  expect(counts.length, 'the scroll restyled something').toBeGreaterThan(0);
  return Math.max(...counts);
}

test('scrolling the binder restyles the tiles it draws, not every tile on the page', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375', 'the phone floor; the count does not depend on it');
  await page.route(`**/api/collections/${BINDER}/query`, (r) =>
    r.fulfill({ json: hundredCards() }),
  );
  await page.route('**/api/preferences', (r) => r.fulfill({ json: {} }));
  await openRoute(page, context, {
    id: 'collection-detail',
    path: `/collection/${BINDER}`,
    ready: '.card-wrap',
    signedIn: true,
  });
  await expect(page.locator('.card-wrap')).toHaveCount(100);
  const grid = page.locator('.grid-area');
  const largest = await largestRestyle(page, () =>
    grid.evaluate(
      (box) =>
        new Promise<void>((done) => {
          const step = () => {
            if (box.scrollTop + box.clientHeight >= box.scrollHeight - 2) return done();
            box.scrollTop += 60;
            requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
        }),
    ),
  );
  // One tile is about 90 elements, and a frame draws a row of two. With either rule back, a
  // recalc covers every drawn tile: 300 to 550 elements.
  expect(largest).toBeLessThan(200);
});
