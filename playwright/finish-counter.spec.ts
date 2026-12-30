import type { BrowserContext, Locator, Page } from '@playwright/test';
import {
  BINDER,
  FOIL_ONLY,
  NONE,
  OLD_FRAME,
  ORACLE,
  PRINTINGS,
  serve,
  servePrintings,
  signetRow,
  strayButtons,
  type Counts,
  type Json,
  type Server,
} from './support/arcane-signet';
import {
  capture,
  expect,
  fonts,
  noClippedControls,
  noCutText,
  noHorizontalScroll,
  noOverlappingText,
  openRoute,
  routeFixtures,
  settle,
  sweep,
  test,
} from './support/kit';
import { expectAtLeastPx } from './support/min-size';

// The finish counter (MtgEngine#636) on the real collection card modal: one − N + row for each
// finish the binder holds, then one add row offering only the finishes the viewed printing
// comes in that are not held yet. It replaces the three add and three remove buttons that sat
// above and below the art. The card is Arcane Signet (support/arcane-signet.ts), in the four
// printings that cover every finish mix.

/** Opens the binder with Arcane Signet holding `counts`, and opens its card modal. */
async function openSignet(
  page: Page,
  context: BrowserContext,
  counts: Counts,
  extra: Partial<Server> = {},
  printings: Json[] = PRINTINGS,
): Promise<{ server: Server; counter: Locator }> {
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  const server: Server = { rows: [signetRow(counts)], writes: [], ...extra };
  await serve(page, server);
  // The real Scryfall art when capturing, so a capture shows the counter under a real card.
  await servePrintings(page, printings);
  await openRoute(page, context, {
    id: 'collection-detail',
    path: `/collection/${BINDER}`,
    ready: '.card-wrap',
    signedIn: true,
  });
  await page.locator('.card-wrap').first().locator('.card-open').press('Enter');
  const counter = page.locator('app-card-modal app-finish-counter');
  await expect(counter).toBeVisible();
  await settle(page);
  return { server, counter };
}

/** Each owned row as the reader sees it: its label and count. */
const rowsOf = (counter: Locator) =>
  counter
    .locator('.fc-row')
    .evaluateAll((rows) =>
      rows.map(
        (r) =>
          `${r.querySelector('.fc-label')!.textContent!.trim()} ${r.querySelector('.fc-num')!.textContent!.trim()}`,
      ),
    );

/** Views a printing, paging the strip forward until it is on screen (a phone shows fewer). */
const choosePrinting = async (page: Page, name: RegExp) => {
  const strip = page.locator('app-card-printings');
  const chip = strip.getByRole('list', { name: 'Printings' }).getByRole('button', { name });
  for (let i = 0; i < PRINTINGS.length && !(await chip.isVisible()); i++) {
    await strip.getByRole('button', { name: 'Next printings' }).click();
    await settle(page);
  }
  await chip.click();
  await settle(page);
};

test('one stepper per held finish clear of the art, then the add row', async ({
  page,
  context,
}, info) => {
  const { counter } = await openSignet(page, context, { ...NONE, quantity: 2, quantityFoil: 1 });
  expect(await rowsOf(counter)).toEqual(['Regular 2', '✦Foil 1']);
  const [art, box] = await Promise.all([
    page.locator('app-card-modal .modal-art').boundingBox(),
    counter.boundingBox(),
  ]);
  if (info.project.name === 'phone-landscape') {
    expect(box!.x).toBeGreaterThanOrEqual(art!.x + art!.width - 0.5);
    expect(box!.y).toBeLessThan(art!.y + art!.height);
  } else {
    expect(box!.y).toBeGreaterThanOrEqual(art!.y + art!.height - 0.5);
  }
  expect(await strayButtons(page.locator('app-card-modal .modal-art-col'))).toEqual([]);
  await expect(counter).toMatchAriaSnapshot(`
    - group "Regular":
      - button "Remove a regular copy"
      - status: Regular, 2 copies
      - button "Add a regular copy"
    - group "Foil":
      - button "Remove a foil copy"
      - status: Foil, 1 copy
      - button "Add a foil copy"
    - button "Add an etched copy"
  `);
  await capture(page, 'counter-old-frame');
  await capture(page, 'counter-old-frame-panel', page.locator('app-card-modal .modal-counter'));
});

