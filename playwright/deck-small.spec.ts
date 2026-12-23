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
    const original = page.viewportSize()!;
    for (const [width, height, scale] of [
      [original.width, original.height, 1],
      [375, 667, 1.25],
      [667, 375, 2],
      [320, 667, 2],
    ] as const) {
      if ((width === 667 || scale === 1.25) && count !== 3) continue;
      await page.setViewportSize({ width, height });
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

      await capture(page, 'deck-actions-' + count + '-' + width + '-' + scale);
      if (width === 667 && scale === 2) {
        for (const button of await header.locator('.export-btn,.publish-btn').all()) {
          await button.scrollIntoViewIfNeeded();
          await button.click({ trial: true });
        }
        await capture(page, 'deck-actions-landscape-scrolled');
      }
      if (width === 320 && scale === 2 && count) {
        const row = (await header.locator('.header-actions').boundingBox())!;
        for (const action of boxes.slice(-2)) {
          expect.soft(action.x).toBeCloseTo(row.x, 0);
          expect.soft(action.right - action.x).toBeCloseTo(row.width, 0);
        }
      }
      for (const box of boxes) {
        expect(box.right).toBeGreaterThan(box.x);
        expect(box.right).toBeLessThanOrEqual(page.viewportSize()!.width);
        expect(box.overflow).toBeLessThanOrEqual(1);
      }
      for (const [i, tag] of boxes.entries()) {
        for (const action of boxes.slice(i + 1))
          expect
            .soft(
              tag.right <= action.x ||
                action.right <= tag.x ||
                tag.bottom <= action.y ||
                tag.y >= action.bottom,
            )
            .toBe(true);
      }
    }
  });
}
