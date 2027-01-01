import type { Locator, Page } from '@playwright/test';
import type { CollectionInsight } from '../src/app/services/collection-insights.service';
import {
  test,
  openRoute,
  routeFixtures,
  expect,
  readInk,
  ctlHeight,
  resize,
  textScale,
  settleLayout,
  capture,
  sweep,
  noHorizontalScroll,
  noCutText,
  noOverlappingText,
  noSmallText,
  fonts,
} from './support/kit';
import { DECK_READY, openInsights } from './support/deck-page';
import {
  artCards,
  spaced,
  open,
  scope,
  sections,
  point,
  showAll,
  brokenTableWords,
  showTables,
} from './support/insights';
test('Bars share table marks and fade only on choice', async ({ page }, info) => {
  // The reduced-motion project starts with the preference on; this test switches it itself.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await open(page, 12, 500, 9, {
    points: [point('AAA', 300), point('BBB', 200)],
  });
  await page.addStyleTag({
    content: 'html,body {--font-body:"DejaVu Sans";--font-display:"DejaVu Sans"}',
  });
  const panel = page.locator(scope);
  await showAll(page);
  await page.evaluate(() => {
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      const a = animate.apply(this, args);
      if (
        a.id === 'view-fade' &&
        a.effect?.getTiming().duration === 150 &&
        this.matches('app-stats-chart,app-set-tiles,app-insight-table')
      )
        this.setAttribute('data-fade', String(Number(this.getAttribute('data-fade')) + 1));
      return a;
    };
  });
  for (const title of ['Colors', 'Rarity and finish', 'Most valuable', 'Sets']) {
    const card = panel
      .locator('article')
      .filter({ has: page.getByRole('heading', { name: title, exact: true }) });
    const button = card.locator('app-view-menu button');
    const heading = card.locator('header');
    await button.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await settleLayout(page);
    const height = (await heading.boundingBox())!.height;
    const choose = async (name: string) => {
      await button.click();
      const before = await button.boundingBox();
      await page.getByRole('menuitemradio', { name, exact: true }).click();
      await settleLayout(page);
      await expect(button).toBeFocused();
      expect((await heading.boundingBox())!.height).toBe(height);
      expect(Math.abs((await button.boundingBox())!.y - before!.y)).toBeLessThan(1);
    };
    await expect(card.locator('[data-fade]')).toHaveCount(0);
    await choose('Table');
    const names = await card
      .locator('tbody [aria-label]')
      .evaluateAll((es) => es.map((e) => e.ariaLabel));
    expect(names.length).toBeGreaterThan(0);
    await choose('Bars');
    const rows = card.locator('.sc-bar-row');
    expect(await rows.evaluateAll((es) => es.map((e) => e.ariaLabel))).toEqual(names);
    await expect(card.locator('[data-fade]')).toHaveCount(title === 'Rarity and finish' ? 2 : 1);
    const fill = card.locator('.sc-fill').first();
    await expect(fill).toBeVisible();
    if (info.project.name === 'forced-colors')
      await expect(fill).toHaveCSS('forced-color-adjust', 'none');
    if (title === 'Most valuable' && info.project.name === 'se-375')
      expect((await fill.boundingBox())!.width).toBeGreaterThan(
        (await card.boundingBox())!.width / 2,
      );
    await page.mouse.move(0, 0);
    await settleLayout(page);
    if (title === 'Sets') await capture(page, 'bars-sets');
    else await capture(page, 'bars-' + title, card);
    if (title === 'Sets') {
      // The Sets host stays mounted to measure labels, including in Table.
      await expect(card.locator('app-set-tiles')).toHaveAttribute('data-fade', '2');
      await choose('Tiles');
      await expect(card.locator('.set-tile:visible').first()).toBeVisible();
      await expect(card.locator('.sc-bar-row')).toHaveCount(0);
      await expect(card.locator('app-set-tiles')).toHaveAttribute('data-fade', '3');
      await choose('Bars');
      await expect(card.locator('app-set-tiles')).toHaveAttribute('data-fade', '4');
    }
    if (title === 'Colors') {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await choose('Table');
      await expect(card.locator('[data-fade]')).toHaveCount(0);
      await choose('Bars');
      await expect(card.locator('[data-fade]')).toHaveCount(0);
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.evaluate(() => document.documentElement.classList.add('reduce-motion'));
      await choose('Table');
      await expect(card.locator('[data-fade]')).toHaveCount(0);
      await choose('Bars');
      await expect(card.locator('[data-fade]')).toHaveCount(0);
      await page.evaluate(() => document.documentElement.classList.remove('reduce-motion'));
    }
  }
  for (const scale of [1, 2] as const) {
    await textScale(page, scale);
    for (const width of [320, 375, 1280]) {
      await resize(page, { width, height: 800 });
      await settleLayout(page);
      await showAll(page);
      await expect(panel.locator('app-set-tiles .sc-bar-row')).toHaveCount(2);
      const tracks = await panel
        .locator('.pair .sc-track')
        .evaluateAll((es) =>
          es.map((e) =>
            [
              e.getBoundingClientRect().left -
                e.closest('app-stats-chart')!.getBoundingClientRect().left,
              e.getBoundingClientRect().width,
            ].join(':'),
          ),
        );
      expect(tracks.length).toBe(9);
      expect(new Set(tracks).size).toBe(1);
      expect(
        await panel.locator('.sc-bars,.sc-bar-row,.sc-label').evaluateAll((es) =>
          es
            .filter((e) => e.scrollWidth > e.clientWidth + 1)
            .map((e) => e.className)
            .slice(0, 3),
        ),
      ).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
  }
});
test('section headings stay anchored and tables preserve chart names', async ({ page }, info) => {
  await open(page);
  const panel = page.locator(scope);
  await showAll(page);
  const buttons = panel.locator('app-view-menu button');
  await expect(buttons).toHaveCount(8);
  await page.addStyleTag({
    content: 'html,body {--font-body:"DejaVu Sans";--font-display:"DejaVu Sans"}',
  });
  const width = page.viewportSize()!.width;
  for (const size of [320, width]) {
    await resize(page, { width: size, height: page.viewportSize()!.height });
    await settleLayout(page);
    await showAll(page);
    await expect(buttons).toHaveCount(8);
    const movers = panel.locator('header').filter({ hasText: 'Movers since added' });
    await capture(page, 'heading-' + size, movers);
    const h = ctlHeight(info.project.use.hasTouch, size);
    for (const heading of await panel.locator('article header').all())
      expect((await heading.boundingBox())!.height, await heading.innerText()).toBe(h);
  }
  for (const button of await buttons.all()) {
    await button.evaluate((el) =>
      el.scrollIntoView({
        block: el.closest('article')?.querySelector('app-pie-chart') ? 'center' : 'end',
      }),
    );
    await settleLayout(page);
    const card = button.locator('xpath=ancestor::article');
    const names = await card
      .locator('[tabindex][aria-label]:not([inert] *):not(button),li[aria-label]')
      .evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')));
    expect(names.length).toBeGreaterThan(0);
    const closed = await button.evaluate((el) => getComputedStyle(el).backgroundColor);
    await button.click();

    await settleLayout(page);
    if (info.project.name !== 'forced-colors')
      expect(await button.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe(closed);
    const before = await button.boundingBox();
    const menu = page.getByRole('menu');
    await expect(menu).toBeInViewport({ ratio: 1 });
    if (await card.getByRole('heading', { name: 'Movers since added' }).count()) {
      await expect(menu.getByRole('menuitemradio', { name: 'Gains and losses' })).toBeVisible();
      await capture(page, 'gains-menu');
    }
    const table = menu.getByRole('menuitemradio', { name: 'Table' });
    await expect(table).toBeInViewport({ ratio: 1 });
    if (await card.locator('app-pie-chart').count()) await capture(page, 'colors-menu');
    await table.click();
    await settleLayout(page);
    await expect(button).toBeFocused();
    const after = (await button.boundingBox())!;
    // The width follows the chosen word, anchored to the same right edge.
    expect(after.x + after.width).toBe(before!.x + before!.width);
    expect(after.y).toBe(before!.y);
    expect(after.height).toBe(before!.height);
    expect
      .soft(
        await button.evaluate((el) => {
          const label = el.querySelector('.current')!;
          if (!label.getClientRects().length) return 0;
          const range = document.createRange();
          range.selectNodeContents(label);
          return Math.round(
            range.getBoundingClientRect().left -
              el.querySelector('i')!.getBoundingClientRect().right -
              parseFloat(getComputedStyle(el).columnGap),
          );
        }),
      )
      .toBe(0);
    const labels = await card
      .locator('tbody td:first-child [tabindex]')
      .evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')));
    for (const heading of await card.locator('th').all()) {
      expect(
        await heading.evaluate((el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return range.getClientRects().length;
        }),
      ).toBe(1);
    }
    expect(new Set(labels)).toEqual(new Set(names));
    if (labels.some((l) => l?.startsWith('Blue,'))) await capture(page, 'colors-table');
  }
  await resize(page, { width: 320, height: 667 });
  await showAll(page);
  await expect(panel.locator('app-insight-table')).toHaveCount(9);
  expect
    .soft((await panel.locator('th:first-child').allTextContents()).map((t) => t.trim()).sort())
    .toEqual(['Card', 'Card', 'Color', 'Finish', 'Mana value', 'Month', 'Rarity', 'Set', 'Type']);
  await textScale(page, 2);
  const colors = panel.getByRole('button', { name: 'Colors view, Table' });
  await colors.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await capture(page, 'large-text');
  const rows = panel.locator('tbody tr');
  expect(await rows.count()).toBeGreaterThan(20);
  expect(
    await rows.evaluateAll((els) =>
      els
        .filter((row) => row.scrollHeight > row.clientHeight + 1)
        .map((row) => row.getAttribute('aria-label')),
    ),
  ).toEqual([]);
  expect(await colors.evaluate((el) => el.getBoundingClientRect().height)).toBeLessThan(70);
  // Large text may wrap a section heading, but only between words.
  expect(
    await panel.locator('article header h3').evaluateAll((headings) =>
      headings.flatMap((h) => {
        const text = h.firstChild as Text;
        return Array.from(text.data.matchAll(/\S+/g))
          .filter((word) => {
            const range = document.createRange();
            range.setStart(text, word.index!);
            range.setEnd(text, word.index! + word[0].length);
            return range.getClientRects().length > 1;
          })
          .map((word) => word[0]);
      }),
    ),
  ).toEqual([]);
  // A count and its share on one line must not read as one number.
  expect(
    await panel.locator('table:not(.money) tbody tr').evaluateAll((els) =>
      els
        .filter((row) => {
          const [count, share] = [row.children[1], row.children[2]].map((cell) => {
            const range = document.createRange();
            range.selectNodeContents(cell);
            return range.getBoundingClientRect();
          });
          return Math.abs(count.top - share.top) < 2 && share.left - count.right < 8;
        })
        .map((row) => row.textContent),
    ),
  ).toEqual([]);
  const mana = panel.getByRole('table', { name: 'Mana curve' });
  await capture(page, 'mana-large', mana);
  await capture(page, 'sets-large', panel.getByRole('table', { name: 'Sets' }));
  await capture(page, 'types-large', panel.getByRole('table', { name: 'Types' }));
  expect
    .soft(
      await mana.evaluate((table) => {
        const rows = Array.from(table.querySelectorAll('tbody tr'));
        const right = (cell: Element) => Math.round(cell.getBoundingClientRect().right);
        const headers = table.querySelectorAll('th');
        return (
          rows.length > 0 &&
          rows.every((row) =>
            Array.from(row.children).every(
              (cell, i) =>
                cell.getBoundingClientRect().top === row.children[0].getBoundingClientRect().top &&
                (!i || right(cell) === right(headers[i])),
            ),
          )
        );
      }),
    )
    .toBe(true);
  await colors.click();
  await expect(page.getByRole('menuitemradio', { name: 'Table' })).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  await expect(colors).toBeFocused();
  expect(
    await panel
      .locator('article,table,header')
      .evaluateAll((els) =>
        els
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => el.outerHTML.slice(0, 120)),
      ),
  ).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test('compact section controls and aligned interactive tables', async ({ page }, info) => {
  await open(page);
  const panel = page.locator(scope);
  await page.addStyleTag({
    content: 'html,body {--font-body:"DejaVu Sans";--font-display:"DejaVu Sans"}',
  });
  const buttons = panel.locator('app-view-menu button');
  for (const width of [320, 375, 744, 1280, 1920]) {
    await resize(page, { width, height: width === 375 ? 667 : 800 });
    await showAll(page);
    await settleLayout(page);
    await expect(buttons).toHaveCount(8);
    const labels = await buttons.evaluateAll((bs) =>
      bs.map((b) => {
        const text = b.querySelector('.current')!;
        const r = document.createRange();
        r.selectNodeContents(text);
        return [
          b.getAttribute('aria-label'),
          r.getClientRects().length,
          b.clientWidth,
          b.scrollWidth,
        ] as const;
      }),
    );
    expect.soft(labels.filter(([, lines, w, scroll]) => lines > 1 || scroll > w)).toEqual([]);
    if (width === 375)
      for (const [name, lines] of labels)
        expect.soft(lines, name!).toBe(name?.startsWith('Movers since added view,') ? 0 : 1);
    const gains = labels.find(([name]) => name?.endsWith('Gains and losses'))!;
    if (width === 375 || width >= 1280) expect.soft(gains[1]).toBe(width === 375 ? 0 : 1);
    if (width === 375 || width === 1280)
      await capture(
        page,
        'controls-' + width,
        panel.locator('header').filter({ hasText: 'Movers since added' }),
      );
  }
  for (const button of await buttons.all()) {
    await button.click();
    await page.getByRole('menuitemradio', { name: 'Table' }).click();
  }
  await expect(panel.getByRole('table')).toHaveCount(9);
  expect.soft(await panel.locator('.pair h4').count()).toBe(0);
  for (const width of [375, 744, 1280, 1920]) {
    await resize(page, { width, height: 800 });
    await settleLayout(page);
    const short = panel.locator('table:not(.money)');
    await expect(short).toHaveCount(7);
    const violations = await short.evaluateAll((tables) => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const bounds = (el: Element) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return range.getBoundingClientRect();
      };
      return tables.flatMap((table) => {
        const rows = Array.from(table.querySelectorAll('tbody tr'));
        const title = table.getAttribute('aria-label');
        if (!rows.length) return [title];
        return rows
          .filter((row) => {
            const [name, count, share] = Array.from(row.children);
            const gap =
              bounds(count).left - bounds(name.querySelector('span > span:last-child')!).right;
            return (
              gap > 10 * rem ||
              [count, share, ...Array.from(table.querySelectorAll('th'))].some(
                (cell) => getComputedStyle(cell).textAlign !== 'left',
              )
            );
          })
          .map((row) => title + ': ' + row.textContent);
      });
    });
    expect.soft(violations, String(width)).toEqual([]);
    const sizes = await panel.locator('table').evaluateAll((ts) =>
      ts.map((t) => {
        const [first, ...numbers] = Array.from(t.querySelectorAll('th'));
        const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
        return {
          gap:
            (numbers[0].getBoundingClientRect().left - first.getBoundingClientRect().right) / rem,
          width: t.getBoundingClientRect().width / rem,
          limit: first.textContent!.trim() === 'Card' ? 34 : 17,
          numbers: numbers.map(
            (n) => [n.textContent!.trim(), n.getBoundingClientRect().width / rem] as const,
          ),
        };
      }),
    );
    expect.soft(sizes.filter((t) => t.gap > 1 || t.width > t.limit)).toEqual([]);
    const columns = sizes.flatMap((t) => t.numbers);
    for (const name of ['Count', 'Share', 'Copies', 'Change', 'Value']) {
      const widths = columns.filter(([n]) => n === name).map(([, w]) => w);
      expect.soft(new Set(widths).size, name).toBe(1);
      expect.soft(widths[0], name).toBe(['Change', 'Value'].includes(name) ? 6 : 4);
    }
    const pair = panel.locator('.pair');
    const rarity = await pair.getByRole('table', { name: 'Rarity' }).boundingBox();
    const finish = await pair.getByRole('table', { name: 'Finish' }).boundingBox();
    expect.soft(finish!.y === rarity!.y).toBe((await pair.boundingBox())!.width >= 560);
    // Side by side they stay together, not spread across the card.
    if (finish!.y === rarity!.y)
      expect.soft(finish!.x - (rarity!.x + rarity!.width), String(width)).toBeLessThanOrEqual(17);
    await capture(page, 'paired-' + width, pair);
  }
  await resize(page, {
    width: info.project.use.viewport!.width,
    height: info.project.use.viewport!.height,
  });
  await settleLayout(page);
  const colors = panel.getByRole('table', { name: 'Colors' });
  const row = colors.getByRole('row').filter({ hasText: 'Blue' });
  expect(await row.count()).toBe(1);
  await expect(row.getByRole('cell')).toHaveCount(3);
  expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(
    ctlHeight(info.project.use.hasTouch, page.viewportSize()!.width),
  );
  const blue = row.getByRole('button', { name: /^Blue,/ });
  await row.scrollIntoViewIfNeeded();
  await settleLayout(page);
  const count = (await row.getByRole('cell').nth(1).boundingBox())!;
  await page.mouse.click(count.x + count.width / 2, count.y + count.height / 2);
  await expect(blue).toHaveAttribute('aria-pressed', 'true');
  expect(await row.evaluate((r) => getComputedStyle(r).outlineStyle)).toBe('solid');
  await blue.press('ArrowDown');
  await expect(colors.getByRole('button', { name: /^Black,/ })).toBeFocused();
  expect(
    await colors
      .getByRole('button', { name: /^Black,/ })
      .evaluate((b) => getComputedStyle(b.closest('tr')!).outlineStyle),
  ).toBe('solid');
  await capture(page, 'selected-table', colors);
});
test('Insight numbers follow their own fills and split legend swatches align', async ({ page }) => {
  const summary = sections(12, 12346);
  const types: ReturnType<typeof point>[] = summary.find((s) => s.title === 'Types')!.points;
  types.push(point('Artifact', 0));
  summary.find((s) => s.title === 'Most valuable')!.points[0].value = 1234.56;
  summary.find((s) => s.title === 'Sets')!.points = [
    ...Array.from({ length: 199 }, (_, i) => point('S' + i, 1)),
    point('Other', 12147),
  ];
  await open(page, 12, 12346, 9, undefined, { summary });
  await page.addStyleTag({
    content: 'html,body {--font-body:"DejaVu Sans";--font-display:"DejaVu Sans"}',
  });
  const panel = page.locator(scope);
  await showAll(page);
  const pair = panel.locator('.pair');
  for (const view of ['split', 'bars']) {
    if (view === 'bars') {
      for (const title of ['Colors', 'Rarity and finish', 'Most valuable', 'Sets']) {
        const card = panel
          .locator('article')
          .filter({ has: page.getByRole('heading', { name: title, exact: true }) });
        await card.locator('app-view-menu button').click();
        await page.getByRole('menuitemradio', { name: 'Bars', exact: true }).click();
      }
    }
    for (const width of [375, 1280, 1920, 320]) {
      await textScale(page, width === 320 ? 2 : 1);
      await resize(page, { width, height: width === 375 ? 667 : 800 });
      await settleLayout(page);
      await showAll(page);
      await page.mouse.move(0, 0);
      await capture(page, view + '-pair-' + width, pair);
      const [rarity, finish] = await pair
        .locator('h4')
        .evaluateAll((es) => es.map((e) => e.getBoundingClientRect()));
      expect.soft(finish.y === rarity.y, view + width).toBe(width >= 1280);
      if (width >= 1280) expect.soft(finish.x).toBeGreaterThan(rarity.x);
      if (view === 'split') {
        const legend = pair.locator('.key').filter({ hasText: 'Unknown' });
        const insets = await legend
          .locator('span')
          .evaluateAll((es) =>
            es.map(
              (e) =>
                e.querySelector('i')!.getBoundingClientRect().left - e.getBoundingClientRect().left,
            ),
          );
        expect(insets.length).toBeGreaterThan(1);
        expect.soft(new Set(insets).size, 'legend ' + width).toBe(1);
        if (width === 375) {
          const centers = await legend.locator('span').evaluateAll((entries) =>
            entries.map((entry) => {
              const { top, height } = entry.querySelector('i')!.getBoundingClientRect();
              return top + height / 2;
            }),
          );
          await expect(legend.locator('span').last()).toContainText('Unknown');
          expect(centers.at(-1)).toBeGreaterThan(centers.at(-2)!);
          const rows = [...new Set(centers)];
          expect(rows.length).toBeGreaterThanOrEqual(3);
          expect(rows.at(-1)! - rows.at(-2)!).toBeCloseTo(rows.at(-2)! - rows.at(-3)!, 0);
        }
        continue;
      }
      await expect(panel.locator('app-set-tiles .sc-bar-row')).toHaveCount(200);
      await expect(panel.locator('.priced .sc-val').first()).toHaveText('$1,234.56');
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

      const lists = await panel.locator('.ranked').evaluateAll((lists) =>
        lists.map((list) => {
          const priced = list.closest('.priced');
          return Array.from(list.querySelectorAll('.sc-bar-row'), (row) => {
            const label = row.querySelector('.sc-label')!.getBoundingClientRect();
            const start = row.querySelector('.sc-track')!.getBoundingClientRect().left;
            const fill = row.querySelector('.sc-fill')?.getBoundingClientRect();
            const range = document.createRange();
            range.selectNodeContents(row.querySelector('.sc-val')!);
            const count = range.getBoundingClientRect();
            const box = row.getBoundingClientRect();
            const end = box.right - parseFloat(getComputedStyle(row).paddingRight);
            return {
              left: label.left,
              start,
              width: fill?.width ?? 0,
              value: Number(range.toString().replace(/[$,]/g, '')),
              gap: count.left - (fill?.right ?? start),
              remaining: end - count.right,
              fits:
                range.getClientRects().length === 1 &&
                count.right <= end + 1 &&
                count.top >= box.top - 1 &&
                count.bottom <= box.bottom + 1 &&
                (!priced ||
                  label.bottom <= count.top ||
                  label.width <=
                    list.closest('article')!.getBoundingClientRect().width * 0.45 + 1) &&
                [list, row].every((e) => e.scrollWidth <= e.clientWidth + 1) &&
                Array.from(row.querySelectorAll('.sc-label,.sc-label span,.sc-val')).every(
                  (e) => e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1,
                ),
            };
          });
        }),
      );
      await expect(panel.locator('app-set-tiles .sc-bar-row:not(.chart-action)')).toContainText(
        '19 other sets',
      );
      await expect(
        panel.locator('article').filter({ hasText: 'Types' }).locator('.ranked'),
      ).toHaveCount(1);
      expect(lists.length).toBeGreaterThanOrEqual(6);
      expect(lists.flat().some((r) => r.value === 0)).toBe(true);
      expect.soft(lists.flat().some((r) => r.value === 12345)).toBe(true);
      for (const rows of lists) {
        expect(rows.length).toBeGreaterThan(0);
        expect.soft(new Set(rows.map((r) => r.left)).size).toBe(1);
        expect.soft(new Set(rows.map((r) => r.start)).size).toBe(1);
        const longest = rows.reduce((a, b) => (a.value > b.value ? a : b));
        expect.soft(Math.abs(longest.remaining), 'end ' + width).toBeLessThanOrEqual(3);
        expect
          .soft(
            rows
              .filter(
                (r) =>
                  !r.fits ||
                  r.gap < 0 ||
                  r.gap > 12 ||
                  Math.abs(r.gap - (r.value ? 8 : 0)) > 1 ||
                  (r.value > 0 &&
                    (r.width < 1 ||
                      Math.abs(r.width - (longest.width * r.value) / longest.value) > 2)),
              )
              .slice(0, 2),
            'rows ' + width,
          )
          .toEqual([]);
      }
      const gap = await panel.locator('.priced .sc-label > span').evaluateAll((names) => {
        const range = document.createRange();
        range.selectNodeContents(names[0]);
        return range.getClientRects().length > 1
          ? names[1].getBoundingClientRect().top - range.getBoundingClientRect().bottom
          : -1;
      });
      expect.soft(gap).toBeGreaterThanOrEqual(8);
    }
  }
});

