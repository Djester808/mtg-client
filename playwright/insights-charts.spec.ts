import type { Page } from '@playwright/test';
import {
  capture,
  ctlHeight,
  expect,
  fonts,
  test,
  openScreen,
  readInk,
  textScale,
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
    {
      title: 'Sets',
      tailLabels: 19,
      points: [
        point('MH3', copies - 350),
        point('BLB', 100),
        point('DSK', 80),
        point('FDN', 70),
        point('Other', 100),
      ],
    },
    {
      title: 'Rarity',
      points: [
        point('common', copies - 6),
        ...['uncommon', 'rare', 'mythic', 'special', 'bonus', 'Unknown'].map((r) => point(r, 1)),
      ],
    },
    prices('Most valuable', 'UnbrokenLongCardNameRepeatedTwiceUnbrokenLongCardName'),
    { title: 'Acquisitions', points: dates.slice(-n).map((date, i) => point(date, i + 1)) },
    split('Finish', 'Nonfoil', 'Etched'),
  ];
}

async function open(
  page: Page,
  n = 12,
  copies = 500,
  remaining = 9,
  sets?: { points: ReturnType<typeof point>[]; tailLabels?: number },
) {
  let data = sections(n, copies);
  if (sets) Object.assign(data.find((s) => s.title === 'Sets')!, sets);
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
  expect((await box('.pair h4')).top - (await box('.pair h3')).bottom).toBe(12);
  const key = panel.locator('.pair .key').first();
  await expect(key).toHaveCSS('gap', '8px 24px');
  await expect(key).toHaveCSS('margin-top', '8px');
  await expect(key.locator('span').first()).toHaveCSS('gap', '8px');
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
  const icon = await box('.set-tile small app-set-icon:visible');
  const count = await box('.set-tile small:visible');
  expect(icon.left - count.right).toBeCloseTo(4, 0);
  expect(icon.top + icon.height / 2).toBeCloseTo(count.top + count.height / 2, 0);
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
        // Only the newest tooltip is open, so each is measured as it opens.
        for (const [selector, other] of [
          ['.column-tip', '.chart-tooltip'],
          ['.chart-tooltip', '.column-tip'],
        ]) {
          if (selector === '.column-tip') await columns.nth(i).hover();
          else {
            await line.evaluate((svg, i) => {
              const r = svg.querySelector('.chart-grid line')!.getBoundingClientRect();
              svg.dispatchEvent(
                new PointerEvent('pointermove', { clientX: r.left + (r.width * i) / 2 }),
              );
            }, i);
            await expect(panel.locator('.tooltip-value')).toHaveText(
              ['$1,760', '$1,890', '$2,063'][i],
            );
          }
          await expect(panel.locator(other)).toHaveCount(0);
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
          .locator('.pair .stack')
          .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().left));
        expect(starts, where).toEqual([starts[0], starts[0]]);
      }
    },
  });
});

test('the newest hover or focus owns the only chart tooltip', async ({ page }) => {
  await open(page, 6, 10000);
  const panel = page.locator(scope);
  const showAll = panel.getByRole('button', { name: /Show all charts/ });
  if (await showAll.isVisible()) {
    await showAll.click();
    await settleLayout(page);
  }
  const tooltip = panel.getByRole('tooltip');
  const blue = 'Blue, 9,999, >99%';
  const common = 'Common, 9,994, >99%';
  const black = 'Black, 0, 0%';
  await panel.getByRole('img', { name: blue }).hover();
  await expect(tooltip).toHaveText([blue]);
  await panel
    .getByRole('img', { name: common })
    .evaluate((el: HTMLElement) => el.focus({ preventScroll: true }));
  await expect(tooltip).toHaveText([common]);
  await panel.getByRole('img', { name: black }).hover();
  await expect(tooltip).toHaveText([black]);
});

