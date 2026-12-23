import type { Locator, Page } from '@playwright/test';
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
const widths = [375, 768, { width: 1280, height: 800 }, 1440, 1920];

const unbroken = 'UnbrokenLongCardName'.repeat(8);
const spaced = 'Very long card name with several words that has to wrap at narrow widths';
const artCards = (
  [
    ['Rhystic Study', '9f37c5b6-a59c-45cd-9a99-e9357fe9ea1b', 142.82, 2],
    ['Smothering Tithe', '861b5889-0183-4bee-afeb-a4b2aa700a8e', 61.25, 1],
    ['Cyclonic Rift', 'dfb7c4b9-f2f4-4d4e-baf2-86551c8150fe', 38.64, 1],
    ['Doubling Season', 'f2c4f80e-84a0-463b-82c3-5c6503809351', 33.08, 1],
    ['Dockside Extortionist', '9e2e3efb-75cb-430f-b9f4-cb58f3aeb91b', 25.44, 2],
  ] as const
).map(([label, scryfallId, value, copies]) => ({
  label,
  scryfallId,
  value,
  copies,
  artUri:
    'https://cards.scryfall.io/art_crop/front/' +
    scryfallId[0] +
    '/' +
    scryfallId[1] +
    '/' +
    scryfallId +
    '.jpg',
}));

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
  const top = artCards.map((card, i) => ({
    ...card,
    label: i === 0 ? unbroken : i === 1 ? spaced : card.label,
  }));
  return [
    {
      title: 'Movers since added',
      money: true,
      points: [],
      gains: [
        { ...point(spaced, 28.4), copies: 2 },
        point(unbroken, 9.6),
        point('Doubling Season', 4.1),
      ],
      losses: [
        { ...point('Dockside Extortionist', -17.8), copies: 1 },
        point('Cyclonic Rift', -3.3),
      ],
    },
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
    { title: 'Most valuable', money: true, points: top },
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
  options: { hidden?: boolean; wishlist?: boolean; singleDay?: number; summary?: object[] } = {},
) {
  if (options.hidden)
    await page.addInitScript(() =>
      localStorage.setItem(
        'compleat.ui.preferences',
        JSON.stringify({ hideCollectionValue: true }),
      ),
    );
  let data = sections(n, copies);
  if (sets) Object.assign(data.find((s) => s.title === 'Sets')!, sets);
  if (remaining < 9) data = data.slice(0, remaining - 1);
  const valuation = { value: options.singleDay ?? 2063.32, priced: copies, copies };
  const history = [
    { date: '2026-03-17', valueUsd: 1760, pricedCopies: copies },
    { date: '2026-05-01', valueUsd: 1890, pricedCopies: copies },
    { date: '2026-06-14', valueUsd: valuation.value, pricedCopies: copies },
  ];
  await page.route('**/api/collections/*/query', (route) =>
    route.fulfill({
      json: {
        ...binder,
        ...(options.wishlist ? { kind: 'wishlist' } : {}),
        pageData: {
          ...binder.pageData,
          valuation,
          insights:
            options.summary ??
            (data.length ? data : [{ title: 'Finish', points: [point('Foil', copies)] }]),
        },
      },
    }),
  );
  await page.route('**/api/collections/*/value-history*', (r) =>
    r.fulfill({ json: options.singleDay == null ? history : history.slice(-1) }),
  );
  await openScreen(page, page.context(), 'binder');
  await page.getByRole('button', { name: 'Insights', exact: true }).click();
  if (options.hidden) await expect(page.locator(scope).getByText('Value is hidden.')).toBeVisible();
  else if (options.wishlist)
    await expect(page.locator(scope).getByText('Most valuable')).toBeVisible();
  else await expect(page.locator(scope + ' h3').first()).toHaveText('Value over time');
  await settleLayout(page);
}

test.beforeEach(({}, info) => {
  test.skip(!['se-375', 'desktop-1280', 'forced-colors'].includes(info.project.name));
  test.setTimeout(120000);
});

