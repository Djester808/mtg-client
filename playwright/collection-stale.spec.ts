import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import {
  capture,
  expect,
  fonts,
  noClippedControls,
  noHorizontalScroll,
  openDialog,
  openScreen,
  test,
  textScale,
} from './support/kit';

// MtgEngine#997: a bulk remove, a bulk move and an import say what the reader saw, and a refusal
// says why and offers one way on. Answers have the words of CollectionService and
// CollectionImportService.

const binder = JSON.parse(
  readFileSync(join(__dirname, 'fixtures', 'collection-detail.json'), 'utf8'),
);
const [first, second] = binder.cards as { id: string; scryfallId: string; oracleId: string }[];
const CHANGED = 'Some cards changed. Reload and try again.';
const SIZES: Record<string, { width: number; height: number }[]> = {
  'se-375': [
    { width: 320, height: 568 },
    { width: 375, height: 667 },
    { width: 667, height: 375 },
  ],
  'desktop-1280': [{ width: 1280, height: 800 }],
};
/** What the page holds of each card before anyone changes it. */
const SEEN = [first, second].map(() => ({
  board: 'main',
  quantity: 1,
  quantityFoil: 0,
  quantityEtched: 0,
}));

const problem = (detail: string, status = 409) => ({
  status,
  contentType: 'application/problem+json',
  body: JSON.stringify({ status, detail }),
});

/** The refusal and its button are on screen, unobscured, and nothing is cut off. */
async function refusalShows(
  page: Page,
  project: string,
  message: Locator,
  button: Locator,
  name: string,
) {
  for (const size of SIZES[project]) {
    await page.setViewportSize(size);
    const where = `${name} at ${size.width}x${size.height}`;
    // As a reader would on a small screen: the line, then down to its button.
    await message.scrollIntoViewIfNeeded();
    await button.scrollIntoViewIfNeeded();
    await capture(page, `${name}-${size.width}x${size.height}`);
    // A scroller can stop a fraction of a pixel short of the line's edge.
    await expect(message, where).toBeInViewport({ ratio: 0.95 });
    await expect(button, where).toBeInViewport({ ratio: 0.95 });
    expect(
      await button.evaluate((el) => {
        const box = el.getBoundingClientRect();
        return el.contains(
          document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2),
        );
      }),
      `${where}: nothing over the button`,
    ).toBe(true);
    const height = (await button.boundingBox())!.height;
    expect(height, where).toBeGreaterThanOrEqual(project === 'se-375' ? 44 : 36);
    await noHorizontalScroll(page, where);
  }
}

async function selectBoth(page: Page) {
  await page.route('**/api/storage-locations', (r) => r.fulfill({ json: [] }));
  await page.locator('.collection-select').press('Enter');
  const checks = page.locator('.tile-select');
  await expect(checks).toHaveCount(2);
  for (const tile of await checks.all()) await tile.press('Space');
  await expect(page.locator('.select-count')).toHaveText('2 selected');
}

/** From now on the binder holds only the second card: the first left it elsewhere. */
async function firstCardGone(page: Page) {
  let reads = 0;
  await page.route('**/api/collections/*/query', (r) => {
    reads++;
    return r.fulfill({
      json: {
        ...binder,
        cards: [second],
        pageData: { ...binder.pageData, total: 1, totalRows: 1 },
      },
    });
  });
  return () => reads;
}