test('keyboard names, visible forced-colour marks and focus across a server refresh', async ({
  page,
}) => {
  await resize(page, { width: 1280, height: 800 });
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  await open(page, 6, 10000);
  // This test is about the keyboard: a mark scrolled under a resting pointer would take the
  // tooltip, as the newest hover. Hover against focus has its own test above.
  await page.mouse.move(0, 0);
  const panel = page.locator(scope);
  const blue = panel.getByRole('img', { name: 'Blue, 9,999, >99%' });
  await expect(blue.locator('.pc-pct')).toHaveText('100%');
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
  for (const selector of ['.stack [role=img]', '.key i']) {
    await expect(panel.locator(selector).first()).toHaveCSS('background-color', ink);
  }
  await expect(panel.locator('.set-tile').first()).toHaveCSS('border-color', ink);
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
  await expect(panel.getByRole('tooltip')).toHaveText('Blue, 9,999, >99%');
  release();
  await response;
  await page.waitForLoadState('networkidle');
  await settleLayout(page);
  await expect(blue).toBeFocused();
  await expect(panel.getByRole('img', { name: 'Creature, 9,999, >99%' })).toHaveCount(1);
  await expect(panel.getByRole('img', { name: 'Instant, 1, <1%' })).toHaveCount(1);
  await page.keyboard.press('Tab');
  await expect(panel.getByRole('img', { name: 'Black, 0, 0%' })).toBeFocused();
});

