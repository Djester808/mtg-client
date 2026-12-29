import type { BrowserContext, Page } from '@playwright/test';
import { DECK_READY } from './support/deck-page';
import {
  capture,
  expect,
  fonts,
  noHorizontalScroll,
  openRoute,
  resize,
  routeFixtures,
  settle,
  settleLayout,
  sweep,
  test,
} from './support/kit';

// MtgEngine#599: on /deck/:id at 1280 the header's back button sat at x=28 (a literal 28 px
// header padding) while the board tabs, the filter button and the list rows sat at x=0 (list
// view drops the board's 24 px padding but kept the bands' -24 px bleed), and on a phone the
// header sat at 16 while the board sat at 8. Every block of the page starts at one inset, the
// page gutter `--page-x`. Each block's drawn left edge is measured against the header's, in
// DejaVu Sans for both font tokens (the face CI draws), at 100% and 200% text.
//
// A short landscape phone moves the header into a rail at the left (MtgEngine#534) and the
// board tabs with it (#555); there the blocks of the cards' column share their column's gutter.

const DECK = 'd0000000-0000-4000-8000-000000000103';

// `row` is the band a row paints (hover and violation fills); `lead` is the row's first column,
// which starts where the group heading's label does. Visual view's cards have no band.
const VIEWS = [
  { name: 'list', layout: 'list', text: false, row: '.card-row', lead: '.card-row .card-thumb' },
  {
    name: 'text list',
    layout: 'list',
    text: true,
    row: '.card-row.list-row',
    lead: '.card-row.list-row .list-qty',
  },
  { name: 'visual', layout: 'visual', text: false, row: '.visual-card', lead: null },
];

async function openDeck(page: Page, context: BrowserContext, view: (typeof VIEWS)[number]) {
  await routeFixtures(page);
  // Registered after routeFixtures, so this answer wins: the view the deck opens in.
  await page.route('**/api/preferences', (r) => r.fulfill({ json: { deckLayout: view.layout } }));
  await fonts(page, 'dejavu');
  await openRoute(page, context, {
    id: 'deck-detail',
    path: '/deck/' + DECK,
    ready: DECK_READY,
    signedIn: true,
  });
  if (view.text) {
    await page.evaluate(() => {
      const host = document.querySelector('app-deck-detail')!;
      const ng = (window as unknown as { ng: Record<string, (el: Element) => unknown> }).ng;
      (ng['getComponent'](host) as { setTextStyle(on: boolean): void }).setTextStyle(true);
      ng['applyChanges'](host);
    });
  }
  await expect(page.locator(`app-deck-detail :is(${view.row})`).first()).toBeVisible();
  await settle(page);
}

interface Edges {
  /** The gutter every block starts at: the header's, or the cards' column's beside a rail. */
  gutter: number;
  /** `--page-x` where the gutter is measured. */
  pageX: number;
  /** Is the header a rail beside the cards rather than a band above them? */
  rail: boolean;
  blocks: Record<string, number | null>;
  /** Is the filter control beside the board tabs, on their row? */
  beside: boolean;
  /** Inside the bands: the first group heading's label and the first row's first column. */
  label: number | null;
  lead: number | null;
}

/** Left edges of the page's blocks, each its drawn box, and the gutter they should share. */
function measure(page: Page, view: (typeof VIEWS)[number]): Promise<Edges> {
  return page.evaluate(({ row: rowSel, lead: leadSel }) => {
    const q = (sel: string) => document.querySelector<HTMLElement>(`app-deck-detail ${sel}`);
    const shown = (el: Element) => {
      const b = el.getBoundingClientRect();
      return b.width > 0 && b.height > 0 && getComputedStyle(el).visibility !== 'hidden';
    };
    const left = (el: Element | null) => (el && shown(el) ? el.getBoundingClientRect().left : null);
    const header = q('.detail-header')!;
    const area = q('.groups-area')!;
    const rail = header.getBoundingClientRect().right <= area.getBoundingClientRect().left + 1;
    // The filter bar's first control: the leftmost box its row paints, a frame, a fill or
    // text. The narrow bar's Filters button; at full width a cluster's caption or the frame
    // of its first control (the button inside a segmented frame sits a few px in, as the
    // board tabs' buttons sit inside theirs).
    const transparent = (c: string) => c === 'transparent' || /, 0\)$|\/ 0\)$/.test(c);
    const paints = (el: Element) => {
      const cs = getComputedStyle(el);
      const framed = parseFloat(cs.borderLeftWidth) > 0 && !transparent(cs.borderLeftColor);
      const filled = !transparent(cs.backgroundColor) || cs.backgroundImage !== 'none';
      const text = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent!.trim());
      return framed || filled || text;
    };
    const controls = Array.from(
      document.querySelectorAll('app-deck-detail app-card-grid-filters .cgf-row *'),
    ).filter((el) => shown(el) && paints(el));
    const filter = controls.length
      ? Math.min(...controls.map((el) => el.getBoundingClientRect().left))
      : null;
    // Where the board tabs and the filter control share one toolbar row (MtgEngine#847), only
    // the tabs start that row, so only they answer to the gutter.
    const tabs = q('.board-row .board-tabs')?.getBoundingClientRect();
    const beside =
      !!tabs &&
      controls.some((el) => {
        const b = el.getBoundingClientRect();
        return b.left >= tabs.right && b.top < tabs.bottom && b.bottom > tabs.top;
      });
    const blocks: Record<string, number | null> = {
      'board tabs': left(q('.board-row .board-tabs')),
      'filter control': filter,
      'first group heading': left(q('.group-header')),
      // A list row's fill reaches out past its thumbnail, so its content starts the block.
      'first row': left(q(leadSel ?? `:is(${rowSel})`)),
    };
    const box = rail ? area : header;
    const pageX = parseFloat(getComputedStyle(box).getPropertyValue('--page-x'));
    if (!rail) blocks['header back button'] = left(q('.detail-header > .back-btn'));
    return {
      gutter: box.getBoundingClientRect().left + pageX,
      pageX,
      rail,
      blocks,
      beside,
      label: left(q('.group-header .group-label')),
      lead: leadSel ? left(q(leadSel)) : null,
    };
  }, view);
}

