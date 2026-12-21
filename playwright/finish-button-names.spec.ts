import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator } from '@playwright/test';
import { openAddCardsPanel } from './support/add-cards-panel';
import { openFirstCard } from './support/open-card-modal';

// MtgEngine#453: every finish button in a card modal says what it does. A Bootstrap Icons
// glyph with no aria-hidden put a private-use character into the name, and the add and the
// remove of one finish both came out as "<glyph> Normal".

const PRIVATE_USE = /[\uE000-\uF8FF]/u;

/** The computed accessible name of every button in each of `groups`, as assistive tech gets it. */
async function buttonNames(groups: Locator): Promise<string[]> {
  const names: string[] = [];
  for (const group of await groups.all()) {
    const tree = await group.ariaSnapshot();
    names.push(...[...tree.matchAll(/- button "((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]));
  }
  return names;
}

function expectDistinctNames(names: string[], expected: string[]) {
  expect(names).toEqual(expected);
  for (const name of names) expect(name, `private-use glyph in "${name}"`).not.toMatch(PRIVATE_USE);
  expect(new Set(names).size, 'every name is its own').toBe(names.length);
}

test('the collection modal names each finish button by its action and finish', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'names do not change with the width');
  // Every finish held, so every stepper is drawn (MtgEngine#636: one − N + row per finish).
  await openFirstCard(page, context, 'collection', undefined, (row) => ({
    ...row,
    quantity: 1,
    quantityFoil: 1,
    quantityEtched: 1,
  }));
  const counter = page.locator('.card-modal app-finish-counter');
  await expect(counter.locator('.fc-stepper')).toHaveCount(3);
  expectDistinctNames(await buttonNames(counter), [
    'Remove a regular copy',
    'Add a regular copy',
    'Remove a foil copy',
    'Add a foil copy',
    'Remove an etched copy',
    'Add an etched copy',
  ]);
});

test('the Add cards preview names each finish button by its action and finish', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'names do not change with the width');
  const detail = JSON.parse(
    readFileSync(join(__dirname, 'fixtures', 'collection-detail.json'), 'utf8'),
  );
  const owned = detail.cards[0];
  const { pane } = await openAddCardsPanel(page, context, { font: null, scale: '1' });
  await page.route(/\/api\/cards\/search|\/api\/cards\?/, (r) =>
    r.fulfill({ json: [owned.cardDetails] }),
  );
  await page.route('**/api/cards/*/rulings', (r) => r.fulfill({ json: [] }));
  // The binder row's own printing: the counter counts copies of a printing, so it waits for one.
  await page.route(`**/api/cards/${owned.oracleId}/printings`, (r) =>
    r.fulfill({ json: [{ ...owned.cardDetails, scryfallId: owned.scryfallId }] }),
  );
  await pane.locator('.search-input').fill(owned.cardDetails.name);
  // The search waits out a 350 ms debounce measured on Date.now, which openRoute fixed: move
  // the fixed clock past it.
  await page.clock.setFixedTime(new Date('2026-06-15T17:00:05Z'));
  // The desktop result is a list row; its thumbnail opens the preview.
  await pane.getByTitle('Preview card').first().click();
  // In a binder the preview holds the finish counter (MtgEngine#637): the row held in regular,
  // then the add row's button for the finish its menu has chosen.
  const counter = page.locator('.card-modal app-finish-counter');
  await expect(counter.locator('.fc-stepper')).toHaveCount(1);
  expectDistinctNames(await buttonNames(counter), [
    'Remove a regular copy',
    'Add a regular copy',
    'Add a foil copy',
  ]);
});
