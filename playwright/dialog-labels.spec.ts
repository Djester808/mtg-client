import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { noUnansweredApi, openRoute } from './support/open-route';
import { settle } from './support/settle';

// The dialog action buttons wear the control label (MtgEngine#469). `dialog-action-btn` drew
// its own label: the display face, 12 px, uppercase, tracked. Every other button in the app
// (`ctl-button`) is sentence case in the body face at `--ctl-font-size`, so one flow showed
// two button styles: Card details, then the picker's MOVE and CANCEL. The label type is read
// from the tokens in the page, never typed here, so a change to the control label moves both.
// Phone claims run on se-375, mouse claims on desktop-1280.

const BINDER = 'c0000000-0000-4000-8000-000000000001';
const FORUM_POST = 'f0000000-0000-4000-8000-000000000001';
const json = (body: string) => ({ contentType: 'application/json', body });
const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name), 'utf8');

interface Label {
  family: string;
  size: string;
  weight: string;
  transform: string;
  tracking: string;
}

test.beforeEach(async ({ page }, info) => {
  test.skip(
    !['se-375', 'desktop-1280'].includes(info.project.name),
    'one phone and one mouse width',
  );
  await page.route(`**/api/collections/${BINDER}/query`, (r) =>
    r.fulfill(json(fixture('collection-detail.json'))),
  );
  await page.route(`**/api/collections/${BINDER}/export/limits`, (r) => r.fulfill(json('[]')));
  await page.route('**/api/preferences', (r) => r.fulfill(json('{}')));
});

/** The control label the page's tokens define: what `ctl-button` draws. */
function controlLabel(page: Page): Promise<Label> {
  return page.evaluate(() => {
    const probe = document.createElement('button');
    probe.style.cssText =
      'font-family: var(--font-body); font-size: calc(var(--ctl-font-size) * var(--text-scale, 1));' +
      'font-weight: var(--ctl-font-weight); text-transform: none; letter-spacing: normal;';
    document.body.append(probe);
    const s = getComputedStyle(probe);
    const label = {
      family: s.fontFamily,
      size: s.fontSize,
      weight: s.fontWeight,
      transform: s.textTransform,
      tracking: s.letterSpacing,
    };
    probe.remove();
    return label;
  });
}

const labelOf = (el: Locator): Promise<Label> =>
  el.evaluate((n) => {
    const s = getComputedStyle(n);
    return {
      family: s.fontFamily,
      size: s.fontSize,
      weight: s.fontWeight,
      transform: s.textTransform,
      tracking: s.letterSpacing,
    };
  });

/** Every named button draws the control label: the same family, size, weight, case and tracking. */
async function expectControlLabel(page: Page, within: Locator, names: (string | RegExp)[]) {
  const want = await controlLabel(page);
  for (const name of names) {
    const button = within.getByRole('button', { name });
    await expect(button.first(), `${name} is on screen`).toBeVisible();
    expect(await labelOf(button.first()), `${name}`).toEqual(want);
  }
}

const binder = {
  id: 'collection-detail',
  path: `/collection/${BINDER}`,
  ready: '.card-wrap',
  signedIn: true,
};

test('the import sheet actions draw the control label', async ({ page, context }) => {
  await openRoute(page, context, binder);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Import cards' });
  await expect(sheet).toBeVisible();
  await settle(page);
  await expectControlLabel(page, sheet, ['Cancel', 'Preview import']);
});

test('the export dialog actions draw the control label', async ({ page, context }) => {
  await openRoute(page, context, binder);
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await page.getByRole('menuitem', { name: 'More formats…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Export collection' });
  await expect(dialog).toBeVisible();
  await settle(page);
  await expectControlLabel(page, dialog, ['Download']);
});

test('the collection picker actions draw the control label', async ({ page, context }) => {
  await openRoute(page, context, binder);
  await page.getByRole('button', { name: 'Select', exact: true }).click();
  await page.locator('.tile-select').first().click();
  await page.getByRole('button', { name: 'Move to…' }).click();
  // No dialog role yet (MtgEngine#467), so the picker is found by its element.
  const picker = page.locator('app-collection-picker-dialog');
  await expect(picker).toBeVisible();
  await settle(page);
  await expectControlLabel(page, picker, ['Cancel', /^(Move|Merge)/]);
});

