import type { BrowserContext, Locator, Page } from '@playwright/test';
import {
  BINDER,
  ROW,
  serve,
  servePrintings,
  signetCard,
  signetRow,
  type Server,
} from './support/arcane-signet';
import {
  capture,
  expect,
  fonts,
  noCutText,
  noOverlappingText,
  openRoute,
  routeFixtures,
  settle,
  sweep,
  test,
  textScale,
} from './support/kit';

// The count tab's split tip and the tile's raised strip (MtgEngine#715). The tip (#635) showed
// on the same triggers that raise the strip (#637): the tile's hover and keyboard focus in its
// cell. It then drew over the strip's controls when it wrapped (a narrow tile, forced colours)
// or grew (200 % text), and said what the strip already says. The strip is now the finish
// counter's one bar, whose menu holds every finish's count (MtgEngine#741). While it is up the
// tip yields; on its own (the tab's hover, a long press, a cell whose strip is down) it shows. Arcane Signet on SLD 589 (old frame,
// real Scryfall art in captures), holding three finishes, in DejaVu Sans (CI's face).

const CELL = `.card-wrap[data-card-id="${ROW}"]`;
const SPLIT = { quantity: 2, quantityFoil: 1, quantityEtched: 1 };
const SPLIT_TEXT = '2 regular · 1 foil · 1 etched';
const WIDTHS = [320, 375, { width: 667, height: 375 }, 1280, 1920];
const ZOOMS = [0.5, 0.75, 1, 1.5, 2];

const isTouch = (info: { project: { use: { hasTouch?: boolean } } }) => !!info.project.use.hasTouch;

async function openBinder(page: Page, context: BrowserContext): Promise<Locator> {
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  const server: Server = { rows: [signetRow(SPLIT)], writes: [] };
  await serve(page, server);
  await servePrintings(page);
  await page.route('**/api/cards/search*', (r) => r.fulfill({ json: [signetCard()] }));
  // The card's real Scryfall art, so a capture shows the tip and strip over a real card.
  if (process.env['CAPTURE_DIR'])
    await page.route('https://cards.scryfall.io/**', (r) => r.continue());
  await openRoute(page, context, {
    id: 'collection-detail',
    path: `/collection/${BINDER}`,
    ready: '.card-wrap',
    signedIn: true,
  });
  // At 320 px and 200 % text the sticky filter bar can be taller than the phone and sit over
  // every tile (MtgEngine#489); this measures the tile, so the bar scrolls with the page.
  await page.addStyleTag({ content: 'app-card-grid-filters { position: static !important; }' });
  const cell = page.locator(CELL);
  await expect(cell.locator('.card-tile')).toBeVisible();
  return cell;
}

async function setZoom(page: Page, zoom: number) {
  await page.evaluate(
    (z) =>
      document
        .querySelector<HTMLElement>('.card-grid')!
        .style.setProperty('--card-zoom', String(z)),
    zoom,
  );
}

