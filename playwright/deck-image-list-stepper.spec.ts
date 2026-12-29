import type { BrowserContext, Page } from '@playwright/test';
import { deck100 } from './support/deck-100';
import { capture, expect, fonts, openRoute, routeFixtures, sweep, test } from './support/kit';

// The deck's image list (list view, not the text style) draws its - / + with the text row's
// .list-btn: 44 px on touch or a phone, 36 px with a mouse (MtgEngine#682; they were 22 px at
// every size). The wider control would push every row's name and type into a narrower column, so
// when a row cannot keep them beside it, the name takes the width above it, and with less room
// still the type does too and the control shares the mana cost's line. Before, it took a line of
// its own: a 100-card list at 160% text on a phone grew by 40% that way (MtgEngine#685).

const ROW = '.card-list .card-row.list-drag-row';

// The 100-card list's total row height may not pass these, in px, with DejaVu Sans on both font
// tokens on a touch phone. Each is measured against master 4ee60ec6 (22 px buttons, the control
// on a line of its own past 9rem).
const BUDGET: Record<string, number> = {
  // 375 px, 100%: master 7306. Two 44 px buttons and the count leave the name 159 px of 279, and
  // three of the 100 names and types are wider than that (up to 191 px), so three rows gain a
  // line: 7362. No arrangement of a 112 px control beside the name avoids it.
  '375-t1-z1': Math.round(7306 * 1.01),
  // 320 px, 100%: master 7455. The name takes the width above the control, and the type and
  // cost sit beside it: 7824. The control on the cost line alone would be 8845 (+19%).
  '320-t1-z1': Math.round(7455 * 1.06),
  // MtgEngine#685: 375 px, 160% at most 15% over master before MtgEngine#664 (9743 px), which
  // still cut the names. Master: 13590.
  '375-t1.6-z1': Math.round(9743 * 1.15),
  // 320 px, 200%, zoom 2: no taller than master (20081). The type keeps the width there: beside
  // the control it wrapped onto so many lines that the list grew to 21598.
  '320-t2-z2': 20081,
};

const setZoom = (page: Page, zoom: number) =>
  page.evaluate((z) => {
    const host = document.querySelector('app-deck-detail')!;
    const ng = (window as unknown as { ng: Record<string, (el: Element) => unknown> }).ng;
    (ng['getComponent'](host) as { zoomLevel: number }).zoomLevel = z;
    ng['applyChanges'](host);
  }, zoom);

async function openDeck100(page: Page, context: BrowserContext) {
  await routeFixtures(page);
  const deck = deck100();
  await page.route(`**/api/decks/${deck.id}`, (r) => r.fulfill({ json: deck }));
  await page.route('**/api/collections/owned-oracle-ids', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/preferences', (r) =>
    r.fulfill({ contentType: 'application/json', body: '{"deckLayout":"list"}' }),
  );
  // A capture shows the real art; a check on CI draws the suite's placeholder instead.
  if (process.env['CAPTURE_DIR'])
    await page.route('https://cards.scryfall.io/**', (r) => r.continue());
  await fonts(page, 'dejavu');
  await openRoute(page, context, {
    id: 'deck-detail',
    path: '/deck/' + deck.id,
    ready: ROW,
    signedIn: true,
  });
  await expect(page.locator(ROW)).toHaveCount(100);
}

interface ListShape {
  /** Sum of the 100 rows' heights. */
  total: number;
  /**
   * Rows whose - / + stands under the cost although the whole cost fits beside it. Above the
   * cost's line, beside a name and type that wrap, is not under it.
   */
  ownLine: string[];
  /** Rows whose cost of two or more pips stands one pip a line. */
  pipColumns: string[];
  /** Type-line words drawn across two lines. */
  splitWords: string[];
  /** Distinct sizes (w x h) of the image rows' - / + buttons. */
  buttons: string[];
  /** For each column of rows, the distinct right edges of its - / + controls. */
  rightEdges: number[][];
}

