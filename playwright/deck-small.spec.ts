import deck from './fixtures/deck-detail.json';
import {
  capture,
  test,
  expect,
  fonts,
  routeFixtures,
  openRoute,
  textScale,
  settle,
} from './support/kit';

for (const count of [0, 3, 4]) {
  test('deck tags clear both actions with ' + count + ' tags', async ({ page, context }) => {
    const tags = ['Tribal aggro', 'Budget', 'Kitchen table', 'Commander'].slice(0, count);
    await fonts(page, 'dejavu');
    await routeFixtures(page);
    await page.route('**/api/decks/' + deck.id, (r) =>
      r.fulfill({ json: { ...deck, tags, isPublished: false } }),
    );
    await openRoute(page, context, {
      id: 'deck-detail',
      path: '/deck/' + deck.id,
      ready: '.publish-btn',
      signedIn: true,
    });
    for (const scale of [1, 2] as const) {
      if (scale === 2) await page.setViewportSize({ width: 320, height: 667 });
      await textScale(page, scale);
      await settle(page);
      const header = page.locator('.detail-header');
      await expect(header.locator('.deck-tag')).toHaveText(tags);
      const items = header.locator('.deck-tag,.deck-tag-input,.publish-btn,.export-btn');
      await expect(items).toHaveCount(count + 3);
      const boxes = await items.evaluateAll((nodes) =>
        nodes.map((n) => {
          const { x, y, right, bottom } = n.getBoundingClientRect();
          return { x, y, right, bottom, overflow: n.scrollWidth - n.clientWidth };
        }),
      );

      await capture(page, 'tags-' + count + '-' + scale);
      for (const box of boxes) {
        expect(box.right).toBeGreaterThan(box.x);
        expect(box.right).toBeLessThanOrEqual(page.viewportSize()!.width);
        expect(box.overflow).toBeLessThanOrEqual(1);
      }
      for (const tag of boxes.slice(0, -2)) {
        for (const action of boxes.slice(-2))
          expect
            .soft(tag.right <= action.x || tag.bottom <= action.y || tag.y >= action.bottom)
            .toBe(true);
      }
    }
  });
}
