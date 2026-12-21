import type { BrowserContext, Page } from '@playwright/test';
import { deck100 } from './support/deck-100';
import { expect, fonts, openRoute, routeFixtures, sweep, test } from './support/kit';

// A mana cost starts on its row's text edge whatever its length (MtgEngine#684). Tailwind read
// the spec files' mana-font classes (ms-3) as its margin-inline-start utility, so a {3} symbol
// drew 12 px of margin: a cost that began with one started 12 px right of the name above it.

const SINGLES: [string, string][] = [
  ['Single Generic', '{3}'],
  ['Single Colour', '{W}'],
  ['Single X', '{X}'],
  ['Double Generic', '{3}{3}'],
  ['Generic And Colour', '{1}{U}'],
];

const ROW = '.card-list .card-row.list-drag-row';

async function openDeck(page: Page, context: BrowserContext) {
  await routeFixtures(page);
  const deck = deck100();
  SINGLES.forEach(([name, manaCost], i) => {
    deck.cards[i].cardDetails = { ...deck.cards[i].cardDetails, name, manaCost };
  });
  await page.route(`**/api/decks/${deck.id}`, (r) => r.fulfill({ json: deck }));
  await page.route('**/api/collections/owned-oracle-ids', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/preferences', (r) =>
    r.fulfill({ contentType: 'application/json', body: '{"deckLayout":"list"}' }),
  );
  await fonts(page, 'dejavu');
  await openRoute(page, context, {
    id: 'deck-detail',
    path: '/deck/' + deck.id,
    ready: ROW,
    signedIn: true,
  });
  await expect(page.locator(ROW)).toHaveCount(100);
}

/** Rows whose first symbol does not start where the name starts, in px. */
const offStart = (page: Page, row: string, name: string) =>
  page.locator(row).evaluateAll((rows, name) => {
    const out: string[] = [];
    for (const r of rows) {
      const cost = r.querySelector('app-mana-cost');
      const pip = cost?.querySelector('i.ms');
      if (!pip) continue;
      const label = r.querySelector(name)!;
      const text = label.getBoundingClientRect().left;
      const first = pip.getBoundingClientRect().left;
      const who = label.textContent!.trim();
      if (Math.abs(first - text) > 1)
        out.push(`${who}: first symbol at ${first.toFixed(1)}, name at ${text.toFixed(1)}`);
    }
    return out;
  }, name);

/**
 * Every one-line cost whose first symbol is not on its box's left edge or whose last is not on its
 * right edge: a symbol's box is its glyph's width, so a cost has no space of its own before or
 * after. For a host that shrinks to its symbols (the text row's); a grid cell is wider than them.
 */
const spaceAroundSymbols = (page: Page) =>
  page.locator('app-mana-cost').evaluateAll((hosts) => {
    const out: string[] = [];
    for (const host of hosts) {
      const pips = Array.from(host.querySelectorAll('i.ms')).map((p) => p.getBoundingClientRect());
      if (!pips.length) continue;
      const box = host.getBoundingClientRect();
      const lines = new Set(pips.map((p) => Math.round(p.top))).size;
      const first = pips[0].left - box.left;
      const last = box.right - Math.max(...pips.map((p) => p.right));
      if (lines === 1 && (Math.abs(first) > 0.5 || Math.abs(last) > 0.5))
        out.push(
          `${host.closest('.card-row')?.querySelector('.card-name, .list-name')?.textContent?.trim()}: ${first.toFixed(1)} px before, ` +
            `${last.toFixed(1)} px after`,
        );
    }
    return out;
  });

test('deck image list: a cost of any length starts on the name, at 320, 375 and 1280 px and 100% and 200% text', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375', 'one project sweeps the widths itself');
  test.setTimeout(180_000);
  await openDeck(page, context);
  await sweep(page, {
    widths: [320, 375, 1280],
    scales: [1, 2],
    each: async ({ where }) => {
      expect(await offStart(page, ROW, '.card-name'), where).toEqual([]);
    },
  });
});

test('deck text list: a cost has no space before or after its symbols, at 320, 375 and 1280 px and 100% and 200% text', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375', 'one project sweeps the widths itself');
  test.setTimeout(180_000);
  await openDeck(page, context);
  await page.evaluate(() => {
    const host = document.querySelector('app-deck-detail')!;
    const ng = (window as unknown as { ng: Record<string, (el: Element) => unknown> }).ng;
    (ng['getComponent'](host) as { setTextStyle(on: boolean): void }).setTextStyle(true);
    ng['applyChanges'](host);
  });
  await expect(page.locator('.card-row.list-row').first()).toBeVisible();
  await sweep(page, {
    widths: [320, 375, 1280],
    scales: [1, 2],
    each: async ({ where }) => {
      expect(await spaceAroundSymbols(page), `${where}: space around the symbols`).toEqual([]);
    },
  });
});
