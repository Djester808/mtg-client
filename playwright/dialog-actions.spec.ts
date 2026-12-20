import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { noUnansweredApi, openRoute } from './support/open-route';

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
/** WCAG 2.2 AA 1.4.11: a control's edge needs 3:1 against what is next to it. */
const EDGE_MIN = 3;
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

/**
 * The red, green and blue of an opaque computed colour, 0 to 255. A `color-mix()` fill computes
 * to `color(srgb r g b)` with channels from 0 to 1, not to `rgb()`.
 */
function channels(c: string): number[] {
  const [r, g, b] = c
    .match(/[\d.]+/g)!
    .slice(0, 3)
    .map(Number);
  return c.startsWith('color(srgb') ? [r * 255, g * 255, b * 255] : [r, g, b];
}

/** The contrast ratio of two opaque computed colours, as WCAG computes it. */
function contrast(one: string, two: string): number {
  const lum = (c: string) => {
    const [r, g, b] = channels(c).map((v) => {
      const x = v / 255;
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [a, b] = [lum(one), lum(two)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
}

/** An element's text colour on its own opaque fill. */
async function textContrast(el: Locator): Promise<number> {
  const [color, fill] = await el.evaluate((n) => {
    const s = getComputedStyle(n);
    return [s.color, s.backgroundColor];
  });
  return contrast(color, fill);
}

/** An element's border against the nearest opaque fill behind it. */
async function edgeContrast(el: Locator): Promise<number> {
  const [edge, behind] = await el.evaluate((n) => {
    let up = n.parentElement;
    const opaque = (c: string) => !/rgba\(.*,\s*0(\.\d+)?\)$/.test(c) && c !== 'transparent';
    while (up && !opaque(getComputedStyle(up).backgroundColor)) up = up.parentElement;
    return [
      getComputedStyle(n).borderTopColor,
      getComputedStyle(up ?? document.body).backgroundColor,
    ];
  });
  return contrast(edge, behind);
}

/**
 * Every piece of text a dialog draws: each visible element that holds a text node of its own,
 * and each text field, with its text and computed font size in px. #410's floor covers all text
 * in the sheet, not only the controls: headings, hints, row names and the result list too.
 */
function textSizes(dialog: Locator) {
  return dialog.evaluate((root) => {
    const drawn = (el: Element) => {
      const box = el.getBoundingClientRect();
      // A 1 px box is the screen-reader-only clip: read aloud, never drawn.
      return box.width > 1 && box.height > 1 && getComputedStyle(el).visibility !== 'hidden';
    };
    const own = (el: Element) =>
      Array.from(el.childNodes)
        .filter((n) => n.nodeType === Node.TEXT_NODE)
        .map((n) => n.textContent!)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
    const field = (el: Element) =>
      el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
        ? (el.value || el.placeholder).trim()
        : '';
    return [root, ...Array.from(root.querySelectorAll('*'))]
      .map((el) => ({ el, text: own(el) || field(el) }))
      .filter(({ el, text }) => text && drawn(el))
      .map(({ el, text }) => ({ text, px: parseFloat(getComputedStyle(el).fontSize) }));
  });
}

/** One row per status, so every group of the preview step is on screen. */
const printing = (id: string, setCode: string, collectorNumber: string) => ({
  scryfallId: id,
  oracleId: 'o-sol-ring',
  name: 'Sol Ring',
  setCode,
  setName: setCode.toUpperCase(),
  collectorNumber,
  imageUriSmall: `https://cards.scryfall.io/small/front/${id}.jpg`,
  owned: { nonfoil: 1, foil: 0, etched: 0 },
});
const row = (line: number, status: string, over: object) => ({
  line,
  status,
  reason: null,
  name: 'Sol Ring',
  setCode: null,
  collectorNumber: null,
  finish: 'nonfoil',
  quantity: 2,
  language: 'en',
  condition: null,
  oracleId: 'o-sol-ring',
  match: null,
  candidates: [],
  board: 'main',
  purchasePrice: null,
  currency: null,
  tags: null,
  notes: null,
  ...over,
});
const preview = JSON.stringify({
  source: 'text',
  matched: 1,
  ambiguous: 1,
  unmatched: 1,
  invalid: 1,
  rows: [
    row(1, 'matched', { match: printing('p1', 'cmm', '400'), finishAssumed: true }),
    row(2, 'ambiguous', { candidates: [printing('p2', 'c21', '263'), printing('p3', 'ltc', '3')] }),
    row(3, 'unmatched', { name: 'Sol Rnig', oracleId: null }),
    row(4, 'invalid', { name: '', reason: 'The count is not a whole number.', oracleId: null }),
  ],
});

/** Every step of the import sheet, each with every text it can show at once. */
async function eachImportStep(page: Page, visit: (step: string, sheet: Locator) => Promise<void>) {
  await page.route(`**/api/collections/${BINDER}/import/preview*`, (r) =>
    r.fulfill({ contentType: 'application/json', body: preview }),
  );
  await page.route(`**/api/collections/${BINDER}/import`, (r) =>
    r.fulfill({
      contentType: 'application/json',
      headers: {
        'X-Compleat-Undo': 'u1',
        'X-Compleat-Undo-Expires': '2026-06-15T18:00:00Z',
        'X-Compleat-Undo-Collections': BINDER,
        'X-Compleat-Undo-Kind': 'import',
      },
      body: JSON.stringify({ created: 1, updated: 0, unchanged: 0, copies: 2 }),
    }),
  );
  // An import reloads the owned-card counts.
  await page.route('**/api/collections/owned', (r) =>
    r.fulfill({ contentType: 'application/json', body: '[]' }),
  );
  const sheet = await openImport(page);

  // Choose, with the file format menu open.
  await sheet.locator('input[type=file]').setInputFiles({
    name: 'binder.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('2 Sol Ring\n'),
  });
  const format = sheet.getByRole('combobox', { name: 'File format' });
  await format.click();
  const menu = page.getByRole('listbox');
  await expect(menu).toBeVisible();
  await visit('choose', sheet);
  await visit('format menu', menu);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);

  await sheet.getByRole('button', { name: 'Preview import' }).click();
  await expect(sheet.getByRole('button', { name: /^Import \d+ cards?$/ })).toBeEnabled();
  await settle(page);
  await visit('preview', sheet);

  await sheet.getByRole('button', { name: /^Import \d+ cards?$/ }).click();
  await expect(sheet.getByRole('button', { name: 'Undo import' })).toBeVisible();
  await settle(page);
  await visit('done', sheet);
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

/**
 * Hovers a primary: the fill must visibly change, the label must still read on the new fill,
 * and, because the darker --accent-hover fill is under 3:1 on the dark surfaces, the border
 * must still carry the control's edge.
 */
async function expectHoveredPrimary(page: Page, primary: Locator, name: string) {
  const rest = await primary.evaluate((n) => getComputedStyle(n).backgroundColor);
  await primary.hover();
  await expect
    .poll(() => primary.evaluate((n) => getComputedStyle(n).backgroundColor))
    .not.toBe(rest);
  await settle(page);
  expect(await textContrast(primary), `${name} hovered`).toBeGreaterThanOrEqual(TEXT_MIN);
  expect(await edgeContrast(primary), `${name} hovered edge`).toBeGreaterThanOrEqual(EDGE_MIN);
}

test('the primary dialog action keeps 4.5:1 text and a 3:1 edge under a hovering mouse', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'hover needs a mouse');
  await openRoute(page, context, route);
  const sheet = await openImport(page);
  await expectHoveredPrimary(page, sheet.getByRole('button', { name: 'Preview import' }), 'dialog');
});

test("the page's primaries keep 4.5:1 text and a 3:1 edge under a hovering mouse", async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'hover needs a mouse');
  await openRoute(page, context, route);
  // The accent fill under a mouse: the header's Add cards, the pressed Select toggle, and the
  // select bar's primary, Done (MtgEngine#367 puts Move to… and Edit… beside it as defaults).
  await expectHoveredPrimary(page, page.getByRole('button', { name: 'Add cards' }), 'Add cards');
  const select = page.getByRole('button', { name: 'Select', exact: true });
  await select.click();
  await expect(select).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.move(0, 0);
  await expectHoveredPrimary(page, select, 'pressed Select');
  await page.locator('.tile-select').first().click();
  await expectHoveredPrimary(page, page.getByRole('button', { name: 'Done' }), 'Done');
});

