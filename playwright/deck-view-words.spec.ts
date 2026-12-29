import { DECK } from './support/deck-layout-dialogs';
import { openDeckView, pickDeckLayout, viewTrigger } from './support/deck-view';
import { expect, openRoute, routeFixtures, settle, test } from './support/kit';

// The deck's headings and words as the approved mock-up has them (MtgEngine#847).

test.beforeEach(async ({ page, context }, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name));
  await routeFixtures(page);
  await openRoute(page, context, {
    id: 'deck',
    path: DECK,
    ready: '.detail-header .deck-more-btn',
    signedIn: true,
  });
});

test('a group heading is its name with one muted line under it, on the left', async ({ page }) => {
  for (const layout of ['Stacks', 'Grid', 'List', 'Free arrange'] as const) {
    await pickDeckLayout(page, layout);
    await settle(page);
    const header = page.locator('.group-header').first();
    const label = header.locator('.group-label');
    const line = header.locator('.group-line');
    await expect.soft(header, layout).toHaveCSS('background-image', 'none');
    await expect.soft(header, layout).toHaveCSS('border-bottom-width', '0px');
    await expect.soft(label, layout).toHaveCSS('font-size', '14px');
    await expect.soft(label, layout).toHaveCSS('text-transform', 'none');
    await expect.soft(header.locator('.group-count'), layout).toHaveCSS('border-top-width', '0px');
    const name = (await label.boundingBox())!;
    const under = (await line.boundingBox())!;
    const box = (await header.boundingBox())!;
    expect.soft(under.y, layout).toBeGreaterThanOrEqual(name.y + name.height - 1);
    expect.soft(under.x - box.x, layout).toBeLessThan(2);
  }
});

test('the deck says Mana value, and a phone button says View', async ({ page }) => {
  const phone = page.viewportSize()!.width < 640;
  const view = await openDeckView(page);
  await view.getByRole('combobox', { name: /^Group by/ }).click();
  await page.getByRole('option', { name: 'Mana value', exact: true }).click();
  await page.keyboard.press('Escape');
  await settle(page);
  await expect(page.locator('.group-label').first()).toHaveText(/^Mana value \d/);
  await expect(viewTrigger(page)).toHaveAccessibleName(/^View: \S.* · by Mana value$/);
  expect(await viewTrigger(page).innerText()).toMatch(phone ? /^\s*View\s*$/ : /by Mana value\s*$/);
});
