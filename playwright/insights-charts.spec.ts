import type { Page } from '@playwright/test';
import {
  ctlHeight,
  expect,
  test,
  openScreen,
  sweep,
  resize,
  noCutText,
  noOverlappingText,
  noHorizontalScroll,
  noClippedControls,
  settleLayout,
} from './support/kit';
import binder from './fixtures/collection-detail.json';

const scope = 'app-collection-insights';
const point = (label: string, value: number) => ({ label, value });
const widths = [375, 768, 1280, 1440, 1920];

function sections(n: number, copies: number) {
  const split = (title: string, a: string, b: string) => ({
    title,
    points: [point(a, copies - 1), point(b, 1)],
  });
  // The kit freezes the clock in June 2026. Only some copies have recent dates.
  const dates = [
    '2025-07',
    '2025-08',
    '2025-09',
    '2025-10',
    '2025-11',
    '2025-12',
    '2026-01',
    '2026-02',
    '2026-03',
    '2026-04',
    '2026-05',
    '2026-06',
  ];
  const identity = split('Color identity', 'U', 'G');
  if (copies === 500) identity.points = [point('U', 410), point('M', 90)];
  const prices = (title: string, first: string) => ({
    title,
    money: true,
    points: Array.from({ length: 10 }, (_, i) =>
      point(i ? 'Card ' + i : first, i === 1 && title.startsWith('Movers') ? -9 : 10 - i),
    ),
  });
  return [
    prices('Movers since added', 'Very long card name with several words'),
    { ...identity, buckets: identity.points },
    { ...split('Mana curve', '1', '0'), lands: 1 },
    split('Types', 'Creature', 'Instant'),
    split('Sets', 'HOB', 'ABC'),
    split('Rarity', 'Uncommon', 'Rare'),
    prices('Most valuable', 'UnbrokenLongCardNameRepeatedTwiceUnbrokenLongCardName'),
    { title: 'Acquisitions', points: dates.slice(-n).map((date, i) => point(date, i + 1)) },
    split('Finish', 'Nonfoil', 'Etched'),
  ];
}

async function open(page: Page, n = 12, copies = 500, remaining = 9) {
  let data = sections(n, copies);
  if (remaining < 9) data = data.slice(0, remaining - 1);
  await page.route('**/api/collections/*/query', (route) =>
    route.fulfill({
      json: {
        ...binder,
        pageData: {
          ...binder.pageData,
          valuation: { ...binder.pageData.valuation, copies },
          insights: data.length ? data : [{ title: 'Finish', points: [point('Foil', copies)] }],
        },
      },
    }),
  );
  await page.route('**/api/collections/*/value-history*', (r) =>
    r.fulfill({
      json: [
        { date: '2026-03-17', valueUsd: 1760, pricedCopies: 10 },
        { date: '2026-05-01', valueUsd: 1890, pricedCopies: 10 },
        { date: '2026-06-14', valueUsd: 2063.32, pricedCopies: 10 },
      ],
    }),
  );
  await openScreen(page, page.context(), 'binder');
  await page.getByRole('button', { name: 'Insights', exact: true }).click();
  await expect(page.locator(scope + ' h3').first()).toHaveText('Value over time');
  await settleLayout(page);
}

test.beforeEach(({}, info) => {
  test.skip(!['se-375', 'desktop-1280', 'forced-colors'].includes(info.project.name));
  test.setTimeout(120000);
});

