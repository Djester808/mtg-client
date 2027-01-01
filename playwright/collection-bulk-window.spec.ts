import type { Locator, Page } from '@playwright/test';
import { readFileSync } from 'fs';
import { join } from 'path';
import { expect, fonts, openScreen, resize, settle, test, textScale } from './support/kit';

// MtgEngine#1207: the bulk edit window. One spacing step between its parts, one footer, the main
// button in view when a message comes, and a top that holds still on a desktop.
const SIZES: Record<string, { width: number; height: number }[]> = {
  'se-375': [
    { width: 375, height: 667 },
    { width: 320, height: 568 },
  ],
  'phone-landscape': [{ width: 667, height: 375 }],
  'desktop-1280': [
    { width: 768, height: 1024 },
    { width: 1280, height: 800 },
  ],
};
const REFUSED = 'Not saved. Try again in a moment.';

test.beforeEach(({}, info) => test.skip(!SIZES[info.project.name]));

async function openEdit(page: Page) {
  await page.locator('.collection-select').press('Enter');
  await page.locator('.tile-select').first().press('Space');
  await page.locator('.select-edit-btn').press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Edit 1 card' });
  await expect(dialog).toBeVisible();
  await settle(page);
  return dialog;
}

/** Picks an edit from the tabs, or from the one dropdown where the tabs would not fit. */
async function choose(page: Page, dialog: Locator, name: string) {
  const act = dialog.getByRole('combobox', { name: /^Edit action/ });
  if (await act.isVisible()) {
    await act.click();
    await page.getByRole('option', { name }).click();
  } else await dialog.getByRole('tab', { name }).click();
  await settle(page);
}

/** The space between the window's parts, in whole pixels. */
const gaps = (dialog: Locator) =>
  dialog.evaluate((panel) => {
    const shown = (s: string) =>
      Array.from(panel.querySelectorAll<HTMLElement>(s)).find((e) => e.getClientRects().length);
    const box = (s: string) => {
      const found = shown(s);
      if (!found) throw new Error(`nothing shown for ${s}`);
      return found.getBoundingClientRect();
    };
    const p = panel.getBoundingClientRect();
    const edge = parseFloat(getComputedStyle(panel).borderLeftWidth);
    const chooser = box('.actions, .bulk-act');
    const field = box('.bulk-field');
    const words = box('.bulk-field > :first-child');
    const control = box('.bulk-field .asm-btn');
    // On an upright phone the footer's wrapper goes away and the pair carries the line.
    const footer = shown('.bulk-actions') ?? shown('.bulk-pair')!;
    const foot = footer.getBoundingClientRect();
    const line = parseFloat(getComputedStyle(footer).borderTopWidth);
    const cancel = box('.bulk-cancel');
    const apply = box('.bulk-apply');
    const remove = box('.bulk-remove');
    const round = Math.round;
    return {
      left: round(chooser.left - p.left - edge),
      right: round(p.right - edge - chooser.right),
      title: round(box('h2').left - p.left - edge),
      headToTabs: round(chooser.top - box('.bulk-panel > :first-child').bottom),
      tabsToField: round(field.top - chooser.bottom),
      labelToField: round(control.top - words.bottom),
      fieldToLine: round(foot.top - field.bottom),
      lineToButtons: round(apply.top - foot.top - line),
      betweenButtons: round(apply.left - cancel.right),
      underButtons: round(p.bottom - edge - Math.max(apply.bottom, remove.bottom)),
      fieldWidth: round(control.width - chooser.width),
    };
  });

