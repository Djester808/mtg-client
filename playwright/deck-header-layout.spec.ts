import type { BrowserContext, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DECK } from './support/deck-layout-dialogs';
import { openDeckDrawer } from './support/deck-page';
import { openDeckView, closeDeckView, pickDeckLayout } from './support/deck-view';
import {
  capture,
  expect,
  noHorizontalScroll,
  sweep,
  fonts,
  openRoute,
  resize,
  routeFixtures,
  settle,
  test,
  textScale,
} from './support/kit';
import { ctlHeight } from './support/look';

// The deck header (MtgEngine#848, #1098): one wrapping desktop row,
// 10 px between a phone's first two lines, quiet tags, the switch on the first
// screen of a phone held sideways, and a page that scrolls when a window is narrow and short.

const TYPES = ['Creature', 'Instant', 'Sorcery', 'Artifact', 'Enchantment', 'Planeswalker', 'Land'];

const facetChips = (page: Page, facet: string) =>
  page.getByRole('dialog', { name: 'Filters' }).locator(`[data-chips="${facet}"]`);

async function openDeck(
  page: Page,
  context: BrowserContext,
  width: number,
  height: number,
  cards?: number,
  pair = false,
) {
  await resize(page, { width, height });
  await routeFixtures(page);
  await page.route(/\/api\/decks\/[^/]+$/, (r) => {
    const deck = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'deck-detail.json'), 'utf8'));
    if (pair) {
      deck.name = 'The very long tale of two commanders and their unlikely allies in the graveyard';
      deck.commanderOracleId = 'oracle-0';
      deck.secondaryCommanderOracleId = 'oracle-1';
    }
    // A Commander deck short of its hundred, with two tags.
    return r.fulfill({
      json: {
        ...deck,
        // `cards` copies of the fixture's first card, one row each, over the seven types.
        ...(cards && {
          cards: Array.from({ length: cards }, (_, i) => ({
            ...deck.cards[0],
            id: `row-${i}`,
            oracleId: `oracle-${i}`,
            quantity: 1,
            cardDetails: {
              ...deck.cards[0].cardDetails,
              cardId: `oracle-${i}`,
              name: (pair && ['Tymna the Weaver', 'Thrasios, Triton Hero'][i]) || `Card ${i}`,
              cardTypes: [TYPES[i % TYPES.length]],
            },
          })),
        }),
        format: 'commander',
        tags: ['graveyard', 'sacrifice'],
        legality: {
          isLegal: false,
          issues: pair
            ? ['DeckSize']
            : cards === 100
              ? ['NoCommander']
              : ['DeckSize', 'NoCommander'],
          cards: [],
          minCards: 100,
          maxCards: 100,
        },
      },
    });
  });
  await openRoute(page, context, {
    id: 'deck',
    path: DECK,
    ready: '.detail-header .deck-status-btn',
    signedIn: true,
  });
  await fonts(page, 'dejavu');
}

