import type { Page, Route } from '@playwright/test';
import {
  capture,
  expect,
  fonts,
  noCutText,
  noHorizontalScroll,
  noSmallText,
  openDialog,
  openScreen,
  test,
  textScale,
  type TextScale,
} from './support/kit';

// Import and finishes (MtgEngine#998): what the reader sees of an assumed finish, of "Fix name"
// and of a refused commit. Answers have the shape and words of CollectionImportService.

const LONG =
  'Our Market Research Shows That Players Like Really Long Card Names So We Made this Card to Have the Absolute Longest Card Name Ever Elemental';

const printing = (name: string, set: string, number: string, setName: string) => ({
  scryfallId: `${set}-${number}`,
  oracleId: `oracle-${name}`,
  name,
  setCode: set,
  setName,
  collectorNumber: number,
  imageUriSmall: null,
  owned: { nonfoil: 0, foil: 0, etched: 0 },
});

type Printing = ReturnType<typeof printing>;

const row = (line: number, name: string, finish: string, over: object = {}) => ({
  line,
  status: 'matched',
  reason: `Finish not given; counted as ${finish === 'nonfoil' ? 'regular' : finish}.`,
  name,
  setCode: null,
  collectorNumber: null,
  finish,
  quantity: 1,
  language: 'en',
  condition: null,
  oracleId: `oracle-${name}`,
  match: null as Printing | null,
  candidates: [] as Printing[],
  board: 'main',
  purchasePrice: null,
  currency: null,
  tags: null,
  notes: null,
  location: null,
  finishAssumed: true,
  ...over,
});

const solRing = row(1, 'Sol Ring', 'foil', {
  match: printing('Sol Ring', 'pfdn', '1', 'Foundations Promos'),
});
const wastes = row(2, 'Wastes', 'nonfoil', {
  match: printing('Wastes', 'cmm', '1056', 'Commander Masters'),
});
const omo = row(3, 'Omo, Queen of Vesuva', 'etched', {
  match: printing('Omo, Queen of Vesuva', 'm3c', '149', 'Modern Horizons 3 Commander'),
});
const longName = row(4, LONG, 'nonfoil', { match: printing(LONG, 'und', '1', 'Unsanctioned') });
const bolt = row(5, 'Lightnig Bolt', 'nonfoil', {
  status: 'unmatched',
  reason: 'No card has this name. Finish not given; counted as regular.',
  oracleId: null,
});
const bad = row(6, 'Sol Ring', 'nonfoil', {
  status: 'invalid',
  reason: "This printing doesn't come in nonfoil.",
  oracleId: null,
  finishAssumed: false,
});

const answer = (route: Route, body: unknown, status = 200) =>
  route.fulfill({
    status,
    contentType: status === 200 ? 'application/json' : 'application/problem+json',
    body: JSON.stringify(body),
  });

async function openImport(page: Page, rows: object[], scale: TextScale) {
  await page.route(/\/api\/collections\/[^/]+\/import\/preview/, (route) =>
    answer(route, {
      source: 'text',
      matched: rows.length,
      ambiguous: 0,
      unmatched: 0,
      invalid: 0,
      rows,
      newLocations: [],
    }),
  );
  await page.route(/\/api\/cards\/by-name/, (route) =>
    answer(route, { oracleId: 'bolt', name: 'Lightning Bolt' }),
  );
  await page.route(/\/api\/cards\/bolt\/printings/, (route) =>
    answer(route, [
      {
        scryfallId: 'sld-84',
        setCode: 'sld',
        setName: 'Secret Lair Drop',
        collectorNumber: '84',
        finishes: ['foil'],
      },
      {
        scryfallId: 'm11-149',
        setCode: 'm11',
        setName: 'Magic 2011',
        collectorNumber: '149',
        finishes: ['nonfoil', 'foil'],
      },
    ]),
  );
  const dialog = await openDialog(page, 'Import cards');
  await textScale(page, scale);
  await dialog
    .locator('input[type=file]')
    .setInputFiles({ name: 'list.txt', mimeType: 'text/plain', buffer: Buffer.from('1 Sol Ring') });
  await dialog.getByRole('button', { name: 'Preview import' }).click();
  await expect(dialog.locator('.import-summary')).toBeVisible();
  return dialog;
}

async function fits(page: Page, where: string) {
  await noHorizontalScroll(page, where);
  await noCutText(page, '.import-sheet', { where });
  await noSmallText(page, '.import-sheet', { where });
}