test('the confirm dialog actions draw the control label', async ({ page, context }) => {
  await openRoute(page, context, {
    id: 'collection-list',
    path: '/collection',
    ready: '[aria-label^="Options for "]',
    signedIn: true,
  });
  await page.locator('[aria-label^="Options for "]').first().click();
  await page.getByRole('menuitem', { name: /Delete/ }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toBeVisible();
  await settle(page);
  await expectControlLabel(page, dialog, ['Cancel', 'Delete']);
});

test('the deck New and Import modals draw the control label', async ({ page, context }) => {
  await openRoute(page, context, {
    id: 'deck',
    path: '/deck',
    ready: '.deck-card',
    signedIn: true,
  });
  await page
    .getByRole('button', { name: /New Deck/ })
    .first()
    .click();
  const create = page.getByRole('dialog', { name: 'New Deck' });
  await expect(create).toBeVisible();
  await settle(page);
  await expectControlLabel(page, create, ['None', 'Commander']);
  await page.keyboard.press('Escape');
  await expect(create).toHaveCount(0);

  await page
    .getByRole('button', { name: /Import/ })
    .first()
    .click();
  const modal = page.getByRole('dialog', { name: 'Import Deck' });
  await expect(modal).toBeVisible();
  await settle(page);
  const tabs = modal.locator('.import-tab');
  expect(await tabs.count(), 'the import modal has its tabs').toBeGreaterThan(1);
  const want = await controlLabel(page);
  for (let i = 0; i < (await tabs.count()); i++) {
    expect(await labelOf(tabs.nth(i)), `import tab ${i}`).toEqual(want);
  }
});

/** A published deck with a sideboard, so the board tabs show, and a post another player wrote. */
function forumPost(): string {
  const deck = JSON.parse(fixture('deck-detail.json')) as {
    cards: { board: string; [k: string]: unknown }[];
  };
  const main = deck.cards.slice(0, 3).map((c) => ({ ...c, board: 'main' }));
  const side = deck.cards.slice(0, 1).map((c) => ({ ...c, id: `${c['id']}-side`, board: 'side' }));
  return JSON.stringify({
    id: FORUM_POST,
    deckId: 'd0000000-0000-4000-8000-000000000101',
    authorUsername: 'stax-enjoyer',
    deckName: 'Orb and Chill',
    deckCoverUri: null,
    deckFormat: 'commander',
    commanderOracleId: null,
    commanderImageUri: null,
    commanderName: null,
    description: 'Prison that actually wins.',
    colorIdentity: ['W', 'U'],
    publishedAt: '2026-06-12T18:00:00Z',
    updatedAt: '2026-06-12T18:00:00Z',
    cards: [...main, ...side],
    comments: [],
  });
}

test('the forum board tabs and the report dialog draw the control label', async ({
  page,
  context,
}) => {
  await page.route(`**/api/forum/${FORUM_POST}*`, (r) => r.fulfill(json(forumPost())));
  const api = await openRoute(page, context, {
    id: 'forum-post',
    path: `/forum/${FORUM_POST}`,
    ready: '.board-tab',
    signedIn: true,
  });
  const tabs = page.locator('.board-tab');
  expect(await tabs.count(), 'mainboard and sideboard tabs').toBe(2);
  const want = await controlLabel(page);
  for (let i = 0; i < 2; i++) expect(await labelOf(tabs.nth(i)), `board tab ${i}`).toEqual(want);

  await page.locator('app-content-menu button').first().click();
  await page.getByRole('menuitem', { name: /^Report/ }).click();
  const report = page.getByRole('dialog');
  await expect(report).toBeVisible();
  await settle(page);
  await expectControlLabel(page, report, ['Cancel', /^Send/]);
  noUnansweredApi(api);
});

// The sentence-case label is 14 px on a phone, and CI draws it in DejaVu Sans, about 18% wider
// than Segoe UI. Both two-up rows are checked at the 320 px floor in that face, so the test
// means the same on Windows and on the Linux runner.
test.describe('at 320 px in DejaVu Sans', () => {
  test.beforeEach(async ({ page }, info) => {
    test.skip(info.project.name !== 'se-375', 'a phone width');
    await page.setViewportSize({ width: 320, height: 568 });
  });

  const useDejaVu = (page: Page) =>
    page.evaluate(async () => {
      document.documentElement.style.setProperty('--font-body', "'DejaVu Sans'");
      await document.fonts.ready;
    });

  /** How many lines the button's label takes. */
  const labelLines = (button: Locator): Promise<number> =>
    button.evaluate((n) => {
      const range = document.createRange();
      range.selectNodeContents(n);
      const rows = Array.from(range.getClientRects()).filter((r) => r.width > 0);
      return new Set(rows.map((r) => Math.round(r.top))).size;
    });

  test('the import sheet keeps Cancel and Preview import on one line each', async ({
    page,
    context,
  }) => {
    await openRoute(page, context, binder);
    await useDejaVu(page);
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'Import cards' });
    await expect(sheet).toBeVisible();
    await settle(page);
    for (const name of ['Cancel', 'Preview import']) {
      expect(await labelLines(sheet.getByRole('button', { name })), name).toBe(1);
    }
  });

  test('the forum board tabs keep their counts on the label line', async ({ page, context }) => {
    await page.route(`**/api/forum/${FORUM_POST}*`, (r) => r.fulfill(json(forumPost())));
    await openRoute(page, context, {
      id: 'forum-post',
      path: `/forum/${FORUM_POST}`,
      ready: '.board-tab',
      signedIn: true,
    });
    await useDejaVu(page);
    const tabs = page.locator('.board-tab');
    for (let i = 0; i < (await tabs.count()); i++) {
      expect(await labelLines(tabs.nth(i)), await tabs.nth(i).innerText()).toBe(1);
    }
  });
});
