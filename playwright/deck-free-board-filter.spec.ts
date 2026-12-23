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
  test,
  textScale,
} from './support/kit';

const layout = [
  { id: 'a', label: 'First', cardIds: ['side', 'hidden', 'one'] },
  { id: 'b', label: 'Second', cardIds: ['maybe', 'two'] },
];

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
  await expect(page.locator('.free-empty')).toHaveText('No matching cards');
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
    await resize(page, { width, height: viewport.height });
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
