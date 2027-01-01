import type { BrowserContext, Page, TestInfo } from '@playwright/test';
import deck from './fixtures/deck-detail.json';
import { DECK } from './support/deck-layout-dialogs';
import { pickDeckLayout, viewTrigger } from './support/deck-view';
import {
  capture,
  expect,
  fonts,
  noHorizontalScroll,
  openRoute,
  routeFixtures,
  settle,
  sweepFixtures,
  test,
} from './support/kit';

const [sprite, island] = deck.cards;
const copy = (
  base: typeof sprite,
  id: string,
  board: string,
  quantity: number,
  details: Record<string, unknown>,
) => ({
  ...base,
  id,
  oracleId: 'oracle-' + id,
  board,
  quantity,
  cardDetails: { ...base.cardDetails, oracleId: 'oracle-' + id, ...details },
});
const CARDS = [
  copy(sprite, 'sprite', 'main', 4, {}),
  copy(island, 'island', 'main', 12, {}),
  // Red, rare, not legal in pauper and in no collection.
  copy(sprite, 'bolt', 'main', 1, {
    name: 'Lightning Bolt',
    cardTypes: ['Instant'],
    colorIdentity: ['R'],
    manaValue: 1,
    rarity: 'rare',
    setCode: 'm11',
    legalities: { pauper: 'not_legal' },
  }),
  copy(sprite, 'side', 'side', 2, { name: 'Sideboard Serpent' }),
];

const skipOthers = (info: TestInfo) =>
  test.skip(!['se-375', 'desktop-1280', 'forced-colors'].includes(info.project.name));

async function open(page: Page, context: BrowserContext) {
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  await sweepFixtures(page, 'deck-detail');
  // The server's verdict is what marks a card; the bolt is the one outside the format.
  const legality = {
    isLegal: false,
    cardCount: 17,
    issues: [],
    cards: [
      {
        oracleId: 'oracle-bolt',
        name: 'Lightning Bolt',
        copies: 1,
        issues: ['NotLegal'],
        outsideColors: [],
      },
    ],
  };
  await page.route('**/api/decks/' + deck.id, (r) =>
    r.fulfill({ json: { ...deck, cards: CARDS, legality } }),
  );
  // The server answers with the oracle ids the account owns a copy of.
  await page.route('**/api/collections/owned-oracle-ids', (r) =>
    r.fulfill({ json: ['oracle-sprite', 'oracle-island', 'oracle-side'] }),
  );
  await openRoute(page, context, { id: 'deck', path: DECK, ready: '.visual-card', signedIn: true });
}

const parts = (page: Page) => ({
  search: page.getByRole('combobox', { name: 'Search cards in this deck' }),
  filters: page.getByRole('button', { name: /^Filters/ }),
  panel: page.getByRole('dialog', { name: 'Filters' }),
  suggestions: page.getByRole('listbox', { name: 'Matching cards' }).getByRole('option'),
});

test('the deck bar suggests from the open board and counts what it shows', async ({
  page,
  context,
}, info) => {
  skipOthers(info);
  await open(page, context);
  const { search, suggestions } = parts(page);
  await search.pressSequentially('s');
  // "Sideboard Serpent" is on the other board.
  await expect(suggestions).toHaveText([/Island/, /Spellstutter Sprite/]);
  await search.fill('spell');
  await search.press('Escape');
  await expect(page.locator('.visual-card')).toHaveCount(4);
  // As on the collection: the count is in the panel's header, not under the bar.
  await expect(page.getByText(/^Showing/)).toHaveCount(0);
  await capture(page, 'deck-search-token');
  await page.locator('app-binder-search').getByRole('button', { name: 'Clear search' }).click();
  await expect(search).toHaveValue('');
  await page.getByRole('radio', { name: /Side/ }).click();
  await search.fill('s');
  await expect(suggestions).toHaveText([/Sideboard Serpent/]);
});

test('Filters offers what differs, filters by ownership and rules, and returns focus', async ({
  page,
  context,
}, info) => {
  skipOthers(info);
  await open(page, context);
  const { filters, panel } = parts(page);
  await filters.click();
  await expect(panel).toBeVisible();
  const types = panel.getByRole('group', { name: 'Type' }).getByRole('button');
  await expect(types).toHaveText(['Creature', 'Instant', 'Land']);
  await expect(panel.getByText('In your collection')).toBeVisible();
  await capture(page, 'deck-filters-open');
  const owned = panel.getByRole('radiogroup', { name: 'In your collection' });
  await owned.getByRole('radio', { name: 'Missing' }).click();
  await expect(page.locator('.visual-card')).toHaveCount(1);
  await expect(panel.getByRole('status').first()).toHaveText('1 of 17 cards');
  await owned.getByRole('radio', { name: 'Any' }).click();
  await panel.getByRole('switch', { name: 'Only cards that break a rule' }).click();
  await expect(page.locator('.visual-card')).toHaveCount(1);
  await panel.getByRole('button', { name: 'Done' }).click();
  await expect(filters).toBeFocused();
  await expect(filters).toHaveText(/1$/);
  await filters.click();
  await expect(panel.getByRole('switch', { name: 'Only cards that break a rule' })).toBeChecked();
  await panel.getByRole('button', { name: 'Clear all filters' }).click();
  await panel.getByRole('button', { name: 'Done' }).click();
  // The visual view draws a card per copy.
  await expect(page.locator('.visual-card')).toHaveCount(17);

  // The side board holds one card: nothing on it differs.
  await page.getByRole('radio', { name: /Side/ }).click();
  await filters.click();
  await expect(panel.getByText(/^Same on every card:/)).toContainText('Creature');
  await expect(panel.getByRole('group')).toHaveCount(0);
  await expect(panel.getByRole('switch', { name: /break a rule/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(filters).toBeFocused();
  await settle(page);
  await noHorizontalScroll(page);
});

test('View still holds grouping and layout, and a filter holds across them', async ({
  page,
  context,
}, info) => {
  skipOthers(info);
  await open(page, context);
  const { search } = parts(page);
  await search.fill('spell');
  await search.press('Escape');
  const view = viewTrigger(page);
  await view.press('Enter');
  await expect(view).toHaveAttribute('aria-expanded', 'true');
  // Opened from the keyboard, the panel takes focus.
  await expect(page.locator('.view-panel :focus')).toHaveCount(1);
  await capture(page, 'deck-view-menu');
  await page.keyboard.press('Escape');
  await expect(view).toBeFocused();
  await pickDeckLayout(page, 'Free arrange');
  await expect(page.locator('.free-card')).toHaveCount(4);
  await expect(search).toHaveValue('spell');
  await capture(page, 'deck-free-filtered');
  await noHorizontalScroll(page);
});
