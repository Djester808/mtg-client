import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserContext, Locator, Page } from '@playwright/test';
import {
  capture,
  expect,
  fonts,
  noClippedControls,
  noHorizontalScroll,
  openScreen,
  sweep,
  test,
  tokenDump,
} from './support/kit';

// MtgEngine#593: Remove is not one of the Edit dialog's modes. The tabs are the four edits, and
// Remove is its own danger button in the action row, last after Cancel and Apply, which asks
// "Remove 2 cards?" before anything is sent.
const binder = JSON.parse(
  readFileSync(join(__dirname, 'fixtures', 'collection-detail.json'), 'utf8'),
);
const CARDS = binder.cards.length;
const REMOVE = `Remove ${CARDS} cards`;
// The widths the issue names at a phone's height, and a phone held sideways (a whole size).
const WIDTHS = [
  { width: 320, height: 667 },
  { width: 375, height: 667 },
  { width: 1280, height: 800 },
  { width: 667, height: 375 },
];

/** Real card art in a capture run only: CI stays offline and draws the placeholder. */
async function realArt(context: BrowserContext) {
  if (process.env['CAPTURE_DIR'])
    await context.route(/^https:\/\/cards\.scryfall\.io\//, (r) => r.continue());
}

async function openEdit(page: Page, context: BrowserContext, kind?: 'wishlist') {
  await realArt(context);
  await page.route('**/api/storage-locations', (r) => r.fulfill({ json: [] }));
  // A wishlist holds wanted cards: no locations, so no Set location tab (#119).
  if (kind)
    await page.route('**/api/collections/*/query', (r) => r.fulfill({ json: { ...binder, kind } }));
  await openScreen(page, context, 'binder');
  await page.locator('.collection-select').press('Enter');
  const checks = page.locator('.tile-select');
  await expect(checks).toHaveCount(CARDS);
  for (const tile of await checks.all()) await tile.press('Space');
  await expect(page.locator('.select-count')).toHaveText(`${CARDS} selected`);
  await page.locator('.select-edit-btn').press('Enter');
  const dialog = page.getByRole('dialog', { name: `Edit ${CARDS} cards` });
  await expect(dialog).toBeVisible();
  return dialog;
}

test('Remove is quiet red words after Cancel and Apply, not a tab', async ({ page, context }) => {
  const dialog = await openEdit(page, context);
  const tabs = dialog.getByRole('tablist', { name: 'Edit action' }).getByRole('tab');
  await expect(tabs).toHaveText(['Add tag', 'Remove tag', 'Set condition', 'Set location']);
  await expect(dialog.getByRole('tab', { name: 'Remove', exact: true })).toHaveCount(0);

  const actions = dialog.locator('.bulk-actions').getByRole('button');
  await expect(actions).toHaveText(['Cancel', 'Add tag', REMOVE]);
  // MtgEngine#1207: no fill, the danger text colour, so the purple action is the one that leads.
  const [remove, danger] = await Promise.all([
    actions.last().evaluate((el) => {
      const s = getComputedStyle(el);
      return [s.backgroundColor, s.color];
    }),
    page.evaluate(() => {
      const probe = document.createElement('i');
      probe.style.color = 'var(--danger-text)';
      document.body.append(probe);
      const colour = getComputedStyle(probe).color;
      probe.remove();
      return colour;
    }),
  ]);
  expect(remove).toEqual(['rgba(0, 0, 0, 0)', danger]);
});

test('Tab walks the tabs, then Cancel, Apply, Remove', async ({ page, context }) => {
  const dialog = await openEdit(page, context);
  await expect(dialog.getByRole('tab', { name: 'Add tag' })).toBeFocused();
  // The tag field is the mode's own field; Add tag needs a tag before Apply can be reached.
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('combobox', { name: /Tag name/ })).toBeFocused();
  await page.keyboard.type('Trade');
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Add tag' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: REMOVE })).toBeFocused();
});

test('Remove asks with the count first; Cancel sends nothing and returns to Remove', async ({
  page,
  context,
}) => {
  const writes: unknown[] = [];
  await page.route('**/api/collections/*/cards/bulk', (r) => {
    writes.push(r.request().postDataJSON());
    return r.fulfill({ status: 500, json: {} });
  });
  const dialog = await openEdit(page, context);
  const remove = dialog.getByRole('button', { name: REMOVE });
  await remove.click();
  const confirm = page.getByRole('alertdialog', { name: `${REMOVE}?` });
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText('All copies of the selected cards will be removed');
  await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused();
  // The confirm is the front dialog: its Cancel is what a tap at its centre hits.
  const cancel = await confirm.getByRole('button', { name: 'Cancel' }).boundingBox();
  const hit = await page.evaluate(
    ({ x, y }) => document.elementFromPoint(x, y)?.closest('.confirm-modal') !== null,
    { x: cancel!.x + cancel!.width / 2, y: cancel!.y + cancel!.height / 2 },
  );
  expect(hit, 'the confirm sits above the Edit dialog').toBe(true);
  await capture(page, 'remove-confirm');

  // Escape closes the confirm only: the Edit dialog stays open under it.
  await page.keyboard.press('Escape');
  await expect(confirm).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(remove).toBeFocused();
  // Cancel in the confirm does the same: closes it alone and gives focus back to Remove.
  await remove.click();
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(confirm).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(remove).toBeFocused();
  expect(writes, 'nothing is sent until the confirm is accepted').toEqual([]);
});