for (const state of ['normal', 'pair', 'commander', 'suggest', 'stats'] as const) {
  test(`workspace rows and first card with ${state}`, async ({ page, context }, info) => {
    const panel = state !== 'normal' && state !== 'pair';
    await openDeck(page, context, 1280, 800, state === 'pair' ? 99 : 100, state === 'pair');
    if (state === 'pair')
      await expect(page.locator('.tool-btn--cmdr')).toContainText(
        'Tymna the Weaver + Thrasios, Triton Hero',
      );
    await expect(page.locator('.deck-status-btn')).toHaveText('Commander · 1 to fix');
    await byType(page, 'Stacks');
    if (panel) {
      await openDeckDrawer(page, state);
      const drawer = state === 'suggest' ? '.suggestions-panel-wrap' : '.side-panel';
      await expect(page.locator(drawer + '.is-open')).toBeVisible();
    }
    await sweep(page, {
      widths: panel ? [1280] : [640, 744, 834, 899],
      height: panel ? 800 : 1133,
      scales: [1, 2],
      each: async ({ width, scale, where }) => {
        const row = await toolbar(page);
        const b = await boxes(page);
        const name = `deck-${state}-${width}-${scale}`;
        await capture(page, name);
        await noHorizontalScroll(page, where);

        const { seg, search, filters, view } = row;
        // The switch folds as a unit. The search and both triggers always stay together.
        const lines = new Set(Object.values(row).map((r) => r.top));
        expect(lines.size, where).toBe(scale === 1 && width >= 899 ? 1 : 2);
        expect(filters.top, where).toBeCloseTo(search.top, 0);
        expect(view.top, where).toBeCloseTo(search.top, 0);
        expect(search.width, where).toBeGreaterThanOrEqual(240);
        expect(filters.left - search.left - search.width, where).toBeCloseTo(8, 0);
        expect(view.left - filters.left - filters.width, where).toBeCloseTo(8, 0);
        expect(search.left, where).toBeCloseTo(
          lines.size === 1 ? seg.left + seg.width + 8 : seg.left,
          0,
        );
        if (scale === 1) {
          for (const box of Object.values(row))
            expect(box.height, where).toBeCloseTo(ctlHeight(info.project.use.hasTouch, width), 0);
        }
        // The board switch's thumb has the frame's 3 px on every side of its option.
        const thumb = await page.evaluate(() => {
          const tabs = document.querySelector('.board-row .board-tabs')!.getBoundingClientRect();
          const t = document.querySelector('.board-row .ctl-seg-thumb')!.getBoundingClientRect();
          const gaps = [t.left - tabs.left, t.top - tabs.top, tabs.bottom - t.bottom];
          // At large text the options stack, and only the chosen one is under the thumb.
          return tabs.height > 2 * t.height ? gaps.slice(0, 2) : gaps;
        });
        for (const gap of thumb) expect(gap, `thumb, ${where}`).toBeCloseTo(3, 0);
        if (!panel) {
          // The commander stays named on the page, on the format's line.
          const commander = page.locator('.deck-line--facts .tool-btn--cmdr');
          await expect(commander).toContainText(
            state === 'pair' ? 'Tymna the Weaver + Thrasios, Triton Hero' : 'Choose commander',
          );
          // At any text size the actions end the row they are on.
          const last = (await page.locator('.header-add-btn').boundingBox())!;
          expect(last.x + last.width, where).toBeCloseTo(width - b.pad, 0);
          if (scale === 1) {
            const box = (await commander.boundingBox())!;
            const insights = (await page.locator('.deck-insights-btn').boundingBox())!;
            const add = (await page.locator('.header-add-btn').boundingBox())!;
            const mid = box.y + box.height / 2;
            // Two even lines of a long pair at most, never a column of one word a line.
            expect(box.height, where).toBeLessThanOrEqual(
              ctlHeight(info.project.use.hasTouch, width) + 4,
            );
            // One line from 744 px. Below, the line breaks before the commander.
            if (width >= 744) expect(mid, where).toBeCloseTo(middle(b.format), 0);
            else expect(box.y, where).toBeGreaterThan(b.format.top + b.format.height);
            expect(insights.y + insights.height / 2, where).toBeCloseTo(mid, 0);
            // The row ends where Add cards does, and so does the toolbar under it.
            expect(add.x + add.width, where).toBeCloseTo(width - b.pad, 0);
            expect(view.left + view.width, where).toBeCloseTo(add.x + add.width, 0);
          }
        } else {
          const view = page.locator('.view-trigger');
          await expect(view).toHaveAccessibleName('View: Stacks · by Type');
          // A panel lies over the board and narrows nothing, so View keeps its words.
          await expect(view.locator('.full-words')).toBeVisible();
          await expect(view.locator('.phone-word')).toBeHidden();
        }
        expect(b.card!.top, where).toBeGreaterThanOrEqual(view.top + view.height);
        // A narrow heading is two lines since #1157 (the name, then its count): only there
        // may the first card sit one heading line lower at large text.
        const under = await page
          .locator('.group-header')
          .first()
          .evaluate(
            (head) =>
              head.querySelector('.group-count')!.getBoundingClientRect().top >=
              head.querySelector('.group-label')!.getBoundingClientRect().bottom - 0.5,
          );
        expect(b.card!.top, where).toBeLessThanOrEqual(
          view.top + (scale === 1 ? 110 : under ? 190 : 150),
        );
        if (scale === 1 && state === 'normal')
          expect(b.card!.top, where).toBeLessThanOrEqual(width >= 744 ? 360 : 400);
        if (width === 744 && state === 'normal' && scale === 1) {
          await page.locator('.filter-input').focus();
          const stops = page.locator(
            '.cgf-row .search-mode, .cgf-row .filters-trigger, .cgf-row .view-trigger',
          );
          await expect(stops).toHaveCount(5);
          for (const stop of await stops.all()) {
            await page.keyboard.press('Tab');
            await expect(stop).toBeFocused({ timeout: 2000 });
          }
        }
      },
    });
  });
}

test('workspace rows keep the binder search beside Filters, View and Select', async ({
  page,
  context,
}, info) => {
  await routeFixtures(page);
  await openRoute(page, context, {
    id: 'collection-detail',
    path: '/collection/c0000000-0000-4000-8000-000000000001',
    ready: '.card-wrap',
    signedIn: true,
  });
  await fonts(page, 'dejavu');
  await sweep(page, {
    widths: [640, 744, 834, 899],
    height: 800,
    scales: [1, 2],
    each: async ({ width, scale, where }) => {
      const name = 'binder-' + width + '-' + scale;
      await capture(page, name);
      await noHorizontalScroll(page, where);
      if (scale !== 1) return;
      const g = await page.evaluate(() => {
        const all = (selector: string) =>
          Array.from(document.querySelectorAll(selector), (e) => e.getBoundingClientRect());
        const header = document.querySelector('app-collection-detail .detail-header')!;
        const pad = parseFloat(getComputedStyle(header).paddingRight);
        return {
          tools: all('.filter-input,.filters-trigger,.view-trigger,.collection-select'),
          actions: all('app-collection-detail .header-actions > button'),
          search: all('app-card-grid-filters .filter-input')[0].width,
          back: all('app-collection-detail .detail-header .back-btn')[0].width,
          card: all('app-collection-detail .card-wrap')[0].top,
          left: header.getBoundingClientRect().left + pad,
          right: header.getBoundingClientRect().right - pad,
        };
      });
      expect(g.tools, where).toHaveLength(4);
      expect(new Set(g.tools.map((t) => t.top)).size, where).toBe(1);
      expect(g.search, where).toBeGreaterThanOrEqual(240);
      expect(g.tools[3].right, where).toBeCloseTo(g.right, 0);
      // One row of five at their own widths, ending on the right edge.
      expect(g.actions, where).toHaveLength(5);
      expect(new Set(g.actions.map((a) => a.top)).size, where).toBe(1);
      expect(g.actions[4].right, where).toBeCloseTo(g.right, 0);
      expect(g.actions[0].left, where).toBeGreaterThan(g.left + 8);
      // The way back is its arrow alone, and keeps its word as its name.
      expect(g.back, where).toBeCloseTo(ctlHeight(info.project.use.hasTouch, width), 0);
      await expect(page.locator('app-collection-detail .back-btn')).toHaveAccessibleName(
        'Collections',
      );
      if (width === 640) {
        await expect(page.locator('.view-trigger')).toHaveText('Name ↑', {
          useInnerText: true,
        });
        expect(g.card, where).toBeLessThanOrEqual(300);
      }
      if (width === 744) expect(Math.round(g.card), where).toBeLessThanOrEqual(291);
    },
  });
});

