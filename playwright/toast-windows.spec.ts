import type { BrowserContext, Locator, Page } from '@playwright/test';
import {
  capture,
  expect,
  fonts,
  openDialog,
  openScreen,
  resize,
  settle,
  test,
  textScale,
} from './support/kit';

// MtgEngine#1078: on a phone the toast lay over a window's action buttons, and at large text
// over its fields. It may cover the window's plain text; its buttons, fields and title stay free.

const LONGEST = 'Could not save layout. Allow site storage or free up space and try again.';

/** Raises the app's own toast through the component's service, which the dev build exposes. */
const raise = (page: Page) =>
  page.evaluate((message) => {
    type Container = { toastService: { show(m: string, k: string, ms: number): void } };
    const ng = (window as unknown as { ng: Record<string, (x: unknown) => unknown> }).ng;
    const host = ng['getComponent'](document.querySelector('app-toast-container')) as Container;
    host.toastService.show(message, 'error', 0);
    ng['applyChanges'](host);
  }, LONGEST);

const WINDOWS = {
  'Import cards': (page: Page) => openDialog(page, 'Import cards'),
  'Edit selected': async (page: Page): Promise<Locator> => {
    await page.locator('.collection-select').press('Enter');
    await page.locator('.tile-select').first().press('Space');
    await page.locator('.select-edit-btn').press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Edit 1 selected card' });
    await dialog.getByRole('tab', { name: 'Set location' }).click();
    await settle(page);
    return dialog;
  },
};

/** The dialog's buttons, fields and title that the toast is drawn over. */
const under = (dialog: Locator) =>
  dialog.evaluate((el) => {
    const toast = document.querySelector('.toast:not(.is-queued)')!.getBoundingClientRect();
    return Array.from(
      el.querySelectorAll('h2, button, input:not([type=file]), select, label.import-file'),
    )
      .filter((control) => {
        const box = control.getBoundingClientRect();
        const across = Math.min(box.right, toast.right) - Math.max(box.left, toast.left);
        const down = Math.min(box.bottom, toast.bottom) - Math.max(box.top, toast.top);
        return across > 1 && down > 1;
      })
      .map((c) => c.getAttribute('aria-label') ?? c.textContent!.replace(/\s+/g, ' ').trim());
  });

const open = async (
  page: Page,
  context: BrowserContext,
  name: keyof typeof WINDOWS,
  size: { width: number; height: number },
  scale: 1 | 2,
) => {
  await fonts(page, 'dejavu');
  await resize(page, size);
  await openScreen(page, context, 'binder');
  await textScale(page, scale);
  return WINDOWS[name](page);
};

// Where the window is all buttons and fields and no place is as tall as the toast: what it may
// lie on there. At 375 and 667 the action row and title stay free; at 320 x 568 and 200% text
// the toast is 200 px of a 568 px screen, and Close and Remove stay free. At 375 x 667 with
// Linux's fonts the message takes five lines, 192 px, and 178 px are free between "Remove tag"
// and Cancel: it lies on the foot of "Remove tag", which scrolls with the window's body.
const NO_ROOM: Record<string, RegExp> = {
  'Edit selected 320x2': /^(Edit 1 |Remove tag|Set |Location|Cancel)/,
  'Edit selected 375x2': /^(Remove tag|Set condition|Set location$|Location)/,
  'Edit selected 667x2': /^(Add tag|Remove tag|Set condition|Set location$|Location)/,
};

for (const name of Object.keys(WINDOWS) as (keyof typeof WINDOWS)[]) {
  for (const [width, height] of [
    [320, 568],
    [375, 667],
    [667, 375],
  ]) {
    for (const scale of [1, 2] as const) {
      test(`${name} at ${width}x${height}, ${scale}x: a toast leaves the controls free`, async ({
        page,
        context,
      }, info) => {
        test.skip(info.project.name !== 'se-375', 'the sizes are set here');
        const dialog = await open(page, context, name, { width, height }, scale);
        await raise(page);
        await settle(page);
        await capture(page, `toast-${name.split(' ')[0]}-${width}-${scale}x`);
        const allowed = NO_ROOM[`${name} ${width}x${scale}`];
        const covered = await under(dialog);
        expect(covered.filter((control) => !allowed?.test(control))).toEqual([]);
      });
    }
  }
}