test('eleven Sets bars stretch both cards and explain unavailable Tiles', async ({ page }) => {
  await resize(page, { width: 1280, height: 800 });
  await open(page, 12, 500, 9, {
    points: [...Array.from({ length: 10 }, (_, i) => point('S' + i, 25)), point('Other', 250)],
  });
  const panel = page.locator(scope);
  const pair = panel.locator('.pair');
  const sets = panel.locator('article:has(app-set-tiles)');
  await pair.locator('app-view-menu button').click();
  await page.getByRole('menuitemradio', { name: 'Bars' }).click();
  await expect(sets.locator('.sc-bar-row')).toHaveCount(11);
  for (const width of [1280, 1920]) {
    await resize(page, { width, height: 800 });
    await settleLayout(page);
    const bottom = (e: Element) => e.getBoundingClientRect().bottom;
    expect.soft(await pair.evaluate(bottom)).toBe(await sets.evaluate(bottom));
  }
  const button = sets.locator('app-view-menu button');
  await button.click();
  await page.getByRole('menuitemradio', { name: 'Bars' }).click();
  for (const [width, height] of [
    [375, 667],
    [1280, 800],
  ]) {
    await resize(page, { width, height });
    await showAll(page);
    await button.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await button.click();
    await settleLayout(page);
    await capture(page, 'sets-fallback-' + width);
    await page.keyboard.press('Escape');
    await expect(button).toBeFocused();
  }
  await resize(page, { width: 320, height: 667 });
  await textScale(page, 2);
  await showAll(page);
  await button.click();
  const item = page.getByRole('menuitemradio', { name: /Tiles/ });
  await expect(item).toHaveAttribute('aria-disabled', 'true', { timeout: 1500 });
  await expect(item).toHaveAccessibleName('Tiles Too many sets');
  const bars = page.getByRole('menuitemradio', { name: 'Bars' });
  await page.keyboard.press('ArrowDown');
  await expect(bars).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(item).toBeFocused();
  await expect(item).toHaveCSS('outline-style', 'solid');
  await settleLayout(page);
  await capture(page, 'sets-unavailable');
  for (const key of ['Enter', 'Space', 'click']) {
    if (key === 'click') await item.click({ force: true });
    else await page.keyboard.press(key);
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    await expect(item).toBeFocused();
    await expect(bars).toHaveAttribute('aria-checked', 'true');
  }
  const { inks } = await readInk(page, '[role=menuitemradio][aria-disabled=true] small');
  expect(inks.map((ink) => ink.text)).toEqual(['Too many sets']);
  expect(inks[0].ratio).toBeGreaterThanOrEqual(4.5);
  expect(
    await item.locator('small').evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return range.getClientRects().length;
    }),
  ).toBe(1);
  expect(await item.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
});

