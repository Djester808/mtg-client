import { COMMANDER_ROUTE, routeCommanderPage } from './support/commander-page';
import type { Locator, Page } from '@playwright/test';
import { DECK_READY } from './support/deck-page';
import {
  capture,
  expect,
  fonts,
  openDialog,
  openRoute,
  openScreen,
  routeFixtures,
  settle,
  test,
} from './support/kit';

// MtgEngine#588: every single-select one-of-N control is a radio group (mtg-client CLAUDE.md,
// "A one-of-N choice is a radio group"). Each host is read the way a screen reader reads it (its
// accessibility tree), then driven by keyboard: Tab enters once, on the checked option, also
// after a mouse choice, and the arrows choose and wrap. Run in CI's face (DejaVu Sans) at the
// phone floor and with a mouse. The bulk-untag tag choice is covered in Karma
// (collection-bulk-tools.dialog.spec.ts): reaching it takes select mode and a selection.

const DECK = {
  id: 'deck-detail',
  path: '/deck/d0000000-0000-4000-8000-000000000103',
  ready: DECK_READY,
  signedIn: true,
};
const COMMANDERS = { id: 'commanders', path: '/community/commanders', ready: '.commander-card' };
const PLAYERS = { id: 'players', path: '/community/players', ready: '.pl-card' };

test.beforeEach(async ({ page }, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'touch and mouse');
  await fonts(page, 'dejavu');
});

/**
 * Tab leaves the group and comes back on the checked option alone; then each arrow moves focus
 * and the check one step, wrapping at both ends. `options` are the radios' names in order;
 * `start` is the checked one.
 */
async function expectKeyboard(page: Page, group: Locator, options: string[], start: number) {
  const radio = (k: number) => group.getByRole('radio', { name: options[k], exact: true });
  const checked = group.getByRole('radio', { checked: true });
  await expect(checked).toHaveCount(1);
  await expect(radio(start)).toHaveAttribute('aria-checked', 'true');
  // Choose the next option with the mouse, then leave and re-enter with the keyboard: Tab
  // comes back on the option just chosen, not on the one checked before.
  const n = options.length;
  const chosen = (start + 1) % n;
  await radio(chosen).click();
  await expect(radio(chosen)).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Shift+Tab');
  await expect(radio(chosen)).not.toBeFocused();
  await page.keyboard.press('Tab');
  await expect(radio(chosen)).toBeFocused();
  // Right all the way round passes the last option and wraps to the first; Left all the way
  // round wraps the other way; Down and Up step too.
  const keys = [
    ...Array<['ArrowRight', 1]>(n).fill(['ArrowRight', 1]),
    ...Array<['ArrowLeft', -1]>(n).fill(['ArrowLeft', -1]),
    ['ArrowDown', 1],
    ['ArrowUp', -1],
  ] as const;
  let at = chosen;
  for (const [key, step] of keys) {
    await page.keyboard.press(key);
    at = (at + step + n) % n;
    await expect(radio(at), `${key} lands on ${options[at]}`).toBeFocused();
    await expect(radio(at)).toHaveAttribute('aria-checked', 'true');
    await expect(checked).toHaveCount(1);
  }
  // Space on the checked option keeps it checked: a radio never unchecks itself.
  await page.keyboard.press('Space');
  await expect(radio(at)).toHaveAttribute('aria-checked', 'true');
  await expect(checked).toHaveCount(1);
  // Only the checked option is a Tab stop.
  expect(
    await group
      .getByRole('radio')
      .evaluateAll((all) => all.map((r) => (r as HTMLElement).tabIndex)),
  ).toEqual(options.map((_, k) => (k === at ? 0 : -1)));
  // The keyboard state as drawn: the focus ring on the checked option (CAPTURE_DIR runs only).
  const name = await group.evaluate((g) => g.getAttribute('aria-label') ?? 'group');
  await capture(page, `radio-${name.replace(/\W+/g, '-').toLowerCase()}`, group);
  // Tab leaves the group in one step.
  await page.keyboard.press('Tab');
  expect(await group.evaluate((g) => g.contains(document.activeElement))).toBe(false);
}

test('the board switch is a radio group named Board', async ({ page, context }) => {
  await routeFixtures(page);
  await openRoute(page, context, DECK);
  const group = page.getByRole('radiogroup', { name: 'Board' }).first();
  await expect(group).toMatchAriaSnapshot(`
    - radiogroup "Board":
      - radio /^Mainboard \\(\\d+\\)$/ [checked]
      - radio /^Sideboard \\(\\d+\\)$/
      - radio /^Maybeboard \\(\\d+\\)$/
  `);
  const names = await group
    .getByRole('radio')
    .evaluateAll((all) => all.map((r) => r.textContent!.replace(/\s+/g, ' ').trim()));
  await expectKeyboard(page, group, names, 0);
});

