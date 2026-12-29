import type { Locator, Page } from '@playwright/test';
import { openDialog, openScreen } from './support/dialogs';
import { expect, resize, settle, test, textScale } from './support/kit';

// MtgEngine#1084: a click on the words of a window leaves focus on the page. The keys that
// scroll must still scroll, Tab must go on from the click, and Escape must still close.

test.beforeEach(({}, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'one phone and one desktop');
});

/** How far the part of the window that scrolls has gone. */
const scrolled = (dialog: Locator) =>
  dialog.evaluate((el) =>
    Math.max(0, ...[el, ...Array.from(el.querySelectorAll('*'))].map((node) => node.scrollTop)),
  );
const toTop = (dialog: Locator) =>
  dialog.evaluate((el) => {
    for (const node of [el, ...Array.from(el.querySelectorAll('*'))]) node.scrollTop = 0;
  });

/** Clicks on words that are no control, then each key that scrolls. */
async function expectKeysScroll(page: Page, dialog: Locator, words: Locator): Promise<void> {
  for (const key of ['PageDown', 'ArrowDown', 'End']) {
    await toTop(dialog);
    await words.click();
    await page.keyboard.press(key);
    await expect.poll(() => scrolled(dialog), `${key} scrolls`).toBeGreaterThan(0);
  }
}

/** Opens the keyword sheet over whatever is on screen, as a tap on a keyword in card text does. */
async function openKeywordSheet(page: Page): Promise<Locator> {
  const rules = Array.from({ length: 12 }, (_, i) => ({
    number: `702.${i + 1}`,
    text: 'A card with this keyword is read the long way, so that the sheet must scroll.',
    examples: [],
    subrules: [],
  }));
  await page.route('**/api/rules/keywords/*', (r) =>
    r.fulfill({
      json: {
        name: 'Flying',
        category: 'Keyword Ability',
        ruleRef: '702.9',
        definition: 'This creature can be blocked only by creatures with flying or reach.',
        rules,
      },
    }),
  );
  await page.evaluate(() => {
    const link = document.createElement('a');
    link.className = 'kw-link';
    link.href = '/kb?kw=Flying';
    document.body.append(link);
    link.click();
  });
  const dialog = page.getByRole('dialog', { name: 'Flying' });
  await expect(dialog).toBeVisible();
  await settle(page);
  return dialog;
}

test('Export: the keys scroll after a click on its words', async ({ page, context }) => {
  await openScreen(page, context, 'binder');
  const dialog = await openDialog(page, 'Export collection');
  await textScale(page, 2);
  await settle(page);
  await expectKeysScroll(page, dialog, dialog.locator('.export-lead'));
});

test('Import cards at 200%: the keys scroll after a click on its words', async ({
  page,
  context,
}) => {
  await openScreen(page, context, 'binder');
  const dialog = await openDialog(page, 'Import cards');
  await textScale(page, 2);
  // Its first step is short: on a tall screen there is nothing to scroll.
  await resize(page, { width: page.viewportSize()!.width, height: 500 });
  await settle(page);
  expect(
    await dialog.locator('.import-body').evaluate((el) => el.scrollHeight - el.clientHeight),
    'the words scroll',
  ).toBeGreaterThan(0);
  await expectKeysScroll(page, dialog, dialog.locator('.import-lead'));
});

test('the keyword sheet: the keys scroll, and Escape closes it, after a click on its words', async ({
  page,
  context,
}) => {
  await openScreen(page, context, 'binders');
  const dialog = await openKeywordSheet(page);
  const words = dialog.locator('.kws-definition');
  await expectKeysScroll(page, dialog, words);
  await toTop(dialog);
  await words.click();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('Tab goes on from a click in the middle of a long window', async ({ page, context }) => {
  await openScreen(page, context, 'binder');
  const dialog = await openDialog(page, 'Export collection');
  await textScale(page, 2);
  await settle(page);
  // Words with controls before and after them, and the controls either side of them.
  const around = await dialog.evaluate((el) => {
    const controls = Array.from(
      el.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),a[href]'),
    ).filter((c) => c.getClientRects().length && getComputedStyle(c).visibility === 'visible');
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_ELEMENT);
    const words: HTMLElement[] = [];
    for (let node = walker.nextNode() as HTMLElement | null; node; ) {
      const bare = !node.closest('button,a,label,input,select') && !node.children.length;
      if (bare && node.textContent!.trim()) words.push(node);
      node = walker.nextNode() as HTMLElement | null;
    }
    const after = (w: Node, c: Node) =>
      !!(w.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING);
    const middle = words.filter((w) => controls.filter((c) => !after(w, c)).length >= 2).at(-1)!;
    const next = controls.findIndex((c) => after(middle, c));
    middle.id = 'pw-words';
    controls[next].id = 'pw-next';
    controls[next - 1].id = 'pw-before';
    return { next, of: controls.length };
  });
  expect(around.next, 'the click is in the middle').toBeGreaterThan(1);
  expect(around.next).toBeLessThan(around.of);
  await dialog.locator('#pw-words').click();
  await page.keyboard.press('Tab');
  await expect(dialog.locator('#pw-next')).toBeFocused();
  await dialog.locator('#pw-words').click();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.locator('#pw-before')).toBeFocused();
});

test('Escape closes a window that reads its own keys, after a click on its words', async ({
  page,
  context,
}) => {
  await openScreen(page, context, 'binders');
  const dialog = await openDialog(page, 'New Collection');
  await dialog.locator('h2').first().click();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('Escape after a click closes the top window only', async ({ page, context }) => {
  await openScreen(page, context, 'binder');
  await openDialog(page, 'Card modal');
  const card = page.locator('.card-modal');
  const sheet = await openKeywordSheet(page);
  await sheet.locator('.kws-definition').click();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(card).toBeVisible();
});
