import type { Locator } from '@playwright/test';
import { open } from './support/insights';
import {
  capture,
  ctlHeight,
  expect,
  fonts,
  noCutText,
  noOverlappingText,
  resize,
  routeFixtures,
  settleLayout,
  sweep,
  test,
  textScale,
} from './support/kit';
import { openFirstCard } from './support/open-card-modal';

async function checkLabels(chart: Locator, where: string) {
  const result = await chart.evaluate((svg) => {
    const box = svg.getBoundingClientRect();
    const texts = Array.from(svg.querySelectorAll('text'));
    const outside = texts.filter((t) => {
      const r = t.getBoundingClientRect();
      return (
        r.left < box.left - 0.5 ||
        r.right > box.right + 0.5 ||
        r.top < box.top - 0.5 ||
        r.bottom > box.bottom + 0.5
      );
    });
    const dates = texts.filter((t) => !t.textContent!.includes('$'));
    const gaps = dates
      .slice(1)
      .map((t, i) => t.getBoundingClientRect().left - dates[i].getBoundingClientRect().right);
    const end = svg.querySelector('.chart-end-label text')?.getBoundingClientRect();
    const line = svg.querySelector<SVGPathElement>('path[stroke]')!;
    // Text-only overlap checks cannot see the line. Sample its stroke in screen coordinates.
    let crossing = false;
    if (end) {
      const length = line.getTotalLength();
      const matrix = line.getScreenCTM()!;
      for (let i = 0; i <= length; i++) {
        const { x, y } = line.getPointAtLength(i).matrixTransform(matrix);
        if (x >= end.left - 1 && x <= end.right + 1 && y >= end.top - 1 && y <= end.bottom + 1)
          crossing = true;
      }
    }
    return {
      crossing,
      outside: outside.map((t) => t.textContent),
      gap: Math.min(...gaps),
      dates: dates.map((t) => t.textContent!.trim()),
    };
  });
  expect(result.crossing, where).toBeFalsy();
  expect(result.outside, where).toEqual([]);
  expect(result.gap, where).toBeGreaterThanOrEqual(4);
  return result.dates!;
}

/** The chart redraws a few frames after the text size changes, so ask until it has. */
const whenRedrawn = (check: () => Promise<void>) => expect(check).toPass({ timeout: 5000 });

for (const host of ['prices', 'insights']) {
  test(
    host + ' separates dates, prices and the line at both text sizes',
    async ({ page, context }, info) => {
      test.setTimeout(180_000);
      const insights = host === 'insights';
      const scope = insights ? 'app-collection-value-chart' : 'app-price-history-chart';
      const chart = page.locator('.chart-svg');
      const full = ['se-375', 'desktop-1280'].includes(info.project.name);
      const sizes = full ? [375, 320, 414, { width: 1280, height: 800 }] : [page.viewportSize()!];
      await fonts(page, 'dejavu');
      if (insights) await open(page);
      else {
        await routeFixtures(page);
        await openFirstCard(page, context, 'collection');
        await page.route('**/api/cards/printings/*/price-history*', (r) =>
          r.fulfill({
            json: [
              { date: '2026-11-29', usd: 99 },
              { date: '2026-11-30', usd: 101 },
            ],
          }),
        );
        await page.getByRole('tab', { name: 'Prices', exact: true }).click();
        await expect(chart.locator('.chart-end-label')).toHaveText('$101');
        await resize(page, { width: 375, height: 667 });
        await settleLayout(page);
        await textScale(page, 2);
        await settleLayout(page);
        await whenRedrawn(async () =>
          expect(await checkLabels(chart, 'steep')).toEqual(['Nov 29', 'Nov 30']),
        );
        await capture(page, 'steep', chart);
      }
      for (const [name, values, index] of [
        ['cents', [0.2, 0.21, 0.22], 0],
        ['large', [12479.5, 12480, 12480.5], insights ? 2 : 1],
      ] as const) {
        const json = values.map((value, i) => ({
          date: '2026-11-' + (28 + i),
          ...(insights ? { valueUsd: value, pricedCopies: 500 } : { usd: value }),
        }));
        const url = insights
          ? '**/api/collections/*/value-history*'
          : '**/api/cards/printings/*/price-history*';
        await page.route(url, (r) => r.fulfill({ json }), { times: 1 });
        await page.locator('.range-group button').nth(index).press('Enter');
        await expect(chart.locator('.chart-axis-text')).toContainText(
          name === 'large' ? '$12,480.50' : '$0.20',
        );
        if (!insights)
          await expect(chart.locator('.chart-end-label')).toHaveText(
            name === 'large' ? '$12,481' : '$0.22',
          );
        if (info.project.use.forcedColors === 'active' && name === 'cents') {
          await textScale(page, 1);
          for (const colorScheme of ['light', 'dark'] as const) {
            await page.emulateMedia({ forcedColors: 'active', colorScheme });
            await settleLayout(page);
            await capture(page, host + '-forced-' + colorScheme, chart);
            const ink = await chart.evaluate((svg) => {
              const colors = (selector: string, property: 'stroke' | 'fill') => [
                ...new Set(
                  Array.from(
                    svg.querySelectorAll(selector),
                    (el) => getComputedStyle(el)[property],
                  ),
                ),
              ];
              return {
                axis: colors('.chart-axis-text text', 'fill'),
                end: colors('.chart-end-label text', 'fill'),
                line: colors('path[stroke]', 'stroke'),
                markers: colors('.chart-marker', 'fill'),
              };
            });
            const expected = [
              await page.locator('body').evaluate((el) => getComputedStyle(el).color),
            ];
            const { line, markers, ...labels } = ink;
            expect.soft(labels, colorScheme).toEqual({
              axis: expected,
              end: insights ? [] : expected,
            });
            // Insights has one series. The card chart's finishes are told apart by colour.
            for (const drawn of [line, markers]) {
              if (insights) expect.soft(drawn, colorScheme).toEqual(expected);
              else expect.soft(drawn, colorScheme).not.toEqual(expected);
            }
          }
        }
        await sweep(page, {
          widths: sizes,
          height: 667,
          scales: [1, 2],
          each: async ({ where, width, scale }) => {
            await whenRedrawn(async () => {
              const dates = await checkLabels(chart, where);
              expect([dates[0], dates[dates.length - 1]], where).toEqual(['Nov 28', 'Nov 30']);
              if (insights && name === 'cents') {
                const panel = (await page.locator(scope).boundingBox())!;
                const buttons = page.locator('.value-actions button');
                await expect(buttons).toHaveCount(4);
                for (const button of await buttons.all()) {
                  const b = (await button.boundingBox())!;
                  expect(b.x, where).toBeGreaterThanOrEqual(panel.x);
                  expect(b.x + b.width, where).toBeLessThanOrEqual(panel.x + panel.width);
                  expect(b.height, where).toBe(ctlHeight(info.project.use.hasTouch, width));
                }
              }
              await noCutText(page, scope, { where });
              await noOverlappingText(page, scope, { where });
            });
            if (full) {
              await capture(page, `${host}-${name}-${width}-${scale}`, chart);
              if (insights && name === 'cents')
                await capture(page, `controls-${width}-${scale}`, page.locator('.value-controls'));
            }
          },
        });
      }
    },
  );
}
