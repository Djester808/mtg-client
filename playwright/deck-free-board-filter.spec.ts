import deck from './fixtures/deck-detail.json';
import { DECK } from './support/deck-layout-dialogs';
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
  sweepFixtures,
  test,
  textScale,
} from './support/kit';

const layout = [
  { id: 'a', label: 'First', cardIds: ['side', 'hidden', 'one'] },
  { id: 'b', label: 'Second', cardIds: ['maybe', 'two'] },
];

for (const [mode, card, limit] of [
  ['free', '.free-card', 400],
  ['list', '.list-drag-row', 400],
  ['visual', '.visual-card', 400],
] as const) {
  test(`Phone ${mode} leaves room for cards below the board and tools`, async ({
    page,
    context,
  }, info) => {
    test.skip(!['se-375', 'forced-colors', 'desktop-1280'].includes(info.project.name));
    await fonts(page, 'dejavu');
    await routeFixtures(page);
    await sweepFixtures(page, 'deck-detail');
    const cards = ['main', 'side', 'maybe'].map((board, i) => ({
      ...deck.cards[i % 2],
      id: 'card-' + i,
      board,
      quantity: [85, 10, 5][i],
    }));
    await page.route('**/api/decks/' + deck.id, (r) => r.fulfill({ json: { ...deck, cards } }));
    if (mode === 'free') {
      await page.addInitScript(
        (id) => localStorage.setItem('deck-layout-free-' + id, '1'),
        deck.id,
      );
    } else {
      await page.route('**/api/preferences', (r) => r.fulfill({ json: { deckLayout: mode } }));
    }
    await resize(page, { width: 375, height: 667 });
    await openRoute(page, context, { id: 'deck', path: DECK, ready: card, signedIn: true });
    await settle(page);
    const first = await page.locator(card).first().boundingBox();
    expect(first!.y).toBeGreaterThan(0);
    expect(first!.y).toBeLessThanOrEqual(limit);
    const tabs = page.getByRole('radiogroup', { name: 'Board' }).getByRole('radio');
    for (const [i, name] of ['Mainboard (85)', 'Sideboard (10)', 'Maybeboard (5)'].entries())
      await expect(tabs.nth(i)).toHaveAccessibleName(name);
    const tools = page.locator('.board-row .tool-btn');
    for (const width of [375, 320]) {
      await resize(page, { width, height: 667 });
      for (const scale of [1, 2] as const) {
        await textScale(page, scale);
        await capture(page, `deck-rows-${mode}-${width}-x${scale}`);
        await noHorizontalScroll(page);
        for (const [buttons, count] of [
          [tabs, 3],
          [tools, 5],
        ] as const) {
          await expect(buttons).toHaveCount(count);
          const boxes = await buttons.evaluateAll((els) =>
            els.map((el) => {
              const { top, width, height } = el.getBoundingClientRect();
              const label = el.querySelector('span')?.getBoundingClientRect().width ?? 0;
              return { top, width, height, label, overflow: el.scrollWidth - el.clientWidth };
            }),
          );
          for (const box of boxes) {
            if (buttons === tools || scale === 1) expect(box.top).toBe(boxes[0].top);
            // Stats is shortest. Only the label plus tight padding and borders
            // can require a wider track.
            const minimum = buttons === tools ? box.label + 2 * (6 + 1) : 0;
            expect(box.width).toBeCloseTo(Math.max(boxes[0].width, minimum), 1);
            if (buttons === tools) expect(box.height).toBe(boxes[0].height);
            expect(box.height).toBeGreaterThanOrEqual(44);
            expect(box.overflow).toBeLessThanOrEqual(0);
          }
        }
        if (width === 375 && scale === 1) {
          for (const tool of await tools.all()) await expect(tool).toBeInViewport({ ratio: 1 });
        }
        await tools.nth(3).press('Tab');
        await expect(tools.last()).toBeFocused();
        await expect(tools.last()).toBeInViewport({ ratio: 0.99 });
        await noHorizontalScroll(page);
        await tools.first().focus();
        if (width === 320 && scale === 2) {
          // Click the visible part directly. Locator.click() would first scroll
          // the whole button into view, hiding the lost click on mousedown.
          const mana = page.locator('.board-row .tool-btn--mana');
          const edge = await mana.evaluate((button) => {
            const strip = button.closest('.vbar-panel-btns')!;
            const right = strip.getBoundingClientRect().right;
            const box = button.getBoundingClientRect();
            strip.scrollLeft += box.left + box.width / 2 - right;
            return right;
          });
          const box = (await mana.boundingBox())!;
          expect(box.x).toBeLessThan(edge);
          expect(box.x + box.width).toBeGreaterThan(edge);
          await page.mouse.click((box.x + edge) / 2, box.y + box.height / 2);
          const drawer = page.locator('.mana-panel-wrap.is-open app-mana-suggest-panel');
          await expect(drawer).toBeVisible();
          await drawer.locator('.mana-close').click();
          await expect(drawer).toHaveCount(0);
          await settle(page);
        }
      }
    }
    if (mode === 'free') {
      for (const [width, height] of [
        [667, 375],
        [768, 1024],
        [1280, 800],
      ]) {
        await resize(page, { width, height });
        const home = width === 667 ? '.detail-header' : '.board-row';
        await expect(page.locator(home + ' .tool-btn')).toHaveCount(5);
        await expect(page.locator(home + ' .board-tab')).toHaveCount(3);
        for (const scale of [1, 2] as const) {
          await textScale(page, scale);
          await noHorizontalScroll(page);
          await capture(page, `deck-rows-free-${width}-x${scale}`);
        }
      }
    }
  });
}

