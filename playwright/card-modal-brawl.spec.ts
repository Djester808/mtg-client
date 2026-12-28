import {
  capture,
  expect,
  findContrast,
  fonts,
  noCutText,
  noHorizontalScroll,
  routeFixtures,
  sweep,
  test,
} from './support/kit';
import { openFirstCard } from './support/open-card-modal';

test('Brawl and the 100-card Arena pool show separate verdicts beside their names', async ({
  page,
  context,
}, info) => {
  test.skip(!['se-375', 'desktop-1280', 'forced-colors'].includes(info.project.name));
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  await openFirstCard(page, context, 'collection', undefined, (row) => ({
    ...row,
    cardDetails: {
      ...row.cardDetails,
      legalities: { standardbrawl: 'not_legal', brawl: 'legal' },
    },
  }));
  const grid = page.locator('.modal-legalities-grid');
  const brawls = grid.locator('.legal-chip').filter({ hasText: 'Brawl' });
  await sweep(page, {
    widths: info.project.name === 'se-375' ? [375, 320] : [page.viewportSize()!.width],
    scales: [1, 2],
    each: async ({ width, scale, where }) => {
      await grid.evaluate((g) => g.scrollIntoView({ block: 'start' }));
      await capture(page, `brawl-${width}-${scale}`);
      expect(await findContrast(page, '.modal-legalities-grid', { minText: 12 }), where).toEqual(
        [],
      );
      if (width === 320 && scale === 2) {
        await brawls.last().scrollIntoViewIfNeeded();
        await capture(page, 'brawl-320-2-end');
      }
      await noHorizontalScroll(page, where);
      await noCutText(page, '.modal-legalities-grid', { where });
      for (const chip of await brawls.all()) {
        const mark = chip.locator('.legal-chip-status');
        const label = chip.locator('.legal-chip-label');
        const countLines = await label.evaluate((el) => {
          const start = el.textContent!.indexOf('100 cards');
          if (start < 0) return 0;
          const range = document.createRange();
          range.setStart(el.firstChild!, start);
          range.setEnd(el.firstChild!, start + '100 cards'.length);
          return range.getClientRects().length;
        });
        expect.soft(countLines, where + ' keeps 100 cards together').toBeLessThanOrEqual(1);
        const icon = (await mark.boundingBox())!;
        const text = (await label.boundingBox())!;
        expect(text.x - icon.x - icon.width, where).toBeCloseTo(5, 0);
        expect(text.height, where).toBeLessThanOrEqual(icon.height * 2 + 1);
      }
    },
  });
  expect(await brawls.allTextContents()).toEqual(['Brawl (Arena, 100 cards)', 'Brawl']);
  await expect(brawls.first().locator('.bi-check-lg')).toBeVisible();
  await expect(brawls.last().locator('.bi-x-lg')).toBeVisible();
});