test.beforeEach(async ({ page, context }, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name));
  await fonts(page, 'dejavu');
  await openScreen(page, context, 'binder');
});

for (const scale of [1, 2] as const) {
  test(`Import names each assumed finish at ${scale * 100}% text`, async ({ page }, info) => {
    test.skip(scale === 2 && info.project.name !== 'se-375');
    const dialog = await openImport(page, [solRing, wastes, omo, longName, bolt, bad], scale);
    const summary = dialog.locator('.import-summary');
    await expect(summary).toContainText(
      'Ready rows with no finish count as: 2 regular, 1 foil, 1 etched.',
    );
    await expect(dialog).not.toContainText('nonfoil');
    await capture(page, `summary-${scale}`);
    await fits(page, 'on the preview');

    await dialog.getByRole('button', { name: 'Fix Lightnig Bolt' }).click();
    await dialog.getByRole('button', { name: 'Find card' }).click();
    await dialog.getByRole('combobox', { name: /^Printing/ }).click();
    const option = page.getByText('SLD #84 · Secret Lair Drop · counts as foil');
    await expect(option).toBeVisible();
    await capture(page, `picker-${scale}`);
    await option.click();
    await expect(page.locator('.asm-menu')).toHaveCount(0);
    await expect(dialog).toContainText(
      'Matched to Lightning Bolt. Finish not given; counted as foil.',
    );
    await expect(summary).toContainText('2 regular, 2 foil, 1 etched.');
    await dialog.getByText('Matched to Lightning Bolt').scrollIntoViewIfNeeded();
    await capture(page, `matched-${scale}`);
    await fits(page, 'after Fix name');
  });

  test(`Import takes the reader to a refused row at ${scale * 100}% text`, async ({
    page,
  }, info) => {
    test.skip(scale === 2 && info.project.name !== 'se-375');
    const rows = Array.from({ length: 300 }, (_, i) =>
      i === 249
        ? { ...longName, line: 250, match: printing(LONG, 'und', '250', 'Unsanctioned') }
        : { ...wastes, line: i + 1 },
    );
    const sent: { scryfallId: string }[][] = [];
    await page.route(/\/api\/collections\/[^/]+\/import$/, (route) => {
      sent.push(route.request().postDataJSON().lines);
      return answer(
        route,
        { status: 400, detail: `${LONG} (UND 250) doesn't come in nonfoil.` },
        400,
      );
    });
    const dialog = await openImport(page, rows, scale);
    await expect(dialog.locator('.import-summary')).toContainText(
      '300 ready rows with no finish count as regular.',
    );
    await dialog.getByRole('button', { name: 'Import 300 cards' }).click();

    const refused = dialog.locator('[data-line="250"]');
    await expect(refused).toBeFocused();
    await expect(refused).toBeInViewport();
    await expect(refused).toContainText(
      "This printing doesn't come in regular. Leave this row out, or correct the file and import it again.",
    );
    await expect(dialog.getByRole('alert')).toHaveText('Nothing was imported. See line 250.');
    // The reader sees what to do: inside the scrolling body, not under the pinned footer.
    await expect(refused.locator('.import-row-error')).toBeInViewport({ ratio: 1 });
    expect(
      await refused.evaluate((row) => {
        const message = row.querySelector('.import-row-error')!.getBoundingClientRect();
        const body = row.closest('.import-body')!.getBoundingClientRect();
        return message.top >= body.top && message.bottom <= body.bottom + 1;
      }),
    ).toBe(true);
    await expect(dialog).not.toContainText('nonfoil');
    await capture(page, `refused-${scale}`);
    await fits(page, 'on a refused row');

    // Keyboard only: the row's action is the next stop, and Enter leaves the row out.
    await page.keyboard.press('Tab');
    const leave = refused.getByRole('button', { name: /^Leave out line 250,/ });
    await expect(leave).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(refused).toHaveCount(0);
    await expect(dialog.locator('.import-summary')).toBeFocused();
    await expect(dialog.locator('.import-summary')).toContainText('1 row is left out.');
    await expect(dialog.getByRole('button', { name: 'Import 299 cards' })).toBeEnabled();
    expect(sent.map((lines) => lines.length)).toEqual([300]);
  });
}

test('Import says one ready row counts as its finish', async ({ page }) => {
  const dialog = await openImport(page, [solRing], 1);
  await expect(dialog.locator('.import-summary')).toContainText(
    '1 ready row with no finish counts as foil.',
  );
  await capture(page, 'one-row');
});
