import {
  test,
  expect,
  capture,
  sweep,
  settleLayout,
  noHorizontalScroll,
  noCutText,
  noOverlappingText,
  noSmallText,
} from './support/kit';
import { open, point, showAll, scope, sections } from './support/insights';

for (const copies of [1, 3, 12345]) {
  test('Line and Running total for ' + copies + ' cards', async ({ page }, info) => {
    test.setTimeout(120000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const large = copies > 3;
    const values = large
      ? [1234, 3456, 2900, 2110, 1230, 789, 500, 126]
      : copies === 1
        ? [1]
        : [1, 0, 2];
    const mana = {
      title: 'Mana curve',
      points: values.map((v, i) => point(String(i), v)),
      lands: 1,
    };
    const added = {
      title: 'Acquisitions',
      points: large
        ? sections(12, copies)
            .find((s) => s.title === 'Acquisitions')!
            .points.map((p, i) =>
              point(p.label, [41, 54, 113, 89, 151, 12, 0, 80, 240, 60, 81, 180][i]),
            )
        : [point('2026-06', copies)],
    };
    await open(page, 12, copies, 9, undefined, { summary: [mana, added] });
    await page.addStyleTag({
      content: 'html,body {--font-body:"DejaVu Sans";--font-display:"DejaVu Sans"}',
    });
    const panel = page.locator(scope);
    if (await panel.getByRole('button', { name: /Show all charts/ }).count()) await showAll(page);
    const cards = panel.locator('[data-section]');

    const heights = new Map<string, number[]>();
    const layout = matrix(info.project.name);
    await expect(cards.locator('h3')).toHaveText(['Mana curve', 'Cards added'], { timeout: 3000 });
    await sweep(page, {
      ...layout,
      each: async ({ where }) => {
        heights.set(
          where,
          await cards.evaluateAll((es) =>
            es.map((e) => (e.querySelector('.columns') ? e.getBoundingClientRect().height : 0)),
          ),
        );
      },
    });
    for (const [i, name] of ['Line', 'Running total'].entries()) {
      const button = cards.nth(i).locator('app-view-menu button');
      await button.evaluate((e) => e.scrollIntoView({ block: 'center' }));
      await button.click();
      const item = page.getByRole('menuitemradio', { name, exact: true });
      await expect(item).toBeVisible({ timeout: 2000 });
      await item.click();
      await settleLayout(page);
      await expect(button).toBeFocused();
      await expect(button).toHaveAccessibleName(new RegExp(name + '$'));
    }
    await page.mouse.move(0, 0);
    const lines = panel.locator('app-insight-line');
    await expect(lines).toHaveCount(2);
    await expect(lines.last()).toContainText('Added in the last 12 months');
    await expect(lines.last().locator('.count').last()).toHaveText(
      large ? '1,101' : String(copies),
    );
    await sweep(page, {
      ...layout,
      each: async ({ where, width, scale }) => {
        await noHorizontalScroll(page, where);
        await noCutText(page, 'app-insight-line', { where });
        await noOverlappingText(page, 'app-insight-line', { where });
        if (scale === 1) await noSmallText(page, 'app-insight-line', { where });

        await checkCardSpacing(where);
        const trigger = cards.last().locator('app-view-menu button');
        const label = trigger.locator('span span:visible').filter({ hasText: 'Running total' });
        if (await label.count()) {
          const right = await label.evaluate((e) => {
            const range = document.createRange();
            range.selectNodeContents(e);
            return range.getBoundingClientRect().right;
          });
          expect
            .soft(right + 4, where)
            .toBeLessThanOrEqual((await trigger.locator('.bi-chevron-down').boundingBox())!.x);
        }
        for (const [i, line] of (await lines.all()).entries()) {
          const n = i === 0 ? (copies === 1 ? 1 : 8) : large ? 12 : 1;
          await expect(line.locator('[tabindex]')).toHaveCount(n);
          await expect(line.locator('[tabindex="0"]')).toHaveCount(1);
          await expect(line.locator('.count').last()).toBeVisible();
          const shown = await line
            .locator('.count')
            .evaluateAll((es) =>
              es.flatMap((e, i) => (getComputedStyle(e).visibility === 'visible' ? [i] : [])),
            );
          if (large && width === 320 && scale === 2) expect(shown.length).toBeLessThan(n);
          if (width === 1280 && scale === 1) expect(shown.length).toBe(n);

          expect.soft(shown[0]).toBe(0);
          // ResizeObserver can update the count offsets after the viewport settles.
          const crossed = () =>
            line.evaluate((el) => {
              const poly = el.querySelector('polyline');
              if (!poly) return [];
              const pts = Array.from(poly.points, (p) => p.matrixTransform(poly.getScreenCTM()!));
              return Array.from(el.querySelectorAll('.count')).flatMap((label, i) => {
                if (getComputedStyle(label).visibility === 'hidden') return [];
                const r = label.getBoundingClientRect();
                return pts.slice(1).some((b, j) => {
                  const a = pts[j],
                    left = Math.max(a.x, r.left - 1),
                    right = Math.min(b.x, r.right + 1);
                  const y = (x: number) => a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
                  return (
                    left <= right &&
                    Math.min(y(left), y(right)) <= r.bottom + 1 &&
                    Math.max(y(left), y(right)) >= r.top - 1
                  );
                })
                  ? [i]
                  : [];
              });
            });
          await expect.poll(crossed, { message: where }).toEqual([]);
          const marks = await line.locator('[tabindex]').evaluateAll((es) =>
            es.map((e) => {
              const r = e.getBoundingClientRect();
              const dot = e.querySelector('.dot')!.getBoundingClientRect();
              const count = e.querySelector('.count')!.getBoundingClientRect();
              return {
                left: r.left,
                right: r.right,
                width: r.width,
                dot: dot.width,
                gap: count.width ? dot.top - count.bottom : null,
              };
            }),
          );
          for (const [j, m] of marks.entries()) {
            expect(m.width, where).toBeGreaterThanOrEqual(24);
            expect(m.dot).toBeGreaterThanOrEqual(8);
            if (j) expect(m.left + 0.05).toBeGreaterThanOrEqual(marks[j - 1].right);
            if (m.gap != null) {
              expect(m.gap).toBeGreaterThanOrEqual(4);
              if (n === 1) expect(m.gap).toBeLessThanOrEqual(8);
            }
          }
          if (n > 1) {
            await expect(line.locator('polyline')).toHaveCSS('stroke-width', '2px');
            if (info.project.name === 'forced-colors') {
              await expect(line.locator('polyline')).toHaveCSS('forced-color-adjust', 'none');
              await expect(line.locator('.dot').first()).toHaveCSS('forced-color-adjust', 'none');
            }
          }
        }
        await captureCards(width, scale);
      },
    });
    async function checkCardSpacing(where: string) {
      const dims = await cards.evaluateAll((es) =>
        es.map((e) => {
          const box = e.getBoundingClientRect(),
            plot = e.querySelector('.plot')!.getBoundingClientRect();
          const header = e.querySelector('header')!.getBoundingClientRect();
          const last =
            e.querySelector('.caption') ??
            e.querySelector('p:last-child') ??
            e.querySelector('.axis')!;
          return {
            height: box.height,
            top: plot.top - header.bottom,
            bottom: box.bottom - last.getBoundingClientRect().bottom,
            room: parseFloat(getComputedStyle(e.querySelector('.count')!).lineHeight),
            padding: parseFloat(getComputedStyle(e).paddingBottom),
          };
        }),
      );
      for (const [i, d] of dims.entries()) {
        const before = heights.get(where)![i];
        const note = where + JSON.stringify({ i, before, ...d });
        if (before) expect.soft(Math.abs(before - d.height), note).toBeLessThanOrEqual(1);
        expect.soft(d.top, note).toBeLessThanOrEqual(d.padding + d.room + 12.1);
        expect.soft(d.bottom, note).toBeLessThanOrEqual(d.padding + d.room + 1);
      }
      expect.soft(await cards.locator('app-stats-chart').count()).toBe(0);
    }
    async function captureCards(width: number, scale?: number) {
      if (process.env['CAPTURE_DIR']) {
        // A card taller than the landscape scroller makes Chromium capture
        // the start of the page. Extend only the canvas after measuring.
        const viewport = page.viewportSize()!;
        const extend = viewport.height === 375 && scale === 2;
        const sizes = () =>
          cards.evaluateAll((es) => es.map((e) => [e.clientWidth, e.clientHeight]));
        const before = await sizes();
        if (extend) {
          await page.setViewportSize({ width, height: 540 });
          await settleLayout(page);
          expect(await sizes()).toEqual(before);
        }
        for (const i of [0, 1]) {
          const subject = cards.nth(i);
          await subject.evaluate((e) => e.scrollIntoView({ block: 'center' }));
          await capture(
            page,
            ['mana', 'added'][i] + '-' + copies + '-' + width + '-x' + scale,
            subject,
          );
        }
        if (extend) await page.setViewportSize(viewport);
      }
    }
    const first = lines.first().locator('[tabindex]').first();
    if (!info.project.use.hasTouch) {
      await first.hover();
      await expect(lines.first().getByRole('tooltip')).toBeVisible();
      await noHorizontalScroll(page, 'hover');
      await page.mouse.move(0, 0);
    }
    await first.focus();
    await first.press('ArrowLeft');
    const last = lines.first().locator('[tabindex]').last();
    await expect(last).toBeFocused();
    await expect(lines.first().getByRole('tooltip')).toBeVisible();
    await noHorizontalScroll(page, 'preview');
    await last.press('Enter');
    await expect(last).toHaveAttribute('aria-pressed', 'true');
    await expect(last).toHaveClass(/chart-selected/);
    await expect(last).toHaveCSS('outline-style', 'solid');
    await expect(panel.locator('.chart-strip')).toContainText(
      'Mana value ' + (copies === 1 ? '0' : '7+'),
    );
  });
}

function matrix(project: string) {
  const sizes =
    project === 'desktop-1280'
      ? [1280, 768, 1920]
      : project === 'se-375'
        ? [375, 320, { width: 667, height: 375 }]
        : [375];
  const layout = {
    widths: sizes,
    scales: [1, 2] as (1 | 2)[],
    height: project === 'desktop-1280' ? 800 : 667,
  };
  return layout;
}

test('No cards shows the empty message without charts', async ({ page }, info) => {
  await open(page, 12, 0, 9, undefined, { summary: [] });
  const panel = page.locator(scope);
  await expect(panel.locator('article, app-insight-line, app-stats-chart')).toHaveCount(0);
  await sweep(page, {
    ...matrix(info.project.name),
    each: async ({ where }) => {
      await capture(page, 'empty-' + where, panel);
    },
  });
});

test('The account restores Line and Running total without local preferences', async ({ page }) => {
  await open(page);
  const panel = page.locator(scope);
  if (await panel.getByRole('button', { name: /Show all charts/ }).count()) await showAll(page);
  let saved: object = {};
  let read = false;
  await page.route('**/api/preferences', (route) => {
    const request = route.request();
    if (['PUT', 'PATCH'].includes(request.method())) saved = request.postDataJSON();
    if (request.method() === 'GET') read = true;
    return route.fulfill({ json: saved });
  });
  for (const [title, name] of [
    ['Mana curve', 'Line'],
    ['Cards added', 'Running total'],
  ]) {
    const button = panel
      .locator('article')
      .filter({ hasText: title })
      .locator('app-view-menu button');
    await button.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await button.click();
    await page.getByRole('menuitemradio', { name, exact: true }).click();
  }
  await expect
    .poll(() => saved)
    .toMatchObject({ insightViews: { manaCurve: 'line', cardsAdded: 'runningTotal' } });
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage))
      if (!key.startsWith('auth_')) localStorage.removeItem(key);
  });
  await page.reload();
  await page.getByRole('button', { name: 'Insights', exact: true }).click();
  if (await panel.getByRole('button', { name: /Show all charts/ }).count()) await showAll(page);
  await expect(panel.locator('app-insight-line')).toHaveCount(2);
  expect(read).toBe(true);
});