test('the destructive confirm stays red, at 4.5:1 text and a 3:1 edge, under a hovering mouse', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'hover needs a mouse');
  await openRoute(page, context, {
    id: 'collection-list',
    path: '/collection',
    ready: '[aria-label^="Options for "]',
    signedIn: true,
  });
  await page.locator('[aria-label^="Options for "]').first().click();
  await page.getByRole('menuitem', { name: /Delete/ }).click();
  const remove = page.getByRole('button', { name: 'Delete', exact: true });
  await expectHoveredPrimary(page, remove, 'Delete');
  // dialog-confirm's own hover is the accent's: a destructive action must not turn purple.
  const [r, g, b] = channels(await remove.evaluate((n) => getComputedStyle(n).backgroundColor));
  expect(r, 'hovered Delete is red').toBeGreaterThan(Math.max(g, b) * 2);
});

test('no text in any step of the import sheet is below 12 px', async ({ page, context }) => {
  const api = await openRoute(page, context, route);
  const seen: Record<string, string[]> = {};
  const small: { step: string; text: string; px: number }[] = [];
  await eachImportStep(page, async (step, sheet) => {
    const sizes = await textSizes(sheet);
    seen[step] = sizes.map((s) => s.text);
    small.push(...sizes.filter((s) => s.px < FONT_MIN).map((s) => ({ step, ...s })));
  });
  noUnansweredApi(api);
  // The walk reached the text #410 named, in each step: so an empty list below means "all
  // 12 px or more", never "found nothing".
  expect(seen['choose']).toEqual(
    expect.arrayContaining(['Import cards', 'Cancel', 'Preview import', 'Find out from the file']),
  );
  expect(seen['format menu']).toEqual(expect.arrayContaining(['Full CSV', 'TCGplayer']));
  expect(seen['preview']).toEqual(expect.arrayContaining(['Back', 'Fix name']));
  expect(seen['done']).toEqual(expect.arrayContaining(['Undo import', 'Done']));
  expect(small).toEqual([]);
});

test('no text in the export dialog is below 12 px', async ({ page, context }) => {
  await openRoute(page, context, route);
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await page.getByRole('menuitem', { name: 'More formats…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Export collection' });
  await expect(dialog).toBeVisible();
  await settle(page);
  const sizes = await textSizes(dialog);
  expect(sizes.map((s) => s.text)).toEqual(
    expect.arrayContaining(['Export collection', 'Download']),
  );
  expect(sizes.filter((s) => s.px < FONT_MIN)).toEqual([]);
});