test('the menu offers foil and etched; adding one gives it a row and moves focus to it', async ({
  page,
  context,
}) => {
  const { server, counter } = await openSignet(page, context, { ...NONE, quantity: 2 });
  const select = counter.getByRole('combobox', { name: 'Finish to add: Foil' });
  await select.click();
  const options = page.locator('.asm-menu [role=option]');
  await expect(options).toHaveText(['Foil', 'Etched']);
  await capture(page, 'add-menu-open');
  await options.filter({ hasText: 'Etched' }).click();
  await counter.getByRole('button', { name: 'Add an etched copy' }).click();
  await expect.poll(() => rowsOf(counter)).toEqual(['Regular 2', '◆Etched 1']);
  expect(server.writes).toEqual([
    {
      method: 'PUT',
      body: {
        quantity: 2,
        quantityFoil: 0,
        quantityEtched: 1,
        seen: { board: 'main', quantity: 2, quantityFoil: 0, quantityEtched: 0 },
      },
    },
  ]);
  await expect(counter.getByRole('button', { name: 'Add an etched copy' })).toBeFocused();
  // Only foil is left: no menu, the button names it.
  await expect(counter.getByRole('combobox')).toHaveCount(0);
  await expect(counter.locator('.fc-add')).toHaveText('Add foil');
  await capture(page, 'after-add-etched', page.locator('app-card-modal .modal-counter'));
});

test('− on the last copy of a finish takes its row away; on the card’s last copy, the row and an undo', async ({
  page,
  context,
}) => {
  const { server, counter } = await openSignet(page, context, {
    ...NONE,
    quantity: 1,
    quantityFoil: 1,
  });
  await counter.getByRole('button', { name: 'Remove a regular copy' }).click();
  await expect.poll(() => rowsOf(counter)).toEqual(['✦Foil 1']);
  await counter.getByRole('button', { name: 'Remove a foil copy' }).click();
  await expect(counter.locator('.fc-row')).toHaveCount(0);
  await expect(counter.locator('.fc-empty')).toHaveText('Not in this binder yet');
  expect(server.writes.map((w) => w.method)).toEqual(['PUT', 'DELETE']);
  // No confirm: the app's undo banner is the way back.
  await expect(page.locator('.collection-undo-banner')).toBeVisible();
  // The row that held focus is gone: focus goes to the add row's first control.
  // The choice made before (etched, the one finish left at the start) is still offered: kept.
  await expect(counter.getByRole('combobox', { name: 'Finish to add: Etched' })).toBeFocused();
  await capture(page, 'last-copy-removed');
});

const toast = (page: Page) => page.locator('app-toast-container .toast-stack[role=status] .toast');

for (const [status, verb] of [
  [409, 'Add'],
  [400, 'Remove'],
] as const) {
  test(`a step refused with ${status} puts the count back, says why and keeps focus`, async ({
    page,
    context,
  }) => {
    const { server, counter } = await openSignet(page, context, { ...NONE, quantity: 3 });
    server.refuseNext = status;
    const button = counter.getByRole('button', { name: `${verb} a regular copy` });
    await button.click();
    await expect(toast(page)).toContainText('This printing does not come in that.');
    await expect.poll(() => rowsOf(counter)).toEqual(['Regular 3']);
    // The live region reads the count put back (the digit drawn is hidden from it).
    await expect(counter.getByRole('status')).toMatchAriaSnapshot('- status: Regular, 3 copies');
    expect(server.rows[0]['quantity']).toBe(3);
    await expect(button).toBeFocused();
    if (status === 409) await capture(page, 'refused-rollback');
  });

  test(`a first copy refused with ${status} takes its row away, says why and returns focus to the add row`, async ({
    page,
    context,
  }) => {
    const { server, counter } = await openSignet(page, context, { ...NONE, quantity: 1 });
    // A first copy needs a printing the binder holds no row on.
    await choosePrinting(page, /^FDC #1,/i);
    server.refuseNext = status;
    await counter.locator('.fc-add').click();
    await expect(toast(page)).toContainText('This printing does not come in that.');
    await expect(counter.locator('.fc-row')).toHaveCount(0);
    await expect(counter.locator('.fc-empty')).toHaveText('Not in this binder yet');
    await expect(counter.getByRole('button', { name: 'Add a foil copy' })).toBeFocused();
    expect(server.rows).toHaveLength(1);
  });
}

test('a refused add of a new finish on a held row takes the row back and focus to the add row', async ({
  page,
  context,
}) => {
  const { server, counter } = await openSignet(page, context, { ...NONE, quantity: 2 });
  server.refuseNext = 400;
  await counter.getByRole('button', { name: 'Add a foil copy' }).click();
  await expect(toast(page)).toContainText('This printing does not come in that.');
  await expect.poll(() => rowsOf(counter)).toEqual(['Regular 2']);
  // The menu moved on to etched while foil was shown held, and keeps it: it is still offered.
  await expect(counter.getByRole('combobox', { name: 'Finish to add: Etched' })).toBeFocused();
});

test('undo after the card’s last copy brings its row and count back', async ({ page, context }) => {
  const { server, counter } = await openSignet(page, context, { ...NONE, quantityEtched: 1 });
  const before = structuredClone(server.rows);
  await page.route('**/api/collections/undo/undo-636', (r) => {
    server.rows = before;
    return r.fulfill({ status: 204 });
  });
  await counter.getByRole('button', { name: 'Remove an etched copy' }).click();
  await expect(counter.locator('.fc-row')).toHaveCount(0);
  await page.locator('.collection-undo-banner').getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => rowsOf(counter)).toEqual(['◆Etched 1']);
  await expect(counter.locator('.fc-empty')).toHaveCount(0);
});