test('List filters open on screen and stay 8px from the trigger as the board scrolls', async ({
  page,
  context,
}, info) => {
  test.skip(!['se-375', 'forced-colors', 'desktop-1280'].includes(info.project.name));
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  await sweepFixtures(page, 'deck-detail');
  const cards = Array.from({ length: 40 }, (_, i) => ({
    ...deck.cards[0],
    id: 'card-' + i,
    oracleId: 'oracle-' + i,
    cardDetails: { ...deck.cards[0].cardDetails, name: 'Forest ' + i },
  }));
  await page.route('**/api/decks/' + deck.id, (r) => r.fulfill({ json: { ...deck, cards } }));
  await page.route('**/api/preferences', (r) => r.fulfill({ json: { deckLayout: 'list' } }));
  await openRoute(page, context, {
    id: 'deck',
    path: DECK,
    ready: '.list-drag-row',
    signedIn: true,
  });
  await settle(page);

  const board = page.locator('.groups-area');
  const trigger = board.locator('.cgf-menu-btn');
  const panel = board.locator('.cgf-clusters.is-open');
  for (const top of [100, 250]) {
    await board.evaluate((el, y) => (el.scrollTop = y), top);
    if (top === 100) {
      // Locator.click() can scroll a partially visible trigger back into view.
      const { x, y, width, height } = (await trigger.boundingBox())!;
      await page.mouse.click(x + width / 2, y + height / 2);
    }
    await expect(panel).toBeVisible();
    await settleLayout(page);
    await expect(board).toHaveJSProperty('scrollTop', top);
    const button = (await trigger.boundingBox())!;
    const box = (await panel.boundingBox())!;
    const gap = Math.max(box.y - button.y - button.height, button.y - box.y - box.height);
    expect(gap).toBeCloseTo(8, 1);
    if (top === 100) {
      const { width, height } = page.viewportSize()!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(box.y + box.height).toBeLessThanOrEqual(height);
    }
  }
});

