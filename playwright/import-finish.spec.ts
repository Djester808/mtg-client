import type { Locator, Page, Route } from '@playwright/test';
import {
  capture,
  expect,
  fonts,
  noCutText,
  noHorizontalScroll,
  noSmallText,
  openDialog,
  openScreen,
  resize,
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
const pick = (line: number) =>
  row(line, 'Lightning Bolt', 'foil', {
    status: 'ambiguous',
    reason: 'Choose which printing. Finish not given; counted as foil.',
    candidates: [
      printing('Lightning Bolt', 'm11', '149', 'Magic 2011'),
      printing('Lightning Bolt', 'clb', '187', "Commander Legends: Battle for Baldur's Gate"),
    ],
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

/** The reader can press it: inside the sheet's scrolling body, with nothing drawn over it. */
async function expectReachable(control: Locator) {
  await expect
    .poll(() =>
      control.evaluate((button) => {
        const box = button.getBoundingClientRect();
        const body = button.closest('.import-body')!.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return box.top >= body.top && box.bottom <= body.bottom + 1 && button.contains(hit);
      }),
    )
    .toBe(true);
}

/**
 * Refuses a commit as the API does (MtgEngine#1023): every line after the first, listed by its
 * place in the request (500 at most), with the total and the sentence of CollectionImportService.
 */
async function refuseLines(page: Page, refused: number) {
  await page.route(/\/api\/collections\/[^/]+\/import$/, (route) => {
    const lines: { scryfallId: string; finish: string }[] = route.request().postDataJSON().lines;
    // The sentence names the first refused line, which the tests below make a regular Wastes.
    const sentence = "Wastes (CMM 1056) doesn't come in nonfoil.";
    return answer(
      route,
      {
        title: 'Invalid request',
        status: 400,
        detail: refused === 1 ? sentence : `${refused} lines can't be imported. First: ${sentence}`,
        refusedLines: lines.slice(1, 501).map((line, i) => ({
          index: i + 1,
          scryfallId: line.scryfallId,
          finish: line.finish,
          finishes: ['nonfoil'],
        })),
        refusedLineCount: refused,
      },
      400,
    );
  });
}

/** Refuses the first commit as {@link refuseLines} does, one more past 500, then saves. */
async function refuseThenSave(page: Page, refused: number) {
  const sent: string[][] = [];
  await page.route(/\/api\/collections\/[^/]+\/import$/, (route) => {
    const lines: { scryfallId: string; finish: string }[] = route.request().postDataJSON().lines;
    sent.push(lines.map((line) => line.scryfallId));
    const list = (from: number, count: number) =>
      lines.slice(from, from + count).map((line, i) => ({
        index: from + i,
        scryfallId: line.scryfallId,
        finish: line.finish,
        finishes: ['foil'],
      }));
    const refusal =
      sent.length === 1
        ? { refusedLines: list(1, 500), refusedLineCount: refused }
        : refused > 500 && sent.length === 2
          ? { refusedLines: list(1, 1), refusedLineCount: 1 }
          : null;
    return refusal
      ? answer(route, { status: 400, detail: 'Refused.', ...refusal }, 400)
      : answer(route, { created: 1, updated: 0, unchanged: 0, copies: 1 });
  });
  return sent;
}

/**
 * The footer leaves a tap target's height of the list between itself and the header, and with
 * `rows` part of a row that tall shows in it.
 */
async function expectRoomAboveFooter(page: Page, where: string, rows: boolean) {
  const shown = await page.locator('.import-body').evaluate((body) => {
    const box = body.getBoundingClientRect();
    const rows = Array.from(body.querySelectorAll('.import-row'), (row) => {
      const r = row.getBoundingClientRect();
      return Math.max(0, Math.min(r.bottom, box.bottom) - Math.max(r.top, box.top));
    });
    return { body: Math.round(box.height), row: Math.round(Math.max(0, ...rows)) };
  });
  expect
    .soft(
      rows ? shown.row : shown.body,
      `${where}: rows above the footer (${JSON.stringify(shown)})`,
    )
    .toBeGreaterThanOrEqual(44);
}

/** A label may break between words, never inside one ("M11 / #14 / 9"). */
async function wholeWords(label: Locator) {
  const lines = await label.evaluate((el) => {
    const text = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const found: { word: string; lines: number }[] = [];
    for (let node = text.nextNode(); node; node = text.nextNode())
      for (const match of Array.from(node.textContent!.matchAll(/\S+/g))) {
        const range = document.createRange();
        range.setStart(node, match.index!);
        range.setEnd(node, match.index! + match[0].length);
        found.push({ word: match[0], lines: range.getClientRects().length });
      }
    return found;
  });
  expect(lines.length).toBeGreaterThan(0);
  expect.soft(lines.filter((word) => word.lines > 1)).toEqual([]);
}

/** Refuses every commit with the server's words for one printing and finish. */
async function refuseCommit(page: Page, detail: string) {
  const sent: unknown[][] = [];
  await page.route(/\/api\/collections\/[^/]+\/import$/, (route) => {
    sent.push(route.request().postDataJSON().lines);
    return answer(route, { status: 400, detail }, 400);
  });
  return sent;
}

test.beforeEach(async ({ page, context }, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name));
  await fonts(page, 'dejavu');
  await openScreen(page, context, 'binder');
});

test('Find card retries a failed printing lookup without losing the name', async ({ page }) => {
  const dialog = await openImport(page, [bolt], 1);
  const oracleId = '4457ed35-7c10-48c8-9776-456485fdf070';
  const name = 'Lightning Bolt';
  const detail = "Printings didn't load. Try again.";
  await page.route('**/api/cards/by-name*', (route) => {
    expect(new URL(route.request().url()).searchParams.get('name')).toBe(name);
    return answer(route, { name, oracleId, cardId: oracleId });
  });
  await page.route('**/api/collections/*/rows', (route) => {
    expect(route.request().postDataJSON()).toEqual([oracleId]);
    return answer(route, []);
  });
  const path = '**/api/cards/' + oracleId + '/printings';
  await page.route(path, (route) =>
    answer(route, [
      {
        scryfallId: 'e768c957-3a1f-42f5-853a-96942f645df5',
        setCode: 'm11',
        setName: 'Magic 2011',
        collectorNumber: '149',
        finishes: ['nonfoil', 'foil'],
      },
    ]),
  );
  await page.route(path, (route) => answer(route, { status: 502, detail }, 502), { times: 1 });
  await dialog.getByRole('button', { name: 'Fix Lightnig Bolt' }).click();
  const field = dialog.getByLabel('Card name');
  await field.fill(name);
  const find = dialog.getByRole('button', { name: 'Find card' });
  await find.press('Enter');
  const row = dialog.locator('[data-line="5"]');
  await expect(row.getByRole('alert')).toHaveText(detail);
  await expect(field).toHaveValue(name);
  await expect(find).toBeFocused();
  await find.press('Enter');
  await expect(row).toContainText('Matched to Lightning Bolt.');
  await expect(row.getByRole('alert')).toHaveCount(0);
});

for (const scale of [1, 2] as const) {
  const at = `at ${scale * 100}% text`;

  test(`Import names each assumed finish ${at}`, async ({ page }) => {
    const dialog = await openImport(
      page,
      [solRing, wastes, omo, longName, bolt, bad, pick(7)],
      scale,
    );
    const summary = dialog.locator('.import-summary');
    await expect(summary).toHaveText(
      'Text list. 4 rows ready (4 cards). No finish given: 2 regular, 1 foil, 1 etched. Import replaces the count of each listed finish. Skipped: 1 needs a printing, 1 not found, 1 bad.',
    );
    await expect(dialog).not.toContainText('nonfoil');
    await capture(page, `summary-${scale}`);
    await fits(page, 'on the preview');

    const unmatched = dialog.locator('[data-line="5"]');
    await expect(unmatched).toContainText('No card has this name. Fix it, or it is skipped.');
    await expect(unmatched).not.toContainText('counted as');
    await unmatched.scrollIntoViewIfNeeded();
    await capture(page, `unmatched-${scale}`);

    await dialog.getByRole('button', { name: 'Fix Lightnig Bolt' }).click();
    await dialog.getByRole('button', { name: 'Find card' }).click();
    await unmatched.getByRole('combobox').click();
    const option = page.getByText('SLD #84 · Secret Lair Drop · counts as foil');
    await expect(option).toBeVisible();
    await capture(page, `picker-${scale}`);
    await option.click();
    await expect(page.locator('.asm-menu')).toHaveCount(0);
    await expect(unmatched).toContainText(
      'Matched to Lightning Bolt. Finish not given; counted as foil.',
    );
    await expect(summary).toContainText('5 rows ready (5 cards).');
    await expect(summary).toContainText('2 regular, 2 foil, 1 etched.');
    await dialog.getByText('Matched to Lightning Bolt').scrollIntoViewIfNeeded();
    await capture(page, `matched-${scale}`);
    await fits(page, 'after Fix name');
  });

  test(`Import takes the reader to a refused row ${at}`, async ({ page }) => {
    const rows = Array.from({ length: 300 }, (_, i) =>
      i === 249
        ? { ...longName, line: 250, match: printing(LONG, 'und', '250', 'Unsanctioned') }
        : { ...wastes, line: i + 1 },
    );
    const sent = await refuseCommit(page, `${LONG} (UND 250) doesn't come in nonfoil.`);
    const dialog = await openImport(page, rows, scale);
    await expect(dialog.locator('.import-summary')).toContainText('No finish given: 300 regular.');
    await dialog.getByRole('button', { name: 'Import 300 cards' }).click();

    const refused = dialog.locator('[data-line="250"]');
    await expect(refused).toBeFocused();
    await expect(refused).toContainText("Doesn't come in regular. Leave it out, or fix the file.");
    await expect(refused).not.toContainText('counted as');
    await expect(dialog.getByRole('alert')).toHaveText('Nothing imported. See line 250.');
    const leave = refused.getByRole('button', { name: /^Leave out line 250,/ });
    await expectReachable(leave);
    await expect(dialog).not.toContainText('nonfoil');
    await capture(page, `refused-${scale}`);
    await fits(page, 'on a refused row');

    // Keyboard only: the row's action is the next stop, and Enter leaves the row out.
    await page.keyboard.press('Tab');
    await expect(leave).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(refused).toHaveCount(0);
    await expect(dialog.locator('.import-summary')).toBeFocused();
    await expect(dialog.locator('.import-summary')).toContainText('Skipped: 1 left out.');
    await expect(dialog.getByRole('button', { name: 'Import 299 cards' })).toBeEnabled();
    await capture(page, `left-out-${scale}`);
    expect(sent.map((lines) => lines.length)).toEqual([300]);
  });

  test(`Import keeps the footer short when 300 rows are refused ${at}`, async ({ page }) => {
    const rows = Array.from({ length: 300 }, (_, i) => ({ ...wastes, line: i + 1 }));
    await refuseCommit(page, `Wastes (CMM 1056) doesn't come in nonfoil.`);
    const dialog = await openImport(page, rows, scale);
    await dialog.getByRole('button', { name: 'Import 300 cards' }).click();

    await expect(dialog.getByRole('alert')).toHaveText(
      'Nothing imported. 300 rows need a change, from line 1.',
    );
    const first = dialog.locator('[data-line="1"]');
    await expect(first).toBeFocused();
    await expectReachable(first.getByRole('button'));
    await expect(dialog.getByRole('button', { name: 'Back' })).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByRole('button', { name: 'Import 300 cards' })).toBeInViewport({
      ratio: 1,
    });
    await capture(page, `refused-300-${scale}`);
    await fits(page, 'with 300 refused rows');
  });

  test(`Import counts down the refused rows as they are left out ${at}`, async ({ page }) => {
    const rows = [2, 4, 5].map((line) => ({ ...wastes, line }));
    await refuseCommit(page, `Wastes (CMM 1056) doesn't come in nonfoil.`);
    const dialog = await openImport(page, [...rows, { ...solRing, line: 3 }], scale);
    await dialog.getByRole('button', { name: 'Import 4 cards' }).click();
    const footer = dialog.getByRole('alert');
    const leave = (line: number) =>
      dialog.locator(`[data-line="${line}"]`).getByRole('button', { name: /^Leave out/ });

    await expect(footer).toHaveText('Nothing imported. 3 rows need a change, from line 2.');
    await leave(2).click();
    await expect(dialog.locator('[data-line="4"]')).toBeFocused();
    await expect(footer).toHaveText('Nothing imported. 2 rows need a change, from line 4.');
    await expectReachable(leave(4));
    await capture(page, `two-left-${scale}`);
    await leave(4).click();
    await expect(dialog.locator('[data-line="5"]')).toBeFocused();
    await expect(footer).toHaveText('Nothing imported. See line 5.');
    await expectReachable(leave(5));
    await leave(5).click();
    await expect(dialog.locator('.import-summary')).toBeFocused();
    await expect(dialog.locator('.import-summary')).toContainText('Skipped: 3 left out.');
    await expect(footer).toHaveCount(0);
  });

  test(`Import asks for another file when the only row is left out ${at}`, async ({ page }) => {
    await refuseCommit(page, `Wastes (CMM 1056) doesn't come in nonfoil.`);
    const dialog = await openImport(page, [wastes], scale);
    await dialog.getByRole('button', { name: 'Import 1 card' }).click();
    await dialog
      .locator('[data-line="2"]')
      .getByRole('button', { name: /^Leave out/ })
      .click();

    await expect(dialog.locator('.import-footnote')).toHaveText(
      'Nothing to import. Go back and pick another file.',
    );
    await expect(dialog.locator('.import-summary')).toHaveText('Text list. Skipped: 1 left out.');
    await expect(dialog.locator('.import-summary')).toBeFocused();
    await capture(page, `nothing-left-${scale}`);
    await fits(page, 'with nothing left');
  });

  test(`Import keeps the other refused picks as one is settled ${at}`, async ({ page }) => {
    await refuseCommit(page, `Lightning Bolt (M11 149) doesn't come in foil.`);
    const dialog = await openImport(page, [pick(7), pick(8), pick(9)], scale);
    const atLine = (line: number) => dialog.locator(`[data-line="${line}"]`);
    const choose = async (line: number, set: RegExp) => {
      await atLine(line).getByRole('combobox').click();
      await page.locator('.asm-menu').getByText(set).click();
      await expect(page.locator('.asm-menu')).toHaveCount(0);
    };
    for (const line of [7, 8, 9]) await choose(line, /Magic 2011/);
    await dialog.getByRole('button', { name: 'Import 3 cards' }).click();
    const footer = dialog.getByRole('alert');
    await expect(footer).toHaveText('Nothing imported. 3 rows need a change, from line 7.');
    await expect(atLine(7)).toContainText(
      "Doesn't come in foil. Choose another printing or skip it.",
    );
    await expect(atLine(7)).not.toContainText('counted as');
    await capture(page, `refused-picks-${scale}`);
    await fits(page, 'on refused picks');
    await wholeWords(atLine(7).locator('.asm-label'));
    await expectReachable(atLine(7).getByRole('button', { name: 'Skip Lightning Bolt' }));
    if (page.viewportSize()!.width === 375) {
      await page.setViewportSize({ width: 320, height: 568 });
      await wholeWords(atLine(7).locator('.asm-label'));
      const skip = atLine(7).getByRole('button', { name: 'Skip Lightning Bolt' });
      await skip.scrollIntoViewIfNeeded();
      await expectReachable(skip);
      await capture(page, `refused-picks-320-${scale}`);
      await page.setViewportSize({ width: 375, height: 667 });
    }

    await atLine(7).getByRole('button', { name: 'Skip Lightning Bolt' }).click();
    await expect(atLine(8)).toBeFocused();
    await expect(footer).toHaveText('Nothing imported. 2 rows need a change, from line 8.');
    await choose(8, /Commander Legends/);
    await expect(atLine(9)).toBeFocused();
    await expect(footer).toHaveText('Nothing imported. See line 9.');
    await capture(page, `one-pick-left-${scale}`);
    await choose(9, /Commander Legends/);
    await expect(dialog.locator('.import-summary')).toBeFocused();
    await expect(footer).toHaveCount(0);
  });

  test(`Import says one ready row counts as its finish ${at}`, async ({ page }) => {
    const dialog = await openImport(page, [solRing], scale);
    await expect(dialog.locator('.import-summary')).toContainText('No finish given: 1 foil.');
    await capture(page, `one-row-${scale}`);
  });

  for (const refused of [1, 6, 501]) {
    test(`Import marks ${refused} refused rows from one answer ${at}`, async ({ page }) => {
      test.slow();
      const kinds = [wastes, omo, longName, solRing];
      const rows = [
        { ...wastes, line: 1 },
        ...Array.from({ length: refused }, (_, i) => ({ ...kinds[i % 4], line: i + 2 })),
      ];
      await refuseLines(page, refused);
      const dialog = await openImport(page, rows, scale);
      await dialog.getByRole('button', { name: `Import ${refused + 1} cards` }).click();
      const footer = dialog.getByRole('alert');
      await expect(footer).toBeVisible();
      await capture(page, `listed-${refused}-${scale}`);

      const listed = Math.min(refused, 500);
      await expect(footer).toHaveText(
        refused === 1
          ? 'Nothing imported. See line 2.'
          : refused === 6
            ? 'Nothing imported. 6 rows need a change, from line 2.'
            : 'Nothing imported. 500 of 501 rows marked.',
      );
      const marked = dialog.locator('.import-row.is-refused');
      await expect(marked).toHaveCount(listed);
      const words = ['regular', 'etched', 'regular', 'foil'];
      const reasons = await marked.locator('.import-row-error').allTextContents();
      expect(reasons.map((reason) => reason.trim())).toEqual(
        Array.from(
          { length: listed },
          (_, i) => `Doesn't come in ${words[i % 4]}. Leave it out, or fix the file.`,
        ),
      );
      const first = dialog.locator('[data-line="2"]');
      await expect(first).toBeFocused();
      await expectReachable(first.getByRole('button'));
      await expect(dialog.locator('[data-line="1"]')).not.toHaveClass(/is-refused/);
      await expect(dialog.getByRole('button', { name: 'Back' })).toBeInViewport({ ratio: 1 });
      await noHorizontalScroll(page, `with ${refused} refused rows`);
      if (refused < 501) await fits(page, `with ${refused} refused rows`);

      // The last marked row, then one fewer on the footer once it is left out.
      const last = marked.last();
      await last.getByRole('button').scrollIntoViewIfNeeded();
      await expectReachable(last.getByRole('button'));
      await capture(page, `listed-${refused}-last-${scale}`);
      if (refused === 6) {
        await last.getByRole('button').click();
        await expect(footer).toHaveText('Nothing imported. 5 rows need a change, from line 2.');
        await expect(first).toBeFocused();
      }
    });
  }

  // MtgEngine#1048: a refused file is imported with no row touched, by keyboard only.
  for (const refused of [6, 501]) {
    test(`Import leaves out ${refused} refused rows from the footer ${at}`, async ({ page }) => {
      test.slow();
      const rows = Array.from({ length: refused + 1 }, (_, i) => ({ ...wastes, line: i + 1 }));
      const sent = await refuseThenSave(page, refused);
      const dialog = await openImport(page, rows, scale);
      const footer = dialog.locator('.import-actions');
      const bulk = dialog.locator('.import-bulk');
      await dialog.getByRole('button', { name: `Import ${refused + 1} cards` }).click();
      await expect(dialog.locator('[data-line="2"]')).toBeFocused();
      const taken = Math.min(refused, 500);
      await expect(bulk).toHaveText(`Leave out ${taken}`);

      const sizes =
        page.viewportSize()!.width === 375
          ? [
              { width: 375, height: 667 },
              { width: 320, height: 568 },
              { width: 667, height: 375 },
              { width: 844, height: 390 },
            ]
          : [{ width: 1280, height: 800 }];
      const fitsAt = async (state: string) => {
        for (const size of sizes) {
          await resize(page, size);
          const where = `${state} ${size.width}x${size.height}`;
          // After the press the rows are gone, so what must stay is the room for them.
          await expectRoomAboveFooter(page, where, state === 'bulk');
          await capture(page, `${state}-${refused}-${size.width}x${size.height}-${scale}`);
          await expect(bulk, where).toBeInViewport({ ratio: 1 });
          await noHorizontalScroll(page, where);
          await noCutText(page, '.import-actions', { where });
          await noSmallText(page, '.import-actions', { where });
          if (size.width === 320 && scale === 2) {
            // However the other two wrap, the block's edges line up (MtgEngine#1070).
            const [first, ...rest] = await footer.locator('button').evaluateAll((all) =>
              all.map((b) => {
                const r = b.getBoundingClientRect();
                return [Math.round(r.left), Math.round(r.right)];
              }),
            );
            expect(
              [Math.min(...rest.map((r) => r[0])), Math.max(...rest.map((r) => r[1]))],
              `${where}: the buttons under the first`,
            ).toEqual(first);
          }
          // MtgEngine#1070: on a phone on its side the three share one row, and on the
          // narrowest phone Import stays one line high. The 6-row labels are short enough to do
          // both with or without their noun, so only the 501-row case can fail these two.
          if (size.width > 640 && size.width < 900 && scale === 2 && state === 'bulk') {
            const tops = await footer
              .locator('button')
              .evaluateAll((all) => all.map((b) => Math.round(b.getBoundingClientRect().top)));
            expect(tops, `${where}: one row of buttons`).toEqual(Array(3).fill(tops[0]));
          }
          if (size.width === 320 && scale === 2) {
            const box = (await footer.locator('.import-primary').boundingBox())!;
            expect(Math.round(box.height), `${where}: Import's height`).toBe(44);
          }
          // The noun is out of sight only where the full label would cost a row: beside the bulk
          // button on a phone on its side, with a three-digit count.
          if (scale === 2) {
            const noun = (await footer.locator('.import-noun').boundingBox())!;
            expect(noun.width <= 1, `${where}: noun hidden`).toBe(
              state === 'bulk' && refused > 6 && size.width > 640 && size.width < 900,
            );
          }
          if (size.width === 1280) {
            // As wide as its words: what is left beside them is the padding and border.
            const spare = await bulk.evaluate((button) => {
              const words = document.createRange();
              words.selectNodeContents(button);
              return button.getBoundingClientRect().width - words.getBoundingClientRect().width;
            });
            expect(spare, `${where}: space beside the label`).toBeLessThan(48);
          }
        }
        await resize(page, sizes[0]);
      };
      await fitsAt('bulk');

      // Back from the marked row, past the top of the sheet, to the footer's button.
      for (let press = 0; press < 12; press++) {
        if (await bulk.evaluate((button) => button === document.activeElement)) break;
        await page.keyboard.press('Shift+Tab');
      }
      await expect(bulk).toBeFocused();
      const before = (await bulk.boundingBox())!;
      await page.keyboard.press('Enter');

      await expect(bulk).toHaveText('Undo');
      await expect(bulk).toBeFocused();
      const note = `Left out ${taken} rows.${refused > 500 ? ' More may follow.' : ''}`;
      await expect(footer.getByRole('status')).toHaveText(note);
      await expect(dialog.locator('.import-row.is-refused')).toHaveCount(0);
      expect(sent).toHaveLength(1);
      // At a desktop the sheet's own width holds the button still as it turns into Undo.
      if (page.viewportSize()!.width === 1280)
        expect((await bulk.boundingBox())!.x + (await bulk.boundingBox())!.width).toBeCloseTo(
          before.x + before.width,
          0,
        );
      await fitsAt('undo');

      await page.keyboard.press('Enter');
      await expect(dialog.locator('.import-row.is-refused')).toHaveCount(taken);
      await expect(bulk).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(bulk).toHaveText('Undo');

      // On to Import, still with no row touched.
      const primary = footer.locator('.import-primary');
      const send = async () => {
        for (let press = 0; press < 3; press++) {
          if (await primary.evaluate((button) => button === document.activeElement)) break;
          await page.keyboard.press('Tab');
        }
        await expect(primary).toBeFocused();
        await page.keyboard.press('Enter');
      };
      await send();
      if (refused > 500) {
        await expect(bulk).toHaveText('Leave out 1 row');
        await page.keyboard.press('Shift+Tab');
        for (let press = 0; press < 12; press++) {
          if (await bulk.evaluate((button) => button === document.activeElement)) break;
          await page.keyboard.press('Shift+Tab');
        }
        await page.keyboard.press('Enter');
        await send();
      }
      await expect(dialog.getByRole('button', { name: 'Done' })).toBeVisible();
      await capture(page, `done-${refused}-${scale}`);
      await expect(bulk).toHaveCount(0);
      await expect(footer.getByRole('status')).toHaveText('');
      // Only the good row is left, and it was never left out.
      expect(sent.at(-1)).toEqual(['cmm-1056']);
      expect(sent.map((lines) => lines.length)).toEqual(
        refused > 500 ? [502, 2, 1] : [refused + 1, 1],
      );
    });
  }

  test(`Import shows its rows are off while it sends ${at}`, async ({ page }) => {
    let finish!: () => Promise<void>;
    await page.route(/\/api\/collections\/[^/]+\/import$/, (route) => {
      finish = () => answer(route, { status: 500, detail: 'Broke.' }, 500);
    });
    const dialog = await openImport(page, [wastes, bolt, pick(7)], scale);
    const picked = dialog.locator('[data-line="7"]');
    await picked.getByRole('combobox').click();
    await page
      .locator('.asm-menu')
      .getByText(/Magic 2011/)
      .click();
    await expect(page.locator('.asm-menu')).toHaveCount(0);
    const groups = dialog.locator('.import-group ul');
    const primary = dialog.locator('.import-primary');
    await primary.focus();
    await page.keyboard.press('Enter');
    await expect(primary).toHaveAttribute('aria-disabled', 'true');
    await expect(groups.nth(1)).toHaveCSS('opacity', '0.45');
    await capture(page, `sending-${scale}`);
    // Tab and Shift+Tab stay inside the sheet while everything else in it is off.
    for (const key of ['Tab', 'Shift+Tab']) {
      await primary.focus();
      for (let press = 0; press < 6; press++) {
        await page.keyboard.press(key);
        const at = await dialog.evaluate((sheet) =>
          sheet.contains(document.activeElement) ? 'sheet' : document.activeElement!.outerHTML,
        );
        expect(at, `${key} ${press + 1}`).toBe('sheet');
      }
    }
    await primary.focus();
    await finish();
    await expect(dialog.getByRole('alert')).toHaveText('Broke.');
    await expect(primary).toBeFocused();
    await expect(groups.nth(1)).toHaveCSS('opacity', '1');
  });
}