const middle = (r: { top: number; height: number }) => r.top + r.height / 2;

/** The drawn boxes of the header's lines and what follows them. */
function boxes(page: Page) {
  return page.evaluate(() => {
    const box = (selector: string) => {
      const r = document.querySelector(selector)?.getBoundingClientRect();
      return r && r.height ? { top: r.top, bottom: r.bottom, height: r.height } : null;
    };
    // A line's box is its controls': on a small tablet the two lines draw no box of their own.
    const line = (selector: string) => {
      const rects = Array.from(document.querySelector(selector)?.children ?? [], (child) =>
        child.getBoundingClientRect(),
      ).filter((r) => r.width && r.height);
      if (!rects.length) return null;
      const top = Math.min(...rects.map((r) => r.top));
      const bottom = Math.max(...rects.map((r) => r.bottom));
      return { top, bottom, height: bottom - top };
    };
    return {
      pad: parseFloat(
        getComputedStyle(document.querySelector('.detail-header')!).paddingRight || '0',
      ),
      title: box('.deck-line--title')!,
      facts: line('.deck-line--facts')!,
      actions: line('.deck-line--actions'),
      format: box('.deck-status-btn')!,
      count: box('.deck-count')!,
      seg: box('.deck-board .board-tabs')!,
      search: box('app-card-grid-filters.filter-bar input')!,
      card: box('.groups-area .visual-card'),
    };
  });
}

for (const [width, height] of [
  [1280, 800],
  [375, 667],
]) {
  test(`the header's lines keep the mock-up's gaps at ${width} px`, async ({ page, context }) => {
    await openDeck(page, context, width, height);
    for (const scale of [1, 2] as const) {
      await textScale(page, scale);
      await settle(page);
      const b = await boxes(page);
      // Only the phone has a second line with a fixed gap.
      if (width < 640)
        expect(b.facts.top - b.title.bottom, `lines 1 and 2 at ${scale}x`).toBeCloseTo(10, 0);
      else expect(b.count.top).toBeGreaterThan(b.facts.top);
      if (width < 640)
        expect(b.actions!.top - b.facts.bottom, `actions at ${scale}x`).toBeCloseTo(8, 0);
      // Wide at normal text they are one row, which has its own test.
      if (width < 1200 || scale === 2)
        expect(b.search.top - b.seg.bottom, `board switch and search at ${scale}x`).toBeGreaterThan(
          7.5,
        );
    }
  });
}

test('the header buttons read in sentence case, and tags and a short count stay quiet', async ({
  page,
  context,
}) => {
  await openDeck(page, context, 1280, 800);
  const look = await page.evaluate(() => {
    const style = (selector: string) => getComputedStyle(document.querySelector(selector)!);
    const probe = document.createElement('span');
    document.body.append(probe);
    const token = (name: string) => {
      probe.style.color = `var(${name})`;
      return getComputedStyle(probe).color;
    };
    return {
      back: style('.detail-header .back-btn').textTransform,
      add: style('.header-add-btn').textTransform,
      addText: document.querySelector('.header-add-btn')!.textContent!.trim(),
      count: style('.deck-count').color,
      tag: style('.deck-tag').color,
      tagFill: style('.deck-tag').backgroundColor,
      tagEdge: style('.deck-tag').borderTopColor,
      ink: token('--text-primary'),
      quiet: token('--text-secondary'),
      edge: token('--border-subtle'),
    };
  });
  expect(look.back).toBe('none');
  expect(look.add).toBe('none');
  expect(look.addText).toBe('Add cards');
  // The fixture deck is short of cards: red is the status button's alone. The count reads in
  // the binder's quiet ink (MtgEngine#1098).
  expect(look.count).toBe(look.quiet);
  expect(look.tag).toBe(look.quiet);
  // No fill: clear, whatever the colour (forced colours report a clear white).
  expect(look.tagFill).toMatch(/^rgba\(\d+, \d+, \d+, 0\)$/);
  expect(look.tagEdge).toBe(look.edge);
});

test('a phone header is short: count under the name, tags in More, a card above the fold', async ({
  page,
  context,
}) => {
  await openDeck(page, context, 375, 667);
  const b = await boxes(page);
  // In the title line with the name, over Format and status (MtgEngine#1098).
  expect(b.count.bottom).toBeLessThanOrEqual(b.title.bottom);
  expect(b.format.top).toBeGreaterThanOrEqual(b.title.bottom);
  await expect(page.locator('.detail-header .deck-tags-row')).toHaveCount(0);
  // The mock-up's first card is at 534 px; ours has no column price line above it.
  expect(b.card!.top).toBeLessThan(480);

  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: /^Tags/ }).click();
  const drawer = page.locator('.side-panel.is-open');
  await expect(drawer.getByRole('button', { name: 'Remove tag graveyard' })).toBeVisible();
  await expect(drawer.getByRole('textbox', { name: 'Add a tag' })).toBeVisible();
});

