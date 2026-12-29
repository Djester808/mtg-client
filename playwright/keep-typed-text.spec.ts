import { settle } from './support/settle';
import { openDialog, openScreen } from './support/dialogs';
import { capture, expect, fonts, test, textScale, noHorizontalScroll } from './support/kit';

// A name typed for a new binder or deck, or a rename, outlives a refused save (MtgEngine#1091).

const hosts = [
  {
    screen: 'binders',
    dialog: 'New Collection',
    field: 'Name',
    tile: '.collection-card [aria-label^="Options for "]',
  },
  {
    screen: 'decks',
    dialog: 'New Deck',
    field: 'Deck Name',
    tile: '.deck-card [aria-label^="Options for "]',
  },
] as const;

for (const host of hosts) {
  test(`${host.dialog} and a rename keep what was typed when the save fails`, async ({
    page,
    context,
  }, info) => {
    test.skip(
      !['se-375', 'desktop-1280'].includes(info.project.name),
      'One phone and one desktop size show it',
    );
    await openScreen(page, context, host.screen);
    // Each write waits until the test lets the server refuse it.
    const writes: (() => Promise<void>)[] = [];
    await page.route('**/api/**', async (route) => {
      if (route.request().method() === 'GET') await route.fallback();
      else
        writes.push(() =>
          route.fulfill({ status: 500, json: { detail: 'The server could not save this.' } }),
        );
    });
    await fonts(page, 'dejavu');

    const dialog = await openDialog(page, host.dialog);
    const name = dialog.getByLabel(host.field);
    await name.fill('Goblins and friends');
    await dialog.getByRole('button', { name: 'Create' }).click();
    const busy = dialog.getByRole('button', { name: 'Creating…' });
    await expect(busy).toHaveAttribute('aria-disabled', 'true');
    await busy.press('Enter');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    await settle(page);
    await capture(page, `${host.screen}-window-busy`);
    expect(writes).toHaveLength(1);

    await writes[0]();
    const reason = dialog.getByRole('alert');
    await expect(reason).toHaveText('The server could not save this.');
    await expect(name).toHaveValue('Goblins and friends');
    await expect(page.getByText('The server could not save this.')).toHaveCount(1);
    await expect(reason).toBeInViewport({ ratio: 1 });
    await settle(page);
    await capture(page, `${host.screen}-window-failed`);
    for (const scale of [2, 1] as const) {
      await textScale(page, scale);
      await noHorizontalScroll(page, `failed window at ${scale}`);
      await reason.scrollIntoViewIfNeeded();
      await capture(page, `${host.screen}-window-failed-${scale * 100}`);
    }
    if (info.project.name === 'se-375') {
      const size = page.viewportSize()!;
      await page.setViewportSize({ width: 320, height: 568 });
      for (const scale of [2, 1] as const) {
        await textScale(page, scale);
        await noHorizontalScroll(page, `failed window at 320 and ${scale}`);
        await reason.scrollIntoViewIfNeeded();
        await capture(page, `${host.screen}-window-failed-320-${scale * 100}`);
        // The window scrolls, so the buttons under the reason are still reachable.
        const create = dialog.getByRole('button', { name: 'Create' });
        await create.scrollIntoViewIfNeeded();
        await expect(create).toBeInViewport({ ratio: 1 });
      }
      await page.setViewportSize(size);
    }
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();

    await page.locator(host.tile).first().click();
    await page.getByRole('menuitem', { name: 'Rename' }).click();
    const field = page.locator('.rename-input');
    await field.fill('Goblins and friends');
    await field.press('Enter');
    await expect(page.getByText('Saving…')).toBeVisible();
    await expect(field).toHaveJSProperty('readOnly', true);
    await settle(page);
    await capture(page, `${host.screen}-rename-busy`);

    await writes[1]();
    await expect(page.getByRole('alert')).toHaveText('The server could not save this.');
    await expect(field).toHaveValue('Goblins and friends');
    await expect(field).toBeFocused();
    await settle(page);
    await capture(page, `${host.screen}-rename-failed`);
    await textScale(page, 2);
    await noHorizontalScroll(page, 'failed rename at 200%');
    await field.scrollIntoViewIfNeeded();
    await capture(page, `${host.screen}-rename-failed-200`);
    await field.press('Escape');
    await expect(field).toHaveCount(0);
  });
}