async function expectWholeExtortionist(name: Locator) {
  await expect(name).toHaveText('Dockside Extortionist');
  const lines = await name.evaluate((el) => {
    const range = document.createRange();
    const text = el.firstChild!;
    range.setStart(text, text.textContent!.indexOf('Extortionist'));
    range.setEnd(text, text.textContent!.length);
    return range.getClientRects().length;
  });
  expect(lines).toBe(1);
}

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
  expect((await box('article.highlight')).top).toBe((await box('article:has(.added)')).top);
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
  for (const selector of [
    '.pc-legend-row',
    '.sc-bar-row',
    '.sc-vbar-col',
    'app-movers-list .mover',
  ]) {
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
    if (n === 12) await fonts(page, 'dejavu');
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
        if (n === 12) {
          const rows = panel.locator('app-movers-list .insight-label');
          await expect(rows.locator('span')).toHaveText([
            spaced,
            unbroken,
            'Doubling Season',
            'Cyclonic Rift',
            'Dockside Extortionist',
          ]);
          await expect(panel.locator('app-top-cards strong')).toHaveText([
            unbroken,
            spaced,
            ...artCards.slice(2).map((c) => c.label),
          ]);
          const layout = await rows.evaluateAll((nodes) =>
            nodes.map((row) => {
              const box = row.getBoundingClientRect();
              const name = row.querySelector('span')!.getBoundingClientRect();
              const price = row.querySelector('strong')!.getBoundingClientRect();
              return {
                sameLine: name.top === price.top && name.right + 7.9 <= price.left,
                below: price.top >= name.bottom,
                share: name.width / box.width,
                inset: box.right - price.right,
              };
            }),
          );
          for (const row of layout) {
            expect(row.sameLine || row.below, where).toBe(true);
            expect(row.inset, where).toBeCloseTo(0, 0);
            if (row.below) expect(row.share, where).toBeGreaterThanOrEqual(0.8);
          }
          if (scale === 1 && width === 1280)
            expect(layout.map((row) => row.sameLine)).toEqual([false, false, true, true, true]);
          if (width === 320 && scale === 2) {
            expect(layout[0].share).toBeGreaterThanOrEqual(0.8);
            expect(layout[0].below).toBe(true);
            await expectWholeExtortionist(rows.last().locator('span'));
            const top = panel.locator('app-top-cards li');
            const item = top.filter({ hasText: spaced });
            expect((await item.locator('strong').boundingBox())!.width).toBeGreaterThanOrEqual(
              (await item.boundingBox())!.width * 0.8,
            );
            await expectWholeExtortionist(top.last().locator('strong'));
            await capture(page, 'insights-long-' + where, panel);
          }
          const amounts = panel.locator('.insight-label strong, .price span, .change .amount');
          expect(
            await amounts.evaluateAll((nodes) =>
              nodes.map((el) => {
                const range = document.createRange();
                range.selectNodeContents(el);
                return range.getClientRects().length;
              }),
            ),
            where,
          ).toEqual(Array(11).fill(1));
          if (scale === 1 && (width === 375 || width === 1280))
            await capture(page, 'insights-value-' + where, panel);
        }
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
        const stacked =
          n === 6 &&
          (await added.boundingBox())!.y >
            (await panel.locator('article.highlight').boundingBox())!.y;
        const inset = boxes[0].left - boxes[0].start;
        if (stacked) {
          const card = (await added.boundingBox())!;
          expect((boxes[0].left + boxes[5].right) / 2, where).toBeCloseTo(
            card.x + card.width / 2,
            0,
          );
        } else expect(inset, where).toBeCloseTo(0, 1);
        expect(boxes[0].gap, where).toBe(gap + 'px');
        for (const [i, box] of boxes.entries()) {
          expect(box.width, where).toBeLessThanOrEqual(72);
          if (i > 0) expect(box.left - boxes[i - 1].right, where).toBeCloseTo(gap + 2 * inset, 1);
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

test('the range has an inset selection that follows keyboard focus', async ({ page }, info) => {
  await open(page);
  const group = page.getByRole('radiogroup', { name: 'Value history range' });
  const selected = group.getByRole('radio', { checked: true });
  const off = group.getByRole('radio', { name: '30 days' });
  const height = ctlHeight(info.project.use.hasTouch, page.viewportSize()!.width);
  const forced = await page.evaluate(() => matchMedia('(forced-colors: active)').matches);
  await page.mouse.move(0, 0);
  await capture(page, 'range-rest', group);
  const ink = (item: Locator) => item.evaluate((el) => getComputedStyle(el).color);
  const idle = await ink(off);
  if (
    !forced &&
    (await page.evaluate(() => matchMedia('(hover:hover) and (pointer:fine)').matches))
  ) {
    await off.hover();
    await settleLayout(page);
    await expect(off).toHaveCSS('color', await ink(page.locator(scope + ' h3').first()));
    expect(await ink(off)).not.toBe(idle);
    await capture(page, 'range-hover', group);
    await page.mouse.move(0, 0);
  }
  await selected.focus();
  const thumb = group.locator('.ctl-seg-thumb');
  for (const name of ['90 days', '1 year', '30 days']) {
    if (name !== '90 days') await page.keyboard.press('ArrowRight');
    await settleLayout(page);
    await expect(selected).toHaveAccessibleName(name);
    await expect(selected).toBeFocused();
    if (name !== '90 days') await expect(selected).toHaveCSS('outline-style', 'solid');
    await expect(selected).toHaveCSS('padding-inline-start', '12px');
    await expect(selected).toHaveCSS('height', height + 'px');
    await expect(thumb).toHaveCSS('border-radius', '6px');
    const mark = (await thumb.boundingBox())!;
    const button = (await selected.boundingBox())!;
    expect(mark.x).toBeCloseTo(button.x, 1);
    expect(mark.width).toBeCloseTo(button.width, 1);
    expect(mark.y - button.y).toBeCloseTo(3, 1);
    expect(mark.height).toBe(height - 6);
    const fill = await thumb.evaluate((el) => getComputedStyle(el).backgroundColor);
    if (forced) {
      await expect(thumb).toHaveCSS('border-width', '2px');
      await expect(thumb).toHaveCSS('border-color', await ink(selected));
    } else {
      expect(fill).toBe('rgb(184, 0, 224)');
      expect(await ink(selected)).toBe('rgb(255, 255, 255)');
    }
    expect(fill).not.toBe(await ink(selected));
    await noHorizontalScroll(page, name);
    await capture(page, 'range-' + name, group.locator('..'));
  }
});

test('the range and table stay together when space allows, amounts stay whole and chart columns line up', async ({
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
      const group = (await range.boundingBox())!;
      const toggle = (await table.boundingBox())!;
      const room = (await panel.locator('.value-controls').boundingBox())!.width;
      const gap = await panel
        .locator('.value-actions')
        .evaluate((el) => parseFloat(getComputedStyle(el).gap));
      expect(toggle.y, where).toBe(
        group.y + (group.width + gap + toggle.width > room ? h + gap : 0),
      );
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

test('double text keeps range labels on one line with a usable table button', async ({
  page,
}, info) => {
  await fonts(page, 'dejavu');
  await open(page, 6, 5, 9, undefined, {
    singleDay: 0.73,
    summary: [{ title: 'Rarity', points: [point('uncommon', 5)] }],
  });
  const chart = page.locator(scope + ' app-collection-value-chart');
  const table = chart.getByRole('button', { name: 'Show as table' });
  await sweep(page, {
    widths: [320, 375, 768],
    scales: [2],
    each: async ({ width, where }) => {
      await capture(page, 'value-controls-' + where, chart.locator('.value-controls'));
      const radios = chart.getByRole('radio');
      await expect(radios).toHaveText(['30D', '90D', '1Y']);
      const lines = await radios.evaluateAll((buttons) =>
        buttons.map((button) => {
          const text = document.createRange();
          text.selectNodeContents(button);
          const label = text.getBoundingClientRect();
          const box = button.getBoundingClientRect();
          return {
            lines: text.getClientRects().length,
            left: label.left - box.left,
            right: box.right - label.right,
          };
        }),
      );
      for (const label of lines) {
        expect.soft(label.lines, where).toBe(1);
        expect.soft(Math.min(label.left, label.right), where).toBeGreaterThanOrEqual(5);
        expect.soft(Math.abs(label.left - label.right), where).toBeLessThan(1);
      }
      const controls = chart.locator(
        '.value-controls, .value-actions, .range-group, .value-actions button',
      );
      const overflow = await controls.evaluateAll((els) =>
        els
          .filter((el) => el.scrollWidth > el.clientWidth)
          .map((el) => el.className || el.textContent),
      );
      expect(overflow, where).toEqual([]);
      const min = ctlHeight(info.project.use.hasTouch, width);
      const target = (await table.boundingBox())!;
      for (const button of [...(await radios.all()), table]) {
        const box = (await button.boundingBox())!;
        expect(Math.min(box.width, box.height), where).toBeGreaterThanOrEqual(min);
        expect(box.y === target.y || box.y + box.height <= target.y, where).toBe(true);
      }
      await noHorizontalScroll(page, where);
      await noClippedControls(page, '.value-controls', { where });
      await noCutText(page, '.value-controls', { where });
      await table.click();
      await expect(chart.getByRole('table')).toBeVisible();
      await table.click();
      await expect(chart.getByRole('table')).toHaveCount(0);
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
  await panel.locator('app-movers-list .mover').first().hover();
  await expect(tooltip).toHaveText([spaced + ', +$28.40, 2 copies']);
  const loss = panel.locator('app-movers-list .mover').last();
  await loss.hover();
  const label = 'Dockside Extortionist, −$17.80, 1 copy';
  await expect(loss).toHaveAccessibleName(label);
  await expect(tooltip).toHaveText([label]);
  await panel
    .getByRole('button', { name: blue })
    .evaluate((el: HTMLElement) => el.focus({ preventScroll: true }));
  await expect(tooltip).toHaveText([blue]);
  await panel
    .locator('.stack')
    .getByRole('button', { name: common })
    .evaluate((el: HTMLElement) => el.focus({ preventScroll: true }));
  await expect(tooltip).toHaveText([common]);
  await panel.getByRole('button', { name: black }).hover();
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
  const blue = panel.getByRole('button', { name: 'Blue, 9,999, >99%' });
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
  const movers = panel.locator('app-movers-list');
  const surface = await panel
    .locator('article:has(app-movers-list)')
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(ink).not.toBe(surface);
  for (const selector of ['.fill', '.centre']) {
    const marks = movers.locator(selector);
    await expect(marks).toHaveCount(5);
    for (const mark of await marks.all()) {
      await expect(mark).toBeVisible();
      await expect(mark).toHaveCSS('background-color', ink);
    }
  }
  for (const selector of ['.stack > div', '.key i']) {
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
  await expect(panel.getByRole('button', { name: 'Creature, 9,999, >99%' })).toHaveCount(1);
  await expect(panel.getByRole('button', { name: 'Instant, 1, <1%' })).toHaveCount(1);
  await page.keyboard.press('ArrowRight');
  await expect(panel.getByRole('button', { name: 'Black, 0, 0%' })).toBeFocused();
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
  one: { MH3: 40 },
  two: { MH3: 164, BLB: 98 },
  three: { MH3: 164, BLB: 98, FDN: 71 },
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

      await resize(page, { width: 375, height: 667 });
      await page.route('**/api/cards/sets', (r) =>
        r.fulfill({ json: Object.entries(names).map(([code, name]) => ({ code, name })) }),
      );
      // CI draws the system font as DejaVu, about 18% wider; the same face everywhere.
      await fonts(page, 'dejavu');
      await open(
        page,
        12,
        // A unanimous answer becomes a sentence. Leave one copy without set data to exercise one tile.
        points.reduce((sum, p) => sum + p.value, binderName === 'one' ? 1 : 0),
        9,
        { points, tailLabels },
      );
      await page.getByRole('button', { name: /Show all charts/ }).click();
      await page.mouse.move(0, 0);
      const card = page.locator(scope + ' article:has(app-set-tiles)');
      const tiles = card.locator('.set-tile:visible');
      await sweep(page, {
        widths: [375, 320, 768, 1024, { width: 1280, height: 800 }, 1920],
        scales: [1, 2],
        each: async ({ scale, where }) => {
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
          const labels = points.map((p) =>
            p.label === 'Other' ? tailLabels + ' other sets' : names[p.label],
          );
          const map = await tiles.count();
          const folded =
            map && map < points.length ? points.length - map + (tailLabels ? 0 : 1) : 0;
          // The chart changes column at several breakpoints. Wider pages can have narrower cards.
          const widths = [375, 320, 768, 1024, 1280, 1920];
          const widthsWithMap: Record<string, number[][]> = {
            one: [widths, widths],
            two: [widths, [1920]],
            three: [[320, 375, 768, 1024, 1920], [1280]],
            five: [[375, 768, 1024, 1280, 1920], []],
            many: [[375, 768, 1280], []],
            mixed: [[1920], []],
          };
          const showMap = widthsWithMap[binderName][(scale ?? 1) - 1].includes(
            page.viewportSize()!.width,
          );
          expect(map > 0, where).toBe(showMap);
          if (!map) {
            await expect(tiles).toHaveCount(0);
            await expect(card.locator('.sc-label')).toHaveText(labels);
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
            await first.blur();
            await first.focus();
            await expect(card.getByRole('tooltip')).toHaveText(
              (await first.getAttribute('aria-label'))!,
            );
            await page.keyboard.press('Escape');
            await expect(first).toBeFocused();
            await expect(card.getByRole('tooltip')).toHaveCount(0);
            return;
          }
          const shown = points.slice();
          if (folded) {
            expect(folded).toBeGreaterThanOrEqual(tailLabels ? 1 : 2);
            expect(map).toBeGreaterThanOrEqual(4);
            const label = (tailLabels ?? 0) + folded + ' other sets';
            const rest = shown.splice(map - 1);
            shown.push(
              point(
                label,
                rest.reduce((v, p) => v + p.value, 0),
              ),
            );
            const hidden = labels.splice(map - 1, folded);
            labels.splice(map - 1, labels.length, label);
            const tail = tiles.last();
            const description = (await tail.getAttribute('aria-label'))!;
            if (binderName === 'five')
              expect(description).toBe(
                '2 other sets, 78, 19% (Duskmourn: House of Horror, Zendikar Rising)',
              );
            expect(description).toContain(
              hidden.join(', ') + (tailLabels ? ' and ' + tailLabels + ' more sets' : ''),
            );
            await tail.blur();
            await tail.focus();
            await expect(card.getByRole('tooltip')).toHaveText(description);
            await page.keyboard.press('Escape');
          }
          await expect(tiles.locator('strong:visible')).toHaveText(labels);
          await expect(tiles.locator('small:visible')).toHaveText(
            shown.map((p, i) => String(p.value) + (i ? '' : p.value === 1 ? ' card' : ' cards')),
          );
          for (const tile of await tiles.all()) {
            const name = (await tile.locator('strong').boundingBox())!;
            const count = (await tile.locator('small').boundingBox())!;
            expect(count.x, where).toBeCloseTo(name.x, 0);
            expect(count.y, where).toBeCloseTo(name.y + name.height, 0);
          }
          if (binderName === 'one' && scale === 1)
            await expect(tiles.locator('app-set-icon')).toBeVisible();
        },
      });
      if (binderName === 'five') {
        const results = new Map<string, string>();
        for (let run = 0; run < 3; run++) {
          for (const [width, scale] of [
            [1920, 1],
            [375, 1],
            [320, 2],
            [375, 1],
            [1920, 1],
          ] as const) {
            await textScale(page, scale);
            await resize(page, { width, height: 800 });
            await settleLayout(page);
            const key = width + '@' + scale;
            const state = await card.locator('app-set-tiles').evaluate(async (el) => {
              const read = () =>
                Array.from(
                  el.querySelectorAll('.layout:not([inert]) .set-tile,.sc-bar-row'),
                  (node) => node.getAttribute('aria-label'),
                );
              const initial = read();
              let changes = 0;
              const observer = new MutationObserver((records) => (changes += records.length));
              observer.observe(el, {
                subtree: true,
                attributes: true,
                childList: true,
                characterData: true,
              });
              for (let i = 0; i < 8; i++)
                await new Promise((resolve) => requestAnimationFrame(resolve));
              observer.disconnect();
              return { initial, changes };
            });
            expect(state.changes, key).toBe(0);
            expect(state.initial.length).toBe(scale === 2 ? 5 : 4);
            const labels = JSON.stringify(state.initial);
            if (run) expect(labels, key).toBe(results.get(key)!);
            results.set(key, labels);
          }
        }
      }
      if (binderName === 'one') {
        await textScale(page, 1);
        await resize(page, { width: 375, height: 667 });
        await expect(tiles.locator('strong:visible')).toHaveText(names['MH3']);
      }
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
  const segments = panel.locator('.stack > div');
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
    const fills = await colors('.stack > div');
    expect(new Set(fills).size).toBe(7);
    expect(fills.slice(4)).toEqual([
      'rgb(141, 91, 191)',
      'rgb(63, 176, 160)',
      'rgb(232, 224, 208)',
    ]);
    expect(await colors('.key i')).toEqual(fills);
  }
  await sweep(page, {
    widths: [375, 320, 768, 1280, 1920],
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
        await expect(panel.locator('app-set-tiles .sc-label')).toHaveText([
          'Modern Horizons 3',
          'BLB',
          'DSK',
          'FDN',
          '19 other sets',
        ]);
      } else {
        await expect(tiles.locator('strong:visible')).toHaveCount(5);
        for (const [i, count] of [150, 100, 80, 70, 100].entries())
          expect(Math.abs(shares[i] / (count / 500) - 1), where).toBeLessThan(0.02);
      }
      const captions = tiles.locator('strong:visible, small:visible, app-set-icon:visible');
      if (width >= 1280 && scale === 1) {
        await expect(tiles.first().locator('.caption')).toBeVisible();
        await expect(tiles.first().locator('strong:visible')).toHaveText('Modern Horizons 3');
        await expect(tiles.first().locator('small:visible')).toHaveText('150 cards');
      }
      if ((width === 320 || width === 375) && scale === 2) await expect(tiles).toHaveCount(0);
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
        if (name === '19 other sets, 100, 20%') {
          await expect(mark).toHaveRole('img');
          await expect(mark).not.toHaveCSS('cursor', 'pointer');
        } else {
          await expect(mark).toHaveRole('button');
          await expect(mark).toHaveCSS('cursor', 'pointer');
        }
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

for (const [mode, amounts] of [
  ['mixed', [28.4, 9.6, 4.1, -3.3, -17.8]],
  ['gains', [28.4, 9.6, 4.1]],
  ['losses', [-17.8, -3.3]],
  ['legacy', [28.4, 9.6, 4.1, -3.3, -17.8]],
] as const) {
  test(
    'mover bars start at the correct origin and scale to the largest change: ' + mode,
    async ({ page }) => {
      await resize(page, { width: 1280, height: 800 });
      const gains = [
        point('Rhystic Study', 28.4),
        point('Smothering Tithe', 9.6),
        point('Doubling Season', 4.1),
      ];
      const losses = [point('Dockside Extortionist', -17.8), point('Cyclonic Rift', -3.3)];
      const ranking =
        mode === 'legacy'
          ? { points: [...losses, ...gains] }
          : {
              gains: mode === 'losses' ? [] : gains,
              losses: mode === 'gains' ? [] : losses,
              points: [point('old', 800)],
            };
      await open(page, 12, 500, 9, undefined, {
        summary: [{ title: 'Movers since added', money: true, ...ranking }],
      });
      const mixed = mode === 'mixed' || mode === 'legacy';
      const list = page.locator('app-movers-list');
      await expect(list.locator('.centre')).toHaveCount(mixed ? amounts.length : 0);
      await expect(list.locator('strong')).toHaveText(
        amounts.map((n) => (n > 0 ? '+' : '−') + '$' + Math.abs(n).toFixed(2)),
      );
      const max = Math.max(...amounts.map(Math.abs));
      const tracks = list.locator('.insight-track');
      await expect(tracks).toHaveCount(amounts.length);
      for (const [i, amount] of amounts.entries()) {
        const track = tracks.nth(i);
        const rect = (await track.boundingBox())!;
        const bar = (await track.locator('.fill').boundingBox())!;
        const start = rect.x + (mixed ? rect.width / 2 : 0);
        expect(Math.abs(bar.x + (mixed && amount < 0 ? bar.width : 0) - start)).toBeLessThanOrEqual(
          1,
        );
        const size = (rect.width * (mixed ? 0.5 : 1) * Math.abs(amount)) / max;
        expect(Math.abs(bar.width - size)).toBeLessThanOrEqual(
          Math.abs(amount) === max ? 1 : size * 0.02,
        );
        if (mixed) {
          const centre = (await track.locator('.centre').boundingBox())!;
          expect(Math.abs(centre.x + centre.width / 2 - start)).toBeLessThanOrEqual(1);
          expect(centre.y).toBe(rect.y);
          expect(centre.height).toBe(rect.height);
        }
        if (!(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)))
          await expect(track.locator('.fill')).toHaveCSS(
            'background-color',
            amount > 0 ? 'rgb(78, 194, 122)' : 'rgb(226, 86, 90)',
          );
      }
    },
  );
}

for (const count of [2, 3, 5]) {
  test(
    count + ' valuable cards keep bounded art and never wrap four plus one',
    async ({ page }) => {
      await fonts(page, 'dejavu');
      await resize(page, { width: 1024, height: 800 });
      await open(page, 6, 500, 9, undefined, {
        summary: sections(6, 500).map((section) =>
          section.title === 'Most valuable'
            ? { ...section, points: artCards.slice(0, count) }
            : section,
        ),
      });
      const list = page.locator('app-top-cards');
      await sweep(page, {
        widths: [1024, 1280, 1920],
        scales: [1, 2],
        each: async ({ width, scale, where }) => {
          const art = await list
            .locator('.art')
            .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON()));
          expect(art, where).toHaveLength(count);
          await capture(page, 'art-' + count + '-' + where, list);
          const columns = scale === 1 && width >= 1280 ? 5 : 3;
          for (const [index, box] of art.entries()) {
            expect.soft(box.width, where).toBeLessThanOrEqual(200);
            expect.soft(box.top === art[0].top, where).toBe(index < columns);
            expect.soft(box.width / box.height, where).toBeCloseTo(1.6, 2);
          }
          await noCutText(page, scope + ' app-top-cards', { where });
        },
      });
    },
  );
}

test('Cards added limits the plot beside tall names at double text', async ({ page }) => {
  await resize(page, { width: 768, height: 800 });
  await open(page, 6);
  const chart = page.locator('app-stats-chart.added');
  await sweep(page, {
    widths: [768, 1024, 1280, 1920],
    scales: [2],
    each: async ({ where, width }) => {
      const bars = await chart
        .locator('.sc-vbar-track')
        .evaluateAll((tracks) => tracks.map((track) => track.getBoundingClientRect().height));
      expect(bars, where).toHaveLength(6);
      expect.soft(bars[5], where).toBeLessThanOrEqual(320);
      expect(bars[5], where).toBeGreaterThan(width === 1920 ? 100 : 90);
      expect(bars[2], where).toBeCloseTo(bars[5] / 2, 1);
      if (width === 768 || width === 1024) {
        const card = (await page.locator('article:has(.added)').boundingBox())!;
        const centres = await chart.locator('.sc-vbar-col').evaluateAll((columns) =>
          columns.map((column) => {
            const box = column.getBoundingClientRect();
            return box.left + box.width / 2;
          }),
        );
        expect.soft((centres[0] + centres[5]) / 2, where).toBeCloseTo(card.x + card.width / 2, 0);
      }
      if (width < 1920) {
        for (const content of [page.locator('app-top-cards ol'), chart.locator('.columns')]) {
          const blank = await content.evaluate((el) => {
            const card = el.closest('article')!.getBoundingClientRect();
            return (card.bottom - el.getBoundingClientRect().bottom) / card.height;
          });
          expect.soft(blank, where).toBeLessThan(0.25);
        }
      }
      await capture(page, 'added-' + where, chart);
    },
  });
});

test('five art crops keep their server order, wrap into two columns and finish with a wide row', async ({
  page,
}) => {
  await fonts(page, 'dejavu');
  await resize(page, { width: 375, height: 667 });
  await open(page, 12, 500, 9, undefined, {
    summary: [{ title: 'Most valuable', money: true, points: [...artCards, point('Sixth', 1)] }],
  });
  const list = page.locator('app-top-cards');
  const items = list.getByRole('listitem');
  await expect(items).toHaveCount(5);
  await expect(list.locator('strong')).toHaveText(artCards.map((c) => c.label));
  await expect(list.locator('.price')).toHaveText([
    '$142.82 · 2 copies',
    '$61.25 · 1 copy',
    '$38.64 · 1 copy',
    '$33.08 · 1 copy',
    '$25.44 · 2 copies',
  ]);
  for (const [i, card] of artCards.entries()) {
    const img = items.nth(i).locator('img');
    await expect(img).toHaveAttribute('src', card.artUri);
    await expect(img).toHaveCSS('object-fit', 'cover');
    const rect = (await img.boundingBox())!;
    expect(rect.width / rect.height).toBeCloseTo(1.6, 2);
  }
  await sweep(page, {
    widths: [375, 320, { width: 1280, height: 800 }, 1920],
    scales: [1, 2],
    each: async ({ width, scale, where }) => {
      const boxes = await items.evaluateAll((nodes) =>
        nodes.map((n) => n.getBoundingClientRect().toJSON()),
      );
      if (width === 375 && scale === 1) {
        expect(boxes[0].top).toBe(boxes[1].top);
        expect(boxes[2].top).toBeGreaterThan(boxes[0].bottom);
        expect(boxes[4].width).toBeCloseTo(boxes[1].right - boxes[0].left, 0);
        expect((await items.last().locator('strong').boundingBox())!.x).toBeGreaterThan(
          boxes[0].right,
        );
      }
      if (width === 320 && scale === 2) expect(new Set(boxes.map((b) => b.left)).size).toBe(1);
      if (width >= 1280 && scale === 1) expect(new Set(boxes.map((b) => b.top)).size).toBe(1);
      await capture(page, 'valuable-' + where, list);
    },
  });
});

for (const compact of [true, false]) {
  const layout = compact ? 'five-card' : 'mixed';
  test(
    layout + ' binder aligns every row and anchors history controls when they wrap',
    async ({ page }, info) => {
      await fonts(page, 'dejavu');
      await resize(page, { width: 375, height: 667 });
      const panel = page.locator(scope);
      if (compact) {
        await open(page, 6, 5, 9, undefined, {
          singleDay: 812,
          summary: [
            { title: 'Rarity', points: [point('uncommon', 5)] },
            {
              title: 'Finish',
              points: [point('Nonfoil', 2), point('Foil', 1), point('Etched', 2)],
            },
            { title: 'Movers since added', money: true, points: [] },
            {
              title: 'Most valuable',
              money: true,
              points: [{ ...artCards[0], value: 812, copies: 5 }],
            },
          ],
        });
        await expect(panel.locator('.compact .summary')).toHaveText('All 5 are uncommon.');
        await expect(panel.getByText('The chart needs two days.')).toBeVisible();
      } else {
        await open(page, 6);
        await expect(panel.locator('.recorded-value')).toHaveText('$2,063.32');
      }
      await panel.getByRole('button', { name: /Show all charts/ }).click();
      await page.mouse.move(0, 0);
      if (compact)
        await expect(
          panel.getByText('No price changes since you added these cards.'),
        ).toBeVisible();
      await sweep(page, {
        widths: [320, 375, 768, { width: 1280, height: 800 }, 1920],
        each: async ({ width, where }) => {
          const cards = await panel.locator('article').evaluateAll((articles) =>
            articles.map((article) => {
              const { top, height } = article.getBoundingClientRect();
              const heading = article.querySelector('h3')!;
              const text = document.createRange();
              text.selectNodeContents(heading);
              const line = text.getBoundingClientRect();
              return {
                top,
                height,
                title: heading.textContent,
                headingHeight: heading.getBoundingClientRect().height,
                centre: line.top + line.height / 2,
              };
            }),
          );
          expect(cards, where).toHaveLength(compact ? 4 : 9);
          for (const card of cards) {
            expect(card.headingHeight, where + ' ' + card.title).toBe(
              ctlHeight(info.project.use.hasTouch, width),
            );
            const row = cards.filter((other) => other.top === card.top);
            for (const other of row) {
              const pair = where + ' ' + card.title + ' / ' + other.title;
              expect(Math.abs(card.height - other.height), pair).toBeLessThanOrEqual(1);
              expect(Math.abs(card.centre - other.centre), pair).toBeLessThanOrEqual(2);
            }
          }
          if (width === 1280 && compact) expect(new Set(cards.map((c) => c.top)).size).toBe(1);
          const controls = await panel.locator('.value-controls').evaluate((el) => {
            const title = el.querySelector('h3')!.getBoundingClientRect();
            const range = el.querySelector('[role=radiogroup]')!.getBoundingClientRect();
            const table = el.querySelector('.view-btn')!.getBoundingClientRect();
            return {
              wrapped: range.top >= title.bottom,
              left: range.left - title.left,
              right: el.getBoundingClientRect().right - table.right,
            };
          });
          if (width === 320 || (compact && width === 1280))
            expect(controls.wrapped, where).toBe(true);
          if (width === 1920) expect(controls.wrapped, where).toBe(false);
          expect(
            Math.abs(controls.wrapped ? controls.left : controls.right),
            where,
          ).toBeLessThanOrEqual(1);
          await capture(page, 'insights-' + layout + '-' + where, panel);
        },
      });
    },
  );
}

test('hidden value lets six months fill wide Cards added cards up to the column cap', async ({
  page,
}) => {
  await resize(page, { width: 1280, height: 800 });
  await open(page, 6, 500, 9, undefined, { hidden: true });
  const added = page.locator(scope + ' article').filter({ hasText: 'Cards added' });
  await sweep(page, {
    widths: [768, 1280, 1920],
    each: async ({ width, where }) => {
      const boxes = await added
        .locator('.sc-vbar-col')
        .evaluateAll((columns) => columns.map((col) => col.getBoundingClientRect().toJSON()));
      expect(boxes, where).toHaveLength(6);
      await capture(page, 'insights-hidden-months-' + where, added);
      const card = (await added.boundingBox())!;
      const centres = boxes.map((box) => box.left + box.width / 2);
      const span = centres[5] - centres[0];
      if (width === 768) {
        const content = (await added.locator('h3').boundingBox())!;
        expect(Math.abs(boxes[0].left - content.x), where).toBeLessThanOrEqual(1);
      } else {
        expect((centres[0] + centres[5]) / 2, where).toBeCloseTo(card.x + card.width / 2, 0);
        expect(span, where).toBeGreaterThan(card.width * 0.8);
      }
      for (const [i, box] of boxes.entries()) {
        expect(box.width, where).toBeCloseTo(width === 768 ? 72 : 100, 1);
        if (!i) continue;
        if (width === 768) expect(box.left - boxes[i - 1].right, where).toBeCloseTo(6, 1);
        else expect(centres[i] - centres[i - 1], where).toBeCloseTo(span / 5, 1);
      }
    },
  });
});

test('a wishlist keeps both rankings and never asks for history', async ({ page }) => {
  await fonts(page, 'dejavu');
  let calls = 0;
  page.on('request', (r) => {
    if (r.url().includes('/value-history')) calls++;
  });
  await resize(page, { width: 1280, height: 800 });
  await open(page, 12, 500, 9, undefined, {
    wishlist: true,
    summary: [
      { title: 'Most valuable', points: artCards.slice(-1) },
      { title: 'Movers since added', points: [point('Rhystic Study', 28.4)] },
    ],
  });
  const panel = page.locator(scope);
  await expect(panel.locator('h3')).toHaveText(['Movers since added', 'Most valuable']);
  const item = panel.locator('app-top-cards li');
  const art = (await item.locator('img').boundingBox())!;
  const name = (await item.locator('strong').boundingBox())!;
  expect(name.x).toBeGreaterThan(art.x + art.width);
  expect(name.y).toBeLessThan(art.y + art.height);
  await resize(page, { width: 320, height: 667 });
  await textScale(page, 2);
  await expectWholeExtortionist(item.locator('strong'));
  await noHorizontalScroll(page, 'single valuable card at 200%');
  expect(calls).toBe(0);
});

test('hidden money has one full-width action and no price or history until restored', async ({
  page,
}, info) => {
  let calls = 0;
  page.on('request', (r) => {
    if (r.url().includes('/value-history')) calls++;
  });
  await open(page, 12, 500, 9, undefined, { hidden: true });
  const panel = page.locator(scope);
  const show = panel.getByRole('button', { name: 'Show value', exact: true });
  await expect(panel.getByText('Value is hidden.', { exact: true })).toHaveCount(1);
  await expect(show).toHaveCSS(
    'height',
    ctlHeight(info.project.use.hasTouch, page.viewportSize()!.width) + 'px',
  );
  if (await page.evaluate(() => matchMedia('(hover: hover) and (forced-colors: none)').matches)) {
    await page.mouse.move(0, 0);
    await settleLayout(page);
    const off = await show.evaluate((el) => getComputedStyle(el).backgroundColor);
    await show.hover();
    await settleLayout(page);
    await expect(show).not.toHaveCSS('background-color', off);
    await noHorizontalScroll(page, 'hover Show value');
  }
  const line = panel.locator('article.hidden-value');
  await expect(line).toHaveCount(1);
  const full = await line.evaluate((el) => {
    const parent = el.parentElement!;
    const css = getComputedStyle(parent);
    return (
      parent.clientWidth -
      parseFloat(css.paddingLeft) -
      parseFloat(css.paddingRight) -
      el.getBoundingClientRect().width
    );
  });
  expect(Math.abs(full)).toBeLessThanOrEqual(1);
  const highlights = panel.getByRole('heading', { name: 'Highlights', exact: true });
  if (page.viewportSize()!.width < 640) {
    await expect(highlights).toHaveCount(0);
    await expect(panel.locator('h3')).toHaveText(['Colors', 'Mana curve']);
    await panel.getByRole('button', { name: 'Show all charts (4 more)', exact: true }).click();
  }
  await expect(highlights).toHaveCount(1);
  await expect(panel.getByRole('heading', { name: 'Cards added', exact: true })).toBeVisible();
  await expect(
    panel.locator('app-collection-value-chart,app-top-cards,app-movers-list'),
  ).toHaveCount(0);
  const money = /\$\s?\d/;
  expect(await panel.textContent()).not.toMatch(money);
  for (const attr of ['aria-label', 'title'])
    expect(
      await panel
        .locator('[' + attr + ']')
        .evaluateAll((els, a) => els.map((el) => el.getAttribute(a)).join('\n'), attr),
    ).not.toMatch(money);
  expect(calls).toBe(0);
  await show.focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(show).toBeFocused();
  await expect(show).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('Enter');
  await expect(panel.getByRole('heading', { name: 'Value over time' })).toBeFocused();
  await expect(highlights).toHaveCount(1);
  await expect(
    panel.locator('app-collection-value-chart,app-top-cards,app-movers-list'),
  ).toHaveCount(3);
  await expect(panel.locator('.recorded-value')).toHaveText('$2,063.32');
  expect(calls).toBe(1);
});

async function answerBlueQuery(page: Page) {
  await page.route('**/api/collections/*/query', (route) =>
    route.fulfill({
      json: {
        ...binder,
        pageData: {
          ...binder.pageData,
          valuation: { copies: 500, priced: 500, value: 2063.32 },
          insights: sections(12, 500),
          matchingCopies: 410,
          total: 410,
        },
      },
    }),
  );
}

test('selection holds the mark under the pointer and keyboard focus', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('collection.insights.showAll', 'true'));
  await open(page);
  await answerBlueQuery(page);
  // Also cover browsers without native scroll anchoring.
  await page.locator('.detail-shell').evaluate((el) => (el.style.overflowAnchor = 'none'));
  const row = page.locator('.pc-legend-row').filter({ hasText: 'Blue' });
  const strip = page.locator('.chart-strip');
  await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await settleLayout(page);
  for (const [index, key] of ['', '', 'Enter', 'Space'].entries()) {
    const start = (await row.boundingBox())!;
    if (key) await row.press(key);
    else await row.click();
    await settleLayout(page);
    const on = index % 2 === 0;
    await expect(row).toHaveAttribute('aria-pressed', String(on));
    expect.soft(Math.abs((await row.boundingBox())!.y - start.y)).toBeLessThanOrEqual(2);
    await expect(row).toBeFocused();
    if (on) {
      await expect(strip).toContainText('410 cards');
      await expect(strip.locator('.share')).toHaveCount(page.viewportSize()!.width === 375 ? 0 : 1);
      await expect(page.locator('.pc-center')).toHaveText(/410\s*of 500 cards/);
      if (index === 0) await capture(page, 'selected-blue');
      const icon = strip.locator('.ms-u');
      await expect.soft(icon).toHaveCSS('background-color', 'rgb(51, 140, 237)', { timeout: 500 });
      await expect.soft(icon).toHaveCSS('margin-inline-end', '8px', { timeout: 500 });
      const lines = await page.locator('.pc-center span').evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return range.getClientRects().length;
      });
      expect.soft(lines).toBe(1);
      const border = await strip.evaluate((el) =>
        matchMedia('(forced-colors: active)').matches
          ? getComputedStyle(el).color
          : 'rgb(184, 0, 224)',
      );
      await expect.soft(strip).toHaveCSS('border-top-color', border, { timeout: 500 });
      await expect(strip).toHaveCSS('border-top-style', 'solid');
      await expect.soft(strip).toHaveCSS('border-radius', '8px', { timeout: 500 });
      await expect
        .soft(page.locator('.pc-legend-row').last().locator('i'))
        .toHaveCSS('opacity', '1', { timeout: 500 });
      await expect(page.locator('.pc-wrap circle').last()).toHaveCSS('opacity', '0.4');
    }
  }
});

test('selected rows leave room inside both edges at double text', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('collection.insights.showAll', 'true'));
  await resize(page, { width: 320, height: 667 });
  await open(page);
  await textScale(page, 2);
  await fonts(page, 'dejavu');
  await page.emulateMedia({ forcedColors: 'active' });
  for (const selector of ['.pc-legend-row', '.ranked .sc-bar-row']) {
    const row = page.locator(selector).first();
    await row.click();
    await row.press('Escape');
    await settleLayout(page);
    await expect(row).toHaveClass(/chart-selected/);
    const gap = await row.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const children = Array.from(el.children, (c) => c.getBoundingClientRect());
      return (
        Math.min(...children.flatMap((c) => [c.left - rect.left, rect.right - c.right])) +
        parseFloat(getComputedStyle(el).outlineOffset)
      );
    });
    expect.soft(gap).toBeGreaterThanOrEqual(6);
    await capture(page, 'selected-' + selector.split(' ')[0].slice(1), row);
    await noCutText(page, selector, { where: selector });
  }
  await noHorizontalScroll(page, 'selected');
});