for (const view of VIEWS) {
  test(`deck ${view.name}: the header, board tabs, filter control and rows share the page gutter`, async ({
    page,
    context,
  }) => {
    await openDeck(page, context, view);
    await sweep(page, {
      widths: [320, 375, { width: 667, height: 375 }, 768, 1024, 1280, 1920],
      height: 800,
      scales: [1, 2],
      each: async ({ where, width, scale }) => {
        await capture(page, `deck-${view.layout}${view.text ? '-text' : ''}-${width}-x${scale}`);
        const edges = await measure(page, view);
        expect(edges.pageX, `--page-x at ${where}`).toBeGreaterThan(0);
        const off = Object.entries(edges.blocks)
          .filter(([name]) => !(edges.beside && name === 'filter control'))
          .filter(([, x]) => x !== null && Math.abs(x - edges.gutter) > 1)
          .map(([name, x]) => `${name} at x=${x!.toFixed(1)}`);
        // Soft, so one run reports every size and text step that is off.
        expect
          .soft(
            off,
            `${view.name} at ${where}${edges.rail ? ' (header in the rail)' : ''}: ` +
              `every block starts at the gutter x=${edges.gutter} (--page-x ${edges.pageX})`,
          )
          .toEqual([]);
        if (view.lead) {
          expect(edges.lead, `the first row's first column is drawn at ${where}`).not.toBeNull();
          expect
            .soft(
              Math.abs(edges.lead! - edges.label!),
              `${view.name} at ${where}: the first row's first column (x=${edges.lead}) starts ` +
                `at the group heading's label (x=${edges.label})`,
            )
            .toBeLessThanOrEqual(1);
        }
        // Every block is on the page: a block missing from the measurement proves nothing.
        expect(edges.blocks['first row'], `a row is drawn at ${where}`).not.toBeNull();
        expect(
          edges.blocks['filter control'],
          `a filter control is drawn at ${where}`,
        ).not.toBeNull();
        await noHorizontalScroll(page, `${view.name} at ${where}`);
        // The board pans inside its own scroll box, which the page-level check above does not
        // see: on master the bands' -24 px bleed made list view's board 48 px wider than its
        // box, so it scrolled sideways and faded its right edge (`can-scroll-right`).
        const board = await boardEdges(page);
        expect.soft(board.pan, `${view.name} at ${where}: px the board pans sideways`).toBe(0);
        expect
          .soft(board.fade, `${view.name} at ${where}: the fade classes match the overflow`)
          .toEqual(board.overflow);
      },
    });
  });
}

/**
 * The board's real overflow and the fade classes `appScrollEdges` put on it. The directive's
 * own 2 px slack is the same here, so a fractional scrollLeft at an end is not a mismatch.
 */
function boardEdges(page: Page) {
  return page.evaluate(() => {
    const area = document.querySelector<HTMLElement>('app-deck-detail .groups-area')!;
    return {
      pan: area.scrollWidth - area.clientWidth,
      overflow: {
        left: area.scrollLeft > 2,
        right: area.scrollLeft + area.clientWidth < area.scrollWidth - 2,
      },
      fade: {
        left: area.classList.contains('can-scroll-left'),
        right: area.classList.contains('can-scroll-right'),
      },
    };
  });
}

// MtgEngine#642: the board's fade class outlived a resize. The page opens at 1920 px, where
// the visual view's columns overflow nothing, then goes down to 320 and back; the class has to
// follow the real overflow after each step, not the geometry of the step before.
test('deck visual: the board fade classes follow its overflow through resizes', async ({
  page,
  context,
}) => {
  await openDeck(page, context, VIEWS[2]);
  const steps = [
    { width: 1920, height: 800 },
    { width: 320, height: 800 },
    { width: 1920, height: 800 },
    { width: 375, height: 667 },
    { width: 1280, height: 800 },
    { width: 320, height: 800 },
  ];
  for (const size of steps) {
    await resize(page, size);
    await settleLayout(page);
    const board = await boardEdges(page);
    expect
      .soft(board.fade, `${size.width} x ${size.height}: scrollWidth - clientWidth = ${board.pan}`)
      .toEqual(board.overflow);
  }
});
