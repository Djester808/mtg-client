import type { Page, Locator } from '@playwright/test';
import decks from './fixtures/decks.json';
import deck from './fixtures/deck-detail.json';
import { ROUTES } from './routes';
import { DECK_READY, pickMore } from './support/deck-page';
import { openDialog, openScreen } from './support/dialogs';
import {
  capture,
  expect,
  fonts,
  noHorizontalScroll,
  openRoute,
  resize,
  routeFixtures,
  test,
  textScale,
} from './support/kit';
import { settle } from './support/settle';

const hint = 'No cover chosen. The deck shows art from one of its cards.';

test.beforeEach(async ({ page }, info) => {
  test.skip(!['se-375', 'desktop-1280', 'forced-colors'].includes(info.project.name));
  await fonts(page, 'dejavu');
});

async function pictures(page: Page, scope: Locator, name: string, full?: Locator) {
  const size = page.viewportSize()!;
  for (const at of size.width === 375 ? [size, { width: 320, height: 568 }] : [size]) {
    if (at !== size) await resize(page, at);
    await textScale(page, at.width === 320 ? 2 : 1);
    await settle(page);
    const label = name + '-' + at.width;
    await noHorizontalScroll(page, label);
    expect(await scope.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await capture(page, label);
    if (full) {
      await full.scrollIntoViewIfNeeded();
      // Not 1: scrolled to an edge, a box on a half pixel measures 0.997.
      await expect(full).toBeInViewport({ ratio: 0.99 });
      await capture(page, label + '-full');
    }
    if (name === 'move-collection' && at.width === 320) {
      const move = scope.getByRole('button', { name: 'Move', exact: true });
      await move.scrollIntoViewIfNeeded();
      await expect(move).toBeInViewport({ ratio: 1 });
      await capture(page, label + '-actions');
    }
  }
  if (size.width === 375) {
    await resize(page, size);
    await textScale(page, 1);
  }
}

async function pasted(field: Locator, limit: number) {
  const text = 'Fire and ice '.repeat(Math.ceil(limit / 13)).slice(0, limit - 1) + 'X';
  await field.fill('');
  await field.page().keyboard.insertText(text + 'z');
  expect.soft(await field.inputValue()).toBe(text);
  return text;
}

async function rename(page: Page, opener: Locator, heading: Locator, kind: string) {
  const before = await heading.innerText();
  await opener.click();
  await page.getByRole('menuitem', { name: 'Rename', exact: true }).click();
  const input = page.locator('.rename-input');
  await pasted(input, 200);
  await pictures(page, input.locator('..'), kind + '-list-rename');
  await input.fill('   ');
  await input.press('Enter');
  await expect(input).toHaveCount(0);
  await expect(heading).toHaveText(before);
  await expect(opener).toBeFocused();
}

for (const kind of ['deck', 'collection'] as const) {
  test(kind + ' requires a name and stops at the API limits', async ({ page, context }) => {
    const isDeck = kind === 'deck';
    await openScreen(page, context, isDeck ? 'decks' : 'binders');
    const dialog = await openDialog(page, isDeck ? 'New Deck' : 'New Collection');
    const field = dialog.locator('#create-' + kind + '-name');
    const create = dialog.getByRole('button', { name: 'Create', exact: true });
    await field.fill('   ');
    expect.soft(await create.isDisabled()).toBe(true);
    expect.soft(await create.getAttribute('title')).toBe('Enter a name.');
    await expect(create).toHaveAccessibleDescription('Enter a name.');
    await pictures(page, dialog, kind + '-blank');
    await field.press('Enter');
    await expect(dialog).toBeVisible();
    await pasted(field, 200);
    const full = isDeck ? undefined : dialog.locator('#create-collection-desc-limit');
    if (full) {
      await expect(full).toHaveText('');
      const before = await create.boundingBox();
      await pasted(dialog.locator('textarea'), 4000);
      await expect(full).toHaveText(
        'Description holds 4,000 characters. Check the end of your text.',
      );
      // Two lines are held free for it on a phone and wider, so the buttons stay put.
      expect(await create.boundingBox()).toEqual(before);
    }
    expect.soft(await create.isEnabled()).toBe(true);
    await pictures(page, dialog, kind + '-new', full);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    const tile = page.locator(isDeck ? '.deck-card' : '.collection-card').first();
    await rename(page, tile.locator('.menu-btn'), tile.getByRole('link').first(), kind);
    if (isDeck) {
      await tile.locator('.menu-btn').click();
      await page.getByRole('menuitem', { name: 'Move to folder' }).click();
      await page.locator('.new-folder').click();
      await pasted(page.locator('#folder-name'), 60);
      await pictures(page, page.locator('.folder-dialog'), 'folder');
    }
  });
}

test('the deck header keeps the original name after a blank rename and caps a paste', async ({
  page,
  context,
}) => {
  await routeFixtures(page);
  await openRoute(page, context, {
    id: 'deck-name',
    path: '/deck/' + deck.id,
    ready: DECK_READY,
    signedIn: true,
  });
  await page.locator('.header-name-wrap').dblclick();
  const input = page.locator('.rename-input');
  await pasted(input, 200);
  await pictures(page, page.locator('.detail-header'), 'deck-rename');
  await input.fill('   ');
  await input.press('Enter');
  await expect(input).toHaveCount(0);
  await expect(page.locator('.header-name')).toHaveText(deck.name);
  await pickMore(page, 'Notes');
  const full = page.locator('#deck-notes-limit');
  await expect(full).toHaveText('');
  await pasted(page.locator('#deck-notes'), 8000);
  await expect(full).toHaveText('Notes hold 8,000 characters. Check the end of your text.');
  await pictures(page, page.locator('.side-panel.is-open'), 'notes', full);
});

test('Move Card sends the full 200-character collection name', async ({ page, context }) => {
  await openScreen(page, context, 'binder');
  const card = await openDialog(page, 'Card modal');
  await card.locator('.modal-title-btn').click();
  const dialog = page.getByRole('dialog', { name: 'Move Card' });
  const input = dialog.getByLabel('New collection');
  const submit = dialog.getByRole('button', { name: 'Move', exact: true });
  await input.fill('   ');
  expect.soft(await submit.isDisabled()).toBe(true);
  const name = await pasted(input, 200);
  await pictures(page, dialog, 'move-collection');
  const requests: unknown[] = [];
  await page.route('**/api/collections', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    requests.push(route.request().postDataJSON());
    await route.fulfill({ status: 500 });
  });
  await submit.click();
  await expect(dialog.getByRole('alert')).toHaveText(
    'The collection could not be created. Please retry.',
    { timeout: 4000 },
  );
  expect(requests).toEqual([{ name }]);
});

