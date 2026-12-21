import type { BrowserContext, Locator, Page } from '@playwright/test';
import {
  BINDER,
  NONE,
  OLD_FRAME,
  ORACLE,
  ROW,
  serve,
  servePrintings,
  signetCard,
  signetRow,
  type Counts,
  type Server,
} from './support/arcane-signet';
import {
  capture,
  expect,
  fonts,
  noClippedControls,
  noCutText,
  noOverlappingText,
  openRoute,
  routeFixtures,
  settle,
  sweep,
  test,
} from './support/kit';
import { expectAtLeastPx } from './support/min-size';

// The finish counter at strip density (MtgEngine#637): the collection tile's hover strip and
// the Add Cards panel hold one − N + stepper per finish the binder holds, then one + that opens
// the app's popover menu of the finishes left to add. A touch tap raises the same counter at
// full density in the quantity sheet, and the panel's preview modal holds it at full density
// under the art. The card is Arcane Signet (support/arcane-signet.ts): SLD 589 comes in
// regular, foil and etched.

const TILE = `.card-wrap[data-card-id="${ROW}"] .card-tile`;
const STRIP = `${TILE} .card-bottom`;
const WIDTHS = [320, 375, { width: 667, height: 375 }, 1280, 1920];
const ZOOMS = [0.5, 0.75, 1, 1.5, 2];

const isTouch = (info: { project: { use: { hasTouch?: boolean } } }) => !!info.project.use.hasTouch;

/** Opens the binder with Arcane Signet on SLD 589 holding `counts`, in DejaVu Sans. */
async function openBinder(
  page: Page,
  context: BrowserContext,
  counts: Counts,
): Promise<{ server: Server; tile: Locator }> {
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  const server: Server = { rows: [signetRow(counts)], writes: [] };
  await serve(page, server);
  await servePrintings(page);
  await page.route('**/api/cards/search*', (r) => r.fulfill({ json: [signetCard()] }));
  await openRoute(page, context, {
    id: 'collection-detail',
    path: `/collection/${BINDER}`,
    ready: '.card-wrap',
    signedIn: true,
  });
  const tile = page.locator(TILE);
  await expect(tile).toBeVisible();
  return { server, tile };
}

/** Raises the tile's strip with the keyboard: focus on the tile's own stop. */
async function focusTile(page: Page, tile: Locator): Promise<Locator> {
  await page.mouse.move(0, 0);
  await tile.locator('.card-open').focus();
  await settle(page);
  return tile.locator('.card-bottom app-finish-counter');
}

/** Each owned row of a counter as the reader sees it: its finish and count. */
const rowsOf = (counter: Locator) =>
  counter
    .locator('.fc-row')
    .evaluateAll((rows) =>
      rows.map(
        (r) =>
          `${r.getAttribute('data-finish')} ${r.querySelector('.fc-num')!.textContent!.trim()}`,
      ),
    );

const menu = (page: Page) => page.getByRole('menu', { name: 'Finish to add' });

test('a tile with 2 regular and 1 etched shows two steppers, and its + offers only foil', async ({
  page,
  context,
}, info) => {
  test.skip(isTouch(info), 'a pointer hovers; touch has its own test');
  const { server, tile } = await openBinder(page, context, {
    ...NONE,
    quantity: 2,
    quantityEtched: 1,
  });
  const box = (await tile.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height - 2);
  await settle(page);
  const counter = tile.locator('.card-bottom app-finish-counter');
  await expect(counter).toBeVisible();
  expect(await rowsOf(counter)).toEqual(['nonfoil 2', 'etched 1']);
  await expect(counter).toMatchAriaSnapshot(`
    - group "Regular":
      - button "Remove a regular copy of Arcane Signet"
      - status: Regular, 2 copies
      - button "Add a regular copy of Arcane Signet"
    - group "Etched":
      - button "Remove an etched copy of Arcane Signet"
      - status: Etched, 1 copy
      - button "Add an etched copy of Arcane Signet"
    - button "Add a copy of Arcane Signet"
  `);
  // No select and no lone finish button remain in the strip.
  await expect(tile.locator('.card-bottom app-select-menu.fc-select')).toHaveCount(0);
  await expect(tile.getByRole('button', { name: /^\+?\s*Etched$/ })).toHaveCount(0);
  await capture(page, 'tile-strip-hover');

  const trigger = counter.getByRole('button', { name: 'Add a copy of Arcane Signet' });
  await trigger.click();
  await expect(menu(page).getByRole('menuitem')).toHaveText(['✦Foil']);
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  // The strip stays up while its menu is open, even with the pointer on the menu.
  await capture(page, 'tile-strip-menu');
  await menu(page).getByRole('menuitem', { name: 'Foil' }).click();
  await expect.poll(() => rowsOf(counter)).toEqual(['nonfoil 2', 'foil 1', 'etched 1']);
  expect(server.writes).toEqual([
    {
      method: 'PUT',
      // A step on a held row writes the regular and foil counts; etched stays as it is.
      body: { quantity: 2, quantityFoil: 1 },
    },
  ]);
  // Every finish is held: the + goes, and focus is on the foil +.
  await expect(trigger).toHaveCount(0);
  await expect(
    counter.getByRole('button', { name: 'Add a foil copy of Arcane Signet' }),
  ).toBeFocused();
});