test('filter from last breakdown and show matching cards', async ({ page }, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('collection.insights.showAll', 'true'));
  await open(page);
  await page.route('**/api/collections/*/query', async (route) => {
    const body = route.request().postDataJSON();
    await route.fulfill({
      json: {
        ...binder,
        pageData: {
          ...binder.pageData,
          valuation: { copies: 500, value: 2063.32, priced: 500 },
          insights: sections(12, 500),
          total: body.finish === 'etched' ? 1 : 500,
          matchingCopies: body.finish === 'etched' ? 1 : 500,
        },
      },
    });
  });
  await fonts(page, 'dejavu');
  const expand = page.getByRole('button', { name: /Show all charts/ });
  if (await expand.isVisible()) await expand.click();
  const segment = page.locator('app-split-bar').last().locator('.key span').last();
  await segment.click();
  const strip = page.locator('.chart-strip');
  await expect(strip).toBeInViewport({ ratio: 0.98, timeout: 3000 });
  await expect(strip).toContainText('Etched \u00b7 1 card');
  await expect(page.getByRole('button', { name: 'Remove Finish: Etched' })).toHaveCount(1);
  await expect(segment).toBeFocused();
  await expect(segment).toHaveAttribute('aria-pressed', 'true');
  await expect(segment).toHaveCSS('outline-style', 'solid');
  for (const width of [320, 375, 768, 1024, 1280, 1920]) {
    await resize(page, { width, height: width < 768 ? 667 : 800 });
    for (const scale of [1, 2] as const) {
      await textScale(page, scale);
      await settleLayout(page);
      if (await expand.isVisible()) await expand.click();
      await segment.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await expect(strip).toBeInViewport({ ratio: 0.98 });
      const where = width + ' at ' + scale;
      await noHorizontalScroll(page, where);
      await noCutText(page, '.chart-strip', { where });
      await noOverlappingText(page, '.chart-strip', { where });
      const box = (await strip.boundingBox())!;
      const shell = (await page.locator('.detail-shell').boundingBox())!;
      expect(Math.abs(box.y - shell.y), where).toBeLessThanOrEqual(1);
      expect(box.y + box.height).toBeLessThanOrEqual((await segment.boundingBox())!.y);
      expect(await strip.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
      const finish = page.locator('app-split-bar').last();
      const regular = finish.locator('.stack > div').first();
      await segment.focus();
      await page.keyboard.press('ArrowLeft');
      await expect(regular).toBeFocused();
      await expect(finish.locator('[tabindex="0"]')).toHaveCount(1);
      expect((await regular.boundingBox())!.y, where).toBeGreaterThanOrEqual(box.y + box.height);
      await expect(regular).toHaveCSS('opacity', '0.4');
      await expect(segment).toHaveAttribute('aria-pressed', 'true');
      await page.keyboard.press('Escape');
      await page.mouse.move(0, 0);
      await noClippedControls(page, '.chart-strip', { where });
      for (const button of await strip.getByRole('button').all())
        expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(
          ctlHeight(info.project.use.hasTouch, width),
        );
      if (scale === 1 && [375, 1280].includes(width)) await capture(page, 'strip-' + width);
    }
  }
  await strip.getByText('Show cards').click();
  await expect(page.locator('.grid-area')).toBeFocused();
});
test('selection geometry and keyboard return', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('collection.insights.showAll', 'true'));
  await resize(page, { width: 1280, height: 800 });
  await open(page);
  await fonts(page, 'dejavu');
  const strip = page.locator('.chart-strip');
  for (const selector of [
    '.key .chart-action',
    '.columns .chart-action',
    '.ranked .chart-action',
  ]) {
    const mark = page.locator(scope + ' ' + selector).first();
    const sibling = page.locator(scope + ' ' + selector).nth(1);
    const x = (await sibling.boundingBox())!.x;
    await mark.press('Enter');
    await settleLayout(page);
    await expect.soft(mark).toHaveCSS('border-radius', '8px', { timeout: 400 });
    expect.soft((await sibling.boundingBox())!.x).toBe(x);
    await expect.soft(strip).toHaveCSS('padding-left', '32px', { timeout: 400 });
    if (selector.startsWith('.key')) {
      const b = (await mark.boundingBox())!;
      expect.soft((await mark.locator('i').boundingBox())!.x - b.x).toBeGreaterThanOrEqual(10);
      const end = (await mark.locator('b').boundingBox())!;
      expect.soft(b.x + b.width - end.x - end.width).toBeGreaterThanOrEqual(10);
    }
    if (selector.startsWith('.columns')) {
      const b = (await mark.boundingBox())!,
        l = (await mark.locator('.sc-vbar-label').boundingBox())!;
      expect.soft(b.y + b.height - l.y - l.height).toBeGreaterThanOrEqual(6);
      await mark.press('Escape');
      await mark.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await capture(page, 'chosen-mana', mark.locator('..'));
    }
    await strip.getByRole('button', { name: 'Clear' }).press('Enter');
    await expect
      .soft(
        selector.startsWith('.key')
          ? page.locator('app-split-bar .stack .chart-action').first()
          : mark,
      )
      .toBeFocused({ timeout: 500 });
  }
});
for (const place of ['charts', 'cards']) {
  for (const landscape of [false, true]) {
    test(
      'Clear holds the ' + place + (landscape ? ' at 667x375' : ' in place'),
      async ({ page }, info) => {
        test.skip(landscape && info.project.name !== 'se-375');
        if (landscape) await resize(page, { width: 667, height: 375 });
        await fonts(page, 'dejavu');
        await open(page);
        await answerBlueQuery(page);
        const mark = page.locator('.pc-legend-row').filter({ hasText: 'Blue' });
        const strip = page.locator('.chart-strip');
        const grid = page.locator('.grid-area');
        const query = () => page.waitForResponse('**/api/collections/*/query');
        await mark.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await mark.press('Enter');
        await expect(strip).toContainText('410 cards');
        const cards = place === 'cards';
        if (cards) {
          await strip.getByText('Show cards').click();
          await expect(strip.getByText('Back to charts')).toBeVisible();
        }
        await settleLayout(page);
        const anchor = cards ? grid.locator('[data-tile-key]').first() : mark;
        await expect(anchor).toBeInViewport();
        const y = (await anchor.boundingBox())!.y;
        const name = 'clear-' + place + '-' + page.viewportSize()!.width;
        await capture(page, name + '-before');
        await Promise.all([query(), strip.getByRole('button', { name: 'Clear' }).click()]);
        await expect(strip).toHaveCount(0);
        await settleLayout(page);
        await capture(page, name + '-after');
        await expect(cards ? grid : mark).toBeFocused();
        expect(Math.abs((await anchor.boundingBox())!.y - y)).toBeLessThanOrEqual(1);
      },
    );
  }
}