test('the narrowest phone keeps More on the title line', async ({ page, context }) => {
  await openDeck(page, context, 320, 568);
  const tops = await page.evaluate(() =>
    ['.detail-header .back-btn', '.detail-header .deck-more-btn'].map(
      (selector) => document.querySelector(selector)!.getBoundingClientRect().top,
    ),
  );
  expect(tops[1]).toBeCloseTo(tops[0], 0);
});

test('a phone held sideways shows the whole board switch on its first screen', async ({
  page,
  context,
}) => {
  await openDeck(page, context, 667, 375);
  await settle(page);
  const b = await boxes(page);
  expect(b.seg.bottom).toBeLessThanOrEqual(375);
});

test('a narrow and short window scrolls the page, with no scroller of the header', async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  await openDeck(page, context, 320, 375);
  for (const scale of [1, 2] as const) {
    for (const width of [320, 360, 400]) {
      await resize(page, { width, height: 375 });
      await textScale(page, scale);
      await settle(page);
      const got = await page.evaluate(() => {
        const header = document.querySelector('.detail-header')!;
        const main = document.querySelector('main.app-content')!;
        const seg = document.querySelector('.deck-board .board-tabs')!.getBoundingClientRect();
        return {
          scroller: getComputedStyle(header).overflowY,
          under: header.getBoundingClientRect().bottom - seg.top,
          scrolls: main.scrollHeight - main.clientHeight,
        };
      });
      const where = `${width} px at ${scale}x`;
      expect(got.scroller, where).toBe('visible');
      expect(got.under, `header over the board switch, ${where}`).toBeLessThanOrEqual(0);
      expect(got.scrolls, where).toBeGreaterThan(0);
    }
  }
});

/** Stacks or Grid grouped by type, as the mock-up shows the board. */
async function byType(page: Page, layout: 'Stacks' | 'Grid') {
  await pickDeckLayout(page, layout);
  const view = await openDeckView(page);
  await view.getByRole('combobox', { name: /^Group by/ }).click();
  await page.getByRole('option', { name: 'Type', exact: true }).click();
  await closeDeckView(page);
  await settle(page);
}

const columns = (page: Page) =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll('.groups-list .cmc-group'), (group) => {
      const card = group.querySelector('.visual-card')!.getBoundingClientRect();
      return { left: card.left, top: group.getBoundingClientRect().top, width: card.width };
    }),
  );

for (const [width, height] of [
  [1280, 800],
  [1920, 1080],
]) {
  test(`switch, search, Filters and View are one row of one height at ${width} px`, async ({
    page,
    context,
  }, info) => {
    await openDeck(page, context, width, height);
    await settle(page);
    const tall = ctlHeight(info.project.use.hasTouch, width);
    const row = await toolbar(page);
    for (const [name, box] of Object.entries(row)) {
      expect(box.top, name).toBeCloseTo(row.search.top, 0);
      expect(box.height, name).toBeCloseTo(tall, 0);
    }
  });
}

test('Insights open at 1280 x 800 leaves the four controls on one row', async ({
  page,
  context,
}, info) => {
  await openDeck(page, context, 1280, 800);
  await page.locator('.deck-insights-btn').click();
  await expect(page.locator('.side-panel app-deck-insights').first()).toBeVisible();
  await settle(page);
  const row = await toolbar(page);
  for (const [name, box] of Object.entries(row)) {
    expect(box.top, name).toBeCloseTo(row.seg.top, 0);
    expect(box.height, name).toBeCloseTo(ctlHeight(info.project.use.hasTouch, 1280), 0);
  }
  expect(row.search.width).toBeGreaterThanOrEqual(180);
});

test('Add cards open folds the toolbar into two rows that start level', async ({
  page,
  context,
}) => {
  await openDeck(page, context, 1280, 800);
  await page.locator('.detail-header').getByRole('button', { name: 'Add cards' }).click();
  await expect(page.locator('app-card-search-panel.is-open')).toBeVisible();
  await settle(page);
  const row = await toolbar(page);
  expect(row.search.top).toBeCloseTo(row.seg.top, 0);
  expect(row.view.top).toBeCloseTo(row.filters.top, 0);
});

test('a List row on a computer keeps the count near the name', async ({ page, context }) => {
  await openDeck(page, context, 1920, 1080);
  await pickDeckLayout(page, 'List');
  await settle(page);
  const reach = await page.evaluate(() => {
    const row = document.querySelector('.groups-area .card-row')!;
    const count = row.querySelector('.qty-ctrl')!;
    return count.getBoundingClientRect().right - row.getBoundingClientRect().left;
  });
  expect(reach).toBeLessThanOrEqual(760);
});

/** The four controls above the cards, as drawn. */
function toolbar(page: Page) {
  return page.evaluate(() => {
    const box = (selector: string) => {
      const { left, top, height, width } = document
        .querySelector(selector)!
        .getBoundingClientRect();
      return { left, top, height, width };
    };
    return {
      seg: box('.board-row .board-tabs'),
      search: box('.filter-bar .filter-input'),
      filters: box('.filter-bar .filters-trigger'),
      view: box('.filter-bar .view-trigger'),
    };
  });
}