test('Free arrange filters all three boards and saves full slots across List and reload', async ({
  page,
  context,
}, info) => {
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  const cards = ['one', 'two', 'side', 'maybe', 'hidden'].map((id, i) => {
    const base = id === 'hidden' ? deck.cards[1] : deck.cards[0];
    return {
      ...base,
      id,
      oracleId: 'oracle-' + i,
      quantity: 1,
      board: id === 'side' || id === 'maybe' ? id : 'main',
      cardDetails: { ...base.cardDetails, name: id === 'hidden' ? 'Island' : 'Forest ' + id },
    };
  });
  await page.route('**/api/decks/' + deck.id, (route) =>
    route.fulfill({ json: { ...deck, cards } }),
  );
  let prefs = { deckLayout: 'visual' };
  await page.route('**/api/preferences', (route) => {
    if (route.request().method() === 'PUT') prefs = route.request().postDataJSON();
    return route.fulfill({ json: prefs });
  });
  await openRoute(page, context, { id: 'deck', path: DECK, ready: '.visual-card', signedIn: true });
  const key = 'deck-free-' + deck.id;
  await page.evaluate(({ key, layout }) => localStorage.setItem(key, JSON.stringify(layout)), {
    key,
    layout,
  });
  const menu = page.locator('.cgf-menu-btn');
  const free = page.getByTitle('Free arrange');
  const controls = async () => {
    if (!(await free.isVisible())) await menu.click();
    await settle(page);
  };
  const reload = async () => {
    await page.reload();
    await page.locator('.intro-skip').press('Enter');
    await expect(page.locator('.brand-intro')).toHaveCount(0);
  };
  const close = async () => {
    if ((await menu.getAttribute('aria-expanded')) === 'true') await page.keyboard.press('Escape');
    await settle(page);
  };
  const search = page.getByLabel('Search cards in this deck');
  const query = async (value: string) => {
    await search.fill(value);
    await search.press('Escape');
    await search.blur();
    await settle(page);
  };
  const tiles = page.locator('.free-card');
  const board = page.locator('.groups-list.is-free');
  const counts = page.locator('.free-col .group-count');
  await query('forest');
  await controls();
  await free.click();
  await close();
  await capture(page, 'free-filtered');
  await expect(counts).toHaveText(['1', '1']);
  await expect(search).toHaveValue('forest');
  await expect(tiles.first()).toHaveAttribute('data-slot-key', 'a/2');
  await query('');
  await expect(counts).toHaveText(['2', '1']);
  const tabs = page.getByRole('radiogroup', { name: 'Board' }).getByRole('radio');
  await tabs.first().press('ArrowRight');
  await expect(tabs.nth(1)).toBeFocused();
  await expect(tiles).toHaveCount(1);
  await expect(tiles).toHaveAttribute('data-card-id', 'side');
  await tabs.last().click();
  await expect(tiles).toHaveAttribute('data-card-id', 'maybe');
  await tabs.first().click();
  await controls();
  const chip = page.locator('.cgf-facets').getByTitle('Blue', { exact: true });
  if (!(await chip.isVisible())) await page.locator('.cgf-facets .fx-toggle').click();
  await chip.click();
  await expect(chip).toHaveClass(/is-active/);
  await expect(counts).toHaveText(['1', '1']);
  await chip.click();
  await expect(counts).toHaveText(['2', '1']);
  await close();
  await query('forest');
  await board.evaluate((b) => b.scrollIntoView({ block: 'start' }));
  await settle(page);
  const a = (await tiles.first().boundingBox())!;
  const b = (await tiles.last().boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + 8);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + 8, { steps: 8 });
  await page.mouse.up();
  await expect(counts).toHaveText(['0', '2']);
  await expect(page.locator('.free-empty')).toHaveText(
    '2 cards hidden by the filter or on another board',
  );
  await controls();
  await page.locator('.free-save-btn').click();
  const saved = [
    { ...layout[0], cardIds: ['side', 'hidden'] },
    { ...layout[1], cardIds: ['maybe', 'one', 'two'] },
  ];
  const read = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), key);
  expect(await read()).toEqual(saved);
  await controls();
  await page.getByTitle('List view').click();
  await expect.poll(() => prefs.deckLayout).toBe('list');
  await reload();
  await expect(page.locator('.list-drag-row').first()).toBeVisible();
  await controls();
  await free.click();
  await close();
  await expect(counts).toHaveText(['1', '2']);
  await reload();
  await expect(counts).toHaveText(['1', '2']);
  expect(await read()).toEqual(saved);

  const viewport = page.viewportSize()!;
  for (const width of info.project.use.hasTouch ? [viewport.width, 320] : [viewport.width]) {
    await resize(page, { width, height: width === 320 ? 667 : viewport.height });
    await textScale(page, 2);
    await controls();
    if (info.project.name === 'desktop-1280') {
      await expect(menu).toHaveAttribute('aria-expanded', 'true');
      for (const picker of ['sort-select-menu', 'set-filter-menu']) {
        const trigger = page.locator('.cgf-clusters .' + picker).getByRole('combobox');
        await trigger.click();
        const options = page.locator('.asm-menu').getByRole('option');
        await options.last().click({ trial: true });
        await capture(page, 'free-large-' + picker);
        await page.keyboard.press('Escape');
        await expect(trigger).toBeFocused();
        await expect(options).toHaveCount(0);
      }
    }
    for (const title of ['Free arrange', 'List view', 'Visual view'])
      await page.getByTitle(title).click({ trial: true });
    await capture(page, 'free-controls-large-' + width);
    await close();
    if (info.project.name === 'desktop-1280')
      await page.locator('.board-row .tool-btn[title="Stats"]').click({ trial: true });
    await search.click({ trial: true });
    await tabs.last().click({ trial: true });
    await board.evaluate((b) => b.scrollIntoView({ block: 'start' }));
    await settle(page);
    await noHorizontalScroll(page);
    const height = await board.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const area = el.parentElement!.getBoundingClientRect();
      return Math.min(r.bottom, area.bottom, innerHeight) - Math.max(area.top, r.top);
    });
    expect(height).toBeGreaterThan(100);
    await tiles.first().click({ trial: true, position: { x: 25, y: 8 } });
    await capture(page, 'free-board-large-' + width);
  }
});
