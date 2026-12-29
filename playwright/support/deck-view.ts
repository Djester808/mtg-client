import { expect, type Locator, type Page } from '@playwright/test';

/** The deck page's one View button (MtgEngine#847). */
export const viewTrigger = (page: Page): Locator =>
  page.locator('app-collection-view .view-trigger');

/** Opens the deck's View panel, if it is shut, and returns it. */
export async function openDeckView(page: Page): Promise<Locator> {
  const panel = page.getByRole('dialog', { name: 'View', exact: true });
  if (!(await panel.isVisible())) await viewTrigger(page).click();
  await expect(panel).toBeVisible();
  return panel;
}

export async function closeDeckView(page: Page): Promise<void> {
  const panel = page.getByRole('dialog', { name: 'View', exact: true });
  if (await panel.isVisible()) await panel.getByRole('button', { name: 'Done' }).click();
  await expect(panel).toBeHidden();
}

export type DeckLayoutName = 'List' | 'Grid' | 'Stacks' | 'Free arrange';

/** Picks a layout as a reader does, leaving the panel shut. */
export async function pickDeckLayout(page: Page, layout: DeckLayoutName): Promise<void> {
  const panel = await openDeckView(page);
  await panel.getByRole('radio', { name: layout, exact: true }).click();
  // A layout that leaves an unsaved Free arrange asks first, which shuts the panel.
  if (await panel.isVisible()) await closeDeckView(page);
}