test('a keyboard open rings the first phone header stop', async ({ page, context }, info) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 900, 'the name is a focus stop below $bp-nav');
  await openSignet(page, context, { ...NONE, quantity: 1 });
  const name = page.locator('app-card-modal .modal-drag-name');
  const sideways = info.project.name === 'phone-landscape';
  expect(await name.evaluate((el) => el.tabIndex)).toBe(sideways ? -1 : 0);
  const stop = sideways ? page.locator('app-card-modal .modal-title-btn') : name;
  await expect(stop).toBeFocused();
  const ring = await stop.evaluate((e) => {
    const s = getComputedStyle(e);
    return [e.matches(':focus-visible'), s.outlineStyle, s.outlineWidth, s.outlineOffset];
  });
  expect(ring).toEqual([true, 'solid', '2px', sideways ? '2px' : '-2px']);
});

test('a printing with no finishes list (an older cache) offers every finish', async ({
  page,
  context,
}) => {
  // JSON leaves an undefined field out: the printing arrives with no `finishes` at all.
  const { counter } = await openSignet(page, context, { ...NONE, quantity: 2 }, {}, [
    { ...OLD_FRAME, finishes: undefined },
    ...PRINTINGS.slice(1),
  ]);
  expect(await rowsOf(counter)).toEqual(['Regular 2']);
  await counter.getByRole('combobox', { name: 'Finish to add: Foil' }).click();
  await expect(page.locator('.asm-menu [role=option]')).toHaveText(['Foil', 'Etched']);
});

test('a nonfoil-only printing held in regular shows its row and no add row', async ({
  page,
  context,
}) => {
  const { counter } = await openSignet(page, context, { ...NONE, quantity: 4 }, {}, [
    { ...OLD_FRAME, finishes: ['nonfoil'] },
    ...PRINTINGS.slice(1),
  ]);
  expect(await rowsOf(counter)).toEqual(['Regular 4']);
  await expect(counter.locator('.fc-add-row')).toHaveCount(0);
  await expect(counter.locator('.fc-empty')).toHaveCount(0);
});