test('without Colors, Rarity and finish shares its row with Sets on a wide screen', async ({
  page,
}) => {
  await resize(page, { width: 1920, height: 1080 });
  const summary = sections(12, 500).map((s) =>
    s.title === 'Color identity' ? { ...s, points: [point('U', 500)] } : s,
  );
  await open(page, 12, 500, 9, undefined, { summary });
  const panel = page.locator(scope);
  await panel.locator('[data-section=rarityAndFinish] app-view-menu button').click();
  await page.getByRole('menuitemradio', { name: 'Donut' }).click();
  await expect(panel.locator('[data-section=colors]')).toHaveCount(0);
  await settleLayout(page);
  const sets = (await panel.locator('[data-section=sets]').boundingBox())!;
  const pair = (await panel.locator('[data-section=rarityAndFinish]').boundingBox())!;
  expect(pair.y).toBe(sets.y);
  const host = (await panel.locator('.collection-insights').boundingBox())!;
  const right = await panel
    .locator('.collection-insights')
    .evaluate((e) => parseFloat(getComputedStyle(e).paddingRight));
  expect(pair.x + pair.width).toBeCloseTo(host.x + host.width - right, 0);
  // The wider mana curve spreads its columns over the card.
  const free = await panel.locator('[data-section=manaCurve] .columns').evaluate((e) => {
    const box = e.getBoundingClientRect();
    const last = Array.from(e.querySelectorAll('.sc-vbar-col')).at(-1)!.getBoundingClientRect();
    return box.right - last.right;
  });
  expect(free).toBeLessThan(40);
});