test('desktop cards align, use the available height and keep hover text off headings', async ({
  page,
}) => {
  await resize(page, { width: 1280, height: 800 });
  await open(page);
  const panel = page.locator(scope);
  const box = (selector: string) =>
    panel
      .locator(selector)
      .first()
      .evaluate((el) => el.getBoundingClientRect().toJSON());
  const header = await page
    .locator('.detail-header .back-btn')
    .evaluate((el) => el.getBoundingClientRect().left);
  expect((await box('article')).left).toBeCloseTo(header, 0);
  expect((await box('.pc-wrap')).right).toBeLessThan((await box('.pc-legend')).left);
  for (const selector of ['.value-over-time svg.chart-svg', '.sc-vbar-val', '.sc-bar-row']) {
    const gap = await panel
      .locator(selector)
      .first()
      .evaluate((el) => {
        const card = el.closest('article')!;
        if (el.matches('svg'))
          return card.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom;
        const marks = Array.from(card.querySelectorAll('.sc-vbar-val, .sc-bar-row'));
        return (
          Math.min(...marks.map((m) => m.getBoundingClientRect().top)) -
          card.querySelector('h3')!.getBoundingClientRect().bottom
        );
      });
    expect(gap, selector).toBeLessThan(32);
  }
  const tallest = 'article:last-of-type .sc-vbar-col:last-child .sc-vbar-track';
  expect((await box(tallest)).height).toBeGreaterThan(150);
  const icon = await box('app-set-icon');
  const code = await box('app-set-icon + span');
  expect(code.left - icon.right).toBeGreaterThanOrEqual(4);
  expect(icon.top + icon.height / 2).toBeCloseTo(code.top + code.height / 2, 0);
  for (const selector of ['.pc-legend-row', '.sc-bar-row', '.sc-vbar-col', '.insight-row']) {
    const mark = panel.locator(selector).first();
    await mark.focus();
    const tip = await box('[role=tooltip]');
    const heading = await mark.evaluate(
      (el) => el.closest('article')!.querySelector('h3')!.getBoundingClientRect().bottom,
    );
    expect(tip.top, selector).toBeGreaterThanOrEqual(heading);
    await page.keyboard.press('Escape');
    await expect(panel.getByRole('tooltip')).toHaveCount(0);
  }
});

for (const n of [1, 6, 12]) {
  test('Cards added keeps ' + n + ' months together at every width', async ({ page }) => {
    await resize(page, { width: 375, height: 667 });
    await open(page, n);
    const panel = page.locator(scope);
    await expect(panel.locator('h3')).toHaveText([
      'Value over time',
      'Colors',
      'Mana curve',
      'Most valuable',
    ]);
    await panel.getByRole('button', { name: 'Show all charts (5 more)' }).click();
    // The click leaves the pointer over a mark, whose hover text would count as overlapping.
    await page.mouse.move(0, 0);
    const added = panel.locator('article').filter({ hasText: 'Cards added' });
    await sweep(page, {
      widths: [...widths, 320],
      scales: [1, 2],
      each: async ({ width, scale, where }) => {
        await noHorizontalScroll(page, where);
        await noCutText(page, scope, { where });
        await noOverlappingText(page, scope, { where });
        await noClippedControls(page, scope);
        const labels = await panel.locator('.chart-axis-text text').evaluateAll((nodes) =>
          nodes.map((node) => {
            const box = node.getBoundingClientRect();
            const frame = node.closest('svg')!.getBoundingClientRect();
            return {
              left: box.left - frame.left,
              right: frame.right - box.right,
              top: box.top,
              bottom: box.bottom,
            };
          }),
        );
        expect(labels.length, where).toBeGreaterThan(3);
        for (const label of labels)
          expect(Math.min(label.left, label.right), where).toBeGreaterThanOrEqual(-1);
        expect(labels.at(-3)!.bottom, where).toBeLessThan(labels.at(-2)!.top);
        const columns = added.locator('.sc-vbar-col');
        if (!(await columns.count())) {
          expect(scale === 2 || (width === 320 && n === 12), where).toBe(true);
          await expect(added.locator('.sc-bar-row')).toHaveCount(n);
          return;
        }
        const gap = width < 640 ? 4 : 6;
        const boxes = await columns.evaluateAll((els) =>
          els.map((el) => {
            const r = el.getBoundingClientRect();
            const parent = el.parentElement!;
            return {
              left: r.left,
              right: r.right,
              width: r.width,
              start: parent.getBoundingClientRect().left,
              gap: getComputedStyle(parent).columnGap,
            };
          }),
        );
        expect(boxes, where).toHaveLength(n);
        expect(boxes[0].left, where).toBeCloseTo(boxes[0].start, 1);
        expect(boxes[0].gap, where).toBe(gap + 'px');
        for (const [i, box] of boxes.entries()) {
          expect(box.width, where).toBeLessThanOrEqual(72);
          if (i > 0) expect(box.left - boxes[i - 1].right, where).toBeCloseTo(gap, 1);
        }
      },
    });
  });
}

