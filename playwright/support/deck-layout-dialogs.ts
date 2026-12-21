import { expect, type Locator, type Page } from '@playwright/test';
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
  const reveal = async (control: Locator) => {
    // Below the bar's breakpoint the controls fold into the sliders panel.
    if (!(await control.isVisible())) await page.locator('.cgf-menu-btn').click();
    await expect(control).toBeVisible();
  };
  const free = page.getByTitle('Free arrange');
  await reveal(free);
  await free.click();
  await settle(page);
  const groupBy = page.locator('app-select-menu.sort-select-menu button').first();
  await reveal(groupBy);
  // From the keyboard: on a phone the free board pans the toolbar with it, and the picker can
  // sit partly under the page header (MtgEngine#718). The dialog is what is measured.
  await groupBy.focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.asm-menu')).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  let dialog = page.getByRole('alertdialog', { name: 'Reset Layout?' });
  await expect(dialog).toBeVisible();
  if (which === 'Unsaved Layout') {
    // From the keyboard too: under the bar (the defect measured below) a tap can miss it.
    await dialog.getByRole('button', { name: 'Reset & Sort' }).focus();
    await page.keyboard.press('Enter');
    const list = page.getByTitle('List view');
    await expect(dialog).toHaveCount(0);
    // The dialog hands focus back as it closes; let it, or it takes focus off List view.
    await settle(page);
    await reveal(list);
    await list.focus();
    await expect(list).toBeFocused();
    await page.keyboard.press('Enter');
    dialog = page.getByRole('alertdialog', { name: 'Unsaved Layout' });
    await expect(dialog).toBeVisible();
  }
  await settle(page);
  return dialog;
}