test('each commander chart switch is a radio group named for its section', async ({
  page,
  context,
}) => {
  await routeFixtures(page);
  await routeCommanderPage(page);
  await openRoute(page, context, COMMANDER_ROUTE);
  const group = page.locator('.chart-card app-chart-type-toggle').first().getByRole('radiogroup');
  await expect(group).toBeVisible();
  await settle(page);
  await expect(group).toMatchAriaSnapshot(`
    - radiogroup /chart type$/:
      - radio "Vertical bars" [checked]
      - radio "Horizontal bars"
  `);
  await expectKeyboard(page, group, ['Vertical bars', 'Horizontal bars'], 0);
});

test('the card modal price range is a radio group', async ({ page, context }) => {
  await openScreen(page, context, 'binder');
  const modal = await openDialog(page, 'Card modal');
  await modal.getByRole('tab', { name: 'Prices', exact: true }).click();
  const group = modal.getByRole('radiogroup', { name: 'Price history range' });
  await expect(group).toMatchAriaSnapshot(`
    - radiogroup "Price history range":
      - radio "7D"
      - radio "30D"
      - radio "90D" [checked]
      - radio "1Y"
      - radio "All"
  `);
  await expectKeyboard(page, group, ['7D', '30D', '90D', '1Y', 'All'], 2);
});

test('View enters on the checked layout; Layout and Show are radio groups', async ({
  page,
  context,
}) => {
  await openScreen(page, context, 'binder');
  const view = await openDialog(page, 'View');
  const layout = view.getByRole('radiogroup', { name: 'Layout' });
  await expect(layout.getByRole('radio', { name: 'Grid', exact: true })).toBeFocused();
  await expect(layout).toMatchAriaSnapshot(`
    - radiogroup "Layout":
      - radio "List"
      - radio "Grid" [checked]
  `);
  const show = view.getByRole('radiogroup', { name: 'Show' });
  await expect(show).toMatchAriaSnapshot(`
    - radiogroup "Show":
      - radio "Full card"
      - radio "Half" [checked]
      - radio "Name"
      - radio "Text"
  `);
  await expectKeyboard(page, show, ['Full card', 'Half', 'Name', 'Text'], 1);
  await expectKeyboard(page, layout, ['List', 'Grid'], 1);
});

test('the collection value range is a radio group', async ({ page, context }) => {
  await page.route('**/value-history*', (r) => r.fulfill({ json: [] }));
  await openScreen(page, context, 'binder');
  await page.getByRole('button', { name: 'Insights' }).click();
  const group = page.getByRole('radiogroup', { name: 'Value history range' });
  await expect(group).toMatchAriaSnapshot(`
    - radiogroup "Value history range":
      - radio "30 days"
      - radio "90 days" [checked]
      - radio "1 year"
  `);
  await expectKeyboard(page, group, ['30 days', '90 days', '1 year'], 1);
});

test('the commander hub period is a radio group', async ({ page, context }) => {
  await openRoute(page, context, COMMANDERS);
  // On a phone the period sits behind the Filters disclosure.
  const pill = page.locator('.clf-menu-btn');
  if (await pill.isVisible()) await pill.click();
  const group = page.getByRole('radiogroup', { name: 'Period' });
  await expect(group).toMatchAriaSnapshot(`
    - radiogroup "Period":
      - radio "All" [checked]
      - radio "3M"
      - radio "6M"
      - radio "1Y"
      - radio "2Y"
  `);
  await expect(group.locator('.ctl-seg-thumb')).toHaveCount(1);
  await expectKeyboard(page, group, ['All', '3M', '6M', '1Y', '2Y'], 0);
});

// MtgEngine#638: the Players filter bar's Sort, named by its visible "Sort" label.
test('the players sort is a radio group named Sort', async ({ page, context }) => {
  await routeFixtures(page);
  await openRoute(page, context, PLAYERS);
  const group = page.getByRole('radiogroup', { name: 'Sort' });
  await expect(group).toMatchAriaSnapshot(`
    - radiogroup "Sort":
      - radio "Decks" [checked]
      - radio "Comments"
      - radio "A–Z"
  `);
  await expectKeyboard(page, group, ['Decks', 'Comments', 'A–Z'], 0);
});

// MtgEngine#648: the deck dialogs' Format choice, and the cover picker's results. Suggestions'
// mana value and sort, and the scanner's printing and finish, are covered in Karma
// (deck-suggestions-panel and card-scanner specs): reaching them takes generated suggestions
// and a camera.

// Format left the radio groups for the app's dropdown when the list grew to ten
// (MtgEngine#844). What the group protected holds there: the name, the checked choice, the
// keyboard and the one Tab stop.