test('at 1280 x 800 the first card starts near the mock-up and Format stays with the actions', async ({
  page,
  context,
}) => {
  await openDeck(page, context, 1280, 800, 100);
  await byType(page, 'Stacks');
  const b = await boxes(page);
  // The mock-up's place and the 8 px more the headings stand under the tools (MtgEngine#1098).
  expect(b.card!.top).toBeLessThan(310);
  const at = await page.evaluate(() => {
    const box = (s: string) => document.querySelector(s)!.getBoundingClientRect();
    const format = box('.deck-status-btn');
    const back = box('.detail-header .back-btn');
    return {
      // Format, status, Commander and the actions share one line.
      line: format.top - box('.header-add-btn').top,
      // On the title's line, or on a line of their own from the header's left edge.
      own: format.top > back.bottom,
      top: format.top - back.top,
      left: format.left - back.left,
    };
  });
  expect(at.line).toBeCloseTo(0, 0);
  expect(at.own ? at.left : at.top).toBeCloseTo(0, 0);
});

for (const layout of ['Stacks', 'Grid'] as const) {
  for (const cards of [3, 100]) {
    test(`${layout} draws ${cards} cards at one steady width, from the left`, async ({
      page,
      context,
    }) => {
      await openDeck(page, context, 1280, 800, cards);
      await byType(page, layout);
      const got = await columns(page);
      const tracks = layout === 'Grid' ? (cards === 3 ? 1 : 8) : Math.min(cards, TYPES.length);
      const expected = Math.min(260, (1280 - 64 - 12 * (tracks - 1)) / tracks);
      expect(got).toHaveLength(Math.min(cards, TYPES.length));
      for (const column of got) expect(column.width).toBeCloseTo(expected, 0);
      if (layout === 'Stacks') {
        const row = got.filter((column) => column.top === got[0].top);
        // Seven type groups fit one row at 1280.
        expect(row).toHaveLength(Math.min(cards, TYPES.length));
        for (let i = 1; i < row.length; i++)
          expect(row[i].left - row[i - 1].left).toBeCloseTo(expected + 12, 0);
      }
    });
  }
}

test('on a phone two columns of cards fill the row', async ({ page, context }) => {
  for (const width of [320, 375]) {
    await openDeck(page, context, width, 667, 14);
    await byType(page, 'Stacks');
    const got = await columns(page);
    expect(got[1].top, `${width}`).toBe(got[0].top);
    expect(got[2].top, `${width}`).toBeGreaterThan(got[0].top);
    expect(got[1].left + got[1].width, `${width}`).toBeCloseTo(width - got[0].left, 0);
  }
});

test('at 200% text a phone keeps headings whole and Free arrange shows a card', async ({
  page,
  context,
}) => {
  await openDeck(page, context, 375, 667);
  await pickDeckLayout(page, 'Stacks');
  await textScale(page, 2);
  await settle(page);
  const lines = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.group-label'), (label) => {
      const text = label.firstChild!;
      const at = text.textContent!.search(/\S+\s*$/);
      // A one-word heading has no number to strand.
      if (at < 2) return { label: text.textContent, alone: false };
      const range = document.createRange();
      // The last word and the letter before the space: a number must not stand alone.
      range.setStart(text, at);
      range.setEnd(text, text.textContent!.length);
      const last = range.getBoundingClientRect().top;
      range.setStart(text, at - 2);
      range.setEnd(text, at - 1);
      return { label: text.textContent, alone: range.getBoundingClientRect().top < last - 4 };
    }),
  );
  expect(lines.length).toBeGreaterThan(0);
  expect(lines.filter((line) => line.alone)).toEqual([]);

  await textScale(page, 1);
  await pickDeckLayout(page, 'Free arrange');
  await textScale(page, 2);
  await settle(page);
  const card = (await page.locator('.free-card').first().boundingBox())!;
  expect(card.y).toBeLessThan(667);
  for (const scale of [1, 2] as const) {
    await textScale(page, scale);
    await settle(page);
    await expect(page.locator('.free-col-header').first().locator('.col-options')).toBeInViewport();
    // The words' own lines: LevelNames reserves the tallest neighbour's height.
    const lines = await page
      .locator('.free-col-label')
      .first()
      .evaluate((el) => {
        const words = document.createRange();
        words.selectNodeContents(el);
        return new Set(Array.from(words.getClientRects(), (r) => Math.round(r.top))).size;
      });
    expect(lines, `column name lines at ${scale}x`).toBe(1);
  }
});

for (const [width, height] of [
  [1280, 800],
  [375, 667],
]) {
  test(`the header keeps the page chrome, a rule over the board, at ${width} px`, async ({
    page,
    context,
  }) => {
    await openDeck(page, context, width, height);
    const header = page.locator('.detail-header');
    await expect(header).toHaveCSS('border-bottom-style', 'solid');
    await expect(header).toHaveCSS('border-bottom-width', '1px');
  });
}

const SHOTS = [
  { width: 1280, height: 800, scale: 1 },
  { width: 1920, height: 1080, scale: 1 },
  { width: 375, height: 667, scale: 1 },
  { width: 1280, height: 800, scale: 2 },
] as const;