const names: Record<string, string> = {
  MH3: 'Modern Horizons 3',
  BLB: 'Bloomburrow',
  FDN: 'Foundations',
  DSK: 'Duskmourn: House of Horror',
  CMM: 'Commander Masters',
  LTR: 'The Lord of the Rings: Tales of Middle-earth',
  ZNR: 'Zendikar Rising',
  MID: 'Innistrad: Midnight Hunt',
  ONE: 'Phyrexia: All Will Be One',
  MOM: 'March of the Machine',
};
// Reconstruct the visible leaders and tail totals from the review captures.
for (const [binderName, weights] of Object.entries({
  five: { MH3: 164, BLB: 98, FDN: 71, DSK: 66, ZNR: 12 },
  many: {
    MH3: 160,
    BLB: 98,
    FDN: 71,
    DSK: 66,
    CMM: 45,
    MID: 31,
    ZNR: 27,
    LTR: 19,
    ONE: 13,
    MOM: 11,
    Other: 140,
  },
  mixed: {
    FDN: 74,
    CMM: 57,
    LTR: 51,
    ZNR: 46,
    MH3: 44,
    MID: 35,
    DSK: 31,
    BLB: 28,
    ONE: 22,
    MOM: 18,
    Other: 56,
  },
})) {
  test(
    'large set tiles keep complete captions in the ' + binderName + ' binder',
    async ({ page }) => {
      const points = Object.entries(weights).map(([label, value]) => point(label, value));
      const tailLabels = binderName === 'many' ? 140 : binderName === 'mixed' ? 8 : undefined;
      const namedAt1280 =
        binderName === 'many' ? [0, 1, 2] : binderName === 'mixed' ? [0, 1, 3] : [0, 1, 2, 3];
      await resize(page, { width: 375, height: 667 });
      await page.route('**/api/cards/sets', (r) =>
        r.fulfill({ json: Object.entries(names).map(([code, name]) => ({ code, name })) }),
      );
      // CI draws the system font as DejaVu, about 18% wider; the same face everywhere.
      await fonts(page, 'dejavu');
      await open(
        page,
        12,
        points.reduce((sum, p) => sum + p.value, 0),
        9,
        { points, tailLabels },
      );
      await page.getByRole('button', { name: /Show all charts/ }).click();
      await page.mouse.move(0, 0);
      const card = page.locator(scope + ' article:has(app-set-tiles)');
      const tiles = card.locator('.set-tile:visible');
      await sweep(page, {
        widths: [375, 320, { width: 1280, height: 800 }, 1920],
        scales: [1, 2],
        each: async ({ width, scale, where }) => {
          await capture(page, 'sets-' + binderName + '-' + where, card);
          await noHorizontalScroll(page, where);
          await noCutText(page, scope + ' app-set-tiles', { where });
          await noOverlappingText(page, scope + ' app-set-tiles', { where });
          const { inks, unread } = await readInk(page, scope + ' app-set-tiles');
          expect(unread, where).toEqual([]);
          expect(
            inks.filter((i) => i.px < 12 || i.ratio < 4.5),
            where,
          ).toEqual([]);
          if (scale === 2 && width === 320) {
            await expect(tiles).toHaveCount(0);
            await expect(card.locator('.sc-label')).toHaveText(
              points.map((p) =>
                p.label === 'Other' ? tailLabels + ' other sets' : names[p.label],
              ),
            );
            await expect(card.locator('.sc-val')).toHaveText(points.map((p) => String(p.value)));
            const icons = card.locator('.sc-label app-set-icon');
            await expect(icons).toHaveCount(points.filter((p) => p.label !== 'Other').length);
            for (const icon of await icons.all()) {
              await expect(icon).toBeVisible();
              const beside = await icon.evaluate((el) => {
                const box = el.getBoundingClientRect();
                const range = document.createRange();
                range.selectNodeContents(el.nextElementSibling!);
                const line = range.getClientRects()[0];
                return box.right < line.left && box.top < line.bottom && box.bottom > line.top;
              });
              expect(beside, where + ' ' + (await icon.locator('img').getAttribute('title'))).toBe(
                true,
              );
            }
            const first = card.locator('.sc-bar-row').first();
            await first.focus();
            await expect(card.getByRole('tooltip')).toHaveText(
              (await first.getAttribute('aria-label'))!,
            );
            await page.keyboard.press('Escape');
            await expect(first).toBeFocused();
            await expect(card.getByRole('tooltip')).toHaveCount(0);
          }
          if (scale !== 1 || width === 320) return;
          await expect(tiles).toHaveCount(points.length);
          if (width === 1280 && binderName === 'many') {
            const fitting = await card
              .locator('.set-tile:not(.tail):has(small:visible):not(:has(strong:visible))')
              .evaluateAll((nodes) =>
                nodes.flatMap((tile) => {
                  const icon = tile.querySelector('app-set-icon')!;
                  const r = icon.getBoundingClientRect();
                  const count = tile.querySelector('small')!.getBoundingClientRect();
                  const area = tile.querySelector('.caption')!.getBoundingClientRect();
                  if (count.width + 4 + r.width > area.width) return [];
                  const box = tile.getBoundingClientRect();
                  return [
                    {
                      visible:
                        getComputedStyle(icon).visibility === 'visible' &&
                        r.width > 0 &&
                        r.height > 0,
                      inside:
                        r.left >= box.left &&
                        r.right <= box.right &&
                        r.top >= box.top &&
                        r.bottom <= box.bottom,
                    },
                  ];
                }),
              );
            expect(fitting.length, where).toBeGreaterThan(0);
            for (const icon of fitting)
              expect(icon, where).toEqual({ visible: true, inside: true });
          }
          if (width === 1280 && binderName === 'mixed') {
            await expect(tiles.nth(2)).toHaveAccessibleName(names['LTR'] + ', 51, 11%');
            await expect(tiles.nth(2).locator('app-set-icon')).toBeVisible();
          }
          if (binderName === 'five' && width === 1280) {
            await expect(tiles.last().locator('strong')).toBeHidden();
            // A 12-card tile is too narrow for text; its name keeps the set and the count.
            await expect(tiles.last()).toHaveAccessibleName('Zendikar Rising, 12, 3%');
          }
          const required = width === 375 ? 3 : binderName === 'five' ? 4 : 6;
          for (const [i, p] of points.slice(0, required).entries()) {
            const tile = tiles.nth(i);
            await expect(tile.locator('small:visible')).toHaveText(
              String(p.value) + (i ? '' : ' cards'),
            );
            if (width === 1280 && namedAt1280.includes(i)) {
              await expect(tile.locator('strong:visible')).toHaveText(names[p.label]);
              const name = (await tile.locator('strong').boundingBox())!;
              const count = (await tile.locator('small').boundingBox())!;
              expect(count.x, where).toBeCloseTo(name.x, 0);
              expect(count.y, where).toBeCloseTo(name.y + name.height, 0);
            }
          }
        },
      });
      await resize(page, { width: 320, height: 667 });
      await expect(tiles).toHaveCount(0);
      await textScale(page, 1);
      await resize(page, { width: 375, height: 667 });
      await expect(tiles).toHaveCount(points.length);
      await expect(tiles.first().locator('strong:visible')).toHaveText(names[points[0].label]);
    },
  );
}