test('confirming Remove sends one remove and the undo banner offers it back', async ({
  page,
  context,
}) => {
  const writes: Record<string, unknown>[] = [];
  await page.route('**/api/collections/*/cards/bulk', (r) => {
    writes.push(r.request().postDataJSON());
    return r.fulfill({
      json: {
        undoToken: 'undo-593',
        expiresAt: '2099-01-01T00:00:00Z',
        affected: CARDS,
        changes: { rows: [], removedIds: binder.cards.map((c: { id: string }) => c.id) },
      },
    });
  });
  const dialog = await openEdit(page, context);
  await dialog.getByRole('button', { name: REMOVE }).click();
  await page
    .getByRole('alertdialog', { name: `${REMOVE}?` })
    .getByRole('button', { name: REMOVE })
    .click();
  await expect(dialog).toHaveCount(0);
  // Every selected card is gone, so Edit… is disabled: focus lands on Done, not on <body>.
  await expect(page.locator('.select-edit-btn')).toBeDisabled();
  await expect(page.locator('.select-done')).toBeFocused();
  expect(writes).toEqual([
    {
      cardIds: binder.cards.map((c: { id: string }) => c.id),
      action: 'remove',
      tag: null,
      condition: null,
      locationId: null,
      // What the grid showed of each card (MtgEngine#997).
      seen: binder.cards.map(() => ({
        board: 'main',
        quantity: 1,
        quantityFoil: 0,
        quantityEtched: 0,
      })),
    },
  ]);
  const banner = page.locator('.collection-undo-banner');
  await expect(banner).toContainText(`Removed ${CARDS} cards`);
  // The 5 seconds the confirm promises: Undo sends the token the remove came back with.
  const undo = page.waitForRequest(
    (q) => q.method() === 'POST' && q.url().endsWith('/api/collections/undo/undo-593'),
  );
  await page.route('**/api/collections/undo/*', (r) => r.fulfill({ status: 204 }));
  await banner.getByRole('button', { name: 'Undo' }).click();
  await undo;
  await expect(page.locator('.collection-undo-banner.is-notice')).toHaveText('Bulk edit undone.');
});

/** The tabs' rows; none where they are one dropdown (MtgEngine#1207). */
async function tabRows(dialog: Locator, where: string) {
  const rows = await dialog.getByRole('tab').evaluateAll((all) => {
    const tops = all.map((n) => Math.round(n.getBoundingClientRect().top));
    return [...new Set(tops)].map((t) => tops.filter((x) => x === t).length);
  });
  if (!rows.length)
    await expect(dialog.getByRole('combobox', { name: /^Edit action/ }), where).toBeVisible();
  return rows;
}

/** Picks an edit from the tabs, or from the one dropdown where the tabs would not fit. */
async function chooseAction(page: Page, dialog: Locator, name: string) {
  const act = dialog.getByRole('combobox', { name: /^Edit action/ });
  if (await act.isVisible()) {
    await act.click();
    await page.getByRole('option', { name }).click();
  } else await dialog.getByRole('tab', { name }).click();
}

test('on a wishlist the three tabs sit on one row or are one dropdown, never two and one', async ({
  page,
  context,
}) => {
  await fonts(page, 'dejavu');
  const dialog = await openEdit(page, context, 'wishlist');
  const tabs = dialog.getByRole('tablist', { name: 'Edit action' }).getByRole('tab');
  await expect(tabs).toHaveText(['Add tag', 'Remove tag', 'Set condition']);
  // Remove is still there on a wishlist: removing a wanted card is the same act.
  await expect(dialog.locator('.bulk-actions').getByRole('button')).toHaveText([
    'Cancel',
    'Add tag',
    REMOVE,
  ]);
  await sweep(page, {
    widths: WIDTHS,
    scales: [1, 2],
    each: async ({ width, where, scale }) => {
      await noClippedControls(page, '.bulk-panel', { where });
      const rows = await tabRows(dialog, where);
      expect([[3], []], `${where}: tab rows ${rows}`).toContainEqual(rows);
      if (scale === 1) await capture(page, `wishlist-${width}`);
    },
  });
});