for (const face of ['dejavu', 'system'] as const)
  test(`every gap is one step, in ${face}`, async ({ page, context }, info) => {
    await fonts(page, face);
    await openScreen(page, context, 'binder');
    const dialog = await openEdit(page);
    for (const size of SIZES[info.project.name]) {
      await resize(page, size);
      await choose(page, dialog, 'Set condition');
      const step = size.height <= 540 ? 12 : 16;
      const phone = size.width < 640;
      expect(await gaps(dialog), `${size.width}x${size.height}`).toEqual({
        left: step,
        right: step,
        title: step,
        headToTabs: step,
        tabsToField: step,
        labelToField: 6,
        fieldToLine: step,
        lineToButtons: step,
        betweenButtons: 8,
        // On an upright phone Remove's own row stands 8 px off the foot.
        underButtons: phone ? 8 : step,
        fieldWidth: 0,
      });
      const width = (await dialog.boundingBox())!.width;
      expect(Math.round(width), 'the window width').toBe(Math.min(480, size.width - 16));
    }
  });

for (const scale of [1, 1.5, 2] as const)
  test(`a message leaves the main button in view at ${scale * 100}% text`, async ({
    page,
    context,
  }, info) => {
    await fonts(page, 'dejavu');
    await openScreen(page, context, 'binder');
    await page.route('**/api/collections/*/cards/bulk', (r) =>
      r.fulfill({ status: 500, json: {} }),
    );
    const dialog = await openEdit(page);
    await textScale(page, scale);
    for (const size of SIZES[info.project.name]) {
      const where = `${size.width}x${size.height}`;
      await resize(page, size);
      await choose(page, dialog, 'Remove tag');
      await choose(page, dialog, 'Set condition');
      const apply = dialog.locator('.bulk-apply');
      const top = (await dialog.boundingBox())!.y;
      const button = (await apply.boundingBox())!.y;
      await apply.click();
      const message = dialog.getByRole('alert');
      await expect(message, where).toHaveText(REFUSED);
      await settle(page);
      await expect(apply, where).toBeInViewport({ ratio: 1 });
      await expect(message, where).toBeInViewport({ ratio: 1 });
      const said = (await message.boundingBox())!;
      const field = (await dialog.locator('.bulk-field').boundingBox())!;
      expect(Math.round(said.y - field.y - field.height), `${where}: field to message`).toBe(8);
      // On a desktop the window grows downward: its top stays, the buttons move down.
      if (size.width === 1280 && scale === 1) {
        expect(Math.abs((await dialog.boundingBox())!.y - top), where).toBeLessThanOrEqual(1);
        expect((await apply.boundingBox())!.y, where).toBeGreaterThan(button);
      }
    }
  });

/** A binder whose cards carry a 64-letter tag, and saved names to suggest. */
const LONG_TAG = 'W'.repeat(64);
async function openTagged(page: Page) {
  const binder = JSON.parse(
    readFileSync(join(__dirname, 'fixtures/collection-detail.json'), 'utf8'),
  );
  binder.cards = binder.cards.map((c: object) => ({ ...c, tags: ['Ramp', LONG_TAG] }));
  await page.route('**/api/collections/*/query', (r) => r.fulfill({ json: binder }));
  await page.route('**/api/collections/*/filter-choices', (r) =>
    r.fulfill({ json: { types: [], tags: ['Ramp', 'Rampage', LONG_TAG] } }),
  );
  await page.reload();
  await page.locator('.intro-skip').press('Enter');
  await expect(page.locator('.brand-intro')).toHaveCount(0);
  return openEdit(page);
}

const width = async (of: Locator) => Math.round((await of.boundingBox())!.width);

/** How far the chevron stops short of the button's inner right edge. */
const arrowShort = (button: Locator) =>
  button.evaluate((b) => {
    const s = getComputedStyle(b);
    const inner =
      b.getBoundingClientRect().right - parseFloat(s.paddingRight) - parseFloat(s.borderRightWidth);
    return Math.round(inner - b.querySelector('.asm-chev')!.getBoundingClientRect().right);
  });

