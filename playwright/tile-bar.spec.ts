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
  strayButtons,
  type Counts,
  type Server,
} from './support/arcane-signet';
import {
  capture,
  expect,
  fonts,
  noClippedControls,
  noCutText,
  noHorizontalScroll,
  textScale,
  ctlHeight,
  noOverlappingText,
  openRoute,
  resize,
  routeFixtures,
  settle,
  sweep,
  test,
} from './support/kit';
import { expectAtLeastPx } from './support/min-size';

// The finish counter on a tile (MtgEngine#741): one slim bar on the card's bottom edge, one
// control high however many finishes the card has. − and + change the finish shown in the
// middle; the middle opens a menu of every finish the printing comes in, then its printing. A
// touch tap raises the same counter at full density in the quantity sheet, and the Add Cards
// preview holds it at full density under the art. The card is Arcane Signet
// (support/arcane-signet.ts): SLD 589 comes in regular, foil and etched.

const TILE = `.card-wrap[data-card-id="${ROW}"] .card-tile`;
const STRIP = `${TILE} .card-bottom`;
const WIDTHS = [320, 375, { width: 667, height: 375 }, 768, 1280, 1920];
const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const THREE: Counts = { quantity: 2, quantityFoil: 1, quantityEtched: 2 };

const isTouch = (info: { project: { use: { hasTouch?: boolean } } }) => !!info.project.use.hasTouch;

