import {
  capture,
  expect,
  fonts,
  noHorizontalScroll,
  routeFixtures,
  settle,
  sweep,
  test,
  textScale,
} from './support/kit';
import { openFirstCard } from './support/open-card-modal';

test.beforeEach(async ({ page }, info) => {
  test.skip(!['se-375', 'desktop-1280', 'forced-colors'].includes(info.project.name));
  await fonts(page, 'dejavu');
  await routeFixtures(page);
});

test('collection card title, added time and actions have separate space', async ({
  page,
  context,
}, info) => {
  await openFirstCard(page, context, 'collection');
  const title = page.locator('.modal-drag');
  const name = title.locator('.modal-drag-name');
  const date = title.locator('.modal-added-chip');
  const move = title.locator('.modal-title-btn');
  await expect(name).toHaveText('Acorn Stash');
  await expect(date).toContainText('Added');
  await expect(move).toBeVisible();
  await sweep(page, {
    widths:
      info.project.name === 'se-375'
        ? [375, 320, { width: 667, height: 375 }, 768]
        : [page.viewportSize()!.width],
    scales: [1, 2],
    each: async ({ width, scale, where }) => {
      await capture(page, `title-${width}-${scale}`);
      await noHorizontalScroll(page, where);
      const boxes = await title
        .locator('.modal-drag-name,.modal-added-chip,.modal-title-btn,.modal-close-btn')
        .evaluateAll((els) =>
          els.map((el) => {
            const { left, right, top, bottom } = el.getBoundingClientRect();
            return { left, right, top, bottom, overflow: el.scrollWidth - el.clientWidth };
          }),
        );
      expect(boxes, where).toHaveLength(4);
      for (const [i, a] of boxes.entries()) {
        expect.soft(a.overflow, where).toBeLessThanOrEqual(1);
        expect.soft(a.left, where).toBeGreaterThanOrEqual(0);
        expect.soft(a.right, where).toBeLessThanOrEqual(width);
        for (const b of boxes.slice(i + 1)) {
          if (a.bottom > b.top && b.bottom > a.top)
            expect
              .soft(
                Math.min(a.right, b.right) - Math.max(a.left, b.left),
                where + ' horizontal overlap',
              )
              .toBeLessThanOrEqual(0);
        }
      }
      if (scale === 2 && width === 667) {
        // Sideways the scan stands beside the tabs, so the bar waits until the scan has gone too.
        const sheet = page.locator('.card-modal');
        await sheet.evaluate((el) => (el.scrollTop = el.scrollHeight));
        await expect(page.locator('.modal-compact-bar')).toBeInViewport({ ratio: 1 });
        await capture(page, `compact-${width}-${scale}`);
        await sheet.evaluate((el) => (el.scrollTop = 0));
        await settle(page);
      } else if (scale === 2 && width < 900) {
        await page
          .locator('.modal-info-tabs')
          .evaluate((el) => el.scrollIntoView({ block: 'start' }));
        const compact = page.locator('.modal-compact-bar');
        await expect(compact).toBeVisible();
        await settle(page);
        await capture(page, `compact-${width}-${scale}`);
        const overflow = await compact
          .locator('.modal-compact-name')
          .evaluate((el) =>
            Math.max(el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight),
          );
        expect.soft(overflow, where).toBeLessThanOrEqual(1);
        const strip = (await page.locator('.modal-info-tabs').boundingBox())!;
        const bar = (await compact.boundingBox())!;
        expect.soft(strip.y, where).toBeGreaterThanOrEqual(bar.y + bar.height - 0.5);
        await page.locator('.card-modal').evaluate((el) => (el.scrollTop = 0));
        await settle(page);
      }
    },
  });
});

test('card price ticks fit across $100 with cents at both sizes', async ({ page, context }) => {
  await openFirstCard(page, context, 'collection');
  await page.route('**/api/cards/printings/*/price-history*', (r) =>
    r.fulfill({
      json: [
        { date: '2026-11-01', usd: 99 },
        { date: '2026-12-01', usd: 101 },
      ],
    }),
  );
  for (const scale of [1, 2] as const) {
    await textScale(page, scale);
    await page.getByRole('tab', { name: 'Prices', exact: true }).click();
    const chart = page.locator('.chart-svg');
    await expect(chart).toBeVisible();
    await chart.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await settle(page);
    await capture(page, `price-${scale}`);
    const labels = chart
      .locator('.chart-axis-text text[text-anchor="end"]')
      .filter({ hasText: /\$/ });
    expect
      .soft((await labels.allTextContents()).map((t) => t.trim()))
      .toEqual(['$99.00', '$99.50', '$100.00', '$100.50', '$101.00']);
    const firstDate = chart.locator('.chart-axis-text text').filter({ hasText: 'Nov 1' });
    const dateBox = (await firstDate.boundingBox())!;
    const low = (await labels.first().boundingBox())!;
    if (scale === 2) expect.soft(dateBox.y).toBeGreaterThanOrEqual(low.y + low.height);
    const left = (await chart.boundingBox())!.x;
    for (const label of await labels.all())
      expect.soft((await label.boundingBox())!.x).toBeGreaterThanOrEqual(left);
    await page.getByRole('tab', { name: 'Details', exact: true }).click();
  }
});
