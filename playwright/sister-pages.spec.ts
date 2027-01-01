import type { Locator, Page } from '@playwright/test';
import { openPage, pageData } from './support/page-data';
import { openDeckView, pickDeckLayout } from './support/deck-view';
import { capture, expect, noCutText, resize, settle, test, textScale } from './support/kit';

// The only layout exceptions. The compact deck keeps its three header lines and
// shorter title. Board tabs precede search, so compare the shared controls from
// search onwards. A tablet can wrap the two sets of actions at different points.
const sizes: Record<string, number[][]> = {
  'se-375': [[375, 667]],
  'ipad-744': [[744, 1133]],
  'desktop-1280': [
    [1280, 800],
    [768, 1024],
    [834, 1112],
  ],
  'desktop-1920': [[1920, 1080]],
};

async function measure(page: Page, deck: boolean, list = false) {
  return page.evaluate(
    ({ deck, list }) => {
      const first = (s: string) => {
        const el = document.querySelector<HTMLElement>(s);
        if (!el) throw new Error(s);
        return el;
      };
      const box = (s: string) => first(s).getBoundingClientRect();
      const style = (s: string) => getComputedStyle(first(s));
      function type(s: string) {
        const { fontFamily, fontSize, fontWeight, letterSpacing, textTransform } = style(s);
        return { fontFamily, fontSize, fontWeight, letterSpacing, textTransform };
      }
      function control(s: string) {
        const { padding, borderRadius } = style(s);
        return { padding, borderRadius, height: box(s).height };
      }
      const header = list ? '.list-header' : '.detail-header';
      const shared = {
        name: type(header + ' h1'),
        height: box(header).height,
        left: style(header).paddingLeft,
        right: style(header).paddingRight,
        back: control(header + ' .back-btn'),
        // The arrow sits where the other page's sits in its button.
        arrow: Math.round(box(header + ' .back-btn i').top - box(header + ' .back-btn').top),
        add: control(
          list ? '.list-header .create-btn' : deck ? '.header-add-btn' : '.detail-header .add-btn',
        ),
      };
      if (list) {
        const grid = deck ? '.deck-grid' : '.collection-grid';
        // One tile for both lists: the same cover, corners and menu place.
        const tile = grid + (deck ? ' .deck-card' : ' .collection-card');
        const cover = grid + (deck ? ' .deck-cover' : ' .col-cover');
        const row = style(tile).flexDirection;
        return {
          ...shared,
          anatomy: {
            direction: row,
            radius: style(tile).borderRadius,
            cover: row === 'row' ? box(cover).width : box(cover).height,
            menu: Math.round(box(tile + ' .menu-btn').top - box(tile + ' h2').top),
          },
          gap: style(grid).gap,
          margin: box(grid).left,
          padding: style(deck ? '.deck-info' : '.col-info').padding,
          tile: type(grid + ' h2'),
          facts: type('.card-count'),
          titleGap: box('.header-title').left - box('.back-btn').right,
        };
      }
      const cover = box(deck ? '.deck-cover' : '.header-cover');
      const filters = box('.filters-trigger');
      // The empty cover: the same frame and the same glyph.
      const frame = style('.detail-header .header-cover');
      const coverLook = {
        border: frame.borderStyle,
        colour: frame.borderColor,
        fill: frame.backgroundColor,
        glyph: first('.detail-header .header-cover i').className,
      };
      // The facts line: both pages count 3 digits, so one word space gives one width.
      const count = box(deck ? '.deck-count' : '.tools-meta > :first-child');
      const price = box(deck ? '.deck-price' : '.tools-meta > :nth-child(2)');
      const title = box('.detail-header h1');
      const facts = {
        countWidth: Math.round(count.width),
        colour: style(deck ? '.deck-count' : '.tools-meta > :first-child').color,
        priceAfterCount: Math.round(price.left - count.right),
        // Directly under the name, from its left edge.
        belowName: Math.round(count.top - title.bottom),
        indent: Math.round(count.left - title.left),
      };
      return {
        ...shared,
        cover: [cover.width, cover.height],
        coverLook,
        facts,
        coverGap: cover.left - box('.back-btn').right,
        toolbar: box('.cgf-row').height,
        filters: control('.filters-trigger'),
        view: control('.view-trigger'),
        field: control('app-binder-search input'),
        searchGap:
          filters.top >= box('app-binder-search').bottom
            ? filters.top - box('app-binder-search').bottom
            : filters.left - box('app-binder-search').right,
        viewGap: box('.view-trigger').left - filters.right,
      };
    },
    { deck, list },
  );
}