/** Opens the binder with Arcane Signet on SLD 589 holding `counts`, in DejaVu Sans. */
async function openBinder(
  page: Page,
  context: BrowserContext,
  counts: Counts,
  copies = 1,
  back = false,
): Promise<{ server: Server; tile: Locator }> {
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  // More than one: the same card in rows of its own, to fill a grid.
  const rows: Server['rows'] = Array.from({ length: copies }, (_, i) => ({
    ...signetRow(counts),
    ...(i ? { id: `63600000-0000-4000-8000-${String(1000 + i).padStart(12, '0')}` } : {}),
  }));
  if (back)
    Object.assign(rows[0]['cardDetails'] as object, {
      imageUriNormalBack: OLD_FRAME.imageUriNormal,
    });
  const server: Server = { rows, writes: [] };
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

const barOf = (tile: Locator) =>
  tile.locator('.card-bottom').getByRole('group', { name: 'Copies of Arcane Signet' });
const menuOf = (page: Page) =>
  page.getByRole('menu', { name: 'Finish and printing of Arcane Signet' });
const middle = (bar: Locator) => bar.locator('button[aria-haspopup=menu]');

/** Raises the bar as this project's reader does: a pointer over the card, or a key into it. */
async function raise(page: Page, tile: Locator, touch: boolean): Promise<Locator> {
  await page.mouse.move(0, 0);
  // The card's foot, where the bar is: a large card can be taller than what is left for the grid.
  await tile.evaluate((e) => e.scrollIntoView({ block: 'end' }));
  if (touch) {
    await tile.locator('.card-open').focus();
    for (let i = 0; i < 6; i++) {
      if (await tile.locator('.card-bottom :focus').count()) break;
      await page.keyboard.press('Tab');
    }
  } else {
    const box = (await tile.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.7);
  }
  await settle(page);
  await expect(tile.locator('.card-bottom')).toHaveCSS('opacity', '1');
  return barOf(tile);
}

/** Presses a control as this project's reader does once the bar is up: by pointer, or by key. */
const press = (control: Locator, touch: boolean) =>
  touch ? control.press('Enter') : control.click();

/** The finish and count a reader sees between − and +. */
const shown = (bar: Locator) =>
  middle(bar).evaluate((b) =>
    Array.from(b.querySelectorAll('.fc-glyph, .fc-num'), (e) => e.textContent).join(''),
  );

const menuRows = (page: Page) =>
  menuOf(page)
    .locator('[role^=menuitem]')
    .evaluateAll((rows) =>
      rows.map(
        (r) =>
          `${r.getAttribute('aria-checked') === 'true' ? '> ' : ''}${Array.from(r.children)
            .map((c) => c.textContent!.trim())
            .filter(Boolean)
            .join(' ')}`,
      ),
    );

/** Each owned row of a full-density counter as the reader sees it: its finish and count. */
const rowsOf = (counter: Locator) =>
  counter
    .locator('.fc-row')
    .evaluateAll((rows) =>
      rows.map(
        (r) =>
          `${r.getAttribute('data-finish')} ${r.querySelector('.fc-num')!.textContent!.trim()}`,
      ),
    );

test('three finishes take one bar, one control high, on the card’s bottom edge', async ({
  page,
  context,
}, info) => {
  const { tile } = await openBinder(page, context, THREE);
  await capture(page, 'tile-rest');
  await raise(page, tile, isTouch(info));
  const strip = (await tile.locator('.card-bottom').boundingBox())!;
  const card = (await tile.boundingBox())!;
  const ctl = await page.evaluate(() =>
    parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ctl-h')),
  );
  expect(strip.height).toBeCloseTo(ctl, 0);
  // Edge to edge along the bottom, inside the card's border (2 px in forced colours).
  const border = await tile.evaluate((e) => parseFloat(getComputedStyle(e).borderBottomWidth));
  expect(card.y + card.height - (strip.y + strip.height)).toBeLessThanOrEqual(border + 0.5);
  expect(strip.width).toBeGreaterThanOrEqual(card.width - 2 * border - 0.5);
  const bar = barOf(tile);
  if (await bar.locator('.fc-inc').isVisible())
    await expect(tile.locator('.card-bottom')).toMatchAriaSnapshot(`
    - group "Copies of Arcane Signet":
      - button "Remove a regular copy of Arcane Signet"
      - button "Regular, 2 copies of Arcane Signet. Change finish or printing"
      - status: Regular, 2 copies
      - button "Add a regular copy of Arcane Signet"
  `);
  else
    await expect(bar).toMatchAriaSnapshot(`
    - group "Copies of Arcane Signet":
      - button "Regular, 2 copies of Arcane Signet. Change copies, finish or printing"
      - status: Regular, 2 copies
  `);
  await capture(page, 'tile-bar');
});

test('the menu picks the finish − and + act on, one the binder does not hold included', async ({
  page,
  context,
}, info) => {
  const touch = isTouch(info);
  const { server, tile } = await openBinder(page, context, { ...NONE, quantity: 2 });
  await setTileWidth(tile, 200);
  const bar = await raise(page, tile, touch);
  await press(middle(bar), touch);
  await settle(page);
  expect(await menuRows(page)).toEqual([
    '> Regular 2',
    '✦ Foil 0',
    '◆ Etched 0',
    'Printing SLD #589',
  ]);
  // The pointer on its way through the menu leaves the card; the bar stays.
  if (!touch) {
    const box = (await menuOf(page).boundingBox())!;
    await page.mouse.move(box.x + box.width - 8, box.y + 12);
    await settle(page);
  }
  await expect(tile.locator('.card-bottom')).toHaveCSS('opacity', '1');
  await capture(page, 'tile-menu');
  await press(menuOf(page).getByRole('menuitemradio', { name: /^Etched/ }), touch);
  await expect(menuOf(page)).toHaveCount(0);
  await expect(middle(bar)).toBeFocused();
  expect(await shown(bar)).toBe('◆0');
  await expect(bar.getByRole('button', { name: 'Remove an etched copy' })).toBeDisabled();
  expect(server.writes, 'choosing a finish changes no count').toEqual([]);
  await capture(page, 'tile-zero');

  await press(bar.getByRole('button', { name: 'Add an etched copy of Arcane Signet' }), touch);
  await expect.poll(() => shown(bar)).toBe('◆1');
  expect(server.writes).toHaveLength(1);
  expect(server.writes[0].body).toEqual(expect.objectContaining({ quantityEtched: 1 }));

  // The last copy of it goes: the bar moves to a finish the binder holds, and focus is kept.
  await press(bar.getByRole('button', { name: 'Remove an etched copy of Arcane Signet' }), touch);
  await expect.poll(() => shown(bar)).toBe('2');
  await expect(bar.getByRole('button', { name: 'Add a regular copy' })).toBeFocused();
});

test('a finger on a bar that a key raised still opens its menu', async ({
  page,
  context,
}, info) => {
  test.skip(!isTouch(info), 'touch');
  const { tile } = await openBinder(page, context, THREE);
  const bar = await raise(page, tile, true);
  await middle(bar).click();
  await expect(menuOf(page)).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Arcane Signet' })).toHaveCount(0);
});

test('Enter opens the menu on the finish in use, and Escape gives focus back to the bar', async ({
  page,
  context,
}) => {
  const { tile } = await openBinder(page, context, { ...NONE, quantityFoil: 3 });
  const bar = await raise(page, tile, true);
  for (let i = 0; i < 4 && !(await bar.locator('[aria-haspopup]:focus').count()); i++)
    await page.keyboard.press('Tab');
  await expect(middle(bar)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(menuOf(page).getByRole('menuitemradio', { name: /^Foil/ })).toBeFocused();
  await expect(middle(bar)).toHaveAttribute('aria-expanded', 'true');
  await expect(tile.locator('.card-bottom')).toHaveCSS('opacity', '1');
  await page.keyboard.press('Escape');
  await expect(menuOf(page)).toHaveCount(0);
  await expect(middle(bar)).toBeFocused();
  await expect(middle(bar)).toHaveAttribute('aria-expanded', 'false');
});

/** A corner of the rendered grid: read by where the tiles stand, not by their number. */
async function cornerTile(page: Page, row: 'first' | 'last', column: 'first' | 'last') {
  await page.evaluate((r) => {
    const all = document.querySelectorAll('.card-wrap');
    all[r === 'first' ? 0 : all.length - 1].scrollIntoView({
      block: r === 'first' ? 'start' : 'end',
    });
  }, row);
  await settle(page);
  const id = await page.evaluate(
    ([r, c]) => {
      const all = Array.from(document.querySelectorAll<HTMLElement>('.card-wrap'));
      const tops = all.map((w) => Math.round(w.getBoundingClientRect().top));
      const top = r === 'first' ? Math.min(...tops) : Math.max(...tops);
      const line = all.filter((_, i) => Math.abs(tops[i] - top) < 4);
      return line[c === 'first' ? 0 : line.length - 1].dataset['cardId'];
    },
    [row, column],
  );
  return page.locator(`.card-wrap[data-card-id="${id}"] .card-tile`);
}

test('the menu is whole on screen in the first and last row and column', async ({
  page,
  context,
}, info) => {
  test.setTimeout(240_000);
  const touch = isTouch(info);
  await openBinder(page, context, THREE, 24);
  const start = page.viewportSize()!;
  for (const size of [start, { width: 320, height: 568 }]) {
    await resize(page, size);
    await settle(page);
    // The corners of what is rendered: read by where the tiles stand, not by their number.
    for (const row of ['first', 'last'] as const)
      for (const column of ['first', 'last'] as const) {
        const at = `${size.width} px, ${row} row, ${column} column`;
        const tile = await cornerTile(page, row, column);
        await tile.locator('.card-open').focus();
        await settle(page);
        // The last row ends on the fixture's other card, so the bar is found by its tile.
        const bar = tile.locator('.fc-bar');
        await middle(bar).focus();
        await page.keyboard.press('Enter');
        const menu = page.locator('.tile-menu');
        await expect(menu, at).toBeVisible();
        await settle(page);
        const hidden = await menu.locator('[role^=menuitem]').evaluateAll((rows) =>
          rows
            .filter((r) => {
              const b = r.getBoundingClientRect();
              const inside =
                b.left >= 0 &&
                b.top >= 0 &&
                b.right <= document.documentElement.clientWidth &&
                b.bottom <= document.documentElement.clientHeight;
              return (
                !inside ||
                ![b.left + 4, b.right - 4].every((x) =>
                  r.contains(document.elementFromPoint(x, b.top + b.height / 2)),
                )
              );
            })
            .map((r) => r.textContent),
        );
        expect(hidden, at).toEqual([]);
        // The bar it belongs to is whole beside it.
        const b = (await bar.boundingBox())!;
        expect(b.x, at).toBeGreaterThanOrEqual(-0.5);
        expect(b.x + b.width, at).toBeLessThanOrEqual(size.width + 0.5);
        await capture(page, `menu-${size.width}-${row}-${column}`);
        await page.keyboard.press('Escape');
        await expect(menu, at).toHaveCount(0);
      }
    if (touch && start.width === 320) break;
  }
});

// MtgEngine#1098: a sideways phone has room for the menu neither over nor under a tile's bar.
for (const face of ['system', 'dejavu'] as const)
  for (const scale of [1, 2] as const)
    test(`every menu row is reached on a sideways phone, ${face}, ${scale}x`, async ({
      page,
      context,
    }, info) => {
      test.skip(info.project.name !== 'phone-landscape', 'the sideways phone');
      await openBinder(page, context, THREE, 24);
      // openBinder reads in DejaVu Sans; this is the machine's own face again.
      if (face === 'system') await fonts(page, 'system');
      await textScale(page, scale);
      for (const size of [
        { width: 667, height: 375 },
        { width: 568, height: 320 },
      ]) {
        await resize(page, size);
        await settle(page);
        for (const end of ['first', 'last'] as const) {
          const at = `${size.width} px, ${end} tile`;
          const tile = await cornerTile(page, end, end);
          await tile.locator('.card-open').focus();
          await settle(page);
          await middle(tile.locator('.fc-bar')).focus();
          await page.keyboard.press('Enter');
          const menu = page.locator('.tile-menu');
          await expect(menu, at).toBeVisible();
          await settle(page);
          const hidden = await menu.locator('[role^=menuitem]').evaluateAll((rows) =>
            rows
              .filter((r) => {
                r.scrollIntoView({ block: 'nearest' });
                const b = r.getBoundingClientRect();
                const x = b.left + b.width / 2;
                return !r.contains(document.elementFromPoint(x, b.top + b.height / 2));
              })
              .map((r) => r.textContent),
          );
          expect(hidden, at).toEqual([]);
          await capture(page, `reach-${face}-x${scale}-${size.width}-${end}`);
          await page.keyboard.press('Escape');
          await expect(menu, at).toHaveCount(0);
        }
      }
    });

for (const copies of [0, 4, 99]) {
  for (const foil of [false, true]) {
    const finish = foil ? 'foil' : 'regular';
    test(`default mouse bar goes from ${copies} to ${copies + 1} ${finish} copies in one click`, async ({
      page,
      context,
    }, info) => {
      test.skip(info.project.name !== 'desktop-1280', 'default desktop grid');
      const field = foil ? 'quantityFoil' : 'quantity';
      // Keep the tile in the binder even when the chosen finish has no copies.
      const { tile, server } = await openBinder(page, context, {
        ...NONE,
        quantityEtched: 1,
        [field]: copies,
      });
      const bar = await raise(page, tile, false);
      if (!copies) {
        await middle(bar).click();
        await menuOf(page)
          .getByRole('menuitemradio', { name: foil ? /^Foil/ : /^Regular/ })
          .click();
        await expect(middle(bar)).toBeFocused();
      }
      const mark = foil ? '✦' : '';
      for (const face of ['dejavu', 'system'] as const) {
        await fonts(page, face);
        await settle(page);
        expect(await shown(bar)).toBe(mark + copies);
        await expect(bar.getByRole('button')).toHaveCount(3);
        await expect(
          bar.getByRole('button', { name: `Remove a ${finish} copy of Arcane Signet` }),
        ).toBeVisible();
        await expectBarFits(bar, 36, copies, face);
        await noCutText(page, STRIP, { where: face });
        await noOverlappingText(page, STRIP, { where: face });
      }
      await bar.getByRole('button', { name: `Add a ${finish} copy of Arcane Signet` }).click();
      await expect
        .poll(() => server.writes)
        .toEqual([
          {
            method: 'PUT',
            body: {
              quantity: 0,
              quantityFoil: 0,
              [field]: copies + 1,
              seen: {
                board: 'main',
                quantity: 0,
                quantityFoil: 0,
                quantityEtched: 1,
                [field]: copies,
              },
            },
          },
        ]);
      await expect.poll(() => shown(bar)).toBe(mark + (copies + 1));
    });
  }
}

for (const [copies, counts] of [
  [0, { ...NONE, quantity: 1 }],
  [2, { ...NONE, quantity: 2, quantityEtched: 1 }],
  [4, { ...NONE, quantityFoil: 4 }],
  [99, { ...NONE, quantityEtched: 99 }],
  [9999, { ...NONE, quantityFoil: 9999, quantityEtched: 9999 }],
] as const) {
  test(`with ${copies} copies the bar fits every zoom, width and text size, nothing cut or covered`, async ({
    page,
    context,
  }, info) => {
    test.setTimeout(240_000);
    const touch = isTouch(info);
    if (copies !== 2 && copies !== 9999)
      test.skip(!['desktop-1280', 'se-375'].includes(info.project.name), 'one sweep per pointer');
    const { tile } = await openBinder(page, context, counts, 8, true);
    await expect(tile.locator('.ct-flip')).toHaveCount(1);
    await page.addStyleTag({ content: 'app-card-grid-filters { position: static !important; }' });
    await sweep(page, {
      widths: WIDTHS,
      scales: [1, 2],
      each: async ({ where, width, scale }) => {
        // Both edges of a populated grid, including a double-faced card.
        for (const [zoom, column] of [
          ...ZOOMS.map((z) => [z, 'auto'] as const),
          ...[0.5, 1].map((z) => [z, '-2 / -1'] as const),
        ]) {
          await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
          await page.evaluate(
            (z) =>
              document
                .querySelector<HTMLElement>('.card-grid')!
                .style.setProperty('--card-zoom', String(z)),
            zoom,
          );
          await tile.evaluate(
            (e, c) => (e.closest<HTMLElement>('.card-wrap')!.style.gridColumn = c),
            column,
          );
          const bar = await raise(page, tile, touch);
          if (!copies) {
            await middle(bar).press('Enter');
            await menuOf(page).getByRole('menuitemradio', { name: /^Foil/ }).press('Enter');
            await expect(middle(bar)).toBeFocused();
            await settle(page);
          }
          const at = `${where}, zoom ${zoom}, column ${column}, ${copies} copies`;
          await noClippedControls(page, STRIP, { where: at });
          await noCutText(page, `${STRIP} .fc-bar`, { where: at });
          await noOverlappingText(page, STRIP, { where: at });
          await expectBarFits(bar, ctlHeight(touch, width), copies, at);
          await noHorizontalScroll(page, at);
          if ((zoom === 0.5 || zoom === 1) && column === 'auto')
            await capture(page, `bar-${copies}-${width}-${scale! * 100}-z${zoom * 100}`);
        }
      },
    });
  });
}

test('the bar reads at 4.5:1 over a white card and over a black one', async ({
  page,
  context,
}, info) => {
  const touch = isTouch(info);
  const { tile } = await openBinder(page, context, THREE);
  const bar = await raise(page, tile, touch);
  for (const finish of ['Regular', 'Foil', 'Etched']) {
    await press(middle(bar), touch);
    await press(menuOf(page).getByRole('menuitemradio', { name: new RegExp(`^${finish}`) }), touch);
    for (const art of [255, 0]) {
      const low = await bar.evaluate((b, under) => {
        const rgba = (c: string) => c.match(/[\d.]+/g)!.map(Number);
        const over = (top: number[], base: number[]) => {
          const a = top[3] ?? 1;
          return [0, 1, 2].map((i) => top[i] * a + base[i] * (1 - a));
        };
        const lum = (c: number[]) => {
          const [r, g, bl] = c.map((v) => {
            const s = v / 255;
            return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
        };
        // What is painted under the text: the card, then each fill from the strip inwards.
        const fill = (e: Element): number[] => {
          const chain: Element[] = [];
          for (let p: Element | null = e; p; p = p.parentElement) {
            chain.unshift(p);
            if (p.classList.contains('card-bottom')) break;
          }
          return chain.reduce(
            (base, p) => over(rgba(getComputedStyle(p).backgroundColor), base),
            [under, under, under],
          );
        };
        return Array.from(b.querySelectorAll('.fc-glyph, .fc-num, .fc-caret, .fc-btn > i'))
          .map((e) => {
            const base = fill(e);
            const [x, y] = [lum(over(rgba(getComputedStyle(e).color), base)), lum(base)];
            return {
              part: e.className,
              ratio: (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05),
            };
          })
          .filter((p) => p.ratio < 4.5);
      }, art);
      expect(low, `${finish} over ${art ? 'white' : 'black'}`).toEqual([]);
    }
  }
});

test('forced colours draw the edge of the bar and of its buttons', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'forced-colors', 'the forced-colours project');
  const { tile } = await openBinder(page, context, THREE);
  await setTileWidth(tile, 80);
  const bar = await raise(page, tile, true);
  await expect(bar.getByRole('button')).toHaveCount(1);
  const edges = await tile.locator('.card-bottom').evaluate((strip) => {
    const probe = document.body.appendChild(document.createElement('span'));
    const system = (c: string) => {
      probe.style.color = c;
      return getComputedStyle(probe).color;
    };
    const ink = system('CanvasText');
    const edge = (e: Element) => {
      const s = getComputedStyle(e);
      return s.borderTopStyle === 'solid' && s.borderTopWidth === '1px' && s.borderTopColor === ink;
    };
    const all = Object.fromEntries(
      Array.from(strip.querySelectorAll('.fc-bar button')).map((e) => [
        ['fc-dec', 'fc-pick', 'fc-inc'].find((c) => e.classList.contains(c)),
        edge(e),
      ]),
    );
    probe.remove();
    return all;
  });
  // Every button has an edge, including the one that fills the narrow bar.
  expect(edges).toEqual({ 'fc-dec': true, 'fc-pick': true, 'fc-inc': true });
  await press(middle(bar), true);
  await settle(page);
  const divider = menuOf(page).getByRole('separator');
  await expect(divider).toHaveCSS('border-top-style', 'solid');
  await expect(divider).toHaveCSS('border-top-width', '1px');
  const chosen = menuOf(page).getByRole('group', { name: 'Regular' });
  const highlight = await chosen.evaluate((row) => {
    const probe = document.body.appendChild(document.createElement('span'));
    probe.style.forcedColorAdjust = 'none';
    probe.style.background = 'Highlight';
    probe.style.color = 'HighlightText';
    const { backgroundColor, color } = getComputedStyle(probe);
    probe.remove();
    return {
      filled: getComputedStyle(row).backgroundColor === backgroundColor,
      legible: Array.from(row.querySelectorAll('button, .fc-num')).every(
        (part) => getComputedStyle(part).color === color,
      ),
    };
  });
  expect(highlight).toEqual({ filled: true, legible: true });
  await capture(page, 'forced-colors-menu');
});

test('a touch tap raises the finishes in the quantity sheet, unboxed, every target 44 px', async ({
  page,
  context,
}, info) => {
  test.skip(!isTouch(info), 'touch');
  const { server, tile } = await openBinder(page, context, {
    ...NONE,
    quantity: 2,
    quantityEtched: 1,
  });
  await tile.locator('.ct-art').tap({ position: { x: 20, y: 40 } });
  // The sheet is lifted to <body>; it is the dialog named for the card.
  const counter = page.getByRole('dialog', { name: 'Arcane Signet' }).locator('app-finish-counter');
  await expect(counter).toBeVisible();
  expect(await rowsOf(counter)).toEqual(['nonfoil 2', 'etched 1']);
  await settle(page);
  await capture(page, 'tile-sheet');
  for (const h of await counter
    .locator('button')
    .evaluateAll((all) => all.map((b) => b.getBoundingClientRect().height)))
    expectAtLeastPx(h, 44, 'sheet target', true);
  await expectUnboxed(counter, info.project.name === 'forced-colors');
  // Full density: the finish left to add is named on its own button.
  await counter.getByRole('button', { name: 'Add a foil copy' }).first().tap();
  await expect.poll(() => rowsOf(counter)).toEqual(['nonfoil 2', 'foil 1', 'etched 1']);
  expect(server.writes[0].method).toBe('PUT');
});

/** No box or divider is drawn round − N +, and the finish names share one left edge. */
async function expectUnboxed(counter: Locator, forced: boolean) {
  const seen = await counter.evaluate((c) => ({
    boxes: Array.from(c.querySelectorAll('.fc-stepper, .fc-stepper button'))
      .filter((e) => {
        const s = getComputedStyle(e);
        return (
          s.backgroundColor !== 'rgba(0, 0, 0, 0)' ||
          (['Top', 'Right', 'Bottom', 'Left'] as const).some(
            (d) =>
              parseFloat(s[`border${d}Width`]) > 0 && s[`border${d}Color`] !== 'rgba(0, 0, 0, 0)',
          )
        );
      })
      .map((e) => e.className),
    names: Array.from(c.querySelectorAll('.fc-row .fc-label')).map((l) => {
      const range = document.createRange();
      range.selectNodeContents(l.lastChild!);
      return Math.round(range.getBoundingClientRect().left);
    }),
  }));
  // Forced colours draw each button's edge: a glyph alone does not read as a button there.
  if (!forced) expect(seen.boxes).toEqual([]);
  expect(new Set(seen.names).size, `name edges ${seen.names}`).toBe(1);
}

/** Types Arcane Signet into the open Add Cards panel and waits out its search debounce. */
async function findSignet(page: Page): Promise<Locator> {
  const pane = page.locator('app-card-search-panel.is-open');
  await pane.locator('.search-input').fill('Arcane Signet');
  // The 350 ms debounce runs on Date.now, which openRoute fixed: move the clock past it.
  const now = await page.evaluate(() => Date.now());
  await page.clock.setFixedTime(now + 5000);
  return pane;
}

test('the Add Cards panel’s preview modal adds and removes an etched copy clear of the art', async ({
  page,
  context,
}, info) => {
  const { server } = await openBinder(page, context, { ...NONE, quantity: 2 });
  await page.getByRole('button', { name: 'Add cards', exact: true }).click();
  const pane = await findSignet(page);
  // A result row's thumbnail opens the preview.
  await pane.getByTitle('Preview card').first().click();
  const modal = page.locator('app-card-modal');
  const counter = modal.locator('app-finish-counter');
  await expect(counter).toBeVisible();
  await settle(page);
  const [art, box] = await Promise.all([
    modal.locator('.modal-art').boundingBox(),
    counter.boundingBox(),
  ]);
  if (info.project.name === 'phone-landscape') {
    expect(box!.x).toBeGreaterThanOrEqual(art!.x + art!.width - 0.5);
    expect(box!.y).toBeLessThan(art!.y + art!.height);
  } else {
    expect(box!.y).toBeGreaterThanOrEqual(art!.y + art!.height - 0.5);
  }
  expect(await strayButtons(modal.locator('.modal-art-col'))).toEqual([]);
  expect(await rowsOf(counter)).toEqual(['nonfoil 2']);

  // The art can still be arriving, and a list closes when the page moves under it.
  await settle(page);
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
  await settle(page);
  await capture(page, 'panel-modal-etched');
  await expectUnboxed(counter, info.project.name === 'forced-colors');

  await counter.getByRole('button', { name: 'Remove an etched copy' }).click();
  await expect.poll(() => rowsOf(counter)).toEqual(['nonfoil 2']);
  expect(server.writes[1]).toEqual({
    method: 'PUT',
    body: expect.objectContaining({ quantity: 2, quantityEtched: 0 }),
  });
});

test('in Build, a result tile’s bar adds a finish, and its menu changes the printing', async ({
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
  const bar = barOf(tile);
  expect(await shown(bar)).toBe('2');
  const ctl = await page.evaluate(() =>
    parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ctl-h')),
  );
  expect((await tile.locator('.card-bottom').boundingBox())!.height).toBeCloseTo(ctl, 0);
  await expectBarFits(bar, ctl, 2, 'Add Cards');
  await expect(bar.getByRole('button')).toHaveCount(3);
  await capture(page, 'panel-bar');

  await middle(bar).click();
  await menuOf(page)
    .getByRole('menuitemradio', { name: /^Etched/ })
    .click();
  await bar.getByRole('button', { name: 'Add an etched copy of Arcane Signet' }).click();
  await expect.poll(() => shown(bar)).toBe('◆1');
  expect(server.writes[0].body).toEqual(expect.objectContaining({ quantityEtched: 1 }));

  // The printing row opens every printing; M3C 283 comes in regular and foil only.
  await middle(bar).click();
  await menuOf(page).getByRole('menuitem', { name: 'Printing: SLD #589' }).click();
  const printings = page.getByRole('menu', { name: 'Printing of Arcane Signet' });
  await expect(printings.getByRole('menuitemradio', { name: /SLD #589/ })).toBeFocused();
  await expect(printings.getByRole('menuitemradio')).toHaveCount(4);
  await settle(page);
  await capture(page, 'panel-printings');
  await printings.getByRole('menuitemradio', { name: /M3C #283/ }).click();
  await expect(middle(bar)).toBeFocused();
  await expect.poll(() => shown(bar)).toBe('0');
  await middle(bar).click();
  await expect.poll(() => menuRows(page)).toEqual(['> Regular 0', '✦ Foil 0', 'Printing M3C #283']);
  await page.keyboard.press('Escape');

  // At 100 % and 200 % text the bar holds its controls whole.
  const scope = 'app-card-search-panel .result-tile .card-bottom';
  for (const scale of [1, 2] as const) {
    await textScale(page, scale);
    const at = `${info.project.name} at ${scale * 100}% text`;
    await tile.evaluate((e) => e.scrollIntoView({ block: 'end' }));
    await middle(bar).focus();
    await settle(page);
    await expectBarFits(bar, ctl, 0, at);
    await expect(bar.getByRole('button')).toHaveCount(3);
    await noClippedControls(page, scope, { where: at });
    await noCutText(page, scope, { where: at });
    await noOverlappingText(page, scope, { where: at });
    await capture(page, `panel-bar-${scale * 100}`);
  }
});

async function setTileWidth(tile: Locator, width: number) {
  await tile.evaluate((el, w) => {
    el.closest<HTMLElement>('.card-grid')!.style.gridTemplateColumns = '1fr';
    (el as HTMLElement).style.width = w + 'px';
  }, width);
}

// Measure the reader's actual type. Mouse controls can drop the caret and close up
// to a 2 px gap and 2 px padding on each side. Touch keeps the full picker.
async function expectBarFits(bar: Locator, ctl: number, copies: number, at: string) {
  const seen = await bar.evaluate((b, h) => {
    const tile = b.closest('.card-tile, .result-tile')!;
    const t = tile.getBoundingClientRect(),
      r = b.getBoundingClientRect();
    const border = parseFloat(getComputedStyle(tile).borderLeftWidth);
    const pick = b.querySelector('.fc-pick')!;
    const p = pick.getBoundingClientRect();
    const num = pick.querySelector('.fc-num')!;
    const host = b.parentElement!;
    const probe = host.cloneNode(true) as HTMLElement;
    probe.style.cssText = 'position:fixed;visibility:hidden;width:1000px;left:0;top:0';
    host.after(probe);
    const full = probe.querySelector<HTMLElement>('.fc-pick')!;
    full.style.flex = 'none';
    full.style.width = 'max-content';
    const step = h === 36 ? 30 : h;
    if (h === 36) {
      full.querySelector('.fc-caret')!.remove();
      full.style.gap = full.style.paddingInline = '2px';
    }
    const needed = 2 * step + Math.max(h, full.getBoundingClientRect().width);
    const style = getComputedStyle(document.documentElement);
    const reader =
      parseFloat(style.getPropertyValue('--ctl-font-size')) *
      (parseFloat(style.getPropertyValue('--text-scale')) || 1);
    probe.remove();
    const inside = (box: DOMRect) =>
      box.left >= p.left - 0.5 &&
      box.right <= p.right + 0.5 &&
      box.top >= p.top - 0.5 &&
      box.bottom <= p.bottom + 0.5;
    const range = document.createRange();
    range.selectNodeContents(num);
    const buttons = Array.from(b.querySelectorAll('button'))
      .filter((e) => e.getClientRects().length)
      .map((e) => {
        const box = e.getBoundingClientRect();
        return {
          w: box.width,
          h: box.height,
          hit: e.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)),
        };
      });
    const overlap = Array.from(
      document.querySelectorAll(
        tile.matches('.card-tile') ? '.card-wrap .card-tile' : '.result-tile',
      ),
    ).some((e) => {
      if (e === tile) return false;
      const box = e.getBoundingClientRect();
      return (
        box.left < r.right - 0.5 &&
        box.right > r.left + 0.5 &&
        box.top < r.bottom - 0.5 &&
        box.bottom > r.top + 0.5
      );
    });
    return {
      edges: [r.left - t.left - border, t.right - border - r.right, t.bottom - border - r.bottom],
      top: r.top - t.top - border,
      overlap,
      buttons,
      width: r.width,
      height: r.height,
      needed,
      reader,
      size: parseFloat(getComputedStyle(num).fontSize),
      text: num.textContent,
      whole:
        inside(range.getBoundingClientRect()) &&
        Array.from(pick.querySelectorAll('.fc-glyph,.fc-count,.fc-caret')).every(
          (e) => !e.getClientRects().length || inside(e.getBoundingClientRect()),
        ),
    };
  }, ctl);
  for (const edge of seen.edges) expect(Math.abs(edge), at).toBeLessThanOrEqual(0.5);
  expect(seen.top, at).toBeGreaterThanOrEqual(-0.5);
  expect(seen.overlap, at).toBe(false);
  expect(seen.height, at).toBeCloseTo(ctl, 0);
  const full = seen.width >= seen.needed;
  expect(seen.buttons, at + ' needs ' + seen.needed + ' of ' + seen.width).toHaveLength(
    full ? 3 : 1,
  );
  if (full) expect(seen.size, at).toBe(seen.reader);
  else expect(seen.buttons[0].w, at).toBeCloseTo(seen.width, 1);
  for (const [i, b] of seen.buttons.entries()) {
    expect(b.h, at).toBeCloseTo(ctl, 1);
    if (full && i !== 1) expect(b.w, at).toBeCloseTo(ctl === 36 ? 30 : ctl, 1);
    else expectAtLeastPx(b.w, ctl, at, true);
    expect(b.hit, at).toBe(true);
  }
  expect(seen.text, at).toBe(copies === 9999 ? '9,999' : String(copies));
  expect(seen.whole, at).toBe(true);
  expect(seen.size, at).toBeGreaterThanOrEqual(12);
  await expect(middle(bar)).toHaveAccessibleName(
    new RegExp(
      (copies === 9999 ? '9,999' : copies) +
        ' copies of Arcane Signet. Change ' +
        (full ? '' : 'copies, ') +
        'finish or printing$',
    ),
  );
}

for (const keys of [false, true]) {
  test(
    'one-button menu changes copies repeatedly by ' + (keys ? 'keyboard' : 'mouse'),
    async ({ page, context }, info) => {
      test.skip(info.project.name !== 'desktop-1280', 'narrow mouse tile');
      const { server, tile } = await openBinder(page, context, THREE);
      await setTileWidth(tile, 80);
      const bar = await raise(page, tile, keys);
      await press(middle(bar), keys);
      const menu = menuOf(page);
      await expect(menu.getByRole('group')).toHaveCount(3);
      await settle(page);
      for (const button of await menu.locator('.fc-btn').all()) {
        expect(await button.boundingBox()).toMatchObject({ width: 36, height: 36 });
      }
      for (const label of ['Regular', 'Foil', 'Etched']) {
        await expect(menu.getByRole('group', { name: label }).getByRole('menuitem')).toHaveCount(2);
      }
      const foil = menu.getByRole('group', { name: 'Foil' });
      const add = foil.getByRole('menuitem', { name: 'Add a foil copy of Arcane Signet' });
      const remove = foil.getByRole('menuitem', { name: 'Remove a foil copy of Arcane Signet' });
      if (keys) {
        for (const key of ['ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowRight'])
          await page.keyboard.press(key);
        await expect(add).toBeFocused();
      }
      for (const [i, n] of [2, 3, 2].entries()) {
        const button = i === 2 ? remove : add;
        if (keys) {
          if (i === 2) await page.keyboard.press('ArrowLeft');
          await expect(button).toBeFocused();
          await page.keyboard.press(i === 1 ? 'Space' : 'Enter');
        } else await button.click();
        await expect
          .poll(() => server.writes[i])
          .toEqual({
            method: 'PUT',
            body: {
              quantity: 2,
              quantityFoil: n,
              // The foil count before each of the three presses.
              seen: { board: 'main', quantity: 2, quantityFoil: [1, 2, 3][i], quantityEtched: 2 },
            },
          });
        await expect(button).toBeFocused();
        await expect(foil.getByRole('menuitemradio')).toHaveAccessibleName(
          'Foil, ' + n + ' copies',
        );
        await expect(bar.getByRole('status')).toHaveText('Foil, ' + n + ' copies');
        await expect.poll(() => shown(bar)).toBe('✦' + n);
      }
      await page.keyboard.press('End');
      await expect(menu.locator('[data-id=printing]')).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await expect(menu.locator('[data-id=nonfoil]')).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(middle(bar)).toBeFocused();
      await press(middle(bar), keys);
      await press(menu.getByRole('menuitemradio', { name: /^Etched/ }), keys);
      await expect(menu).toHaveCount(0);
      expect(await shown(bar)).toBe('◆2');
      expect(server.writes).toHaveLength(3);
    },
  );
}

test('a ninth foil becomes ten without losing keyboard focus', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'mouse size');
  const { tile } = await openBinder(page, context, { ...NONE, quantityFoil: 9 });
  // Inside the two borders, 97 px fits ✦9 but not ✦10.
  await setTileWidth(tile, 99);
  const bar = await raise(page, tile, true);
  await bar.getByRole('button', { name: /Add a foil/ }).press('Enter');
  await expect(middle(bar)).toHaveAccessibleName(/10 copies .*Change copies,/);
  await expect(middle(bar)).toBeFocused();
});

test('removing the last copy from the menu takes the menu away with its tile', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'narrow mouse tile');
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const { tile, server } = await openBinder(page, context, { ...NONE, quantity: 1 }, 2);
  await setTileWidth(tile, 80);
  const bar = await raise(page, tile, true);
  await middle(bar).press('Enter');
  await menuOf(page)
    .getByRole('menuitem', { name: /Remove a regular/ })
    .press('Enter');
  await expect(tile).toHaveCount(0);
  await expect(menuOf(page)).toHaveCount(0);
  await expect(page.locator('.card-wrap .card-open').first()).toBeFocused();
  expect(server.writes[0].method).toBe('DELETE');
  expect(errors).toEqual([]);
});

test('at 320 px and double text both menus keep four digits and every control on screen', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375', 'phone');
  await resize(page, { width: 320, height: 667 });
  const { tile } = await openBinder(page, context, { ...NONE, quantityFoil: 9999 });
  await page.addStyleTag({ content: 'app-card-grid-filters {position:static !important}' });
  await textScale(page, 2);
  for (const width of [80, 270]) {
    await setTileWidth(tile, width);
    const bar = await raise(page, tile, true);
    await middle(bar).press('Enter');
    const menu = menuOf(page);
    await settle(page);
    await expect(menu.getByRole('group')).toHaveCount(width === 80 ? 3 : 0);
    await expect(menu.getByText('9,999', { exact: true })).toBeVisible();
    const printing = menu.locator('[data-id=printing] .menu-value');
    await expect(printing).toHaveText('SLD #589');
    const value = (await printing.boundingBox())!;
    const panel = (await menu.boundingBox())!;
    expect(value.y + value.height).toBeLessThanOrEqual(panel.y + panel.height);
    if (width === 80) {
      const rows = await menu.getByRole('group').evaluateAll((groups) =>
        groups.map((group) => {
          const box = (selector: string) => group.querySelector(selector)!.getBoundingClientRect();
          const label = box('[role=menuitemradio]');
          const dec = box('.fc-dec');
          const count = box('.fc-count');
          const inc = box('.fc-inc');
          return {
            columns: [dec.x, count.x, count.width, inc.x],
            below: dec.top - label.bottom,
            right: group.getBoundingClientRect().right - inc.right,
            targets: [dec.width, dec.height, inc.width, inc.height],
          };
        }),
      );
      for (const row of rows) {
        expect(row.columns).toEqual(rows[1].columns);
        expect(row.below).toBeGreaterThanOrEqual(-0.5);
        expect(row.right).toBeCloseTo(0, 1);
        expect(row.targets).toEqual([44, 44, 44, 44]);
      }
    }
    await noClippedControls(page, '.tile-menu');
    await noCutText(page, '.tile-menu');
    await noOverlappingText(page, '.tile-menu');
    expect(
      await menu.evaluate(
        (e) =>
          e.scrollWidth === e.clientWidth &&
          e.scrollHeight === e.clientHeight &&
          e.getBoundingClientRect().bottom <= innerHeight &&
          e.getBoundingClientRect().top >= 0,
      ),
    ).toBe(true);
    await capture(page, 'menu-320-double-' + width);
    await page.keyboard.press('Escape');
  }
});