test("Rarity labels stay on one line in the app's own font", async ({ page }) => {
  await open(page);
  const panel = page.locator(scope);
  await showAll(page);
  const pair = panel.locator('.pair');
  await pair.locator('app-view-menu button').click();
  await page.getByRole('menuitemradio', { name: 'Bars', exact: true }).click();
  for (const width of [375, 1280]) {
    await resize(page, { width, height: 800 });
    await settleLayout(page);
    await showAll(page);
    const wrapped = await pair.locator('.sc-label > span').evaluateAll((es) =>
      es
        .filter((e) => {
          const range = document.createRange();
          range.selectNodeContents(e);
          const tops = Array.from(range.getClientRects(), (r) => Math.round(r.top));
          return new Set(tops).size > 1;
        })
        .map((e) => e.textContent!.trim()),
    );
    expect(wrapped, String(width)).toEqual([]);
  }
});

async function capturePanel(page: Page, name: string) {
  if (!process.env['CAPTURE_DIR']) return;
  // The panel scrolls inside the app. Extend only the screenshot canvas after measuring.
  const panel = page.locator(scope);
  const viewport = page.viewportSize()!;
  const size = () => panel.evaluate((el) => [el.clientWidth, el.clientHeight]);
  const before = await size();
  await resize(page, { width: viewport.width, height: before[1] + 500 });
  await settleLayout(page);
  expect(await size()).toEqual(before);
  await capture(page, name, panel);
  await resize(page, viewport);
  await settleLayout(page);
}