/** Measures every image row of the list as drawn. */
const shape = (page: Page) =>
  page.locator(ROW).evaluateAll((rows): ListShape => {
    const buttons = new Set<string>();
    // Keyed by the row's left edge: a wide screen lays the list in columns.
    const rightEdges = new Map<number, Set<number>>();
    const ownLine: string[] = [];
    const pipColumns: string[] = [];
    const splitWords: string[] = [];
    let total = 0;
    for (const row of rows) {
      total += row.getBoundingClientRect().height;
      const ctl = row.querySelector('.card-actions')!.getBoundingClientRect();
      const column = Math.round(row.getBoundingClientRect().left);
      rightEdges.set(
        column,
        (rightEdges.get(column) ?? new Set<number>()).add(Math.round(ctl.right)),
      );
      for (const b of Array.from(row.querySelectorAll('.card-actions button'))) {
        const r = b.getBoundingClientRect();
        buttons.add(`${Math.round(r.width)}x${Math.round(r.height)}`);
      }
      const name = row.querySelector('.card-name')!.textContent!.trim();
      // A card with a cost: the control shares the cost's line whenever the whole cost fits
      // beside it, after the 8 px gap. A cost on one line is as wide as it needs (the pips and
      // their margins); one that wraps on a line of its own could not fit beside the control.
      const manaEl = row.querySelector('.card-mana');
      if (manaEl) {
        const mana = manaEl.getBoundingClientRect();
        const pips = Array.from(manaEl.querySelectorAll('i')).map((p) => p.getBoundingClientRect());
        const lines = new Set(pips.map((p) => Math.round(p.top))).size;
        const body = row.querySelector('.card-body')!.getBoundingClientRect().width;
        // On a line of its own the control is under the cost. Beside a name and type that wrap it
        // is centred above the cost's line, which is still beside the cost's column.
        const under = ctl.top >= mana.bottom - 0.5;
        if (under && lines === 1 && mana.width + 8 + ctl.width <= body - 0.5) ownLine.push(name);
        // A cost of two or more pips never stands one pip a line (a cell squeezed beside the
        // control at 320 px, 200% text and zoom 2 did that to Nicol Bolas' five).
        if (pips.length > 1 && lines === pips.length) pipColumns.push(name);
      }
      // No type word is split across two lines (a type column too narrow for "Planeswalker").
      const type = row.querySelector('.card-type span')!;
      const text = type.firstChild!;
      let at = 0;
      for (const word of type.textContent!.split(' ')) {
        const range = document.createRange();
        range.setStart(text, at);
        range.setEnd(text, at + word.length);
        at += word.length + 1;
        const tops = new Set(Array.from(range.getClientRects()).map((r) => Math.round(r.top)));
        if (tops.size > 1) splitWords.push(`${name}: ${word}`);
      }
    }
    return {
      total: Math.round(total),
      ownLine,
      pipColumns,
      splitWords,
      buttons: [...buttons],
      rightEdges: Array.from(rightEdges.values(), (edges) => Array.from(edges)),
    };
  });

test('deck image list: the - / + buttons are the 44 px tap target on touch or a phone and 36 px with a mouse, at every width, text size and zoom', async ({
  page,
  context,
}, info) => {
  test.skip(
    !['se-375', 'desktop-1280'].includes(info.project.name),
    'one touch and one mouse project sweep the sizes',
  );
  test.setTimeout(180_000);
  const touch = !!info.project.use.hasTouch;
  await openDeck100(page, context);
  for (const zoom of [1, 2]) {
    await setZoom(page, zoom);
    await sweep(page, {
      widths: [320, 375, 1280],
      scales: [1, 1.6, 2],
      each: async ({ where, width }) => {
        // A phone width draws the tap target with a mouse too (--ctl-h below $bp-phone).
        const side = touch || width < 640 ? 44 : 36;
        const { buttons, rightEdges } = await shape(page);
        expect(buttons, `${where}, zoom ${zoom}: - / + sizes`).toEqual([`${side}x${side}`]);
        expect(
          rightEdges.filter((edges) => edges.length > 1),
          `${where}, zoom ${zoom}: one right edge down each column`,
        ).toEqual([]);
      },
    });
  }
});

test('deck image list: the - / + shares the mana cost line when the cost fits beside it, no cost stands one pip a line, no type word splits, and a 100-card deck stays within its height budget', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375', 'one touch project sweeps the sizes');
  test.setTimeout(180_000);
  await openDeck100(page, context);
  const totals: Record<string, number> = {};
  for (const zoom of [1, 2]) {
    await setZoom(page, zoom);
    await sweep(page, {
      widths: [320, 375, 1280],
      scales: [1, 1.6, 2],
      each: async ({ where, width, scale }) => {
        const at = `${width}-t${scale}-z${zoom}`;
        const { total, ownLine, pipColumns, splitWords } = await shape(page);
        totals[at] = total;
        await capture(page, `deck100-${at}`, page.locator('.card-list').first());
        expect
          .soft(
            ownLine,
            `${where}, zoom ${zoom}: rows whose - / + is off a cost that fits beside it`,
          )
          .toEqual([]);
        expect.soft(pipColumns, `${where}, zoom ${zoom}: costs drawn one pip a line`).toEqual([]);
        expect
          .soft(splitWords, `${where}, zoom ${zoom}: type words split across lines`)
          .toEqual([]);
      },
    });
  }
  // The whole table, for a PR's before / after (the JSON reporter shows it).
  test.info().annotations.push({ type: 'list heights', description: JSON.stringify(totals) });
  for (const [at, budget] of Object.entries(BUDGET))
    expect
      .soft(totals[at], `${at}: the 100-card list's height (all: ${JSON.stringify(totals)})`)
      .toBeLessThanOrEqual(budget);
});