for (const { width, height, scale } of SHOTS) {
  const at = `${width} px, ${scale * 100}%`;

  test(`the toolbar stays inside the gutter with capped search at ${at}`, async ({
    page,
    context,
  }) => {
    await openDeck(page, context, width, height, 28);
    await textScale(page, scale);
    for (const layout of ['Stacks', 'List', 'Free arrange'] as const) {
      await pickDeckLayout(page, layout);
      await settle(page);
      const edge = await page.evaluate(() => {
        const right = (el: Element) => el.getBoundingClientRect().right;
        const bar = document.querySelectorAll(
          'app-deck-detail .filter-bar :is(button, input):not([tabindex="-1"])',
        );
        const add = Array.from(document.querySelectorAll('.detail-header .header-add-btn')).filter(
          (el) => right(el) > 0,
        );
        return {
          bar: Math.max(
            ...Array.from(bar)
              .filter((el) => right(el) > 0)
              .map(right),
          ),
          // Large text folds Add cards off the end of its line; the header's gutter stays.
          add:
            document.documentElement.hasAttribute('data-large-text') || add.length === 0
              ? right(document.querySelector('.detail-header')!) -
                parseFloat(getComputedStyle(document.querySelector('.detail-header')!).paddingRight)
              : right(add[0]),
          search: document
            .querySelector('app-deck-detail .filter-bar input')!
            .getBoundingClientRect().width,
          hole:
            document
              .querySelector('app-deck-detail .filter-bar .filters-trigger')!
              .getBoundingClientRect().left -
            right(document.querySelector('app-deck-detail .filter-bar input')!),
        };
      });
      expect.soft(edge.bar - edge.add, `${layout}: row end`).toBeLessThanOrEqual(1);
      if (width > 375) {
        expect.soft(edge.hole, `${layout}: gap`).toBeCloseTo(8, 0);
        expect.soft(edge.search).toBeLessThanOrEqual(480);
      }
    }
  });

  test(`a List group lays its rows in columns at ${at}`, async ({ page, context }) => {
    await openDeck(page, context, width, height, 56);
    await textScale(page, scale);
    await pickDeckLayout(page, 'List');
    await settle(page);
    const rows = await page
      .locator('.groups-area .card-list')
      .first()
      .evaluate((list) =>
        Array.from(list.querySelectorAll('.card-row')).map((row) => {
          const box = (s: string) => row.querySelector(s)!.getBoundingClientRect();
          const own = row.getBoundingClientRect();
          return {
            x: Math.round(own.x),
            y: Math.round(own.y),
            span: box('.qty-ctrl').right - box('.card-info').left,
            inside: own.right - box('.qty-ctrl').right,
          };
        }),
      );
    const columns = new Set(rows.map((r) => r.x)).size;
    if (width === 375) expect(columns).toBe(1);
    else if (scale === 2) expect(columns).toBe(2);
    else if (width === 1280) expect(columns).toBe(3);
    else expect([4, 5]).toContain(columns);
    for (const row of rows) {
      // The name and its count stay in one column, the count at its right end.
      expect(row.span).toBeLessThan(600);
      expect(row.inside).toBeGreaterThanOrEqual(0);
      expect(row.inside).toBeLessThanOrEqual(12);
    }
    // Document order reads row by row.
    expect(rows).toEqual([...rows].sort((a, b) => a.y - b.y || a.x - b.x));
  });

  test(`Free arrange stands its columns as far apart as Stacks at ${at}`, async ({
    page,
    context,
  }) => {
    await openDeck(page, context, width, height, 28);
    await textScale(page, scale);
    if (width === 375) {
      // A phone keeps Free arrange's own rule: two columns show whole.
      await pickDeckLayout(page, 'Free arrange');
      await settle(page);
      const second = (await page.locator('.groups-list.is-free .free-col').nth(1).boundingBox())!;
      expect(second.x + second.width).toBeLessThanOrEqual(width);
      return;
    }
    const pitch = async (columns: string) => {
      await settle(page);
      const all = page.locator(columns);
      const [first, second] = [await all.nth(0).boundingBox(), await all.nth(1).boundingBox()];
      return second!.x - first!.x;
    };
    await pickDeckLayout(page, 'Stacks');
    const stacks = await pitch('.groups-list.is-visual .cmc-group');
    await pickDeckLayout(page, 'Free arrange');
    expect(await pitch('.groups-list.is-free .free-col')).toBeCloseTo(stacks, 0);
  });
}

test('a phone board switch keeps the chosen board inside its frame', async ({ page, context }) => {
  await openDeck(page, context, 375, 667);
  await settle(page);
  const box = async (selector: string) => (await page.locator(selector).first().boundingBox())!;
  const frame = await box('.deck-board .board-tabs');
  const thumb = await box('.deck-board .ctl-seg-thumb');
  const tab = await box('.deck-board .board-tab');
  // 1 px of frame and 2 px of fill show around the chosen board, as the mock-up draws it.
  expect(thumb.x - frame.x).toBeCloseTo(3, 0);
  expect(thumb.y - frame.y).toBeCloseTo(3, 0);
  expect(frame.y + frame.height - (thumb.y + thumb.height)).toBeCloseTo(3, 0);
  // The thumb is still under its own words, and the target keeps the control height.
  expect(thumb.x).toBeCloseTo(tab.x, 0);
  expect(thumb.width).toBeCloseTo(tab.width, 0);
  expect(tab.height).toBeGreaterThanOrEqual(ctlHeight(true, 375));
});