test('Multicolor stays on one line at double text size', async ({ page }) => {
  const buckets = [point('U', 12344), point('M', 1)];
  await open(page, 12, 12345, 9, undefined, {
    summary: [{ title: 'Color identity', points: [point('U', 12344), point('UG', 1)], buckets }],
  });
  await textScale(page, 2);
  const label = page.locator(scope + ' .pc-label').filter({ hasText: 'Multicolor' });
  for (const font of ['app', 'DejaVu Sans']) {
    if (font !== 'app')
      await page.addStyleTag({
        content: 'html,body {--font-body:"DejaVu Sans";--font-display:"DejaVu Sans"}',
      });
    for (const width of [320, 375]) {
      await resize(page, { width, height: 667 });
      await settleLayout(page);
      const lines = await label.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return range.getClientRects().length;
      });
      expect
        .soft(await label.evaluate((e) => getComputedStyle(e).fontSize), font + width)
        .toBe('24px');
      const row = label.locator('..');
      expect
        .soft((await row.locator('.pc-count').boundingBox())!.y)
        .toBeGreaterThan((await label.boundingBox())!.y);
      expect.soft(lines, font + ' Multicolor lines at ' + width).toBe(1);
      await noHorizontalScroll(page, font + width);
    }
  }
});

const extraMovers = (
  [
    ['Atraxa, Praetors’ Voice', 'd0d33d52-3d28-4635-b985-51e126289259'],
    ['Krenko, Mob Boss', '824b2d73-2151-4e5e-9f05-8f63e2bdcaa9'],
    ['Meren of Clan Nel Toth', '508b1442-bf2c-4ad6-9bcf-bd894e081ab6'],
    ['Spellstutter Sprite', '3899605d-2203-4ab6-9ff5-69490382eea4'],
    ['Sol Ring', '8ee443cc-e17a-493b-9c93-1f9e141a30e4'],
  ] as const
).map(([label, scryfallId], i) => ({
  label,
  copies: i + 1,
  scryfallId,
  artUri:
    'https://cards.scryfall.io/art_crop/front/' +
    scryfallId[0] +
    '/' +
    scryfallId[1] +
    '/' +
    scryfallId +
    '.jpg',
}));

function viewsFixture(copies: number) {
  const large = copies > 5;
  const labels = [
    'Planeswalker',
    'Creature',
    'Land',
    'Artifact',
    'Enchantment',
    'Instant',
    'Sorcery',
    'Token',
    'Battle',
    'Unknown',
    'Other',
    'Plane',
  ];
  const types = labels
    .slice(0, large ? 12 : copies === 5 ? 8 : copies === 3 ? 4 : 1)
    .map((label, i) => point(label, large ? 11234 - i * 300 : 1));
  const changes = [...artCards, ...extraMovers].slice(0, copies).map((card, i) => ({
    ...card,
    oracleId: '00000000-0000-4000-8000-00000000000' + i,
    copies: large ? card.copies : 1,
    label: !large && i === 2 ? spaced : card.label,
    artUri: copies === 3 && i === 0 ? undefined : card.artUri,
    value: [1234.56, -15.25, 10, -2, 1, 0.8, 0.5, -1, -5, -10][i],
  }));
  const summary: CollectionInsight[] = [
    { title: 'Types', points: types },
    {
      title: 'Movers since added',
      money: true,
      points: [...changes].sort((a, b) => Math.abs(b.value) - Math.abs(a.value)),
      gains: changes.filter((p) => p.value > 0),
      losses: changes.filter((p) => p.value < 0).sort((a, b) => a.value - b.value),
    },
    {
      title: 'Rarity',
      points: large
        ? [point('rare', 3000), point('uncommon', 2345), point('common', 7000)]
        : copies === 3
          ? [point('common', 1), point('rare', 2)]
          : [point('rare', copies)],
    },
    {
      title: 'Finish',
      points:
        copies === 1
          ? [point('Foil', 1)]
          : [point('Etched', 1), point('Nonfoil', copies - 2), point('Foil', 1)],
    },
  ];
  if (large)
    summary.push(...sections(12, copies).filter((s) => !summary.some((a) => a.title === s.title)));

  return { large, summary, types, changes, labels };
}

async function captureSelected(page: Page, card: Locator) {
  if (!process.env['CAPTURE_DIR']) return;
  // Give the selected grid room below the sticky selection strip.
  const viewport = page.viewportSize()!;
  await resize(page, { width: viewport.width, height: Math.max(1000, viewport.height) });
  await settleLayout(page);
  await card.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await settleLayout(page);
  await capture(page, 'selected-type', card);
  await resize(page, viewport);
  await settleLayout(page);
}

async function checkIconTooltip(page: Page, tiles: Locator, touch: boolean | undefined) {
  const rest = await tiles.first().evaluate((e) => {
    const style = getComputedStyle(e);
    const probe = document.createElement('span');
    probe.style.cssText =
      'background:var(--bg-raised);border:1px solid var(--ctl-border);border-radius:var(--ctl-radius)';
    e.append(probe);
    const want = getComputedStyle(probe);
    const equal = [
      style.backgroundColor === want.backgroundColor,
      style.border === want.border,
      style.borderRadius === want.borderRadius,
    ];
    probe.remove();
    return equal;
  });
  expect.soft(rest, 'surface, border, radius').toEqual([true, true, true]);
  const first = tiles.first();
  const tip = first.getByRole('tooltip');
  const dimensions = () =>
    first.evaluate((e) => {
      const sizes = [];
      for (let el: Element | null = e.parentElement; el; el = el.parentElement)
        sizes.push([el.scrollWidth, el.scrollHeight, el.clientWidth, el.clientHeight]);
      return sizes;
    });
  const before = await dimensions();
  if (!touch) {
    await first.hover();
    await expect(tip).toHaveText('Planeswalker, 11,234, 91%');
    expect(await dimensions()).toEqual(before);
    await page.mouse.move(0, 0);
    await expect(tip).toHaveCount(0);
  }
  await first.focus();
  await expect(tip).toHaveText('Planeswalker, 11,234, 91%');
  expect(await dimensions()).toEqual(before);
  await page.keyboard.press('Escape');
  await expect(tip).toHaveCount(0);
}

// Ring beside its key, or numbers under their name: neither drifts across the card.
async function checkDrift(
  panel: Locator,
  width: number,
  scale: number,
  where: string,
): Promise<void> {
  const drift = await panel.locator('app-pie-chart[unit]').evaluateAll((pies) =>
    pies.map((pie) => {
      const ring = pie.querySelector('svg')!.getBoundingClientRect();
      const key = pie.querySelector('.pc-legend')!.getBoundingClientRect();
      return key.top < ring.bottom ? key.left - ring.right : 0;
    }),
  );
  expect.soft(Math.max(0, ...drift), where + ' ring to key').toBeLessThanOrEqual(16);
  if (scale !== 2 || width !== 375) return;
  // Stacked: a tile count starts under its name; a legend count stays in the column there.
  const under = await panel
    .locator('.type-tile, app-pie-chart[unit] .pc-legend-row')
    .evaluateAll((rows) =>
      rows.map((row) => {
        const name = row.querySelector('.pc-label, span')!.getBoundingClientRect();
        const count = row.querySelector('strong')!.getBoundingClientRect();
        if (count.top < name.bottom - 1) return 0;
        return row.classList.contains('type-tile')
          ? Math.abs(count.left - name.left)
          : Math.max(0, count.right - name.left - 100);
      }),
    );
  expect.soft(Math.max(0, ...under), where + ' count under name').toBeLessThan(2);
}