test('removing a chosen cover explains only actual replacement art', async ({ page, context }) => {
  let removed = false;
  const row = decks[1];
  const auto = 'https://cards.scryfall.io/art_crop/front/a/b/auto.jpg';
  await page.route('**/api/decks', (r) =>
    r.fulfill({
      json: [
        {
          ...row,
          coverUri: removed ? null : decks[0].coverUri,
          autoCoverUri: removed ? auto : null,
        },
      ],
    }),
  );
  await page.route('**/api/decks/' + row.id, async (r) => {
    expect(r.request().method()).toBe('PUT');
    expect(r.request().postDataJSON()).toEqual({ coverUri: null });
    removed = true;
    await r.fulfill({ json: deck });
  });
  await openRoute(page, context, ROUTES.find((r) => r.id === 'deck')!);
  const opener = page.locator('.deck-card .menu-btn');
  const dialog = page.getByRole('dialog', { name: 'Set Cover Image' });
  const open = async () => {
    await opener.press('Enter');
    await page.getByRole('menuitem', { name: 'Set Cover Image' }).press('Enter');
    await expect(dialog).toBeVisible();
  };
  await open();
  await expect(dialog).not.toContainText(hint);
  await pictures(page, dialog, 'chosen-cover');
  await dialog.getByRole('button', { name: 'Remove cover' }).press('Enter');
  await expect(opener).toBeFocused();
  await expect(page.locator('.deck-cover img')).toHaveAttribute('src', auto);
  expect
    .soft(await page.locator('.list-shell [aria-live=polite]').allTextContents())
    .toContain(hint);
  await open();
  await expect(dialog.locator('.cp-remove')).toHaveCount(0);
  await expect(dialog.getByText(hint, { exact: true })).toBeInViewport({ ratio: 1 });

  await pictures(page, dialog, 'automatic-cover');
  await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();
});