for (const [width, height] of [
  [844, 390],
  [932, 430],
]) {
  test(`a phone held sideways at ${width} x ${height} draws every tool as wide as its words`, async ({
    page,
    context,
  }) => {
    await openDeck(page, context, width, height);
    await fonts(page, 'dejavu');
    await settle(page);
    const tools = await page.evaluate(() =>
      Array.from(
        document.querySelectorAll<HTMLElement>(
          '.filter-bar .filter-input, .filter-bar .filters-trigger, .filter-bar .view-trigger',
        ),
        (el) => {
          const r = el.getBoundingClientRect();
          return {
            cut: el.tagName === 'INPUT' ? 0 : el.scrollWidth - el.clientWidth,
            left: r.left,
            right: r.right,
            top: r.top,
            bottom: r.bottom,
          };
        },
      ),
    );
    expect(tools).toHaveLength(3);
    for (const [i, tool] of tools.entries()) {
      expect(tool.cut, `tool ${i} cuts its words`).toBeLessThanOrEqual(0);
      expect(tool.right - tool.left, `tool ${i}`).toBeGreaterThanOrEqual(44);
      for (const other of tools.slice(i + 1)) {
        const apart =
          other.left >= tool.right - 0.5 ||
          other.right <= tool.left + 0.5 ||
          other.top >= tool.bottom - 0.5 ||
          other.bottom <= tool.top + 0.5;
        expect(apart, `tool ${i} lies over a neighbour`).toBe(true);
      }
    }
  });
}

test('turning a small tablet keeps keyboard focus on its control, or on More', async ({
  page,
  context,
}) => {
  await openDeck(page, context, 744, 1133);
  const turn = async (width: number) => {
    await resize(page, { width, height: width === 744 ? 1133 : 744 });
    await settle(page);
  };
  for (const selector of ['.deck-status-btn', '.tool-btn--cmdr']) {
    for (const [from, to] of [
      [744, 1133],
      [1133, 744],
    ]) {
      await turn(from);
      await page.locator(selector).focus();
      await turn(to);
      await expect(page.locator(selector), `${selector} to ${to}`).toBeFocused({
        timeout: 2000,
      });
    }
  }
  await turn(1133);
  await page.locator('.deck-tag-summary').focus();
  await turn(744);
  await expect(page.locator('.deck-more-btn')).toBeFocused({ timeout: 2000 });
  for (const [from, to] of [
    [744, 1133],
    [1133, 744],
  ]) {
    await turn(from);
    await page.locator('.deck-more-btn').click();
    await expect(page.locator('#deck-more-menu [role=menuitem]').first()).toBeFocused();
    await turn(to);
    await expect(page.locator('.deck-more-btn'), `menu item to ${to}`).toBeFocused({
      timeout: 2000,
    });
    await page.keyboard.press('Escape');
  }
});

test('a drawer opened from More takes the focus, and Escape gives it back to More', async ({
  page,
  context,
}) => {
  await openDeck(page, context, 744, 1133);
  const more = page.locator('.deck-more-btn');
  for (const [item, close] of [
    ['Tags', '.side-panel-close'],
    ['Notes', '.side-panel-close'],
    ['Suggest cards', '.sugg-close'],
    ['Refine with AI', '.rf-close'],
  ]) {
    await more.focus();
    await page.keyboard.press('Enter');
    await page.getByRole('menuitem', { name: item }).press('Enter');
    await expect(page.locator(close), item).toBeFocused({ timeout: 2000 });
    await page.keyboard.press('Escape');
    await expect(page.locator(close), item).toBeHidden();
    await expect(more, item).toBeFocused({ timeout: 2000 });
  }
});

test('a long View summary leaves the search its 240 px', async ({ page, context }) => {
  await openDeck(page, context, 744, 1133);
  await page
    .locator('.view-trigger .full-words')
    .evaluate((el) => (el.textContent = 'View: Free arrange by colour identity and mana value'));
  await page.addStyleTag({
    content:
      '.view-trigger > .full-words { display: inline !important } .view-trigger > .phone-word { display: none !important }',
  });
  await settle(page);
  expect((await toolbar(page)).search.width).toBeGreaterThanOrEqual(240);
});

test('with a drawer over the board the switch and search stay pinned where they were', async ({
  page,
  context,
}) => {
  await openDeck(page, context, 1024, 768, 100);
  const scrolled = async () => {
    await page.locator('.groups-area').evaluate((el) => (el.scrollTop = 600));
    await settle(page);
    return page.evaluate(() =>
      ['.board-row', '.filter-bar .filter-input'].map((selector) => {
        const { x, y, width } = document.querySelector(selector)!.getBoundingClientRect();
        return [x, y, width].map(Math.round);
      }),
    );
  };
  const alone = await scrolled();
  await openDeckDrawer(page, 'stats');
  await settle(page);
  expect(await scrolled()).toEqual(alone);
  await page.locator('.filter-bar .filter-input').click({ trial: true, timeout: 3000 });
});

test('the binder actions keep one width each, at the right, across 900 px', async ({
  page,
  context,
}) => {
  await resize(page, { width: 899, height: 800 });
  await routeFixtures(page);
  await openRoute(page, context, {
    id: 'collection-detail',
    path: '/collection/c0000000-0000-4000-8000-000000000001',
    ready: '.card-wrap',
    signedIn: true,
  });
  await fonts(page, 'dejavu');
  const widths: number[][] = [];
  for (const width of [899, 900, 1024]) {
    await resize(page, { width, height: 800 });
    await settle(page);
    const g = await page.evaluate(() => {
      const header = document.querySelector('app-collection-detail .detail-header')!;
      const boxes = Array.from(header.querySelectorAll('.header-actions > button'), (el) =>
        el.getBoundingClientRect(),
      );
      return {
        widths: boxes.map((r) => Math.round(r.width)),
        end: boxes[boxes.length - 1].right,
        right:
          header.getBoundingClientRect().right - parseFloat(getComputedStyle(header).paddingRight),
      };
    });
    expect(g.end, `${width}`).toBeCloseTo(g.right, 0);
    widths.push(g.widths);
  }
  expect(widths[1]).toEqual(widths[0]);
  expect(widths[2]).toEqual(widths[0]);
});

