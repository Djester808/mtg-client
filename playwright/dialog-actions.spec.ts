import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { openRoute } from './support/open-route';

// The shared dialog action buttons (`styles/_dialog.scss`, MtgEngine#410). Every dialog that
// includes `dialog-confirm` drew dark text on the accent at 3.43:1, and every button that
// includes `dialog-action-btn` and every `app-select-menu` label drew 11 px text. Karma cannot
// see a composited colour or a computed size, so they are measured here in the real page: the
// import sheet (a primary, a secondary and a select) and the export dialog (the Download
// buttons). Phone claims run on se-375, mouse and hover claims on desktop-1280.

const BINDER = 'c0000000-0000-4000-8000-000000000001';
const route = {
  id: 'collection-detail',
  path: `/collection/${BINDER}`,
  ready: '.card-wrap',
  signedIn: true,
};
const detail = readFileSync(join(__dirname, 'fixtures', 'collection-detail.json'), 'utf8');

/** WCAG 2.2 AA: normal-size text needs 4.5:1 against what it is drawn on. */
const TEXT_MIN = 4.5;
/** The app's type floor at 100 % text. */
const FONT_MIN = 12;

test.beforeEach(async ({ page }, info) => {
  test.skip(
    !['se-375', 'desktop-1280'].includes(info.project.name),
    'one phone and one mouse width',
  );
  const json = (body: string) => ({ contentType: 'application/json', body });
  await page.route(`**/api/collections/${BINDER}/query`, (r) => r.fulfill(json(detail)));
  await page.route(`**/api/collections/${BINDER}/export/limits`, (r) => r.fulfill(json('[]')));
  await page.route('**/api/preferences', (r) => r.fulfill(json('{}')));
  await page.route('**/api/cards/sets', (r) => r.fulfill(json('[]')));
});

const settle = (page: Page) =>
  page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));

/** The contrast of an element's text colour on its own opaque fill, as WCAG computes it. */
function textContrast(el: Locator): Promise<number> {
  return el.evaluate((node) => {
    const s = getComputedStyle(node);
    const rgb = (c: string) =>
      c
        .match(/[\d.]+/g)!
        .slice(0, 3)
        .map(Number);
    const lum = (c: string) => {
      const [r, g, b] = rgb(c).map((v) => {
        const x = v / 255;
        return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const [a, b] = [lum(s.color), lum(s.backgroundColor)].sort((x, y) => y - x);
    return (a + 0.05) / (b + 0.05);
  });
}

/** Every button and select label inside a dialog: its text and computed font size in px. */
function fontSizes(dialog: Locator) {
  return dialog.locator('button, .asm-label').evaluateAll((nodes) =>
    nodes
      .filter((n) => n.getClientRects().length > 0 && n.textContent!.trim())
      .map((n) => ({
        text: n.textContent!.replace(/\s+/g, ' ').trim(),
        px: parseFloat(getComputedStyle(n).fontSize),
      })),
  );
}

async function openImport(page: Page) {
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Import cards' });
  await expect(sheet).toBeVisible();
  await settle(page);
  return sheet;
}

test('the primary dialog action reads at 4.5:1 or more on the accent, at rest and focused', async ({
  page,
  context,
}) => {
  await openRoute(page, context, route);
  const sheet = await openImport(page);
  const primary = sheet.getByRole('button', { name: 'Preview import' });

  expect(await textContrast(primary), 'at rest').toBeGreaterThanOrEqual(TEXT_MIN);

  // Keyboard focus: the shared 2 px ring, and the label keeps its contrast.
  await primary.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(primary).toBeFocused();
  const ring = await primary.evaluate((n) => {
    const s = getComputedStyle(n);
    return `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor}`;
  });
  expect(ring).toBe('solid 2px rgb(255, 255, 255)');
  expect(await textContrast(primary), 'focused').toBeGreaterThanOrEqual(TEXT_MIN);
});

test('the primary dialog action keeps 4.5:1 under a hovering mouse', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'hover needs a mouse');
  await openRoute(page, context, route);
  const sheet = await openImport(page);
  const primary = sheet.getByRole('button', { name: 'Preview import' });
  const rest = await primary.evaluate((n) => getComputedStyle(n).backgroundColor);
  await primary.hover();
  // The fill must visibly change, and the label must still read on the new fill.
  await expect
    .poll(() => primary.evaluate((n) => getComputedStyle(n).backgroundColor))
    .not.toBe(rest);
  await settle(page);
  expect(await textContrast(primary), 'hovered').toBeGreaterThanOrEqual(TEXT_MIN);
});

test('no button or select label in the import sheet is below 12 px', async ({ page, context }) => {
  await openRoute(page, context, route);
  const sheet = await openImport(page);
  const sizes = await fontSizes(sheet);
  expect(sizes.map((s) => s.text)).toEqual(
    expect.arrayContaining(['Cancel', 'Preview import', 'Find out from the file']),
  );
  expect(sizes.filter((s) => s.px < FONT_MIN)).toEqual([]);
});

test('no button in the export dialog is below 12 px', async ({ page, context }) => {
  await openRoute(page, context, route);
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await page.getByRole('menuitem', { name: 'More formats…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Export collection' });
  await expect(dialog).toBeVisible();
  const sizes = await fontSizes(dialog);
  expect(sizes.some((s) => s.text.startsWith('Download'))).toBe(true);
  expect(sizes.filter((s) => s.px < FONT_MIN)).toEqual([]);
});