test('hover stays beside the first, middle and last mark inside its card', async ({ page }) => {
  await resize(page, { width: 375, height: 667 });
  await open(page, 3);
  await page.getByRole('button', { name: /Show all charts/ }).click();
  const panel = page.locator(scope);
  const columns = panel
    .locator('article')
    .filter({ hasText: 'Cards added' })
    .locator('.sc-vbar-col');
  const line = panel.locator('svg.chart-svg');
  await sweep(page, {
    widths: [375, 320, 1280],
    scales: [1, 2],
    each: async ({ where }) => {
      await expect(columns).toHaveCount(3);
      const sizes = () =>
        panel.evaluate((el) => {
          const boxes = [];
          for (let node: Element | null = el; node; node = node.parentElement)
            boxes.push([node.scrollWidth, node.clientWidth, node.scrollHeight, node.clientHeight]);
          return boxes;
        });
      const before = await sizes();
      for (const i of [0, 1, 2]) {
        await columns.nth(i).hover();
        await line.evaluate((svg, i) => {
          const r = svg.querySelector('.chart-grid line')!.getBoundingClientRect();
          svg.dispatchEvent(
            new PointerEvent('pointermove', { clientX: r.left + (r.width * i) / 2 }),
          );
        }, i);
        await expect(panel.locator('.tooltip-value')).toHaveText(['$1,760', '$1,890', '$2,063'][i]);
        for (const selector of ['.column-tip', '.chart-tooltip']) {
          const result = await panel.locator(selector).evaluate((el, index) => {
            const card = el.closest('article')!;
            const box = card.getBoundingClientRect();
            const tip = el.getBoundingClientRect();
            const mark = (
              card.querySelector('.chart-crosshair') ?? card.querySelectorAll('.sc-vbar-val')[index]
            ).getBoundingClientRect();
            const distance = Math.abs(tip.left + tip.width / 2 - mark.left - mark.width / 2);
            return {
              near: distance <= tip.width,
              inside:
                tip.left >= box.left &&
                tip.right <= box.right &&
                tip.top >= box.top &&
                tip.bottom <= box.bottom,
              above: !mark.width || Math.abs(tip.bottom - mark.top) <= 1,
            };
          }, i);
          expect(result, where + selector).toEqual({ near: true, inside: true, above: true });
        }
        expect(await sizes(), where).toEqual(before);
      }
    },
  });
});

test('the range and table stay together, amounts stay whole and chart columns line up', async ({
  page,
}, info) => {
  await open(page);
  const panel = page.locator(scope);
  await sweep(page, {
    widths: [375, 320, 1280],
    scales: [1, 2],
    each: async ({ width, where }) => {
      const range = panel.getByRole('radiogroup');
      const table = panel.getByRole('button', { name: 'Show as table' });
      const h = ctlHeight(info.project.use.hasTouch, width);
      for (const control of [range, table]) await expect(control).toHaveCSS('height', h + 'px');
      await expect(range).toHaveCSS(
        'border-color',
        await table.evaluate((el) => getComputedStyle(el).borderColor),
      );
      expect((await range.boundingBox())!.y, where).toBe((await table.boundingBox())!.y);
      await expect(panel.locator('.recorded-value')).toHaveText('$2,063.32');
      expect(
        await panel.locator('.recorded-value').evaluate((el) => {
          const r = document.createRange();
          r.selectNodeContents(el);
          return (
            r.getClientRects().length === 1 &&
            r.getBoundingClientRect().width <= el.parentElement!.clientWidth
          );
        }),
        where,
      ).toBe(true);
      const aligned = await panel.locator('.pc-legend-row').evaluateAll((rows) =>
        rows.map((row) => {
          const count = row.querySelector('.pc-count')!.getBoundingClientRect();
          const pct = row.querySelector('.pc-pct')!.getBoundingClientRect();
          return [Math.round(count.right), Math.round(pct.right), Math.round(count.top - pct.top)];
        }),
      );
      expect(aligned, where).toEqual(Array(7).fill([aligned[0][0], aligned[0][1], 0]));
      if (width === 1280) {
        const starts = await panel
          .locator('.pair .sc-track')
          .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().left));
        expect(starts, where).toEqual(Array(4).fill(starts[0]));
      }
    },
  });
});