// Ten movers stay compact: art beside at most two lines of name, in one column or two.
async function checkArt(art: Locator, copies: number, width: number, where: string): Promise<void> {
  const pictures = await art.evaluateAll((rows) =>
    rows.map((row) => {
      const img = row.querySelector('.art')!.getBoundingClientRect();
      const title = row.querySelector('strong')!;
      const box = title.getBoundingClientRect();
      return {
        width: img.width,
        height: img.height,
        beside: img.right <= box.left && box.top < img.bottom,
        lines: Math.round(box.height / parseFloat(getComputedStyle(title).lineHeight)),
        full: row.ariaLabel?.startsWith(title.textContent! + ', '),
      };
    }),
  );
  expect
    .soft(
      pictures.filter(
        (p) =>
          !p.beside ||
          p.lines > 2 ||
          !p.full ||
          p.width < 88 ||
          p.width > 100 ||
          p.height < 60 ||
          p.height > 70,
      ),
      where + ' compact art',
    )
    .toEqual([]);
  const columns = await art.evaluateAll(
    (rows) => new Set(rows.map((r) => r.getBoundingClientRect().x)).size,
  );
  const two = await art.first().evaluate((e) => {
    const host = e.closest('app-top-cards')!;
    return host.clientWidth >= 38 * parseFloat(getComputedStyle(host).fontSize);
  });
  expect.soft(columns, where + ' columns').toBe(two && copies > 1 ? 2 : 1);
  if (copies === 12345 && two) {
    const boxes = await art.evaluateAll((rows) =>
      rows.map((row) => row.getBoundingClientRect().toJSON()),
    );
    expect
      .soft(
        boxes.map((b) => b.x),
        where + ' gains then losses',
      )
      .toEqual([...Array(5).fill(boxes[0].x), ...Array(5).fill(boxes[5].x)]);
    expect.soft(boxes[5].y, where).toBe(boxes[0].y);
    if (width === 1920) expect.soft(boxes[5].x - boxes[0].x, where).toBeLessThan(310);
  }
}

// A short landscape screen changes layout when its canvas grows: picture it as seen.
async function captureLandscape(page: Page, card: (key: string) => Locator): Promise<void> {
  if (!process.env['CAPTURE_DIR']) return;
  for (const key of ['movers', 'colors', 'types']) {
    await card(key).evaluate((e) => e.scrollIntoView({ block: 'start' }));
    await settleLayout(page);
    await capture(page, 'landscape-' + key);
  }
}

// The note, where a card has two types, stands under the last tile; each view button fits its word.
async function checkSpacing(
  panel: Locator,
  types: Locator,
  tiles: Locator,
  where: string,
  twoTypes: boolean,
): Promise<void> {
  if (twoTypes) {
    const note = (await types.locator('p').boundingBox())!;
    const last = (await tiles.last().boundingBox())!;
    expect.soft(note.y - last.y - last.height, where + ' note gap').toBeCloseTo(12, 0);
  } else await expect(types.locator('p')).toHaveCount(0);
  const gaps = await panel.locator('app-view-menu .current').evaluateAll((labels) =>
    labels
      .filter((l) => l.getClientRects().length)
      .map((l) => {
        const b = l.closest('button')!;
        const text = document.createRange();
        text.selectNodeContents(l);
        return Math.round(
          b.lastElementChild!.getBoundingClientRect().left -
            text.getBoundingClientRect().right -
            parseFloat(getComputedStyle(b).columnGap),
        );
      }),
  );
  expect.soft(new Set(gaps), where + ' chevrons').toEqual(new Set([0]));
}

// Beside each other, Movers and Value over time make one level row.
async function checkHistoryRow(panel: Locator, where: string): Promise<void> {
  expect
    .soft((await panel.locator('[data-section=movers]').boundingBox())!.height, where + ' movers')
    .toBeLessThanOrEqual(440);
  // The chart grows to the row beside Movers, up to its cap of 34em.
  const history = (await panel.locator('.value-over-time').boundingBox())!;
  const movers = (await panel.locator('[data-section=movers]').boundingBox())!;
  expect.soft(history.height, where + ' history').toBeLessThanOrEqual(443);
  expect
    .soft(history.y + history.height, where + ' row bottom')
    .toBeCloseTo(movers.y + movers.height, 0);
}

// A short legend row keeps one line.
async function checkCommonFits(legends: Locator, where: string): Promise<void> {
  const row = legends.filter({ hasText: 'Common' });
  expect
    .soft((await row.locator('.pc-label').boundingBox())!.y, where + ' Common fits')
    .toBeCloseTo((await row.locator('.pc-count').boundingBox())!.y, 0);
}

async function checkViewSizes(
  panel: Locator,
  pair: Locator,
  art: Locator,
  touch: boolean | undefined,
  copies: number,
  width: number,
  scale: number | undefined,
  where: string,
) {
  const legends = pair.locator('.pc-legend-row');
  const rows = await legends.evaluateAll((es) => es.map((e) => e.getBoundingClientRect().height));
  const legendHeight = touch ? 44 : 28;
  expect.soft(Math.min(...rows), where).toBeGreaterThanOrEqual(legendHeight);
  if (scale === 1 && width >= 744)
    expect.soft(new Set(rows), where + ' legend heights').toEqual(new Set([legendHeight]));
  if (scale === 2)
    expect
      .soft(
        await art
          .first()
          .locator('.change')
          .evaluate((e) => getComputedStyle(e).fontSize),
        where,
      )
      .toBe('26px');
  if (scale !== 1) return;
  if (copies === 3 && width === 320) await checkCommonFits(legends, where);
  if (copies === 12345 && width >= 1280) await checkHistoryRow(panel, where);
  if (copies === 12345 && width === 1920) {
    const rarity = (await pair.boundingBox())!;
    const sets = (await panel.locator('[data-section=sets]').boundingBox())!;
    expect.soft(rarity.width).toBeLessThan(800);
    expect.soft(sets.width).toBeGreaterThan(rarity.width);
    expect.soft(rarity.height).toBe(sets.height);
  }
}

// The widest space between a name and its count in a set of rows.
const apart = (rows: Locator, name: string, count: string) =>
  rows.evaluateAll(
    (es, [name, count]) =>
      Math.max(
        0,
        ...es.map((e) => {
          const range = document.createRange();
          range.selectNodeContents(e.querySelector(name)!);
          return (
            e.querySelector(count)!.getBoundingClientRect().left -
            range.getBoundingClientRect().right
          );
        }),
      ),
    [name, count],
  );

// A name and its count read as one pair, not two far columns.
async function checkPairs(
  panel: Locator,
  tiles: Locator,
  large: boolean,
  copies: number,
  where: string,
): Promise<void> {
  const bad = await tiles.evaluateAll((rows) =>
    rows
      .filter((r) => {
        const label = r.querySelector('span')!,
          count = r.querySelector('strong')!;
        const range = document.createRange();
        range.selectNodeContents(label);
        const b = count.getBoundingClientRect();
        return (
          range.getClientRects().length !== 1 ||
          (Math.abs(b.y - label.getBoundingClientRect().y) > 1 &&
            Math.abs(b.left - label.getBoundingClientRect().left) > 1)
        );
      })
      .map((r) => r.ariaLabel),
  );
  expect.soft(bad, where + ' tile alignment').toEqual([]);
  expect.soft(await apart(tiles, 'span', 'strong'), where + ' tile gap').toBeLessThan(72);
  const columns = await tiles.evaluateAll(
    (es) => new Set(es.map((e) => e.getBoundingClientRect().x)).size,
  );
  if (copies > 1) expect.soft(columns, where + ' tile columns').toBeGreaterThanOrEqual(2);
  const colors = panel.locator('app-pie-chart[unit] .pc-legend-row');
  if (large) await expect(colors).not.toHaveCount(0);
  expect
    .soft(await apart(colors, '.pc-label', '.pc-count'), where + ' legend gap')
    .toBeLessThan(110);
}

