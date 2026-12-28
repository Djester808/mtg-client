import {
  capture,
  COMMANDER_ROUTE,
  ctlHeight,
  expect,
  openRoute,
  routeCommanderPage,
  routeFixtures,
  test,
} from './support/kit';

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