test('keyboard names, visible forced-colour marks and focus across a server refresh', async ({
  page,
}) => {
  await resize(page, { width: 1280, height: 800 });
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  await open(page, 6, 10000);
  const panel = page.locator(scope);
  const blue = panel.getByRole('img', { name: 'Blue, 9,999, 100%' });
  await expect(panel.locator('.pc-total')).toHaveText('10K');
  await expect(panel.locator('.pc-legend-row')).toHaveCount(7);
  await expect(panel.locator('app-pie-chart circle').first()).toHaveCSS(
    'forced-color-adjust',
    'none',
  );
  await expect(panel.locator('.sc-fill').first()).toHaveCSS('forced-color-adjust', 'none');
  const ink = await panel.evaluate((el) => getComputedStyle(el).color);
  await expect(panel.locator('.chart-axis-text text').first()).toHaveCSS('fill', ink);
  for (const selector of ['.negative', '.gain .insight-track div'])
    await expect(panel.locator(selector).first()).toHaveCSS('background-color', ink);
  const search = page.locator('app-binder-search .filter-input:visible').first();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/api/collections/*/query', async (route) => {
    await gate;
    await route.fallback();
  });
  const response = page.waitForResponse((r) => r.url().endsWith('/query'));
  await search.fill('island');
  await blue.focus();
  await expect(panel.getByRole('tooltip')).toHaveText('Blue, 9,999, 100%');
  release();
  await response;
  await page.waitForLoadState('networkidle');
  await settleLayout(page);
  await expect(blue).toBeFocused();
  await expect(panel.getByRole('img', { name: 'Creature, 9,999, 100%' })).toHaveCount(1);
  await page.keyboard.press('Tab');
  await expect(panel.getByRole('img', { name: 'Black, 0, 0%' })).toBeFocused();
});

for (let remaining = 1; remaining <= 9; remaining++) {
  test('every row fills the panel with ' + remaining + ' charts', async ({ page }) => {
    await resize(page, { width: 768, height: 800 });
    await open(page, 6, 500, remaining);
    const articles = page.locator(scope + ' article');
    await expect(articles).toHaveCount(remaining);
    await sweep(page, {
      widths: [768, 1280, 1920],
      each: async ({ where }) => {
        const holes = await articles.evaluateAll((els) => {
          const parent = els[0].parentElement!;
          const rect = parent.getBoundingClientRect();
          const css = getComputedStyle(parent);
          const rows = new Map<number, number>();
          const errors: number[] = [];
          for (const el of els) {
            const { left, right, top } = el.getBoundingClientRect();
            const start = rows.get(top);
            errors.push(
              left -
                (start === undefined
                  ? rect.left + parseFloat(css.paddingLeft)
                  : start + parseFloat(css.columnGap)),
            );
            rows.set(top, right);
          }
          for (const end of rows.values())
            errors.push(rect.right - parseFloat(css.paddingRight) - end);
          return errors.filter((gap) => Math.abs(gap) > 1);
        });
        expect(holes, where).toEqual([]);
      },
    });
  });
}
