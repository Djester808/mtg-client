import type { Page } from '@playwright/test';
import {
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
  const prices = (title: string, first: string) => ({
    title,
    money: true,
    points: Array.from({ length: 10 }, (_, i) => point(i ? 'Card ' + i : first, 10 - i)),
  });
  return [
    prices('Movers since added', 'Very long card name with several words'),
    { ...identity, buckets: identity.points },
    { ...split('Mana curve', '1', '0'), lands: 1 },
    split('Types', 'Creature', 'Instant'),
    split('Sets', 'HOB', 'ABC'),
    split('Rarity', 'Common', 'Rare'),
    prices('Most valuable', 'UnbrokenLongCardNameRepeatedTwiceUnbrokenLongCardName'),
    { title: 'Acquisitions', points: dates.slice(-n).map((date) => point(date, 1)) },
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
          matchingCopies: route.request().postData()?.includes('island') ? 1 : copies,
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
        { date: '2026-06-14', valueUsd: 2063, pricedCopies: 10 },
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
  expect((await box('article:last-of-type .sc-vbar-track')).height).toBeGreaterThan(150);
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
