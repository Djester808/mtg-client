import type { Locator, Page } from '@playwright/test';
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
  ready: '.tool-btn',
  signedIn: true,
};
const COMMANDERS = { id: 'commanders', path: '/community/commanders', ready: '.commander-card' };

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

test('each Deck Stats chart switch is a radio group named for its section', async ({
  page,
  context,
}) => {
  await routeFixtures(page);
  await openRoute(page, context, DECK);
  await page.locator('.tool-btn[title="Stats"]').first().click();
  const group = page.locator('.side-panel app-chart-type-toggle').first().getByRole('radiogroup');
  await expect(group).toBeVisible();
  await settle(page);
  await expect(group).toMatchAriaSnapshot(`
    - radiogroup /chart type$/:
      - radio "Horizontal bars" [checked]
      - radio "Vertical bars"
      - radio "Pie chart"
  `);
  await expectKeyboard(page, group, ['Horizontal bars', 'Vertical bars', 'Pie chart'], 0);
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
  await expectKeyboard(page, group, ['All', '3M', '6M', '1Y', '2Y'], 0);
});
