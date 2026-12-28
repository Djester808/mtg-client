import {
  test,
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
} from './support/kit';
import { artCards, spaced, open, scope, sections, point, showAll } from './support/insights';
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
    if ((await card.getAttribute('data-section')) === 'movers') {
      // The compact icon gains a label, anchored to the same right edge.
      expect(after.x + after.width).toBe(before!.x + before!.width);
      expect(after.y).toBe(before!.y);
      expect(after.height).toBe(before!.height);
      await expect(button.getByText('Table', { exact: true })).toBeVisible();
    } else expect(after).toEqual(before);
    expect
      .soft(
        await button.evaluate((el) => {
          const label = Array.from(el.querySelectorAll('span span')).find(
            (span) => getComputedStyle(span).visibility === 'visible',
          )!;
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
        const text = Array.from(b.querySelectorAll('span span')).find(
          (s) => getComputedStyle(s).visibility === 'visible',
        )!;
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

async function capturePanel(page: import('@playwright/test').Page, name: string) {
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
      expect.soft(lines, font + ' Multicolor lines at ' + width).toBe(1);
      await noHorizontalScroll(page, font + width);
    }
  }
});

for (const copies of [1, 3, 12345]) {
  test('Icons, Donut and Art for ' + copies + ' cards', async ({ page }, info) => {
    test.setTimeout(120000);
    const large = copies > 3;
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
      .slice(0, large ? 12 : copies === 3 ? 4 : 1)
      .map((label, i) => point(label, large ? 3456 - i * 300 : 1));
    const changes = artCards.slice(0, Math.min(copies, 5)).map((card, i) => ({
      ...card,
      oracleId: card.scryfallId,
      copies: 1,
      label: i === 2 ? spaced : card.label,
      artUri: i === 0 ? undefined : card.artUri,
      value: [1234.56, -15.25, 10, -2, 1][i],
    }));
    const summary: { title: string; points: ReturnType<typeof point>[]; money?: boolean }[] = [
      { title: 'Types', points: types },
      { title: 'Movers since added', money: true, points: changes },
      {
        title: 'Rarity',
        points: large
          ? [point('rare', 3000), point('uncommon', 2345), point('common', 7000)]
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
      summary.push(
        ...sections(12, copies).filter((s) => !summary.some((a) => a.title === s.title)),
      );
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
      height: desktop ? 800 : 667,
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
      const list = (await card('movers').locator('ol').boundingBox())!;
      const last = (await art.last().locator('.art').boundingBox())!;
      expect((await art.last().boundingBox())!.width).toBe(list.width);
      expect.soft(last.width, 'last picture spans list').toBe(list.width);
      expect
        .soft(last.height, 'equal picture heights')
        .toBe((await art.first().locator('.art').boundingBox())!.height);
    } else await choose('movers', 'Art');
    await choose('types', 'Icons');
    await choose('rarityAndFinish', 'Donut');
    await page.mouse.move(0, 0);
    expect(
      await panel
        .locator(
          '[data-section=movers] li, .type-tile, [data-section=rarityAndFinish] .pc-legend-row',
        )
        .evaluateAll((es) => es.map((e) => e.ariaLabel)),
    ).toEqual(defaults);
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
    await expect(art.first().locator('.price')).toHaveText('↑ +$1,234.56');
    if (copies > 1) await expect(art.last().locator('.price')).toHaveText('↓ −$15.25');
    await expect(pair.locator('svg')).toHaveCount(2);
    if (copies === 1) await expect(pair.locator('circle[stroke-dasharray="100 0"]')).toHaveCount(2);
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
        const rows = await legends.evaluateAll((es) =>
          es.map((e) => e.getBoundingClientRect().height),
        );
        expect(Math.min(...rows), where).toBeGreaterThanOrEqual(
          ctlHeight(info.project.use.hasTouch, width),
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
        if (large && (width === 375 || width === 1280))
          await capturePanel(page, 'views-' + width + '-' + scale);
      },
    });
    await textScale(page, 1);
    await art.first().press('ArrowLeft');
    await expect(art.last()).toBeFocused();
    await expect(art.last()).toHaveCSS('outline-style', 'solid');
    await tiles.first().press('Enter');
    await expect(tiles.first()).toHaveAttribute('aria-pressed', 'true');
    await expect(tiles.first()).toHaveCSS('outline-style', 'solid');
    await choose('types', 'Bars');
    await expect(card('types').locator('.sc-bar-row').first()).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await legends.first().press('Space');
    await expect(legends.first()).toHaveAttribute('aria-pressed', 'true');
    await expect(pair.locator('circle').first()).toHaveCSS('stroke-width', '30px');
    await pair.locator('circle').last().dispatchEvent('click');
    await expect(legends.last()).toBeFocused();
    await choose('rarityAndFinish', 'Split bar');
    await expect(pair.locator('.stack .chart-selected')).toHaveCount(2);
  });
}