async function shoot(page: Page, width: number, name: string) {
  await settle(page);
  if (process.env['CAPTURE_DIR']) {
    await page
      .locator('img:visible')
      .evaluateAll((images) =>
        Promise.all(
          images
            .filter((el) => el.getBoundingClientRect().top < innerHeight)
            .map((el) => (el as HTMLImageElement).decode().catch(() => undefined)),
        ),
      );
  }
  await capture(page, width + '-' + name);
  expect.soft(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
}

/** Each step of the size slider widens the cards and never the page; ends at 100%. */
async function stepCardSize(page: Page, size: Locator, column: Locator) {
  await size.press('Home');
  let previous = 0;
  for (let step = 50; step <= 200; step += 25) {
    if (step > 50) await size.press('ArrowRight');
    await expect(size).toHaveValue(String(step));
    const card = (await column.boundingBox())!.width;
    expect.soft(card, step + '% after ' + previous).toBeGreaterThan(previous);
    expect.soft(card).toBeLessThanOrEqual((260 * step) / 100);
    expect
      .soft(await page.locator('.groups-area').evaluate((e) => e.scrollWidth - e.clientWidth))
      .toBe(0);
    previous = card;
  }
  await size.press('Home');
  await size.press('ArrowRight');
  await size.press('ArrowRight');
}

for (const [project, views] of Object.entries(sizes))
  for (const [width, height] of views) {
    test('Deck and collection share page geometry at ' + width, async ({ page }, info) => {
      test.skip(info.project.name !== project);
      test.setTimeout(150000);
      await resize(page, { width, height });
      await pageData(page, 'normal');
      // Use the fixture's real printings for captures. CI keeps the kit's isolated images.
      if (process.env['CAPTURE_DIR'])
        await page.route('https://cards.scryfall.io/**', (r) => r.continue());
      const photo = (name: string) => shoot(page, width, name);
      await openPage(page, 'deck', 'normal');
      await pickDeckLayout(page, 'Stacks');
      await photo('stacks');
      // A tablet keeps one gutter: the header's edges are the board's (MtgEngine#1098).
      const gutter = width >= 640 && width < 900;
      const edges = async (selectors: string[]) => {
        const lefts: number[] = [];
        for (const selector of selectors)
          lefts.push(Math.round((await page.locator(selector).first().boundingBox())!.x));
        const add = (await page
          .locator('.header-add-btn, .detail-header .add-btn')
          .first()
          .boundingBox())!;
        return [...lefts, Math.round(width - add.x - add.width)];
      };
      if (gutter)
        expect
          .soft(
            await edges([
              '.back-btn',
              'app-board-switch',
              'app-binder-search',
              '.cmc-group app-card-tile',
            ]),
            'deck edges',
          )
          .toEqual([32, 32, 32, 32, 32]);
      if (width >= 1280) {
        // The headings stand as far under the tools as a binder's cards do.
        const tools = (await page.locator('.cgf-row').boundingBox())!;
        const heading = (await page.locator('.cmc-group .group-header').first().boundingBox())!;
        expect.soft(heading.y - tools.y - tools.height, 'space above the headings').toBe(20);
        // Search has its 480 px, or has given up only what the filter chips' room takes beside
        // it: in a wide face at 1280 the deck keeps that room open (MtgEngine#1202).
        const spare = await page.locator('.cgf-row').evaluate((row) => {
          const ink = document.createElement('canvas').getContext('2d')!;
          ink.font = getComputedStyle(row).font;
          const [search, , , chips] = getComputedStyle(row)
            .gridTemplateColumns.split(' ')
            .map(parseFloat);
          return Math.min(480 - search, chips - 20 * ink.measureText('0').width);
        });
        expect.soft(spare, 'search width').toBeCloseTo(0, 0);
      }
      const deck = await measure(page, true);
      if (!('toolbar' in deck)) throw new Error('Expected deck toolbar');
      const columns = page.locator('.groups-list.is-visual > .cmc-group');
      await expect(columns).toHaveCount(8);
      const row = await columns.evaluateAll((els) => {
        const boxes = els.map((e) => e.getBoundingClientRect());
        const parent = els[0].parentElement!;
        return {
          widths: boxes.map((b) => b.width),
          count: boxes.filter((b) => b.top === boxes[0].top).length,
          free: innerWidth - boxes[0].left - Math.max(...boxes.map((b) => b.right)),
          gap: parseFloat(getComputedStyle(parent).columnGap),
        };
      });
      expect.soft(row.free).toBeGreaterThanOrEqual(-1);
      expect.soft(row.free).toBeLessThanOrEqual(row.gap);
      expect.soft(Math.max(...row.widths) - Math.min(...row.widths)).toBeLessThan(1);
      if (width >= 1280) {
        expect.soft(row.count).toBe(8);
        expect.soft(row.widths[0]).toBeCloseTo(width === 1280 ? 141.5 : 221.5, 0);
        expect.soft(deck.cover).toEqual([48, 48]);
        expect.soft(deck.name.letterSpacing).toBe('normal');
        expect.soft(deck.height).toBe(81);
        expect
          .soft((await page.locator('app-binder-search').boundingBox())!.width)
          .toBeLessThanOrEqual(480);
      }
      if (width === 375) {
        await resize(page, { width: 320, height: 667 });
        await textScale(page, 2);
        expect.soft(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
        await noCutText(page, '.detail-header', { where: '320 px at 200% text' });
        await textScale(page, 1);
        await resize(page, { width, height });
        // The facts stand with the name, over the format and status line.
        const facts = (await page.locator('.deck-count').boundingBox())!;
        const format = (await page.locator('.deck-status-btn').boundingBox())!;
        expect.soft(facts.y + facts.height).toBeLessThanOrEqual(format.y);
      }
      if (width === 1280) {
        await textScale(page, 2);
        await photo('double-text');
        await textScale(page, 1);
      }
      const panel = await openDeckView(page);
      await photo('view');
      if (width >= 1280) await stepCardSize(page, panel.getByRole('slider'), columns.first());
      const build = panel.locator('app-build-toggle button');
      const layout = await panel.locator('.layout-line button').evaluateAll((buttons) =>
        buttons.map((button) => {
          const { top, height } = button.getBoundingClientRect();
          return { top, height };
        }),
      );
      expect.soft(layout).toHaveLength(5);
      expect.soft(layout.slice(1, 3)).toEqual([layout[0], layout[0]]);
      expect.soft(layout[4]).toEqual(layout[3]);
      expect.soft(layout[3].height).toBe(layout[0].height);
      expect.soft(layout[3].top - layout[0].top - layout[0].height).toBe(8);
      expect
        .soft((await build.boundingBox())!.width)
        .toBeLessThan((await panel.boundingBox())!.width / 2);
      await pickDeckLayout(page, 'List');
      await photo('list');
      await pickDeckLayout(page, 'Free arrange');
      await settle(page);
      const col = page.locator('.free-col').first();
      const handle = col.locator('.col-resize-handle');
      const rect = (await handle.boundingBox())!;
      await page.mouse.move(rect.x + 3, rect.y + 10);
      await page.mouse.down();
      await page.mouse.move(Math.min(width - 6, rect.x + 310), rect.y + 10, { steps: 6 });
      await page.mouse.up();
      await photo('free');
      // The widened column starts its cards on the same line as the one beside it.
      const firstTops = await page
        .locator('.free-col')
        .evaluateAll((cols) =>
          cols
            .slice(0, 2)
            .map((c) => Math.round(c.querySelector('.free-card')!.getBoundingClientRect().top)),
        );
      expect.soft(firstTops[0], 'first card tops ' + firstTops.join()).toBe(firstTops[1]);
      const tiles = col.locator('.free-card');
      expect
        .soft((await tiles.nth(1).boundingBox())!.x)
        .toBeGreaterThan((await tiles.first().boundingBox())!.x);
      await handle.dblclick();
      await expect(col).not.toHaveClass(/has-fixed-width/);
      // A small widening leaves room for one card: the column stays a stack. The hover waits
      // for the reset column to come to rest.
      await handle.hover({ position: { x: 3, y: 10 } });
      const small = (await handle.boundingBox())!;
      await page.mouse.move(small.x + 3, small.y + 10);
      await page.mouse.down();
      await page.mouse.move(small.x + 23, small.y + 10, { steps: 4 });
      await page.mouse.up();
      await expect(col).toHaveClass(/has-fixed-width/);
      const top = (await tiles.first().boundingBox())!;
      const next = (await tiles.nth(1).boundingBox())!;
      expect.soft(next.y - top.y, 'cards still overlap').toBeLessThan(top.height / 2);
      await handle.dblclick();
      await openPage(page, 'binder', 'normal');
      await photo('binder');
      if (gutter)
        expect
          .soft(
            // The count tab hangs half off the card's corner: it is the tile's left edge.
            await edges(['.back-btn', 'app-binder-search', '.detail-body .tile-count']),
            'binder edges',
          )
          .toEqual([32, 32, 32, 32]);
      const collection = await measure(page, false);
      if (width >= 1280) expect.soft(deck).toEqual(collection);
      else {
        // Only the header height and title size differ on a phone. The tablet
        // stacks its longer deck tools when they cannot share the search line.
        expect.soft(deck).toEqual({
          ...collection,
          height: deck.height,
          name: { ...collection.name, fontSize: deck.name.fontSize },
          ...(width >= 640 ? { toolbar: deck.toolbar, searchGap: deck.searchGap } : {}),
        });
        // The facts left their own line: 202 px before.
        if (width === 375) expect.soft(deck.height).toBeLessThanOrEqual(180);
      }
      await openPage(page, 'decks', 'normal');
      await photo('decks');
      const decks = await measure(page, true, true);
      await openPage(page, 'collections', 'normal');
      await photo('collections');
      const collections = await measure(page, false, true);
      expect.soft(decks).toEqual(collections);
      // A deck's facts start under its name, with or without a price or a folder (MtgEngine#1098).
      await openPage(page, 'decks', 'normal');
      const indents = await page.locator('.deck-info').evaluateAll((tiles) =>
        tiles.map((tile) => {
          const text = (s: string) => {
            const range = document.createRange();
            range.selectNodeContents(tile.querySelector(s)!);
            return range.getBoundingClientRect().left;
          };
          return Math.round(text('.deck-facts > :first-child') - text('.deck-name a'));
        }),
      );
      expect.soft(indents.length).toBeGreaterThan(0);
      expect.soft(indents.filter((x) => Math.abs(x) > 1)).toEqual([]);
      // Sort stands beside the search, as Filters does on a binder.
      if (width >= 640) {
        const search = (await page.locator('.deck-tools app-search-input').boundingBox())!;
        const sort = (await page.locator('.deck-tools .sort-select-menu').boundingBox())!;
        expect.soft(sort.x - search.x - search.width).toBeCloseTo(8, 0);
      }
      if (!('gap' in decks)) throw new Error('Expected deck grid');
      expect.soft(decks.gap).toBe(width < 640 ? '12px' : '20px');
      if (width >= 1280) expect.soft(decks.padding).toBe('16px');
      if (width === 375) {
        await resize(page, { width: 320, height: 667 });
        await textScale(page, 2);
        expect.soft(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
      }
    });

    test('Full deck and collection share controls at ' + width, async ({ page }, info) => {
      test.skip(info.project.name !== project);
      await resize(page, { width, height });
      await pageData(page, 'full');
      await openPage(page, 'deck', 'full');
      await settle(page);
      const deck = await measure(page, true);
      await pickDeckLayout(page, 'Free arrange');
      await expect(page.locator('.free-col')).toHaveCount(12);
      await openPage(page, 'binder', 'full');
      await settle(page);
      const binder = await measure(page, false);
      if (!('toolbar' in deck && 'toolbar' in binder)) throw new Error('Expected both toolbars');
      // Different copy totals (250 and 10,000), and only the binder has a description.
      // Compare the shared controls and typography independently of content height.
      for (const key of [
        'back',
        'arrow',
        'left',
        'right',
        'add',
        'cover',
        'coverLook',
        'filters',
        'view',
        'field',
        'viewGap',
      ] as const)
        expect.soft(deck[key], key).toEqual(binder[key]);
      if (width >= 1280) expect.soft(deck.name).toEqual(binder.name);
      await openPage(page, 'decks', 'full');
      const decks = await measure(page, true, true);
      await openPage(page, 'collections', 'full');
      expect.soft(decks).toEqual(await measure(page, false, true));
    });
  }