/**
 * From the keyboard: opens the list on `chosen`, leaves it with Escape, then takes the next
 * row. The dialog stays, focus stays on the dropdown and Tab moves on.
 */
async function expectDropdownKeyboard(page: Page, dialog: Locator, chosen: string, next: string) {
  const button = dialog.getByRole('combobox', { name: `Format: ${chosen}`, exact: true });
  const options = page.getByRole('option');
  const checked = page.getByRole('option', { selected: true });
  await button.focus();
  await page.keyboard.press('ArrowDown');
  await expect(options).toHaveCount(10);
  await expect(checked).toHaveText(chosen);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Escape');
  await expect(options).toHaveCount(0);
  await expect(button, 'Escape keeps the choice').toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(options).toHaveCount(0);
  const after = dialog.getByRole('combobox', { name: `Format: ${next}`, exact: true });
  await expect(after).toBeFocused();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(after).not.toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(after).toBeFocused();
}

test('New Deck and Import Deck start on No format and From the list respectively', async ({
  page,
  context,
}) => {
  await openScreen(page, context, 'decks');
  const create = await openDialog(page, 'New Deck');
  await expectDropdownKeyboard(page, create, 'No format', 'Commander');
  await page.keyboard.press('Escape');
  await expect(create).toBeHidden();

  const importer = await openDialog(page, 'Import Deck');
  await expectDropdownKeyboard(page, importer, 'From the list', 'Commander');
});

test('Set Format opens on the deck format, Commander', async ({ page, context }) => {
  await openScreen(page, context, 'decks');
  await page.locator('.menu-btn').first().click();
  await page.getByRole('menuitem', { name: 'Set Format' }).click();
  const dialog = page.getByRole('dialog', { name: 'Set Format' });
  await expectDropdownKeyboard(page, dialog, 'Commander', 'Brawl');
});

/** Three search results; the first is the fixture deck's cover (decks.json, Goblin Avalanche). */
const COVER_RESULTS = [
  ['Krenko, Mob Boss', 'https://cards.scryfall.io/art_crop/front/k/r/krenko.jpg'],
  ['Goblin Lackey', 'https://cards.scryfall.io/art_crop/front/g/l/lackey.jpg'],
  ['Mogg War Marshal', 'https://cards.scryfall.io/art_crop/front/m/w/marshal.jpg'],
].map(([name, art], i) => ({
  oracleId: `0000cccc-0000-4000-8000-00000000000${i}`,
  scryfallId: `0000dddd-0000-4000-8000-00000000000${i}`,
  name,
  imageUriArtCrop: art,
  imageUriNormal: art.replace('art_crop', 'normal'),
  imageUriSmall: art.replace('art_crop', 'small'),
}));

test('the cover picker results are a radio group; Set cover writes the card chosen', async ({
  page,
  context,
}) => {
  await page.route('**/api/cards/search*', (r) => r.fulfill({ json: COVER_RESULTS }));
  const written: unknown[] = [];
  await page.route('**/api/decks/d0000000-0000-4000-8000-000000000102', async (r) => {
    if (r.request().method() !== 'PATCH' && r.request().method() !== 'PUT') return r.fallback();
    written.push(r.request().postDataJSON());
    await r.fulfill({ json: {} });
  });
  await openScreen(page, context, 'decks');
  await page.locator('.menu-btn').first().click();
  await page.getByRole('menuitem', { name: 'Set Cover Image' }).click();
  const dialog = page.getByRole('dialog', { name: 'Set Cover Image' });
  await dialog.getByLabel('Search any card by name').fill('goblin');
  // The page's clock is fixed (openRoute), and the search's debounce waits for Date.now to
  // pass 350 ms: move the fixed time on so the search runs.
  const now = await page.evaluate(() => Date.now());
  await page.clock.setFixedTime(now + 1000);
  const group = dialog.getByRole('radiogroup', { name: 'Cards found' });
  await expect(group).toMatchAriaSnapshot(`
    - radiogroup "Cards found":
      - radio "Krenko, Mob Boss" [checked]
      - radio "Goblin Lackey"
      - radio "Mogg War Marshal"
  `);
  const names = COVER_RESULTS.map((c) => c.name);
  // The arrows choose, and choosing does not close the dialog or write anything.
  await expectKeyboard(page, group, names, 0);
  await expect(dialog).toBeVisible();
  expect(written).toEqual([]);
  // expectKeyboard leaves the check on the option one after the mouse's: Goblin Lackey's next.
  const checked = await group.getByRole('radio', { checked: true }).locator('.cp-name').innerText();
  await dialog.getByRole('button', { name: 'Set cover' }).click();
  await expect(dialog).toBeHidden();
  const chosen = COVER_RESULTS.find((c) => c.name === checked)!;
  expect(written).toEqual([expect.objectContaining({ coverUri: chosen.imageUriArtCrop })]);
});