for (const face of ['dejavu', 'system'] as const) {
  test(`the dropdown arrows stand at the right edge, in ${face}`, async ({
    page,
    context,
  }, info) => {
    await fonts(page, face);
    await openScreen(page, context, 'binder');
    const dialog = await openEdit(page);
    const check = async (button: Locator, where: string) => {
      expect(await arrowShort(button), `${where}, closed`).toBe(0);
      await button.click();
      await expect(button).toHaveAttribute('aria-expanded', 'true');
      await settle(page);
      expect(await arrowShort(button), `${where}, open`).toBe(0);
      await page.keyboard.press('Escape');
      await expect(button).toHaveAttribute('aria-expanded', 'false');
      await settle(page);
    };
    for (const size of SIZES[info.project.name]) {
      await resize(page, size);
      for (const name of ['Set condition', 'Set location']) {
        await choose(page, dialog, name);
        await check(dialog.locator('.bulk-field .asm-btn'), `${size.width} ${name}`);
      }
    }
    await textScale(page, 2);
    await resize(page, { width: 320, height: 568 });
    await check(dialog.locator('.bulk-act .asm-btn'), 'Edit action');
  });

  test(`the tag suggestions are as wide as their field, in ${face}`, async ({
    page,
    context,
  }, info) => {
    await fonts(page, face);
    await openScreen(page, context, 'binder');
    const dialog = await openTagged(page);
    const field = dialog.getByRole('combobox', { name: 'Tag name' });
    for (const size of SIZES[info.project.name]) {
      await resize(page, size);
      await field.fill('');
      await field.fill('r');
      const list = page.getByRole('listbox', { name: 'Saved tags' });
      await expect(list).toBeVisible();
      await settle(page);
      expect(await width(list), `${size.width}x${size.height}`).toBe(await width(field));
      await field.press('Escape');
    }
  });

  test(`the bin stands 8 px from its words, in ${face}`, async ({ page, context }) => {
    await fonts(page, face);
    await openScreen(page, context, 'binder');
    const dialog = await openEdit(page);
    const gap = await dialog.locator('.bulk-remove').evaluate((button) => {
      const icon = button.querySelector('i')!;
      const words = icon.nextSibling as Text;
      const range = document.createRange();
      range.setStart(words, words.data.search(/\S/));
      range.setEnd(words, words.data.length);
      return Math.round(range.getBoundingClientRect().left - icon.getBoundingClientRect().right);
    });
    expect(gap).toBe(8);
  });

  test(`a long tag wraps in a list as wide as its button, in ${face}`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'a phone opens a sheet');
    await fonts(page, face);
    await openScreen(page, context, 'binder');
    const dialog = await openTagged(page);
    for (const size of SIZES[info.project.name]) {
      await resize(page, size);
      await choose(page, dialog, 'Remove tag');
      const button = dialog.locator('.bulk-field .asm-btn');
      await button.click();
      const list = page.locator('.asm-menu');
      await expect(list).toBeVisible();
      await settle(page);
      expect(await width(list), `${size.width}`).toBe(await width(button));
      const long = list.getByRole('option', { name: LONG_TAG });
      expect(await long.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
      await page.keyboard.press('Escape');
      await expect(list).toHaveCount(0);
    }
  });
}

test('no connection says to check it', async ({ page, context }) => {
  await openScreen(page, context, 'binder');
  await page.route('**/api/collections/*/cards/bulk', (r) => r.abort('internetdisconnected'));
  const dialog = await openEdit(page);
  await choose(page, dialog, 'Set condition');
  await dialog.locator('.bulk-apply').click();
  await expect(dialog.getByRole('alert')).toHaveText(
    'Not saved. Check your connection and try again.',
  );
});

test('the focus moves along when the tabs and the dropdown change places', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'one project resizes both ways');
  await fonts(page, 'dejavu');
  await openScreen(page, context, 'binder');
  const dialog = await openEdit(page);
  const tab = dialog.getByRole('tab', { name: 'Add tag' });
  const act = dialog.getByRole('combobox', { name: 'Edit action: Add tag' });
  await tab.focus();
  await expect(act).toHaveCount(0);
  await textScale(page, 2);
  await resize(page, { width: 320, height: 568 });
  await expect(act).toBeFocused();
  await expect(dialog.getByRole('tab')).toHaveCount(0);
  await textScale(page, 1);
  await resize(page, { width: 1280, height: 800 });
  await expect(tab).toBeFocused();
  await expect(act).toHaveCount(0);
});