test('from the keyboard, the strip is reachable, and its menu opens on Enter and closes on Escape onto its +', async ({
  page,
  context,
}) => {
  const { server, tile } = await openBinder(page, context, {
    ...NONE,
    quantity: 2,
    quantityEtched: 1,
  });
  const counter = await focusTile(page, tile);
  // Tab moves from the tile's stop into its strip, which stays up while focus is in it.
  for (let i = 0; i < 8; i++) {
    if (await counter.evaluate((c) => c.contains(document.activeElement))) break;
    await page.keyboard.press('Tab');
  }
  await expect(
    counter.getByRole('button', { name: 'Remove a regular copy of Arcane Signet' }),
  ).toBeFocused();
  await expect(tile.locator('.card-bottom')).toHaveCSS('opacity', '1');
  const trigger = counter.getByRole('button', { name: 'Add a copy of Arcane Signet' });
  for (let i = 0; i < 4 && !(await trigger.evaluate((t) => t === document.activeElement)); i++)
    await page.keyboard.press('Tab');
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute('aria-haspopup', 'menu');

  await page.keyboard.press('Enter');
  await expect(menu(page)).toBeVisible();
  await expect(menu(page).getByRole('menuitem', { name: 'Foil' })).toBeFocused();
  await expect(tile.locator('.card-bottom')).toHaveCSS('opacity', '1');
  await capture(page, 'tile-strip-menu-keyboard');
  await page.keyboard.press('Escape');
  await expect(menu(page)).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  expect(server.writes).toEqual([]);

  // Enter opens it again; Enter on Foil adds one and puts focus on the foil +.
  await page.keyboard.press('Enter');
  await expect(menu(page).getByRole('menuitem', { name: 'Foil' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(
    counter.getByRole('button', { name: 'Add a foil copy of Arcane Signet' }),
  ).toBeFocused();
  expect(server.writes).toHaveLength(1);
});

test('a touch tap raises the counter at full density in the quantity sheet, every target 44 px', async ({
  page,
  context,
}, info) => {
  test.skip(!isTouch(info), 'touch');
  const { server, tile } = await openBinder(page, context, {
    ...NONE,
    quantity: 2,
    quantityEtched: 1,
  });
  await tile.locator('.ct-art').tap();
  // The sheet is lifted to <body>; it is the dialog named for the card.
  const counter = page.getByRole('dialog', { name: 'Arcane Signet' }).locator('app-finish-counter');
  await expect(counter).toBeVisible();
  await expect(counter).not.toHaveClass(/fc-strip/);
  expect(await rowsOf(counter)).toEqual(['nonfoil 2', 'etched 1']);
  await settle(page);
  for (const h of await counter
    .locator('button')
    .evaluateAll((all) => all.map((b) => b.getBoundingClientRect().height)))
    expectAtLeastPx(h, 44, 'sheet target', true);
  // Full density: the finish left to add is named on its own button.
  await counter.getByRole('button', { name: 'Add a foil copy' }).first().tap();
  await expect.poll(() => rowsOf(counter)).toEqual(['nonfoil 2', 'foil 1', 'etched 1']);
  expect(server.writes[0].method).toBe('PUT');
  await capture(page, 'tile-sheet');
});

test('every strip fits its tile at every zoom, width and text size, with nothing cut or covered', async ({
  page,
  context,
}, info) => {
  test.skip(isTouch(info), 'the strip is a pointer surface; touch uses the sheet');
  test.setTimeout(300_000);
  for (const counts of [
    { ...NONE, quantity: 2, quantityEtched: 1 },
    { quantity: 9999, quantityFoil: 9999, quantityEtched: 9999 },
  ]) {
    const { tile } = await openBinder(page, context, counts);
    await sweep(page, {
      widths: WIDTHS,
      scales: [1, 1.6, 2],
      each: async ({ where, width, scale }) => {
        for (const zoom of ZOOMS) {
          await page.mouse.move(0, 0);
          await page.evaluate(
            (z) =>
              document
                .querySelector<HTMLElement>('.card-grid')!
                .style.setProperty('--card-zoom', String(z)),
            zoom,
          );
          await page.locator(TILE).evaluate((e) => e.scrollIntoView({ block: 'center' }));
          const counter = await focusTile(page, tile);
          const at = `${where}, zoom ${zoom}, ${counts.quantity} copies`;
          await expect(counter, at).toBeVisible();
          await noClippedControls(page, STRIP, { where: at });
          await noCutText(page, STRIP, { where: at });
          await noOverlappingText(page, STRIP, { where: at });
          // Inside the tile's own width, and every target a whole control.
          const [t, s] = await Promise.all([tile.boundingBox(), counter.boundingBox()]);
          expect(s!.x, at).toBeGreaterThanOrEqual(t!.x - 1.5);
          expect(s!.x + s!.width, at).toBeLessThanOrEqual(t!.x + t!.width + 1.5);
          for (const h of await counter
            .locator('button')
            .evaluateAll((all) => all.map((b) => b.getBoundingClientRect().height)))
            expectAtLeastPx(h, 36, at, true);
          if (zoom === 1 && (width === 375 || width === 1280) && scale !== 1.6) {
            // The tile and the rows its strip runs over, in the page's own pixels.
            const t = (await tile.boundingBox())!;
            const s = (await tile.locator('.card-bottom').boundingBox())!;
            const top = Math.max(0, Math.min(t.y, s.y) - 24);
            const name = `strip-${counts.quantity}-${width}-${scale! * 100}`;
            const dir = process.env['CAPTURE_DIR'];
            if (dir)
              await page.screenshot({
                path: `${dir}/${info.project.name}/${name}.png`,
                clip: {
                  x: Math.max(0, t.x - 24),
                  y: top,
                  width: Math.min(t.width + 48, page.viewportSize()!.width),
                  height: Math.min(Math.max(t.y + t.height, s.y + s.height) - top + 24, 900),
                },
              });
          }
        }
      },
    });
  }
});

/** Types Arcane Signet into the open Add Cards panel and waits out its search debounce. */
async function findSignet(page: Page): Promise<Locator> {
  const pane = page.locator('app-card-search-panel.is-open');
  await pane.locator('.search-input').fill('Arcane Signet');
  // The 350 ms debounce runs on Date.now, which openRoute fixed: move the clock past it.
  const now = await page.evaluate(() => Date.now());
  await page.clock.setFixedTime(now + 5000);
  return pane;
}

/** Opens the binder's Add Cards panel and finds Arcane Signet. */
async function searchSignet(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: 'Add cards', exact: true }).click();
  return findSignet(page);
}

test('the Add Cards panel’s preview modal adds and removes an etched copy under the art', async ({
  page,
  context,
}) => {
  const { server } = await openBinder(page, context, { ...NONE, quantity: 2 });
  const pane = await searchSignet(page);
  // A result row's thumbnail opens the preview.
  await pane.getByTitle('Preview card').first().click();
  const modal = page.locator('app-card-modal');
  const counter = modal.locator('app-finish-counter');
  await expect(counter).toBeVisible();
  await expect(counter).not.toHaveClass(/fc-strip/);
  // Under the art, as on the collection card modal; the deck's Add and Remove are not here.
  const [art, box] = await Promise.all([
    modal.locator('.modal-art').boundingBox(),
    counter.boundingBox(),
  ]);
  expect(box!.y).toBeGreaterThanOrEqual(art!.y + art!.height - 0.5);
  await expect(modal.locator('.modal-action-btn')).toHaveCount(0);
  expect(await rowsOf(counter)).toEqual(['nonfoil 2']);
  await capture(page, 'panel-modal');

  await counter.getByRole('combobox', { name: /^Finish to add/ }).click();
  await page.locator('.asm-menu [role=option]').filter({ hasText: 'Etched' }).click();
  await counter.getByRole('button', { name: 'Add an etched copy' }).click();
  await expect.poll(() => rowsOf(counter)).toEqual(['nonfoil 2', 'etched 1']);
  expect(server.writes[0]).toEqual({
    method: 'POST',
    body: expect.objectContaining({
      oracleId: ORACLE,
      scryfallId: OLD_FRAME.scryfallId,
      quantity: 0,
      quantityFoil: 0,
      quantityEtched: 1,
    }),
  });
  await capture(page, 'panel-modal-etched');

  await counter.getByRole('button', { name: 'Remove an etched copy' }).click();
  await expect.poll(() => rowsOf(counter)).toEqual(['nonfoil 2']);
  expect(server.writes[1]).toEqual({
    method: 'PUT',
    body: expect.objectContaining({ quantity: 2, quantityEtched: 0 }),
  });
});

test('in Build, a result tile’s strip adds an etched copy from its + and removes it again', async ({
  page,
  context,
}, info) => {
  test.skip(!['desktop-1280', 'desktop-1920'].includes(info.project.name), 'tiles from 900 px');
  const { server } = await openBinder(page, context, { ...NONE, quantity: 2 });
  await page.getByRole('button', { name: /^View:/ }).click();
  await page.getByRole('dialog', { name: 'View' }).getByRole('button', { name: 'Build' }).click();
  const pane = await findSignet(page);
  const tile = pane.locator('.result-tile').first();
  await expect(tile).toBeVisible();
  // The tile runs past an 800 px window: bring it whole into view, then hover its foot.
  await tile.evaluate((e) => e.scrollIntoView({ block: 'end' }));
  await settle(page);
  const box = (await tile.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height - 8);
  await settle(page);
  const counter = tile.locator('.card-bottom app-finish-counter');
  await expect(counter).toBeVisible();
  await expect(counter).toHaveClass(/fc-strip/);
  expect(await rowsOf(counter)).toEqual(['nonfoil 2']);
  await expect(tile.getByRole('button', { name: /^\+?\s*Etched$/ })).toHaveCount(0);
  await capture(page, 'panel-strip');

  await counter.getByRole('button', { name: 'Add a copy of Arcane Signet' }).click();
  await expect(menu(page).getByRole('menuitem')).toHaveText(['✦Foil', '◆Etched']);
  await menu(page).getByRole('menuitem', { name: 'Etched' }).click();
  await expect.poll(() => rowsOf(counter)).toEqual(['nonfoil 2', 'etched 1']);
  expect(server.writes[0].body).toEqual(expect.objectContaining({ quantityEtched: 1 }));
  await capture(page, 'panel-strip-etched');

  await counter.getByRole('button', { name: 'Remove an etched copy of Arcane Signet' }).click();
  await expect.poll(() => rowsOf(counter)).toEqual(['nonfoil 2']);
  expect(server.writes[1]).toEqual({
    method: 'PUT',
    body: expect.objectContaining({ quantity: 2, quantityEtched: 0 }),
  });
  // At 1280 and 1920 with 100 % and 200 % text, the panel's counter holds its controls whole
  // inside the strip. (The printing picker above it cuts its label at 200 %: MtgEngine#704.)
  const scope = 'app-card-search-panel .result-tile .card-bottom app-finish-counter';
  for (const scale of [1, 2] as const) {
    await page.evaluate(
      (s) => document.documentElement.style.setProperty('--text-scale', String(s)),
      scale,
    );
    await tile.locator('.card-open').focus();
    await settle(page);
    const at = `${info.project.name} at ${scale * 100}% text`;
    await noClippedControls(page, scope, { where: at });
    await noCutText(page, scope, { where: at });
    await noOverlappingText(page, scope, { where: at });
    const [strip, inner] = await Promise.all([
      tile.locator('.card-bottom').boundingBox(),
      counter.boundingBox(),
    ]);
    expect(inner!.x + inner!.width, at).toBeLessThanOrEqual(strip!.x + strip!.width + 0.5);
    await tile.evaluate((e) => e.scrollIntoView({ block: 'end' }));
    await capture(page, `panel-strip-${scale * 100}`, tile);
  }
});

test('forced colours keep the edge of every strip control', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'forced-colors', 'the forced-colours project');
  const { tile } = await openBinder(page, context, { ...NONE, quantity: 2, quantityEtched: 1 });
  const counter = await focusTile(page, tile);
  // A key into the strip raises it on this touch project too.
  for (let i = 0; i < 8; i++) {
    if (await counter.evaluate((c) => c.contains(document.activeElement))) break;
    await page.keyboard.press('Tab');
  }
  await expect(tile.locator('.card-bottom')).toHaveCSS('opacity', '1');
  const ink = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement('span'));
    probe.style.color = 'CanvasText';
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  });
  const edges = await counter.locator('.fc-stepper, .fc-add-trigger').evaluateAll((all) =>
    all.map((e) => {
      const s = getComputedStyle(e);
      return `${e.className.split(' ')[0]} ${s.borderTopStyle} ${s.borderTopWidth} ${s.borderTopColor}`;
    }),
  );
  // Every control keeps a 1 px edge in the system's text colour.
  expect(edges).toEqual([
    `fc-stepper solid 1px ${ink}`,
    `fc-stepper solid 1px ${ink}`,
    `fc-add-trigger solid 1px ${ink}`,
  ]);
  await capture(page, 'forced-colors-strip');
});
