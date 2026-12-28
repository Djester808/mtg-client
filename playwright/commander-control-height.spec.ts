import {
  capture,
  COMMANDER_ROUTE,
  ctlHeight,
  expect,
  fonts,
  openRoute,
  resize,
  routeCommanderPage,
  routeFixtures,
  test,
  textScale,
} from './support/kit';

// The DejaVu face is wider than Arial, so the type tabs took one row more (MtgEngine#780).
test('the card type tabs take no extra row in the wider app font', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375', 'sweeps its own phone sizes');
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  await routeCommanderPage(page);
  await openRoute(page, context, { ...COMMANDER_ROUTE, ready: '.cd-hero' });
  for (const [width, scale, rows] of [
    [320, 2, 7],
    [375, 1, 3],
    [375, 2, 6],
  ] as const) {
    await resize(page, { width, height: 667 });
    await textScale(page, scale);
    const tops = await page
      .locator('.cd-type-tab')
      .evaluateAll((tabs) => tabs.map((tab) => Math.round(tab.getBoundingClientRect().top)));
    expect.soft(new Set(tops).size, `rows at ${width} px, ${scale * 100}% text`).toBe(rows);
    await capture(page, `type-tabs-${width}-${scale}`, page.locator('.cd-type-tabs'));
  }
});

// MtgEngine#780: the deck search and the AI button on the commander page took their height from
// padding, so they grew with the font. Both now hold the shared control height.

test('the deck search and the AI button are the shared control height', async ({
  page,
  context,
}, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'one phone and one desktop');
  await routeFixtures(page);
  await routeCommanderPage(page);
  await openRoute(page, context, { ...COMMANDER_ROUTE, ready: '.cd-hero' });
  const height = ctlHeight(!!info.project.use.hasTouch, info.project.use.viewport!.width);
  await capture(page, 'commander-deck-search', page.locator('.deck-filters'));
  await capture(page, 'commander-hero', page.locator('.cd-hero'));
  for (const selector of ['.deck-search', '.ai-suggest-btn']) {
    const box = (await page.locator(selector).boundingBox())!;
    expect.soft(box.height, selector).toBe(height);
  }
});