/** Raises the strip by pointer: the pointer on the middle of the card. */
async function hoverCard(page: Page, cell: Locator) {
  await page.mouse.move(0, 0);
  await cell.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  const box = (await cell.locator('.card-tile').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await settle(page);
}

/** Raises the strip by keyboard: from the tile's own stop, Tab into the strip's first control. */
async function keyIntoStrip(page: Page, cell: Locator) {
  await page.mouse.move(0, 0);
  await cell.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await cell.locator('.card-open').focus();
  const strip = cell.locator('.card-bottom');
  for (let i = 0; i < 6; i++) {
    if (await strip.evaluate((s) => s.contains(document.activeElement))) break;
    await page.keyboard.press('Tab');
  }
  await expect(strip.locator(':focus-visible')).toHaveCount(1);
  await settle(page);
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const overlap = (a: Box, b: Box) =>
  Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
  Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;

/** The strip is up, and no line of the tip is drawn over it or over any of its controls. */
async function expectTipClearOfStrip(page: Page, scope: string, at: string, cutText = true) {
  const seen = await page.locator(scope).evaluate((w) => {
    const box = (e: Element) => {
      const r = e.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    };
    const strip = w.querySelector('.card-bottom')!;
    const tip = w.querySelector('.count-tab-tip')!;
    const controls = Array.from(strip.querySelectorAll('button')).filter(
      (e) => e.getClientRects().length > 0,
    );
    return {
      stripUp: getComputedStyle(strip).opacity === '1',
      tipShown: getComputedStyle(tip).visibility === 'visible',
      tipLines: Array.from(tip.getClientRects()).map((r) => ({
        left: r.left,
        top: r.top,
        right: r.right,
        bottom: r.bottom,
      })),
      controls: controls.map((c) => ({ name: c.textContent?.trim() || c.tagName, box: box(c) })),
    };
  });
  expect(seen.stripUp, `${at}: the strip is up`).toBe(true);
  expect(seen.controls.length, `${at}: the strip has controls`).toBeGreaterThan(0);
  if (seen.tipShown)
    for (const line of seen.tipLines)
      for (const c of seen.controls)
        expect(overlap(line, c.box), `${at}: the tip is drawn over the strip's "${c.name}"`).toBe(
          false,
        );
  await noOverlappingText(page, scope, { where: at });
  if (cutText) await noCutText(page, scope, { where: at });
}

test('with the strip raised by hover, the tip never covers a strip control', async ({
  page,
  context,
}, info) => {
  test.skip(isTouch(info), 'hover is a pointer state; touch raises the strip by key or sheet');
  test.setTimeout(300_000);
  const cell = await openBinder(page, context);
  await sweep(page, {
    widths: WIDTHS,
    scales: [1, 2],
    each: async ({ where, width, scale }) => {
      for (const zoom of ZOOMS) {
        await setZoom(page, zoom);
        await hoverCard(page, cell);
        await expectTipClearOfStrip(page, CELL, `hover, ${where}, zoom ${zoom}`);
        if (zoom === 1) await capture(page, `hover-${width}-${scale! * 100}`, cell);
      }
    },
  });
});

test('with the strip raised by keyboard, the tip never covers a strip control', async ({
  page,
  context,
}) => {
  test.setTimeout(300_000);
  const cell = await openBinder(page, context);
  await sweep(page, {
    widths: WIDTHS,
    scales: [1, 2],
    each: async ({ where, width, scale }) => {
      for (const zoom of ZOOMS) {
        await setZoom(page, zoom);
        await keyIntoStrip(page, cell);
        await expectTipClearOfStrip(page, CELL, `keyboard, ${where}, zoom ${zoom}`);
        if (zoom === 1) await capture(page, `key-${width}-${scale! * 100}`, cell);
      }
    },
  });
});

test('after the touch sheet, a key into the strip raises it with the tip clear of it', async ({
  page,
  context,
}, info) => {
  test.skip(!isTouch(info), 'the quantity sheet is the touch surface');
  const cell = await openBinder(page, context);
  for (const scale of [1, 2] as const) {
    await textScale(page, scale);
    // Focus off the strip, so it is down and the tap lands on the card.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await cell.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await settle(page);
    await cell.locator('.ct-art').tap({ position: { x: 20, y: 40 } });
    const sheet = page.getByRole('dialog', { name: 'Arcane Signet' });
    await expect(sheet).toBeVisible();
    await settle(page);
    await noOverlappingText(page, CELL, { where: `sheet open, ${scale * 100}%` });
    await capture(page, `sheet-${scale * 100}`);
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await keyIntoStrip(page, cell);
    await expectTipClearOfStrip(page, CELL, `after the sheet, ${scale * 100}% text`);
    await capture(page, `after-sheet-${scale * 100}`, cell);
  }
});

test('with the strip down, the tab still shows the split', async ({ page, context }, info) => {
  const cell = await openBinder(page, context);
  const tab = cell.locator('app-count-tab');
  const tip = tab.locator('.count-tab-tip');
  await expect(tip).toHaveText(SPLIT_TEXT);
  if (isTouch(info)) {
    // A held finger on the tab.
    await tab.dispatchEvent('pointerdown', { pointerType: 'touch', isPrimary: true });
    await expect(tip).toBeVisible({ timeout: 2000 });
    await tab.dispatchEvent('pointerup', { pointerType: 'touch', isPrimary: true });
    await expect(tip).toBeHidden();
    return;
  }
  // The pointer on the tab itself: the card is not hovered, its strip stays down.
  await page.mouse.move(0, 0);
  await tab.hover();
  await settle(page);
  await expect(tip).toBeVisible();
  await expect(cell.locator('.card-bottom')).toHaveCSS('opacity', '0');
  await noOverlappingText(page, CELL, { where: 'tab hover' });
  await capture(page, 'tab-hover', cell);
  // WCAG 1.4.13: Escape puts it away with the pointer still there, until the pointer comes back.
  await page.keyboard.press('Escape');
  await expect(tip).toBeHidden();
  await page.mouse.move(0, 0);
  await tab.hover();
  await expect(tip).toBeVisible();
  // Select mode keeps the strip down, so the card's hover shows the split as before.
  await page.mouse.move(0, 0);
  await page.locator('.collection-select').click();
  await expect(cell.locator('.tile-select')).toBeVisible();
  await hoverCard(page, cell);
  await expect(tip).toBeVisible();
  await capture(page, 'select-hover', cell);
});

test('a pointer on its way to the card never flashes the tip', async ({ page, context }, info) => {
  test.skip(isTouch(info), 'a pointer passing over is a mouse state');
  const cell = await openBinder(page, context);
  const tip = cell.locator('.count-tab-tip');
  await cell.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await settle(page);
  // The cell's own edge, above the card and right of the tab: neither the card nor the tab is
  // under the pointer, so no bar is up and nothing asked for the split.
  const box = (await cell.boundingBox())!;
  const card = (await cell.locator('.card-tile').boundingBox())!;
  await page.mouse.move(card.x + card.width - 10, (box.y + card.y) / 2);
  expect(await cell.evaluate((e) => e.matches(':hover') && !e.querySelector(':hover'))).toBe(true);
  await page.waitForTimeout(500);
  await expect(tip).toBeHidden();
  // Over the tab the split waits for the pointer to rest: the time from the pointer's arrival
  // to the first frame that draws the tip, read in the page.
  await page.mouse.move(0, 0);
  const waited = tip.evaluate(
    (drawn) =>
      new Promise<number>((done) => {
        drawn.parentElement!.addEventListener(
          'pointerenter',
          () => {
            let from = 0;
            const look = (now: number) => {
              from ||= now;
              if (getComputedStyle(drawn).visibility === 'visible') done(now - from);
              else requestAnimationFrame(look);
            };
            requestAnimationFrame(look);
          },
          { once: true },
        );
      }),
  );
  await cell.locator('app-count-tab').hover();
  expect(await waited).toBeGreaterThan(200);
  // Gone at once when the pointer leaves.
  await page.mouse.move(0, 0);
  await expect(tip).toBeHidden();
});

/** Shows the tip with the strip down: the pointer on the tab, or a held finger. */
async function showTip(page: Page, cell: Locator, touch: boolean) {
  const tab = cell.locator('app-count-tab');
  await page.mouse.move(0, 0);
  await cell.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  if (touch) await tab.dispatchEvent('pointerdown', { pointerType: 'touch', isPrimary: true });
  else await tab.hover();
  await expect(tab.locator('.count-tab-tip')).toBeVisible({ timeout: 2000 });
  await settle(page);
}

test('the tip keeps each count on one line with its finish', async ({ page, context }, info) => {
  // MtgEngine#728: "2 regular · 1 / foil · 1 etched" broke a count from its finish.
  test.setTimeout(300_000);
  const touch = isTouch(info);
  const cell = await openBinder(page, context);
  const tab = cell.locator('app-count-tab');
  await sweep(page, {
    widths: WIDTHS,
    scales: [1, 2],
    each: async ({ where, width, scale }) => {
      // In the grid's first column and in its last, where a wide tip would leave the screen.
      for (const [zoom, column] of ZOOMS.flatMap((z) => [
        [z, 'auto'] as const,
        [z, '-2 / -1'] as const,
      ])) {
        await setZoom(page, zoom);
        await cell.evaluate((e, c) => ((e as HTMLElement).style.gridColumn = c), column);
        await showTip(page, cell, touch);
        const at = `${where}, zoom ${zoom}, column ${column}`;
        // Each "N finish", with the "·" after it, as a range over the tip's text nodes: its
        // line tops. A line may break after a "·", never inside a pair or before its "·".
        const pairs = await tab.locator('.count-tab-tip').evaluate((tip) => {
          const nodes: { node: Text; start: number }[] = [];
          let text = '';
          const walk = document.createTreeWalker(tip, NodeFilter.SHOW_TEXT);
          for (let n = walk.nextNode(); n; n = walk.nextNode()) {
            nodes.push({ node: n as Text, start: text.length });
            text += n.textContent;
          }
          const at = (i: number) => {
            const hit = nodes.filter((n) => n.start <= i).pop()!;
            return [hit.node, i - hit.start] as const;
          };
          const tipBox = tip.getBoundingClientRect();
          // What is left of the page's width once every clipping ancestor has cut it.
          let left = 0;
          let right = document.documentElement.clientWidth;
          for (let e = tip.parentElement; e; e = e.parentElement) {
            if (getComputedStyle(e).overflowX === 'visible') continue;
            const box = e.getBoundingClientRect();
            left = Math.max(left, box.left);
            right = Math.min(right, box.right);
          }
          return Array.from(text.matchAll(/(\d+ [a-z]+)(\s·)?/g)).map((m) => {
            const range = document.createRange();
            range.setStart(...at(m.index!));
            range.setEnd(...at(m.index! + m[0].length - 1));
            range.setEnd(range.endContainer, range.endOffset + 1);
            const rects = Array.from(range.getClientRects()).filter((r) => r.width > 0);
            return {
              pair: m[1],
              lines: new Set(rects.map((r) => Math.round(r.top))).size,
              inside: rects.every(
                (r) => r.left >= tipBox.left - 0.5 && r.right <= tipBox.right + 0.5,
              ),
              seen: rects.every((r) => r.left >= left - 0.5 && r.right <= right + 0.5),
            };
          });
        });
        expect(
          pairs.map((p) => p.pair),
          at,
        ).toEqual(['2 regular', '1 foil', '1 etched']);
        for (const p of pairs) {
          expect(p.lines, `${at}: "${p.pair}" or its "·" is broken across lines`).toBe(1);
          expect(p.inside, `${at}: "${p.pair}" runs out of the tip`).toBe(true);
          expect(p.seen, `${at}: "${p.pair}" is cut by the tile or the screen`).toBe(true);
        }
        // The whole window: a shot of the cell would crop a tip wider than the tile.
        if (zoom === 1)
          await capture(page, `tip-${width}-${scale! * 100}${column === 'auto' ? '' : '-last'}`);
        if (touch) await tab.dispatchEvent('pointerup', { pointerType: 'touch', isPrimary: true });
      }
    },
  });
});

test('on an Add Cards board tile the raised strip takes the tip’s place too', async ({
  page,
  context,
}, info) => {
  test.skip(!['desktop-1280', 'desktop-1920'].includes(info.project.name), 'tiles from 900 px');
  await openBinder(page, context);
  await page.getByRole('button', { name: /^View:/ }).click();
  await page.getByRole('dialog', { name: 'View' }).getByRole('button', { name: 'Build' }).click();
  const pane = page.locator('app-card-search-panel.is-open');
  await pane.locator('.search-input').fill('Arcane Signet');
  // The 350 ms debounce runs on Date.now, which openRoute fixed: move the clock past it.
  const now = await page.evaluate(() => Date.now());
  await page.clock.setFixedTime(now + 5000);
  const scope = 'app-card-search-panel .result-cell';
  const cell = page.locator(scope).first();
  const tip = cell.locator('.count-tab-tip');
  await expect(tip).toHaveText(SPLIT_TEXT);
  for (const scale of [1, 2] as const) {
    await textScale(page, scale);
    await cell.evaluate((e) => e.scrollIntoView({ block: 'end' }));
    await settle(page);
    const box = (await cell.locator('.result-tile').boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height - 8);
    await settle(page);
    await expectTipClearOfStrip(page, scope, `Add Cards hover, ${scale * 100}% text`, false);
    await expect(tip).toBeHidden();
    // The whole window: an element shot scrolls the panel, which moves the cell off the pointer.
    await capture(page, `add-cards-strip-${scale * 100}`);
    // The tab's own hover, the strip down: the split shows.
    await page.mouse.move(0, 0);
    await cell.locator('app-count-tab').hover();
    await settle(page);
    await expect(tip).toBeVisible();
    await capture(page, `add-cards-tab-${scale * 100}`);
  }
  // A click opens the card's description over it: the strip stays down, and the tip does not
  // draw over the description's text either.
  const tile = cell.locator('.result-tile');
  await page.mouse.move(0, 0);
  await cell.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await settle(page);
  const art = (await tile.boundingBox())!;
  await page.mouse.click(art.x + art.width / 2, art.y + art.height / 3);
  await expect(tile).toHaveClass(/has-info/);
  await settle(page);
  await expect(tile.locator('.card-bottom')).toHaveCSS('opacity', '0');
  await expect(tip).toBeHidden();
  await noOverlappingText(page, scope, { where: 'Add Cards description' });
  await capture(page, 'add-cards-description');
});