test('a foil-only printing offers foil alone; its first copy waits busy, then gets a row', async ({
  page,
  context,
}) => {
  let release!: () => void;
  const { server, counter } = await openSignet(
    page,
    context,
    { ...NONE, quantity: 1 },
    { holdAdds: new Promise<void>((done) => (release = done)) },
  );
  await choosePrinting(page, /^FDC #1,/i);
  await expect(counter.locator('.fc-row')).toHaveCount(0);
  await expect(counter.locator('.fc-add')).toHaveText('Add foil');
  await capture(page, 'foil-only-standard-frame');
  await counter.locator('.fc-add').click();
  const count = counter.locator('.fc-row[data-finish=foil] .fc-count');
  await expect(count).toHaveClass(/is-busy/);
  await expect(counter.getByRole('button', { name: 'Add a foil copy' })).toBeDisabled();
  await capture(page, 'first-copy-busy', page.locator('app-card-modal .modal-counter'));
  release();
  await expect(count).not.toHaveClass(/is-busy/);
  expect(await rowsOf(counter)).toEqual(['✦Foil 1']);
  expect(server.writes[0]).toEqual({
    method: 'POST',
    body: {
      oracleId: ORACLE,
      scryfallId: FOIL_ONLY.scryfallId,
      language: 'en',
      quantity: 0,
      quantityFoil: 1,
      quantityEtched: 0,
    },
  });
  await expect(counter.locator('.fc-add-row')).toHaveCount(0);
});

test('a regular-only standard-frame printing offers regular alone', async ({ page, context }) => {
  const { counter } = await openSignet(page, context, { ...NONE, quantityFoil: 1 });
  await choosePrinting(page, /^FDC #245,/i);
  await expect(counter.locator('.fc-add')).toHaveText('Add regular');
  await expect(counter.getByRole('combobox')).toHaveCount(0);
  await choosePrinting(page, /^M3C #283,/i);
  await expect(counter.getByRole('combobox', { name: 'Finish to add: Regular' })).toBeVisible();
  await capture(page, 'standard-frame');
});

test('offline, every counter control is disabled and says why', async ({ page, context }) => {
  const { counter } = await openSignet(page, context, { ...NONE, quantity: 2 });
  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  for (const button of await counter.locator('.fc-btn, .fc-add').all()) {
    await expect(button).toBeDisabled();
    await expect(button).toHaveAttribute('title', 'Needs a connection');
  }
  await capture(page, 'offline', page.locator('app-card-modal .modal-counter'));
  await context.setOffline(false);
});

const WIDTHS = [320, 375, { width: 667, height: 375 }, 1280, 1920];

for (const [state, counts] of [
  ['rows and menu', { ...NONE, quantity: 1234 }],
  ['three full rows', { quantity: 9999, quantityFoil: 9999, quantityEtched: 9999 }],
] as const) {
  test(`${state}: nothing clipped, cut or overlapping at every width and text size`, async ({
    page,
    context,
  }, info) => {
    test.setTimeout(240_000);
    const { counter } = await openSignet(page, context, counts);
    const touch = !!info.project.use.hasTouch;
    await sweep(page, {
      widths: WIDTHS,
      scales: [1, 1.6, 2],
      each: async ({ where, width, scale }) => {
        await counter.scrollIntoViewIfNeeded();
        await settle(page);
        await noClippedControls(page, 'app-card-modal .modal-counter', { where });
        await noCutText(page, 'app-card-modal .modal-counter', { where });
        await noOverlappingText(page, 'app-card-modal .modal-counter', { where });
        await noHorizontalScroll(page, where);
        // Every target meets the control height: 44 px on touch, 36 px with a mouse.
        const heights = await counter
          .locator('button')
          .evaluateAll((all) => all.map((b) => b.getBoundingClientRect().height));
        for (const h of heights) expectAtLeastPx(h, touch ? 44 : 36, where, true);
        // A finish name is one word on one line: never broken ("Regul / ar" at 320 px, 200 %).
        const lines = await counter.locator('.fc-label').evaluateAll((labels) =>
          labels.map((l) => {
            const range = document.createRange();
            range.selectNodeContents(l.lastChild!);
            const tops = new Set(Array.from(range.getClientRects(), (r) => Math.round(r.top)));
            return `${l.textContent!.trim()}: ${tops.size}`;
          }),
        );
        for (const line of lines) expect.soft(line, where).toMatch(/: 1$/);
        // Everything in the counter stays inside the modal's column.
        const [panel, inner] = await Promise.all([
          page.locator('app-card-modal .modal-counter').boundingBox(),
          counter.boundingBox(),
        ]);
        expect(inner!.x + inner!.width, where).toBeLessThanOrEqual(panel!.x + panel!.width + 0.5);
        await capture(
          page,
          `${state.replace(/ /g, '-')}-${width}-${(scale ?? 1) * 100}`,
          page.locator('app-card-modal .modal-counter'),
        );
      },
    });
  });
}

test('forced colours draw an edge round each − and + in the system ink', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'forced-colors', 'the forced-colours project');
  const { counter } = await openSignet(page, context, { ...NONE, quantity: 2, quantityFoil: 1 });
  const edges = await counter.locator('.fc-dec, .fc-inc').evaluateAll((all) =>
    all.map((e) => {
      const s = getComputedStyle(e);
      return `${s.borderTopWidth} ${s.borderTopStyle} ${s.borderTopColor}`;
    }),
  );
  const ink = await counter
    .locator('.fc-label')
    .first()
    .evaluate((e) => getComputedStyle(e).color);
  // Elsewhere the glyph alone is the button (MtgEngine#741); without fills it needs its edge.
  expect(edges).toEqual(Array(4).fill(`1px solid ${ink}`));
  await capture(page, 'forced-colors', page.locator('app-card-modal .modal-counter'));
});
