import type { BrowserContext, Locator, Page } from '@playwright/test';
import deck from './fixtures/deck-detail.json';
import { DECK_READY } from './support/deck-page';
import { openDeckView } from './support/deck-view';
import { openDialog, openScreen } from './support/dialogs';
import { expect, openRoute, resize, routeFixtures, settle, test, textScale } from './support/kit';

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
// The last key's smooth scroll may still run: it would carry on past a reset, and the next
// key, pressed meanwhile, can be lost (MtgEngine#1108). So the reset waits until all is still.
const toTop = (dialog: Locator) =>
  dialog.evaluate(async (el) => {
    const nodes = [el, ...Array.from(el.querySelectorAll('*'))];
    const where = () => nodes.map((node) => node.scrollTop).join();
    for (let last = '', still = 0; still < 2; ) {
      await new Promise(requestAnimationFrame);
      const now = where();
      [last, still] = [now, now === last ? still + 1 : 0];
    }
    for (const node of nodes) node.scrollTop = 0;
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

/**
 * Clicks the last words of the window that have two controls before them and one after, then
 * presses Tab and Shift+Tab: focus goes to the control after the words, and to the one before.
 */
async function expectTabFromWords(page: Page, dialog: Locator): Promise<void> {
  const found = await dialog.evaluate((el) => {
    const shown = (node: Element) =>
      !!node.getClientRects().length && getComputedStyle(node).visibility === 'visible';
    const controls = Array.from(
      el.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),a[href]'),
    ).filter((node) => shown(node) && node.getAttribute('tabindex') !== '-1');
    const after = (w: Node, c: Node) =>
      !!(w.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING);
    const words = Array.from(el.querySelectorAll<HTMLElement>('*')).filter((node) => {
      const bare = !node.closest('button,a,label,input,select') && !node.children.length;
      const before = controls.filter((c) => !after(node, c)).length;
      return (
        bare && shown(node) && !!node.textContent!.trim() && before >= 2 && before < controls.length
      );
    });
    const middle = words.at(-1);
    if (!middle) return false;
    const next = controls.findIndex((c) => after(middle, c));
    middle.id = 'pw-words';
    controls[next].id = 'pw-next';
    controls[next - 1].id = 'pw-before';
    return true;
  });
  expect(found, 'words between controls').toBe(true);
  await dialog.locator('#pw-words').click();
  await page.keyboard.press('Tab');
  await expect(dialog.locator('#pw-next')).toBeFocused();
  await dialog.locator('#pw-words').click();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.locator('#pw-before')).toBeFocused();
}

test('Tab goes on from a click in the middle of a long window', async ({ page, context }) => {
  await openScreen(page, context, 'binder');
  const dialog = await openDialog(page, 'Export collection');
  await textScale(page, 2);
  await settle(page);
  await expectTabFromWords(page, dialog);
});

/** Build's filters sheet: a window inside a `<dialog>` that lies inside the Build window. */
async function openBuildFilters(page: Page, context: BrowserContext): Promise<Locator> {
  await routeFixtures(page);
  await openRoute(page, context, {
    id: 'deck',
    path: '/deck/' + deck.id,
    ready: DECK_READY,
    signedIn: true,
  });
  await (await openDeckView(page)).getByRole('button', { name: 'Build' }).click();
  await page.locator('.workspace .filters').click();
  const sheet = page.locator('app-deck-build .sheet');
  await expect(sheet).toBeVisible();
  await settle(page);
  return sheet;
}

test('Build filters: Tab and Shift+Tab go on from a click on its words', async ({
  page,
  context,
}) => {
  const sheet = await openBuildFilters(page, context);
  await expectTabFromWords(page, sheet);
});

test('Build filters: Escape after a click on its words closes the sheet, and is heard once', async ({
  page,
  context,
}) => {
  const sheet = await openBuildFilters(page, context);
  await page.evaluate(() => {
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape')
        document.body.dataset['escapes'] = String(+(document.body.dataset['escapes'] ?? 0) + 1);
    });
  });
  await sheet.locator('header b').click();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(page.locator('app-deck-build .workspace')).toBeVisible();
  await expect(page.locator('body')).toHaveAttribute('data-escapes', '1');
});

test('Build filters: Shift+Tab after a click lands on the checked radio', async ({
  page,
  context,
}) => {
  const sheet = await openBuildFilters(page, context);
  // Build draws the colour match only once a colour is picked (MtgEngine#1101).
  await sheet.getByRole('group', { name: 'Color' }).getByRole('button').first().click();
  await sheet.locator('app-color-mode small').click();
  await page.keyboard.press('Shift+Tab');
  await expect(sheet.locator('app-color-mode [aria-checked="true"]')).toBeFocused();
});

test('binder Filters: Shift+Tab from a list’s title stays in the list', async ({
  page,
  context,
}) => {
  test.skip(test.info().project.name !== 'se-375', 'a list is a sheet on a phone only');
  await openScreen(page, context, 'binder');
  const filters = await openDialog(page, 'Filters');
  await filters.locator('app-select-menu .asm-btn:not([disabled])').first().click();
  const list = page.locator('.asm-menu.sheet');
  await list.locator('header strong').click();
  await page.keyboard.press('Shift+Tab');
  await expect.poll(() => list.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(list).toHaveCount(0);
  await expect(filters).toBeVisible();
});

test('Tab after a click stays in the top window', async ({ page, context }) => {
  await openScreen(page, context, 'binder');
  await openDialog(page, 'Card modal');
  const sheet = await openKeywordSheet(page);
  for (const key of ['Tab', 'Shift+Tab']) {
    await sheet.locator('.kws-definition').click();
    await page.keyboard.press(key);
    await expect(sheet.locator(':focus'), key).toHaveCount(1);
  }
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