test('set areas and split bars retain their values at narrow widths and enlarged text', async ({
  page,
}) => {
  await resize(page, { width: 375, height: 667 });
  await page.route('**/api/cards/sets', (route) =>
    route.fulfill({ json: [{ code: 'mh3', name: 'Modern Horizons 3' }] }),
  );
  await open(page);
  const panel = page.locator(scope);
  await panel.getByRole('button', { name: /Show all charts/ }).click();
  await page.mouse.move(0, 0);
  const tiles = panel.locator('.set-tile:visible');
  const segments = panel.locator('.stack [role=img]');
  await expect(tiles).toHaveCount(5);
  await expect(tiles.first()).toHaveAccessibleName('Modern Horizons 3, 150, 30%');
  await expect(tiles.last()).toHaveAccessibleName('19 other sets, 100, 20%');
  await expect(panel.locator('.pair h4')).toHaveText(['Rarity', 'Finish']);
  await expect(panel.locator('.key > span')).toHaveText([
    'Common 494',
    'Uncommon 1',
    'Rare 1',
    'Mythic 1',
    'Special 1',
    'Bonus 1',
    'Unknown 1',
    'Regular 499',
    'Etched 1',
  ]);
  await expect(segments).toHaveCount(9);
  if (!(await page.evaluate(() => matchMedia('(forced-colors: active)').matches))) {
    const rarity = panel.locator('app-split-bar').first();
    const colors = (selector: string) =>
      rarity
        .locator(selector)
        .evaluateAll((els) => els.map((el) => getComputedStyle(el).backgroundColor));
    const fills = await colors('.stack [role=img]');
    expect(new Set(fills).size).toBe(7);
    expect(fills.slice(4)).toEqual([
      'rgb(141, 91, 191)',
      'rgb(63, 176, 160)',
      'rgb(232, 224, 208)',
    ]);
    expect(await colors('.key i')).toEqual(fills);
  }
  await sweep(page, {
    widths: [375, 320, 1280, 1920],
    scales: [1, 2],
    each: async ({ where, width, scale }) => {
      await noHorizontalScroll(page, where);
      const shares = await tiles.evaluateAll((nodes) =>
        nodes.map((node) => {
          const r = node.getBoundingClientRect();
          const tree = node.parentElement!.getBoundingClientRect();
          return (r.width * r.height) / (tree.width * tree.height);
        }),
      );
      if (!shares.length) {
        expect(scale).toBe(2);
        await expect(panel.locator('app-set-tiles .sc-label')).toHaveText([
          'Modern Horizons 3',
          'BLB',
          'DSK',
          'FDN',
          '19 other sets',
        ]);
      } else {
        for (const [i, count] of [150, 100, 80, 70, 100].entries())
          expect(Math.abs(shares[i] / (count / 500) - 1), where).toBeLessThan(0.02);
      }
      const captions = tiles.locator('strong:visible, small:visible, app-set-icon:visible');
      if (width >= 1280 && scale === 1) {
        await expect(tiles.first().locator('.caption')).toBeVisible();
        await expect(tiles.first().locator('strong:visible')).toHaveText('Modern Horizons 3');
        await expect(tiles.first().locator('small:visible')).toHaveText('150 cards');
      }
      if (width === 320 && scale === 2) await expect(tiles).toHaveCount(0);
      expect(
        await captions.evaluateAll((nodes) =>
          nodes.every((n) => {
            const box = n.closest('.set-tile')!.getBoundingClientRect();
            const r = n.getBoundingClientRect();
            return (
              r.left >= box.left &&
              r.top >= box.top &&
              r.right <= box.right &&
              r.bottom <= box.bottom
            );
          }),
        ),
        where,
      ).toBe(true);
      await noCutText(page, scope + ' app-set-tiles', { where });
      await noCutText(page, scope + ' .pair', { where });
      for (const segment of await segments.all()) {
        expect((await segment.boundingBox())!.width, where).toBeGreaterThanOrEqual(3);
      }
      for (const mark of [
        ...(shares.length ? [tiles.first(), tiles.last()] : []),
        segments.last(),
      ]) {
        // Escape leaves focus on the mark, so focusing it again would not show the text.
        await mark.blur();
        await mark.focus();
        const name = await mark.getAttribute('aria-label');
        const tip = panel.getByRole('tooltip');
        await expect(tip).toHaveText(name!);
        await noHorizontalScroll(page, where);
        const rect = (await mark.boundingBox())!;
        const box = (await tip.boundingBox())!;
        expect(
          Math.abs(box.x + box.width / 2 - rect.x - rect.width / 2),
          where,
        ).toBeLessThanOrEqual(box.width);
        await expect(mark).not.toHaveCSS('cursor', 'pointer');
        await page.keyboard.press('Escape');
        await expect(panel.getByRole('tooltip')).toHaveCount(0);
      }
      await expect(segments.last()).toHaveAccessibleName('Etched, 1, <1%');
      if (width === 1280 && scale === 1) {
        await tiles.first().hover();
        await expect(panel.getByRole('tooltip')).toHaveText('Modern Horizons 3, 150, 30%');
        await page.mouse.move(0, 0);
      }
    },
  });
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