test.beforeEach(async ({ page, context }, info) => {
  test.skip(!SIZES[info.project.name]);
  if (process.env['CAPTURE_DIR'])
    await context.route(/^https:\/\/cards\.scryfall\.io\//, (r) => r.continue());
  await fonts(page, 'dejavu');
  await openScreen(page, context, 'binder');
});

for (const scale of [1, 2] as const) {
  const at = `at ${scale * 100}% text`;

  test(`a refused bulk remove offers Reload ${at}`, async ({ page }, info) => {
    const sent: unknown[] = [];
    await page.route('**/api/collections/*/cards/bulk', (r) => {
      sent.push(r.request().postDataJSON().seen);
      return r.fulfill(problem(CHANGED));
    });
    await selectBoth(page);
    await textScale(page, scale);
    const reads = await firstCardGone(page);
    await page.locator('.select-edit-btn').press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Edit 2 selected cards' });
    await dialog.getByRole('button', { name: 'Remove 2 cards' }).click();
    await page
      .getByRole('alertdialog', { name: 'Remove 2 cards?' })
      .getByRole('button', { name: 'Remove 2 cards' })
      .click();

    const message = dialog.getByRole('alert');
    const reload = dialog.getByRole('button', { name: 'Reload' });
    await expect(message).toHaveText(CHANGED);
    await expect(reload).toBeFocused();
    expect(sent).toEqual([SEEN]);
    expect(reads()).toBe(0);
    await noClippedControls(page, '.bulk-actions', { where: 'the refused Edit dialog' });
    await refusalShows(page, info.project.name, message, reload, `bulk-${scale}`);

    await reload.press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('.select-count')).toHaveText('1 selected');
    await expect(page.locator('.select-edit-btn')).toBeFocused();
    expect(reads()).toBe(1);
  });

  test(`a refused bulk move offers Reload ${at}`, async ({ page }, info) => {
    const sent: unknown[] = [];
    await page.route('**/api/collections/*/cards/move', (r) => {
      sent.push(r.request().postDataJSON().seen);
      return r.fulfill(problem(CHANGED));
    });
    await selectBoth(page);
    await textScale(page, scale);
    const reads = await firstCardGone(page);
    await page.locator('.select-move-btn').press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Move 2 cards' });
    await dialog.locator('.picker-target').first().click();
    await dialog.locator('.picker-confirm').click();

    const message = dialog.getByRole('alert');
    const reload = dialog.getByRole('button', { name: 'Reload' });
    await expect(message).toHaveText(CHANGED);
    await expect(reload).toBeFocused();
    expect(sent).toEqual([SEEN]);
    expect(reads()).toBe(0);
    await refusalShows(page, info.project.name, message, reload, `move-${scale}`);

    await reload.press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('.select-count')).toHaveText('1 selected');
    await expect(page.locator('.select-move-btn')).toBeFocused();
    expect(reads()).toBe(1);
  });

  for (const action of ['remove', 'move'] as const)
    for (const state of ['with every card gone', 'offline'] as const)
      test(`Reload after a refused ${action} ${state} puts focus on Done ${at}`, async ({
        page,
        context,
      }) => {
        await page.route(`**/api/collections/*/cards/${action === 'move' ? 'move' : 'bulk'}`, (r) =>
          r.fulfill(problem(CHANGED)),
        );
        await selectBoth(page);
        await textScale(page, scale);
        await page.route('**/api/collections/*/query', (r) =>
          r.fulfill({
            json: {
              ...binder,
              cards: [],
              pageData: { ...binder.pageData, total: 0, totalRows: 0 },
            },
          }),
        );
        if (action === 'move') {
          await page.locator('.select-move-btn').press('Enter');
          await page.locator('.picker-target').first().click();
          await page.locator('.picker-confirm').click();
        } else {
          await page.locator('.select-edit-btn').press('Enter');
          await page.getByRole('button', { name: 'Remove 2 cards' }).click();
          await page
            .getByRole('alertdialog')
            .getByRole('button', { name: 'Remove 2 cards' })
            .click();
        }
        const reload = page.getByRole('button', { name: 'Reload' });
        await expect(reload).toBeFocused();
        if (state === 'offline') await context.setOffline(true);
        await reload.press('Enter');
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await expect(page.locator('.select-done')).toBeFocused();
      });

  test(`a refused import offers Preview again ${at}`, async ({ page }, info) => {
    const owned = (nonfoil: number) => ({ nonfoil, foil: 0, etched: 0 });
    const rows = (now: number) =>
      Array.from({ length: 30 }, (_, i) => ({
        line: i + 1,
        status: 'matched',
        reason: null,
        name: 'Sol Ring',
        setCode: null,
        collectorNumber: null,
        finish: 'nonfoil',
        quantity: 1,
        language: 'en',
        condition: null,
        oracleId: first.oracleId,
        match: {
          scryfallId: `${first.scryfallId}-${i}`,
          oracleId: first.oracleId,
          name: 'Sol Ring',
          setCode: 'cmm',
          setName: 'Commander Masters',
          collectorNumber: String(i + 1),
          imageUriSmall: null,
          owned: owned(now),
        },
        candidates: [],
        board: 'main',
        purchasePrice: null,
        currency: null,
        tags: null,
        notes: null,
        location: null,
        finishAssumed: false,
      }));
    let now = 1;
    await page.route(/\/api\/collections\/[^/]+\/import\/preview/, (r) =>
      r.fulfill({
        json: {
          source: 'text',
          matched: 30,
          ambiguous: 0,
          unmatched: 0,
          invalid: 0,
          rows: rows(now),
          newLocations: [],
        },
      }),
    );
    const sent: unknown[] = [];
    await page.route(/\/api\/collections\/[^/]+\/import$/, (r) => {
      sent.push(r.request().postDataJSON().lines[0].seen);
      return r.fulfill(problem('Preview the file again.'));
    });
    const dialog = await openDialog(page, 'Import cards');
    await textScale(page, scale);
    await dialog
      .locator('input[type=file]')
      .setInputFiles({ name: 'list.txt', mimeType: 'text/plain', buffer: Buffer.from('1 Sol') });
    await dialog.getByRole('button', { name: 'Preview import' }).click();
    await dialog.getByText('Ready to import').click();
    const body = dialog.locator('.import-body');
    await body.evaluate((el) => (el.scrollTop = 200));
    await dialog.getByRole('button', { name: 'Import 30 cards' }).click();

    const message = dialog.getByRole('alert');
    const again = dialog.getByRole('button', { name: 'Preview again' });
    await expect(message).toHaveText('Preview the file again.');
    await expect(again).toBeFocused();
    await refusalShows(page, info.project.name, message, again, `import-${scale}`);

    const place = await body.evaluate((el) => (el.scrollTop = 150));
    now = 4;
    await again.press('Enter');
    await expect(dialog.getByRole('status').filter({ hasText: 'Counts updated.' })).toHaveText(
      'Counts updated. Check them, then import.',
    );
    await expect(dialog.getByRole('button', { name: 'Import 30 cards' })).toBeFocused();
    // The list stays where the reader left it, with its group still open.
    expect(await body.evaluate((el) => el.scrollTop)).toBe(place);
    await expect(dialog.locator('.import-ready')).toHaveAttribute('open', '');
    await noHorizontalScroll(page, 'after Preview again');
    await capture(page, `import-updated-${scale}`);
    await dialog.getByRole('button', { name: 'Import 30 cards' }).click();
    await expect(again).toBeFocused();
    expect(sent).toEqual([owned(1), owned(4)]);
  });
}