test('Cancel, Apply and Remove fit and are whole targets at 320, 375 and 1280, at 100% and 200%', async ({
  page,
  context,
}, info) => {
  await fonts(page, 'dejavu');
  const dialog = await openEdit(page, context);
  const touch = !!info.project.use.hasTouch;
  await sweep(page, {
    widths: WIDTHS,
    scales: [1, 2],
    each: async ({ width, where, scale }) => {
      await noHorizontalScroll(page, where);
      await noClippedControls(page, '.bulk-panel', { where });
      const panel = (await dialog.boundingBox())!;
      const buttons = dialog.locator('.bulk-actions').getByRole('button');
      await expect(buttons, where).toHaveCount(3);
      const floor = touch || width < 640 ? 44 : 36;
      for (const box of await buttons.evaluateAll((all) =>
        all.map((b) => {
          const r = b.getBoundingClientRect();
          return {
            name: b.textContent!.trim(),
            x: r.x,
            right: r.right,
            y: r.y,
            h: r.height,
            w: r.width,
          };
        }),
      )) {
        expect(box.h, `${where}: ${box.name} height`).toBeGreaterThanOrEqual(floor);
        expect(box.w, `${where}: ${box.name} width`).toBeGreaterThanOrEqual(floor);
        expect(box.x, `${where}: ${box.name} inside the dialog`).toBeGreaterThanOrEqual(panel.x);
        expect(box.right, `${where}: ${box.name} inside the dialog`).toBeLessThanOrEqual(
          panel.x + panel.width + 0.5,
        );
      }
      // The main button is on screen; in a short window at large text Remove scrolls.
      await expect(buttons.nth(1), where).toBeInViewport({ ratio: 1 });
      await buttons.last().scrollIntoViewIfNeeded();
      await expect(buttons.last(), where).toBeInViewport({ ratio: 1 });
      // One row of three; on an upright phone, and in a short window at large text, Remove under
      // the pair (MtgEngine#1207). Read with Set location too, the other action's words.
      const stacked = width < 640 || (page.viewportSize()!.height <= 540 && scale === 2);
      for (const name of ['Add tag', 'Set location']) {
        await chooseAction(page, dialog, name);
        await buttons.last().scrollIntoViewIfNeeded();
        const [cancel, apply, remove] = await Promise.all(
          ['.bulk-cancel', '.bulk-apply', '.bulk-remove'].map(
            async (s) => (await dialog.locator(s).boundingBox())!,
          ),
        );
        const at = `${where} ${name}`;
        if (stacked) {
          expect(remove.y, `${at}: Remove below the pair`).toBeGreaterThanOrEqual(
            Math.max(cancel.y + cancel.height, apply.y + apply.height),
          );
        } else {
          // Centred in the row, so a button a pixel taller starts higher: compare the middles.
          const middle = (b: { y: number; height: number }) => b.y + b.height / 2;
          expect(Math.abs(middle(remove) - middle(cancel)), `${at}: one row`).toBeLessThan(1);
          expect(Math.abs(middle(apply) - middle(cancel)), `${at}: one row`).toBeLessThan(1);
          expect(remove.x + remove.width, `${at}: Remove at the left`).toBeLessThan(cancel.x);
        }
      }
      // Every button's label sits inside its own box.
      expect(
        await buttons.evaluateAll((all) =>
          all
            .filter((b) => b.scrollWidth > b.clientWidth + 1 || b.scrollHeight > b.clientHeight + 1)
            .map(
              (b) =>
                `${b.textContent!.trim()} ${b.scrollWidth}x${b.scrollHeight} in ${b.clientWidth}x${b.clientHeight}`,
            ),
        ),
        `${where}: a label spills out of its button`,
      ).toEqual([]);
      // The four tabs: four across, two by two, or one dropdown; never 3 + 1.
      const rows = await tabRows(dialog, where);
      expect([[4], [2, 2], []], `${where}: tab rows ${rows}`).toContainEqual(rows);
      if (scale === 2 && width === 320) await capture(page, `edit-320-x2`);
      else if (scale === 1) await capture(page, `edit-${width}`);
    },
  });
  await tokenDump(dialog.locator('.bulk-actions').getByRole('button'), 'remove-buttons');
});

test('in forced colours Remove keeps a visible edge and the focus ring', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'forced-colors', 'forced colours are one project');
  const dialog = await openEdit(page, context);
  expect(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)).toBe(true);
  const remove = dialog.getByRole('button', { name: REMOVE });
  const edge = await remove.evaluate((el) => {
    const s = getComputedStyle(el);
    const panel = getComputedStyle(el.closest('.bulk-panel')!);
    return {
      width: parseFloat(s.borderTopWidth),
      style: s.borderTopStyle,
      colour: s.borderTopColor,
      canvas: panel.backgroundColor,
      fill: s.backgroundColor,
    };
  });
  expect(edge.style).not.toBe('none');
  expect(edge.width).toBeGreaterThanOrEqual(1);
  expect(edge.colour, 'the edge is not the dialog surface').not.toBe(edge.canvas);
  await remove.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  const ring = await remove.evaluate((el) => {
    const s = getComputedStyle(el);
    return { width: parseFloat(s.outlineWidth), style: s.outlineStyle };
  });
  expect(ring.style).not.toBe('none');
  expect(ring.width).toBeGreaterThanOrEqual(2);
  await capture(page, 'remove-forced-colours');
});
