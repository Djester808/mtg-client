import { expect, type Locator, type Page } from '@playwright/test';
import { openDeckView, pickDeckLayout } from './deck-view';
import { settle } from './settle';

/** A deck with cards, from `routeFixtures`: the page the layout dialogs open on. */
export const DECK = '/deck/d0000000-0000-4000-8000-000000000103';

export type LayoutDialog = 'Reset Layout?' | 'Unsaved Layout';

/**
 * Opens one of the deck's two layout alertdialogs the way a reader does: Free arrange, then a
 * new Group By (Reset Layout?); confirming it leaves the layout unsaved, so going back to the
 * list view asks to save it (Unsaved Layout).
 */
export async function openUnsavedDialog(page: Page, which: LayoutDialog): Promise<Locator> {
  await pickDeckLayout(page, 'Free arrange');
  await settle(page);
  const view = await openDeckView(page);
  await view.getByRole('combobox', { name: /^Group by/ }).click();
  await expect(page.locator('.asm-menu')).toBeVisible();
  await page.getByRole('option', { name: 'Type', exact: true }).click();
  let dialog = page.getByRole('alertdialog', { name: 'Reset Layout?' });
  await expect(dialog).toBeVisible();
  if (which === 'Unsaved Layout') {
    await dialog.getByRole('button', { name: 'Reset & Group' }).click();
    await expect(dialog).toHaveCount(0);
    // The dialog hands focus back as it closes; let it, or it takes focus off the layout.
    await settle(page);
    await pickDeckLayout(page, 'List');
    dialog = page.getByRole('alertdialog', { name: 'Unsaved Layout' });
    await expect(dialog).toBeVisible();
  }
  await settle(page);
  return dialog;
}