test('failed selection count can be retried', async ({ page }) => {
  await open(page);
  const url = '**/api/collections/*/query';
  await page.route(url, (r) =>
    r.fulfill({
      json: {
        ...binder,
        pageData: {
          ...binder.pageData,
          matchingCopies: 410,
          valuation: { copies: 500, priced: 500, value: 2063.32 },
          insights: sections(12, 500),
        },
      },
    }),
  );
  await page.route(url, (r) => r.fulfill({ status: 500 }), { times: 1 });
  await page.locator('.pc-legend-row').first().press('Enter');
  const strip = page.locator('.chart-strip');
  await expect(strip).toContainText('Could not update count');
  await strip.getByRole('button', { name: 'Try again' }).press('Enter');
  await expect(strip.getByRole('button', { name: 'Clear' })).toBeFocused();
  await expect(strip).toContainText('410 cards');
});
for (const [width, height, scale] of [
  [375, 667, 1],
  [667, 375, 1],
  [320, 667, 2],
] as const) {
  test('whole cards below selection at ' + width, async ({ page }) => {
    await resize(page, { width, height });
    await open(page);
    await fonts(page, 'dejavu');
    await textScale(page, scale);
    await page.route('**/api/collections/*/query', (r) =>
      r.fulfill({
        json: {
          ...binder,
          pageData: {
            ...binder.pageData,
            matchingCopies: 410,
            valuation: { copies: 500, priced: 500, value: 2063.32 },
            insights: sections(12, 500),
          },
        },
      }),
    );
    const mark = page.locator('.pc-legend-row').filter({ hasText: 'Blue' });
    await mark.press('Enter');
    const strip = page.locator('.chart-strip');
    await expect(strip).toContainText('410 cards');
    await settleLayout(page);
    if (scale === 2) {
      expect.soft((await strip.locator(':scope > span').boundingBox())!.height).toBeLessThan(40);
      const buttons = await strip.getByRole('button').all();
      expect.soft((await buttons[0].boundingBox())!.y).toBe((await buttons[1].boundingBox())!.y);
    }
    await strip.getByText('Show cards').click();
    await settleLayout(page);
    await capture(page, 'whole-' + width);
    const box = (await strip.boundingBox())!;
    await expect.soft(strip).toBeInViewport({ ratio: 0.99 });
    const tiles = page.locator('.card-grid [data-tile-key]');
    await expect(tiles).toHaveCount(2);
    const first = (await tiles.first().boundingBox())!;
    for (const tile of await tiles.all()) {
      const rect = (await tile.boundingBox())!;
      if (scale === 2 && rect.y !== first.y) break;
      expect(rect.y).toBe(first.y);
      await expect(tile).toBeInViewport({ ratio: 0.999 });
      expect(rect.y).toBeGreaterThanOrEqual(box.y + box.height - 1);
    }
    await expect(strip).toContainText('Back to charts');
    if (scale === 2) {
      const back = strip.getByText('Back to charts');
      expect((await back.boundingBox())!.height).toBeLessThan(60);
      await expect(strip.getByRole('button', { name: 'Clear' })).toHaveAccessibleName(
        'Clear chart selection',
      );
    }
    await strip.getByText('Back to charts').click();
    await expect(mark).toBeFocused();
    await expect(mark).toBeInViewport();
  });
}