for (const count of [3, 123, 1234]) {
  test('Enchantment stays whole beside Land with count ' + count, async ({ page }, info) => {
    await open(page, 12, count + 2, 9, undefined, {
      summary: [{ title: 'Types', points: [point('Enchantment', count), point('Land', 2)] }],
    });
    await showAll(page);
    const types = page.locator('[data-section=types]');
    await types.locator('app-view-menu button').click();
    await page.getByRole('menuitemradio', { name: 'Icons' }).click();
    const tiles = types.locator('.type-tile');
    await expect(tiles).toHaveCount(2);
    for (const font of ['app', 'DejaVu Sans']) {
      if (font !== 'app')
        await page.addStyleTag({
          content: 'html,body {--font-body:"DejaVu Sans";--font-display:"DejaVu Sans"}',
        });
      await sweep(page, {
        widths:
          info.project.name === 'se-375'
            ? [320, 375, { width: 667, height: 375 }]
            : [page.viewportSize()!.width],
        scales: [1, 2],
        height: 800,
        each: async ({ where, scale }) => {
          await showAll(page);
          const boxes = await tiles.evaluateAll((es) =>
            es.map((e) => {
              const range = document.createRange();
              range.selectNodeContents(e.querySelector('span')!);
              return {
                lines: range.getClientRects().length,
                x: e.getBoundingClientRect().x,
                overflow: e.scrollWidth - e.clientWidth,
              };
            }),
          );
          expect
            .soft(
              boxes.map((b) => [b.lines, b.overflow]),
              font + where,
            )
            .toEqual([
              [1, 0],
              [1, 0],
            ]);
          if (scale === 1) expect.soft(boxes[1].x, font + where).toBeGreaterThan(boxes[0].x);
        },
      });
    }
  });
}

for (const copies of [1, 3, 5, 12345]) {
  test('Icons, Donut and Art for ' + copies + ' cards', async ({ page }, info) => {
    test.setTimeout(120000);
    const { large, summary, types, changes, labels } = viewsFixture(copies);
    // A capture run shows the real art; a normal run keeps the offline placeholder.
    if (process.env['CAPTURE_DIR'])
      await page.route('https://cards.scryfall.io/**', (r) => r.continue());
    await open(page, 12, copies, 9, undefined, { summary });
    if (!large) {
      // Single answers have a menu only after a view was saved.
      await page.route('**/api/preferences', (route) =>
        route.request().method() === 'GET'
          ? route.fulfill({
              json: { insightViews: { types: 'bars', rarityAndFinish: 'splitBar' } },
            })
          : route.fallback(),
      );
      await page.reload();
      await page.getByRole('button', { name: 'Insights', exact: true }).click();
    }
    await page.addStyleTag({
      content: 'html,body {--font-body:"DejaVu Sans";--font-display:"DejaVu Sans"}',
    });
    await showAll(page);
    const panel = page.locator(scope);
    const card = (key: string) => panel.locator('[data-section="' + key + '"]');
    const choose = async (key: string, name: string) => {
      const button = card(key).locator('app-view-menu button');
      await button.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await button.click();
      const item = page.getByRole('menuitemradio', { name, exact: true });
      await expect(item).toBeVisible({ timeout: 2000 });
      await item.click();
      await settleLayout(page);
      await expect(button).toBeFocused();
      await expect(button).toHaveAccessibleName(new RegExp(name + '$'));
    };
    const pair = card('rarityAndFinish');
    const legends = pair.locator('.pc-legend-row');
    const tiles = card('types').locator('.type-tile');
    const art = card('movers').locator('app-top-cards li');
    const desktop = info.project.name === 'desktop-1280';
    const layout = {
      widths: desktop
        ? [1280, 768, 1920]
        : info.project.name === 'se-375'
          ? [375, 320, { width: 667, height: 375 }]
          : [page.viewportSize()!.width],
      height: desktop ? 800 : info.project.use.viewport!.height,
      scales: [1, 2] as (1 | 2)[],
    };
    const depth = () =>
      pair.evaluate(
        (el) =>
          el.lastElementChild!.getBoundingClientRect().bottom -
          el.querySelector('header')!.getBoundingClientRect().bottom,
      );
    const split = new Map<string, number>();
    await sweep(page, {
      ...layout,
      each: async ({ where }) => {
        await showAll(page);
        split.set(where, await depth());
      },
    });
    await textScale(page, 1);
    await resize(page, info.project.use.viewport!);
    await settleLayout(page);
    await showAll(page);
    const defaults = await panel
      .locator(
        '[data-section=types] .sc-bar-row, [data-section=rarityAndFinish] .stack [aria-label], .mover',
      )
      .evaluateAll((es) => es.map((e) => e.ariaLabel));
    if (copies === 3 && info.project.name === 'se-375') {
      for (const name of ['Table', 'Art']) {
        await choose('movers', name);
        const button = card('movers').locator('app-view-menu button');
        for (const scale of [1, 2] as const) {
          await textScale(page, scale);
          await settleLayout(page);
          const word = button.getByText(name, { exact: true });
          expect.soft(await word.isVisible(), name + ' visible at ' + scale).toBe(true);
          expect(await button.evaluate((b) => b.scrollWidth <= b.clientWidth)).toBe(true);
        }
        await textScale(page, 1);
        await settleLayout(page);
      }
    } else await choose('movers', 'Art');
    await choose('types', 'Icons');
    await choose('rarityAndFinish', 'Donut');
    await page.mouse.move(0, 0);
    // Art reads losses largest first. The diverging bar chart ends with its largest loss.
    const gains = changes.filter((p) => p.value > 0).length;
    defaults.splice(
      gains,
      changes.length - gains,
      ...defaults.slice(gains, changes.length).reverse(),
    );
    expect
      .soft(
        await panel
          .locator(
            '[data-section=movers] li, .type-tile, [data-section=rarityAndFinish] .pc-legend-row',
          )
          .evaluateAll((es) => es.map((e) => e.ariaLabel)),
      )
      .toEqual(defaults);
    if (info.project.use.forcedColors !== 'active') {
      const { inks, unread } = await readInk(
        page,
        '[data-section=movers] app-top-cards, .type-grid, [data-section=rarityAndFinish] app-pie-chart',
      );
      expect(unread).toEqual([]);
      expect(inks.length).toBeGreaterThan(types.length);
      expect(inks.filter((i) => i.ratio < 4.5)).toEqual([]);
    }
    await expect(tiles).toHaveCount(types.length);
    await expect(art).toHaveCount(changes.length);
    await expect(art.first().locator('strong')).toHaveText('Rhystic Study');
    expect
      .soft(await art.first().locator('.price').innerText())
      .toContain(large ? '2 copies' : '1 copy');
    await expect(art.first().locator('.price')).toContainText('↑ +$1,234.56');
    if (copies > 1)
      expect.soft(await art.locator('.loss').first().textContent()).toContain('↓ −$15.25');
    await expect(pair.locator('svg')).toHaveCount(2);
    if (copies === 1) await expect(pair.locator('circle[stroke-dasharray="100 0"]')).toHaveCount(2);
    const system = await page.evaluate(() => {
      const probe = document.createElement('span');
      probe.style.cssText = 'forced-color-adjust:none;color:CanvasText;background:Highlight';
      document.body.append(probe);
      const { color, backgroundColor } = getComputedStyle(probe);
      probe.remove();
      return { ink: color, selected: backgroundColor };
    });
    if (info.project.name === 'forced-colors') {
      await expect(pair.locator('circle').first()).toHaveCSS('stroke', system.ink);
      await expect(pair.locator('.pc-dot').first()).toHaveCSS('background-color', system.ink);
    }
    await sweep(page, {
      ...layout,
      each: async ({ width, where, scale }) => {
        await showAll(page);
        await noHorizontalScroll(page, where);
        for (const target of [
          '[data-section=movers] app-top-cards',
          '.type-grid',
          '[data-section=rarityAndFinish]',
        ]) {
          await noCutText(page, target, { where });
          await noOverlappingText(page, target, { where });
          if (scale === 1) await noSmallText(page, target, { where });
        }
        const sizes = await tiles.evaluateAll((es) =>
          es.map((e) => [
            e.clientWidth,
            e.getBoundingClientRect().height,
            getComputedStyle(e.querySelector('i')!, '::before').content,
          ]),
        );
        expect(new Set(sizes.map((s) => s.slice(0, 2).join())).size, where).toBe(1);
        expect(sizes[0][1], where).toBeGreaterThanOrEqual(
          ctlHeight(info.project.use.hasTouch, width),
        );
        expect(sizes.map((s) => s[2])).not.toContain('none');
        const rings = await pair
          .locator('svg')
          .evaluateAll((es) => es.map((e) => e.getBoundingClientRect().toJSON()));
        expect(rings[0].width).toBe(rings[1].width);
        expect(rings[0].width).toBeGreaterThan(60);
        expect(await depth(), where).toBeLessThanOrEqual(split.get(where)! + rings[0].height);
        await checkViewSizes(
          panel,
          pair,
          art,
          info.project.use.hasTouch,
          copies,
          width,
          scale,
          where,
        );
        expect(
          await pair.locator('.pc-count,.pc-pct').evaluateAll((es) =>
            es
              .filter((e) => {
                const range = document.createRange();
                range.selectNodeContents(e);
                return range.getClientRects().length !== 1;
              })
              .map((e) => e.textContent),
          ),
          where,
        ).toEqual([]);
        const keys = await pair
          .locator('.pc-legend')
          .evaluateAll((es) => es.map((e) => e.getBoundingClientRect().toJSON()));
        if (rings[0].y === rings[1].y) expect(keys[0].y).toBe(keys[1].y);
        for (const [i, key] of keys.entries()) {
          expect(
            Math.max(key.left - rings[i].right, key.top - rings[i].bottom),
            where,
          ).toBeLessThanOrEqual(16);
        }
        await checkDrift(panel, width, scale ?? 1, where);
        if (scale === 1) {
          await checkArt(art, copies, width, where);
          if (width >= 1280) {
            const gap = rings[1].left - keys[0].right;
            expect
              .soft(rings[0].left, where + ' left edge')
              .toBe((await pair.locator('header').boundingBox())!.x);
            expect.soft(gap, where + ' donut gap').toBeGreaterThanOrEqual(32);
            expect.soft(gap, where + ' donut gap').toBeLessThanOrEqual(48);
          }
          await checkPairs(panel, tiles, large, copies, where);
          // One card has one type here: nothing is counted twice.
          await checkSpacing(panel, card('types'), tiles, where, copies > 1);
        }
        if (
          (large && width !== 667 && (scale === 1 || width === 375)) ||
          (copies === 1 && width === 375 && scale === 1)
        )
          await capturePanel(page, 'views-' + copies + '-' + width + '-' + scale);
        if (large && width === 667 && scale === 1) await captureLandscape(page, card);
      },
    });
    await textScale(page, 1);
    await resize(page, info.project.use.viewport!);
    await settleLayout(page);
    await showAll(page);
    await art.first().press('ArrowLeft');
    await expect(art.last()).toBeFocused();
    await expect(art.last()).toHaveCSS('outline-style', 'solid');
    if (large && info.project.name !== 'forced-colors')
      await checkIconTooltip(page, tiles, info.project.use.hasTouch);
    await tiles.first().press('Enter');
    await expect(tiles.first()).toHaveAttribute('aria-pressed', 'true');
    await expect(tiles.first()).toHaveCSS('outline-style', 'solid');
    if (large) {
      await page.mouse.move(0, 0);
      await settleLayout(page);
      const looks = await tiles.evaluateAll((es) =>
        es.map((e) => {
          const css = getComputedStyle(e);
          return [css.backgroundColor, css.border, getComputedStyle(e.querySelector('i')!).opacity];
        }),
      );
      expect.soft(looks[labels.indexOf('Unknown')], 'Unknown matches unselected').toEqual(looks[1]);
      if (info.project.name !== 'forced-colors') {
        expect.soft(looks[0][0]).not.toBe(looks[1][0]);
        await captureSelected(page, card('types'));
      }
    }
    await choose('types', 'Bars');
    await expect(card('types').locator('.sc-bar-row').first()).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await legends.first().press('Space');
    await expect(legends.first()).toHaveAttribute('aria-pressed', 'true');
    await expect(pair.locator('circle').first()).toHaveCSS('stroke-width', '30px');
    if (info.project.name === 'forced-colors')
      await expect(pair.locator('circle').first()).toHaveCSS('stroke', system.selected);
    await pair.locator('circle').last().dispatchEvent('click');
    await expect(legends.last()).toBeFocused();
    await choose('rarityAndFinish', 'Split bar');
    await expect(pair.locator('.stack .chart-selected')).toHaveCount(2);
  });
}