test('below 744 px a short commander button keeps its own width, and Add cards ends the line', async ({
  page,
  context,
}) => {
  await openDeck(page, context, 700, 1133);
  await fonts(page, 'dejavu');
  await settle(page);
  const got = await page.locator('.tool-btn--cmdr').evaluate((button) => {
    const words = document.createRange();
    words.selectNodeContents(button);
    const style = getComputedStyle(button);
    const header = document.querySelector('.detail-header')!;
    return {
      spare:
        button.getBoundingClientRect().width -
        words.getBoundingClientRect().width -
        parseFloat(style.paddingLeft) -
        parseFloat(style.paddingRight),
      end: document.querySelector('.header-add-btn')!.getBoundingClientRect().right,
      right:
        header.getBoundingClientRect().right - parseFloat(getComputedStyle(header).paddingRight),
    };
  });
  expect(got.spare).toBeLessThanOrEqual(3);
  expect(got.end).toBeCloseTo(got.right, 0);
});

test("a phone's binder View button names its layout and order", async ({ page, context }) => {
  await resize(page, { width: 390, height: 844 });
  await routeFixtures(page);
  await openRoute(page, context, {
    id: 'collection-detail',
    path: '/collection/c0000000-0000-4000-8000-000000000001',
    ready: '.card-wrap',
    signedIn: true,
  });
  const view = page.locator('.view-trigger');
  // 500 px: a phone, with a bar wide enough for the word in every face.
  await resize(page, { width: 500, height: 844 });
  await fonts(page, 'dejavu');
  await settle(page);
  await expect(view).toHaveText('Grid · Name ↑', { useInnerText: true });
  // At 390 px in the system face the word goes only where the bar is under 43ch.
  await resize(page, { width: 390, height: 844 });
  await fonts(page, 'system');
  await settle(page);
  const fits = await page
    .locator('.filter-bar .cgf-row, .cgf-row')
    .first()
    .evaluate((row) => {
      const probe = row.appendChild(document.createElement('div'));
      probe.style.width = '43ch';
      const fits = row.getBoundingClientRect().width > probe.getBoundingClientRect().width;
      probe.remove();
      return fits;
    });
  await expect(view).toHaveText(fits ? 'Grid · Name ↑' : 'Name ↑', { useInnerText: true });
});

test('widening past a row of More leaves the focus on More', async ({ page, context }) => {
  await openDeck(page, context, 375, 667);
  const more = page.locator('.deck-more-btn');
  await more.click();
  await page.getByRole('menuitem', { name: 'Rename' }).focus();
  await resize(page, { width: 1280, height: 800 });
  await settle(page);
  await expect(page.locator('#deck-more-menu')).toHaveCount(0);
  await expect(more).toBeFocused({ timeout: 2000 });
});

test('beside Add cards at 1280 px the View button says its whole summary', async ({
  page,
  context,
}) => {
  await openDeck(page, context, 1280, 800);
  await settle(page);
  const bar = await page.locator('.filter-bar .cgf-row').boundingBox();
  await page.locator('.header-add-btn').click();
  await expect(page.locator('app-card-search-panel.is-open')).toBeVisible();
  await settle(page);
  // The panel lies over the board, so the bar keeps its box.
  expect(await page.locator('.filter-bar .cgf-row').boundingBox()).toEqual(bar);
  await expect(page.locator('.view-trigger .full-words')).toBeVisible();
  await expect(page.locator('.view-trigger .phone-word')).toBeHidden();
});

for (const width of [900, 1000]) {
  test(`View ends where Add cards ends at ${width} px, plain and with a type filter`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'one project sets these widths');
    await openDeck(page, context, width, 800, 100);
    const ends = async (label: string) => {
      await settle(page);
      const right = async (selector: string) => {
        const box = (await page.locator(selector).boundingBox())!;
        return box.x + box.width;
      };
      expect
        .soft(await right('.filter-bar .view-trigger'), label)
        .toBeCloseTo(await right('.header-add-btn'), 0);
    };
    await ends('plain');
    await page.locator('.filter-bar .filters-trigger').click();
    await facetChips(page, 'types').getByRole('button', { name: 'Creature', exact: true }).click();
    await page.getByRole('button', { name: 'Done' }).click();
    const chip = page.locator('.filter-token');
    await expect(chip).toHaveCount(1);
    expect((await chip.boundingBox())!.width).toBeGreaterThan(40);
    await ends('with a type filter');
  });
}

test('at 200% text View stands clear of the Add cards panel', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'one project sets this size');
  await openDeck(page, context, 1280, 800, 100);
  await textScale(page, 2);
  await page.locator('.header-add-btn').click();
  const panel = page.locator('app-card-search-panel.is-open');
  await expect(panel).toBeVisible();
  await settle(page);
  // The panel starts under the bar's row, not beside it.
  const view = (await page.locator('.filter-bar .view-trigger').boundingBox())!;
  expect((await panel.boundingBox())!.y).toBeGreaterThanOrEqual(view.y + view.height);
  await page.locator('.filter-bar .view-trigger').click({ trial: true, timeout: 3000 });
});
