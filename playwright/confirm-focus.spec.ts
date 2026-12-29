import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserContext, Locator, Page } from '@playwright/test';
import { DECK_READY } from './support/deck-page';
import { openDialog, openEveryDialog, openScreen } from './support/dialogs';
import { capture, expect, fonts, openRoute, resize, settle, test, textScale } from './support/kit';

// MtgEngine#1084: a click on the words of a window left focus on the page, so Shift+Tab walked
// to a link behind it. Real keys in a real browser: a synthetic Tab moves no focus.

const DECK = 'd0000000-0000-4000-8000-000000001084';

test.beforeEach(({}, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'one phone and one desktop');
});

/** The label of the focused control, or what took focus outside the dialog. */
const focused = (dialog: Locator) =>
  dialog.evaluate((el) => {
    const active = document.activeElement!;
    return el.contains(active) ? active.textContent!.trim() : `outside: ${active.tagName}`;
  });

/** Clicks each place that is no control, then walks the whole loop both ways. */
async function expectKept(page: Page, dialog: Locator, labels: string[]): Promise<void> {
  const last = labels.length - 1;
  for (const words of ['.confirm-lead', 'h2']) {
    await dialog.locator(words).first().click();
    const back: string[] = [];
    for (let i = 0; i <= labels.length; i++) {
      await page.keyboard.press('Shift+Tab');
      back.push(await focused(dialog));
    }
    expect(back, `Shift+Tab after a click on ${words}`).toEqual([
      ...[...labels].reverse(),
      labels[last],
    ]);

    await dialog.locator(words).first().click();
    const on: string[] = [];
    for (let i = 0; i <= labels.length; i++) {
      await page.keyboard.press('Tab');
      on.push(await focused(dialog));
    }
    expect(on, `Tab after a click on ${words}`).toEqual([...labels, labels[0]]);
  }
}

async function openUnsavedLayout(page: Page, context: BrowserContext): Promise<Locator> {
  const deck = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'deck-detail.json'), 'utf8'));
  await page.route(`**/api/decks/${DECK}`, (r) => r.fulfill({ json: { ...deck, id: DECK } }));
  await page.route('**/api/collections/owned-oracle-ids', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/preferences', (r) => r.fulfill({ json: {} }));
  await page.route('**/api/cards/by-name*', (r) => r.fulfill({ status: 404, json: {} }));
  await openRoute(page, context, {
    id: 'deck-detail',
    path: `/deck/${DECK}`,
    ready: DECK_READY,
    signedIn: true,
  });
  await fonts(page, 'dejavu');
  // The question a reader gets on leaving a changed free layout, without the drag that changes it.
  await page.evaluate(() => {
    const host = document.querySelector('app-deck-detail')!;
    const ng = (window as unknown as { ng: Record<string, (el: unknown) => unknown> }).ng;
    const component = ng['getComponent'](host) as { showUnsavedLayoutModal: boolean };
    component.showUnsavedLayoutModal = true;
    ng['applyChanges'](component);
  });
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toBeVisible();
  await settle(page);
  return dialog;
}

test('two answers: a click on the words keeps focus in the window', async ({ page, context }) => {
  await openScreen(page, context, 'binders');
  const dialog = await openDialog(page, 'Delete binder');
  await expectKept(page, dialog, ['Cancel', 'Delete']);
  // The window took focus from the click: it is no control, so it draws no ring of its own.
  await dialog.locator('.confirm-lead').click();
  await page.keyboard.press('ArrowDown');
  await expect(dialog).toBeFocused();
  await expect(dialog).toHaveCSS('outline-style', 'none');
});

test('one control: a click on the words keeps focus on it', async ({ page, context }) => {
  await openScreen(page, context, 'binders');
  const dialog = await openDialog(page, 'Delete binder');
  await dialog.locator('.confirm-ok').evaluate((el) => el.remove());
  await expectKept(page, dialog, ['Cancel']);
});

test('three answers: a click on the words keeps focus in the window, also while they scroll', async ({
  page,
  context,
}) => {
  const dialog = await openUnsavedLayout(page, context);
  await expectKept(page, dialog, ['Cancel', 'Discard', 'Save & Continue']);
  // At 200% on a phone on its side the words scroll, and Chromium makes a scroller a Tab stop.
  await resize(page, { width: 667, height: 375 });
  await textScale(page, 2);
  await settle(page);
  await expectKept(page, dialog, ['Cancel', 'Discard', 'Save & Continue']);
});

test('every other window: a click on it, then Shift+Tab and Tab, stays in', async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  const seen: string[] = [];
  await openEveryDialog(page, context, async (name, dialog) => {
    // A panel beside the page (Filters on a desktop, View) is not modal: Tab may leave it.
    if (!(await dialog.evaluate((el) => !!el.closest('[aria-modal="true"]')))) return;
    seen.push(name);
    const box = (await dialog.boundingBox())!;
    const top = { x: box.width / 2, y: 3 };
    const inside = () => dialog.evaluate((el) => el.contains(document.activeElement));
    for (const key of ['Shift+Tab', 'Tab']) {
      await dialog.click({ position: top });
      for (const press of [1, 2]) {
        await page.keyboard.press(key);
        expect.soft(await inside(), `${name}: ${key} ${press} after a click`).toBe(true);
      }
    }
  });
  expect(seen.length, `modal windows walked: ${seen.join(', ')}`).toBeGreaterThanOrEqual(6);
});

test('pictures of the three answers', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'it sizes the window itself');
  test.setTimeout(90_000);
  const dialog = await openUnsavedLayout(page, context);
  for (const size of [
    { width: 320, height: 568 },
    { width: 375, height: 667 },
    { width: 667, height: 375 },
    { width: 1280, height: 800 },
  ])
    for (const scale of [1, 2] as const) {
      await resize(page, size);
      await textScale(page, scale);
      await settle(page);
      await expect(dialog.getByRole('button', { name: 'Save & Continue' })).toBeInViewport();
      await capture(page, `unsaved-${size.width}x${size.height}-${scale}x`);
    }
});