test('Movers Art keeps half the row in a compact panel', async ({ page }, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name));
  await open(page, 12, 500, 9, undefined, {
    wishlist: true,
    summary: [
      // One type for every copy gives the summary sentence, which a compact panel needs.
      { title: 'Types', points: [point('Creature', 500)] },
      // Four cards: the most a compact panel holds, so they share one row.
      { title: 'Mana curve', points: [point('1', 300), point('2', 200)] },
      { title: 'Most valuable', money: true, points: artCards },
      { title: 'Acquisitions', points: [point('2026-05', 300), point('2026-06', 200)] },
      { title: 'Movers since added', money: true, gains: artCards, losses: [] },
    ],
  });
  await page.route('**/api/preferences', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: { insightViews: { movers: 'art' } } })
      : route.fallback(),
  );
  await page.reload();
  await page.getByRole('button', { name: 'Insights', exact: true }).click();
  const panel = page.locator(scope);
  await expect(panel.locator('.collection-insights')).toHaveClass(/compact/);
  await showAll(page);
  const movers = panel.locator('[data-section="movers"]');
  await expect(movers.locator('app-top-cards li').first()).toBeVisible();
  await settleLayout(page);
  const { card, row, gap } = await movers.evaluate((el) => {
    const section = el.closest('section')!;
    const style = getComputedStyle(section);
    return {
      card: el.getBoundingClientRect().width,
      row: section.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
      gap: parseFloat(style.columnGap),
    };
  });
  expect(card, 'Movers card width').toBeGreaterThanOrEqual((row - gap) * 0.48);
});

test('Deck Rarity offers the shared donut and its legend', async ({ page, context }) => {
  await routeFixtures(page);
  await openRoute(page, context, {
    id: 'deck-detail',
    path: '/deck/d0000000-0000-4000-8000-000000000103',
    ready: DECK_READY,
    signedIn: true,
  });
  await openInsights(page);
  const drawer = page.locator('.side-panel');
  await drawer.getByRole('button', { name: 'Rarity view, Split bar' }).click();
  await page.getByRole('menuitemradio', { name: 'Donut' }).click();
  const pie = drawer.locator('[data-section="deckRarity"] app-pie-chart');
  await expect(pie.locator('svg circle')).toHaveCount(1);
  await expect(pie.locator('svg')).toBeVisible();
  await expect(pie.locator('.pc-label').first()).toBeVisible();
  await settleLayout(page);
  await capture(page, 'deck-stats', pie);
});
for (const face of ['system', 'dejavu'] as const)
  test(
    'no table breaks a word or runs its headings together in ' + face,
    async ({ page }, info) => {
      test.skip(!['desktop-1280', 'se-375'].includes(info.project.name));
      test.setTimeout(180000);
      await fonts(page, face);
      await open(page);
      await showAll(page);
      await showTables(page, scope);
      await expect(page.locator(scope + ' app-insight-table table')).not.toHaveCount(0);
      await sweep(page, {
        widths:
          info.project.name === 'se-375'
            ? [320, 360, 375, 390, 412, { width: 667, height: 375 }]
            : [1280, 1920],
        scales: [1, 1.25, 1.5, 1.6, 2],
        each: async ({ where }) => {
          await showAll(page);
          expect.soft(await brokenTableWords(page, scope), where).toEqual([]);
          await noOverlappingText(page, scope + ' app-insight-table', { where });
        },
      });
    },
  );