for (const [width, height] of [
  [375, 667],
  [360, 667],
  [667, 375],
] as const)
  test('the selection strip keeps one row at ' + width, async ({ page }) => {
    await resize(page, { width, height });
    await open(page);
    await fonts(page, 'dejavu');
    await page.route('**/api/collections/*/query', (r) =>
      r.fulfill({
        json: {
          ...binder,
          pageData: {
            ...binder.pageData,
            matchingCopies: 12345,
            valuation: { copies: 20000, priced: 20000, value: 2063.32 },
            insights: sections(12, 500),
          },
        },
      }),
    );
    await page.locator('.pc-legend-row').filter({ hasText: 'Blue' }).press('Enter');
    const strip = page.locator('.chart-strip');
    await expect(strip).toContainText('12,345 cards');
    const clear = strip.getByRole('button', { name: 'Clear chart selection' });
    const heights: number[] = [];
    for (const state of ['charts', 'cards']) {
      if (state === 'cards') await strip.getByRole('button', { name: 'Show cards' }).click();
      const go = strip.locator('button').last();
      await expect(go).toHaveText(state === 'cards' ? 'Back to charts' : 'Show cards');
      await settleLayout(page);
      const [bar, x, next] = await Promise.all(
        [strip, clear, go].map(async (l) => (await l.boundingBox())!),
      );
      expect.soft(x.y, state).toBe(next.y);
      expect.soft(x.width, state).toBe(44);
      expect.soft(x.height, state).toBe(44);
      expect.soft(bar.height, state).toBeLessThanOrEqual(72);
      expect.soft(next.x - (x.x + x.width), state).toBeLessThanOrEqual(8);
      heights.push(bar.height);
      await capture(page, 'row-' + state + '-' + width);
    }
    expect(heights[1]).toBe(heights[0]);
  });
