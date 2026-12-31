import type { Locator, Page } from '@playwright/test';
import deck from './fixtures/deck-detail.json';
import { DECK_READY } from './support/deck-page';
import { openDialog, openScreen } from './support/dialogs';
import {
  capture,
  expect,
  fonts,
  noHorizontalScroll,
  openRoute,
  routeFixtures,
  test,
  textScale,
} from './support/kit';
import { settle } from './support/settle';

// A name typed for a new binder or deck, or a rename, outlives a refused save (MtgEngine#1091).

const REASON = 'The server could not save this.';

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

test.beforeEach(({}, info) => {
  test.skip(
    !['se-375', 'desktop-1280'].includes(info.project.name),
    'One phone and one desktop size show it',
  );
});

/** Each write waits until the test lets the server refuse it. */
async function holdWrites(page: Page): Promise<(() => Promise<void>)[]> {
  const writes: (() => Promise<void>)[] = [];
  await page.route('**/api/**', async (route) => {
    if (route.request().method() === 'GET') await route.fallback();
    else writes.push(() => route.fulfill({ status: 500, json: { detail: REASON } }));
  });
  return writes;
}

/** A picture at 100% and 200% text: the phone run also at 320 wide. */
async function pictures(page: Page, name: string, show: Locator): Promise<void> {
  const size = page.viewportSize()!;
  const sizes = size.width < 600 ? [size, { width: 320, height: 568 }] : [size];
  for (const at of sizes) {
    await page.setViewportSize(at);
    for (const scale of [2, 1] as const) {
      await textScale(page, scale);
      await noHorizontalScroll(page, `${name} at ${at.width} and ${scale}`);
      await show.scrollIntoViewIfNeeded();
      await settle(page);
      await capture(page, `${name}-${at.width}-${scale * 100}`);
      // A rename field grows with its text: nothing of a y or a g is cut off.
      for (const field of await page.locator('.rename-input').all()) {
        // An input's scrollHeight does not always count its one line, so that is measured too.
        const cut = await field.evaluate((input) => {
          const line = document.body.appendChild(document.createElement('span'));
          line.textContent = 'gyp';
          line.style.cssText = `display: block; position: absolute; line-height: normal;
            font: ${getComputedStyle(input).font}`;
          const needs = Math.max(input.scrollHeight, line.getBoundingClientRect().height);
          line.remove();
          return Math.floor(needs) - input.clientHeight;
        });
        expect(cut, `${name} field at ${at.width} and ${scale}`).toBeLessThanOrEqual(0);
      }
    }
  }
  await page.setViewportSize(size);
}

/** The shared field: 44 px and 16 px text on touch, 36 px on desktop, a red edge once refused. */
async function sharedField(field: Locator, phone: boolean): Promise<void> {
  await textScale(field.page(), 1);
  const box = await field.evaluate((input) => {
    const style = getComputedStyle(input);
    const probe = document.body.appendChild(document.createElement('i'));
    probe.style.color = 'var(--danger-text)';
    const danger = getComputedStyle(probe).color;
    probe.remove();
    return {
      height: input.getBoundingClientRect().height,
      text: parseFloat(style.fontSize),
      edge: style.borderTopColor,
      danger,
    };
  });
  expect(box.height).toBe(phone ? 44 : 36);
  if (phone) expect(box.text).toBeGreaterThanOrEqual(16);
  expect(box.edge).toBe(box.danger);
}

/** The busy and the refused rename field, the same wherever it is. */
async function refusedRename(
  page: Page,
  name: string,
  write: () => Promise<void>,
  phone: boolean,
): Promise<void> {
  const field = page.locator('.rename-input');
  await expect(page.getByText('Saving…')).toBeVisible();
  await expect(field).toHaveJSProperty('readOnly', true);
  await pictures(page, `${name}-rename-busy`, field);

  await write();
  await expect(page.getByRole('alert')).toHaveText(REASON);
  await expect(page.getByRole('alert')).toBeInViewport({ ratio: 1 });
  await expect(field).toHaveValue('Goblins and friends');
  await expect(field).toBeFocused();
  // The edge eases to red.
  await settle(page);
  await sharedField(field, phone);
  await pictures(page, `${name}-rename-failed`, page.getByRole('alert'));
}

for (const host of hosts) {
  test(`${host.dialog} and a rename keep what was typed when the save fails`, async ({
    page,
    context,
  }, info) => {
    await openScreen(page, context, host.screen);
    const writes = await holdWrites(page);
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
    await expect(reason).toHaveText(REASON);
    await expect(name).toHaveValue('Goblins and friends');
    await expect(page.getByText(REASON)).toHaveCount(1);
    await expect(reason).toBeInViewport({ ratio: 1 });
    await pictures(page, `${host.screen}-window-failed`, reason);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();

    await page.locator(host.tile).first().click();
    await page.getByRole('menuitem', { name: 'Rename' }).click();
    const field = page.locator('.rename-input');
    await field.fill('Goblins and friends');
    await field.press('Enter');
    await refusedRename(page, host.screen, () => writes[1](), info.project.name === 'se-375');
    await field.press('Escape');
    await expect(field).toHaveCount(0);
  });
}

test('a failure after its window was closed comes back with the text', async ({
  page,
  context,
}) => {
  await openScreen(page, context, 'decks');
  const writes = await holdWrites(page);
  await fonts(page, 'dejavu');

  let dialog = await openDialog(page, 'New Deck');
  await dialog.getByLabel('Deck Name').fill('Second');
  await dialog.getByRole('button', { name: 'Create' }).click();
  // After 5 seconds the window says so, and lets go.
  await expect(dialog.getByRole('status')).toHaveText('Still saving. You can close this window.', {
    timeout: 8000,
  });
  await capture(page, 'decks-window-slow');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await writes[0]();
  await expect(page.getByText(`“Second” wasn’t created. ${REASON}`)).toBeVisible();

  dialog = await openDialog(page, 'New Deck');
  await expect(dialog.getByLabel('Deck Name')).toHaveValue('Second');
  await expect(dialog.getByRole('alert')).toHaveText(REASON);
  await settle(page);
  await capture(page, 'decks-window-late-failure');
});

test('the deck page keeps a refused name, and its header stays put', async ({
  page,
  context,
}, info) => {
  await routeFixtures(page);
  await openRoute(page, context, {
    id: 'keep-name',
    path: '/deck/' + deck.id,
    ready: DECK_READY,
    signedIn: true,
  });
  const writes = await holdWrites(page);
  await fonts(page, 'dejavu');

  const below = () =>
    page.locator('.deck-line--facts').evaluate((line) => line.getBoundingClientRect().y);
  const atRest = await below();
  await page.locator('.header-name-wrap').dblclick();
  const field = page.locator('.rename-input');
  // Opening the field, and a save too quick to need saying, move nothing under the header.
  expect(await below()).toBe(atRest);
  await field.fill('Goblins and friends');
  const places = () =>
    page
      .locator('.deck-line--title :is(.back-btn, .deck-cover, .deck-more-btn)')
      .evaluateAll((all) => all.map((element) => element.getBoundingClientRect().y));
  const before = await places();
  await field.press('Enter');
  expect(await below()).toBe(atRest);
  await expect(page.getByText('Saving…')).toBeVisible();
  expect(await places()).toEqual(before);
  const refused = async () => {
    await writes[0]();
    await expect(page.getByRole('alert')).toBeVisible();
    expect(await places()).toEqual(before);
  };
  await refusedRename(page, 'deck-page', refused, info.project.name === 'se-375');
});
