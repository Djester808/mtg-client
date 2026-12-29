import { ROUTES } from './routes';
import {
  test,
  expect,
  fonts,
  openRoute,
  routeFixtures,
  sweepFixtures,
  routeCommanderPage,
  COMMANDER_PAGE,
  COMMANDER_ROUTE,
  sweep,
  resize,
  textScale,
  noClippedControls,
  noHorizontalScroll,
  noCutText,
  noOverlappingText,
  findSmallText,
  readInk,
  faintInks,
  settle,
  capture,
} from './support/kit';

test.beforeEach(async ({ page }) => {
  await fonts(page, 'dejavu');
  await routeFixtures(page);
});

test('chart switches share the title row at 375 and fit at 320 with double text', async ({
  page,
  context,
}) => {
  await routeCommanderPage(page);
  await resize(page, { width: 375, height: 667 });
  await openRoute(page, context, COMMANDER_ROUTE);
  const headers = page.locator('.chart-header:has(app-chart-type-toggle)');
  await expect(headers).toHaveCount(3);
  await textScale(page, 1);
  for (const width of [375, 1280]) {
    await resize(page, { width, height: 800 });
    await settle(page);
    await capture(page, 'chart-headings-' + width, page.locator('.charts-section'));
    for (const header of await headers.all()) {
      const sub = (await header.locator('.chart-sub').boundingBox())!;
      const title = header.locator('.chart-title');
      const heading = (await title.boundingBox())!;
      expect.soft(sub.y >= heading.y + heading.height, width + ' subtitle').toBe(width === 375);

      const b = (await header.locator('app-chart-type-toggle').boundingBox())!;
      expect
        .soft(
          Math.min(heading.y + heading.height, b.y + b.height) - Math.max(heading.y, b.y),
          await title.innerText(),
        )
        .toBeGreaterThan(0);
    }
  }
  await resize(page, { width: 320, height: 667 });
  await textScale(page, 2);
  const where = '320 at 200%';
  await noHorizontalScroll(page, where);
  await noCutText(page, '.charts-section', { where });
  await noClippedControls(page, '.charts-section');
});

test('commander text and charts fit at both text sizes', async ({ page, context }, info) => {
  await routeCommanderPage(page, {
    decks: COMMANDER_PAGE.decks.map((d) => ({
      ...d,
      name: d.name + ' and the Army of the Endless Night in the City of Glass',
      tags: [...d.tags, ...Array.from({ length: 12 }, (_, i) => 'Theme ' + i)],
    })),
    profile: { ...COMMANDER_PAGE.profile, oracleText: COMMANDER_PAGE.profile.oracleText.repeat(4) },
  });
  await openRoute(page, context, COMMANDER_ROUTE);
  await page.locator('.ai-suggest-btn').click();
  await expect(page.locator('.suggest-card-reason').first()).toBeVisible();
  await expect(page.locator('.chart-card app-chart-type-toggle')).toHaveCount(3);
  for (const alternate of [false, true]) {
    if (alternate) {
      for (const [name, option, chart] of [
        ['Mana Curve', 'Horizontal bars', '.charts-row .chart-card:first-child .type-dist'],
        ['Card Types', 'Ring chart', '.ring-wrap'],
        ['Popularity History', 'Area chart', '.area-wrap'],
      ]) {
        const group = page.getByRole('radiogroup', { name: name + ' chart type' });
        await group.getByRole('radio', { checked: true }).press('ArrowRight');
        const chosen = group.getByRole('radio', { name: option });
        await expect(chosen).toBeFocused();
        await expect(chosen).toBeChecked();
        await expect(page.locator(chart)).toBeVisible();
      }
    }
    await sweep(page, {
      widths: info.project.use.hasTouch ? [320, 375] : [1280],
      scales: [1, 2],
      each: async ({ where, scale, width }) => {
        await settle(page);
        await capture(
          page,
          ('decks-' + alternate + where).replace(/\W+/g, '-'),
          page.locator('.deck-filters'),
        );
        await noHorizontalScroll(page, where, true);
        const scope = '.commander-detail-page';
        expect.soft(await findSmallText(page, scope)).toEqual([]);
        const { inks } = await readInk(page, scope, {
          pictures: [{ host: '.cd-hero', layer: '.cd-hero-bg', grey: 255 }],
        });
        const labels = inks.filter((i) => i.what.startsWith('text '));
        expect(labels.length).toBeGreaterThan(60);
        expect
          .soft(
            labels.filter((i) => i.px < 12 * scale!),
            where,
          )
          .toEqual([]);
        expect
          .soft(
            await page
              .locator('.suggest-card-reason')
              .first()
              .evaluate((e) => getComputedStyle(e).webkitLineClamp),
          )
          .toBe('none');
        for (const part of ['.charts-section', '.cd-decks-list', '.cd-oracle', '.cd-sort-bar']) {
          await noCutText(page, part, { where });
          await noOverlappingText(page, part, { where });
        }
        const months = page.locator(alternate ? '.area-label:visible' : '.history-label:visible');
        // All twelve with room, every second one on a phone, every third at large text on the
        // narrowest; the latest month in each case.
        const all = await page
          .locator(alternate ? '.area-label' : '.history-label')
          .allTextContents();
        const step = width === 1280 ? 1 : scale === 2 ? 3 : 2;
        expect(await months.allTextContents(), where).toEqual(
          all.filter((_, i) => (all.length - 1 - i) % step === 0),
        );
        for (const row of await page.locator('.deck-filter-row').all()) {
          const label = (await row.locator('.deck-filter-label').boundingBox())!;
          const chips = (await row.locator('.deck-filter-chips').boundingBox())!;
          const box = (await row.boundingBox())!;
          if (scale === 1 && width >= 375)
            expect(chips.x, where).toBeGreaterThan(label.x + label.width);
          if (scale === 2 && width === 320) {
            expect(chips.y, where).toBeGreaterThanOrEqual(label.y + label.height);
            expect(Math.abs(chips.width - box.width), where).toBeLessThan(1);
          }
        }
        if (!alternate) {
          const pads = await page
            .locator('.cd-deck-tag')
            .evaluateAll((es) => es.map((e) => parseFloat(getComputedStyle(e).paddingLeft)));
          expect(Math.min(...pads), where).toBeGreaterThanOrEqual(7);
        }
        if (!alternate) {
          const gaps = await page.locator('.type-label').evaluateAll((rows) =>
            rows.map((row) => {
              const name = row.querySelector('.type-name')!.getBoundingClientRect();
              const count = row.querySelector('.type-count')!.getBoundingClientRect();
              return Math.max(count.left - name.right, count.top - name.bottom);
            }),
          );
          expect(gaps.length).toBeGreaterThan(0);
          expect(Math.min(...gaps)).toBeGreaterThanOrEqual(4);
        }

        for (const [index, card] of (await page.locator('.chart-card').all()).entries())
          await capture(
            page,
            ('chart-' + index + '-' + alternate + where).replace(/\W+/g, '-'),
            card,
          );
        if (!alternate) {
          await expect(page.locator('.history-bar-fill[title]')).toHaveCount(12);
          if (scale === 1 && width >= 375) {
            for (const selector of ['.cd-sort-bar', '.cd-deck-tags', '.cd-deck-meta']) {
              const centers = await page
                .locator(selector)
                .first()
                .evaluate((e) =>
                  Array.from(e.children, (c) => {
                    const r = c.getBoundingClientRect();
                    return r.top + r.height / 2;
                  }),
                );
              expect(centers.length).toBeGreaterThan(1);
              expect(Math.max(...centers) - Math.min(...centers), selector).toBeLessThan(2);
            }
          }
          await capture(
            page,
            ('deck-row-' + where).replace(/\W+/g, '-'),
            page.locator('.cd-deck-card').first(),
          );
          await noOverlappingText(page, '.deck-filter-chips.deck-tag-chips', { where });
          expect(
            await page
              .locator('.deck-chip,.suggest-card-reason')
              .evaluateAll((es) =>
                es.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent),
              ),
          ).toEqual([]);
        }
      },
    });
  }
});

test('deck choices have distinct targets and arrow selection', async ({ page, context }, info) => {
  // The colours under test are the app's own; forced colours are turned on below.
  await page.emulateMedia({ forcedColors: 'none' });
  await routeCommanderPage(page);
  await openRoute(page, context, COMMANDER_ROUTE);
  const chips = page.locator('.deck-chip');
  await expect(chips.first()).toBeVisible();
  for (const group of await page.locator('.deck-filter-chips').all())
    expect(
      new Set(
        await group
          .locator('button')
          .evaluateAll((es) => es.map((e) => e.getBoundingClientRect().top)),
      ).size,
    ).toBe(1);
  const target = info.project.use.hasTouch ? 44 : 36;
  for (const chip of await chips.all()) {
    const box = (await chip.boundingBox())!;
    expect.soft(box.height).toBe(28);
    expect.soft(box.width).toBeGreaterThanOrEqual(target);
    await chip.evaluate((e) => e.scrollIntoView({ block: 'center', inline: 'center' }));
    expect
      .soft(
        await chip.evaluate((e, h) => {
          const r = e.getBoundingClientRect();
          return [-1, 1].every(
            (sign) =>
              document.elementFromPoint(
                r.x + r.width / 2,
                r.y + r.height / 2 + sign * (h / 2 - 1),
              ) === e,
          );
        }, target),
      )
      .toBe(true);
  }
  // A chosen bracket is a tint and needs its own ring. On the accent fill of All and Newest a
  // ring would read as keyboard focus.
  const ring = (name: string) =>
    page.getByRole('radio', { name, exact: true }).evaluate((e) => getComputedStyle(e).boxShadow);
  expect(await ring('All')).toBe('none');
  expect(await ring('Newest')).toBe('none');
  await page.getByRole('radio', { name: 'B2', exact: true }).click();
  await expect.poll(() => ring('B2')).toContain('inset');
  await page.getByRole('radio', { name: 'All', exact: true }).click();
  await page.mouse.move(0, 0);

  for (const name of ['Bracket', 'Sort']) {
    const radios = page.getByRole('radiogroup', { name, exact: true }).getByRole('radio');
    await expect(radios).toHaveCount(name === 'Sort' ? 3 : 5);
    await radios.first().press('ArrowRight');
    await expect(radios.nth(1)).toBeFocused();
    await expect(radios.nth(1)).toBeChecked();
    await expect(radios.first()).not.toBeChecked();
    await expect(radios.first()).toHaveAttribute('tabindex', '-1');
    await expect(radios.nth(1)).toHaveAttribute('tabindex', '0');
    await expect(page.locator('.cd-deck-name')).toHaveText(['Atraxa Bracket 1 Counters']);
  }
  await page.getByRole('radiogroup', { name: 'Bracket' }).getByRole('radio').nth(1).press('Home');
  await expect(page.locator('.cd-deck-name')).toHaveCount(4);
  await expect(page.locator('.cd-deck-name').first()).toHaveText('Atraxa Bracket 1 Counters');
  await page.emulateMedia({ forcedColors: 'active' });
  await settle(page);
  for (const group of await page.getByRole('radiogroup').all()) {
    const fills = await group
      .getByRole('radio')
      .evaluateAll((es) => es.map((e) => getComputedStyle(e).backgroundColor));
    expect(fills[1]).not.toBe(fills[0]);
  }
  const tag = page.locator('.deck-tag-chips button').first();
  for (const state of ['true', 'false']) {
    await tag.click();
    await expect(tag).toHaveAttribute('aria-pressed', state);
  }
  // Chosen looks the same in all three rows.
  await page.emulateMedia({ forcedColors: 'none' });
  await tag.click();
  await page.mouse.move(0, 0);
  const fill = (chip: typeof tag) =>
    chip.evaluate((e) => {
      const style = getComputedStyle(e);
      return [style.backgroundColor, style.color, style.boxShadow].join(' | ');
    });
  const sort = page
    .getByRole('radiogroup', { name: 'Sort', exact: true })
    .getByRole('radio', { checked: true });
  await expect.poll(async () => (await fill(tag)) === (await fill(sort))).toBe(true);
});

test('commander filter captions and totals meet the minimum', async ({ page, context }) => {
  await openRoute(page, context, {
    id: 'commanders',
    path: '/community/commanders',
    ready: '.commander-card',
  });
  const menu = page.locator('.clf-menu-btn');
  if (await menu.isVisible()) await menu.click();
  await expect(page.locator('.clf-label:visible').first()).toBeVisible();
  expect(await findSmallText(page, '.cl-filters')).toEqual([]);
});

test('commander cards and filter bar take no more lines', async ({ page, context, hasTouch }) => {
  // A phone or tablet layout: with a mouse the pips are small and the bar breaks elsewhere.
  test.skip(!hasTouch, 'touch layouts');
  // The longest ordinary card foot: five pips beside a four-digit count.
  await page.route(/\/api\/commanders(\?.*)?$/, (r) =>
    r.fulfill({
      json: ['Atraxa', 'Kenrith', 'Najeela'].map((name, i) => ({
        oracleId: 'five-' + i,
        name,
        imageUri: null,
        colorIdentity: ['W', 'U', 'B', 'R', 'G'],
        manaCost: '{W}{U}{B}{R}{G}',
        deckCount: 1234,
        rank: i + 1,
      })),
    }),
  );
  await fonts(page, 'dejavu');
  for (const [width, height] of [
    [360, 740],
    [375, 667],
    [412, 915],
    [667, 375],
    [915, 412],
  ]) {
    const where = `${width} x ${height}`;
    await page.setViewportSize({ width, height });
    await openRoute(page, context, {
      id: 'commanders',
      path: '/community/commanders',
      ready: '.commander-card',
    });
    await settle(page);
    const box = async (selector: string) => (await page.locator(selector).first().boundingBox())!;
    const middle = async (selector: string) => {
      const b = await box(selector);
      return b.y + b.height / 2;
    };
    if (width <= 412) {
      const count = await box('.deck-count');
      const pips = await page
        .locator('.commander-card')
        .first()
        .locator('.commander-mana > *')
        .evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON() as DOMRect));
      expect(pips).toHaveLength(5);
      for (const pip of pips)
        expect(Math.abs(pip.y + pip.height / 2 - (count.y + count.height / 2)), where).toBeLessThan(
          3,
        );
      expect(pips[0].x - (count.x + count.width), where).toBeGreaterThanOrEqual(4);
      const card = await box('.commander-card');
      expect(pips[4].x + pips[4].width, where).toBeLessThanOrEqual(card.x + card.width);
    } else {
      // Search and colours share the first line; period and the total share the second.
      expect(
        Math.abs((await middle('.clf-colors')) - (await middle('.clf-search-wrap'))),
        where,
      ).toBeLessThan(2);
      expect(
        Math.abs((await middle('.clf-result-count')) - (await middle('.clf-date-group'))),
        where,
      ).toBeLessThan(2);
      const input = page.locator('.clf-search-wrap input');
      const em = await input.evaluate((e) =>
        parseFloat(getComputedStyle(e.closest('.clf-search-wrap')!).fontSize),
      );
      expect((await box('.clf-search-wrap')).width, where).toBeGreaterThanOrEqual(10 * em);
      // The placeholder's text against the input's content box (search-field-room.spec.ts).
      const cut = await input.evaluate((e: HTMLInputElement) => {
        const style = getComputedStyle(e);
        const px = (v: string) => parseFloat(v) || 0;
        const canvas = document.createElement('canvas').getContext('2d')!;
        canvas.font = `400 ${style.fontSize} ${style.fontFamily}`;
        return (
          canvas.measureText(e.placeholder).width -
          (e.getBoundingClientRect().width -
            px(style.borderLeftWidth) -
            px(style.borderRightWidth) -
            px(style.paddingLeft) -
            px(style.paddingRight))
        );
      });
      expect(cut, where).toBeLessThanOrEqual(0);
    }
  }
});

test('all six avatar tints support the initial', async ({ page, context }) => {
  // Forced colours paint every avatar in the system pair, by design.
  await page.emulateMedia({ forcedColors: 'none' });
  const names = ['gisa', 'atraxa', 'bruna', 'kaalia', 'dovin', 'hazezon'];
  await page.route(/\/api\/users(\?.*)?$/, (r) =>
    r.fulfill({
      json: names.map((username) => ({
        username,
        deckCount: 1,
        commentCount: 1,
        joinedAt: '2025-01-01',
      })),
    }),
  );
  await openRoute(page, context, { id: 'players', path: '/community/players', ready: '.pl-card' });
  const initials = page.locator('.pl-card .ua-initial');
  await expect(initials).toHaveCount(6);
  expect(
    new Set(await initials.evaluateAll((es) => es.map((e) => getComputedStyle(e).backgroundColor)))
      .size,
  ).toBe(6);
  const { inks } = await readInk(page, 'body');
  const letters = inks.filter((i) => i.what.includes('ua-initial'));
  expect(letters).toHaveLength(6);
  expect(faintInks(letters)).toEqual([]);
  expect(Math.min(...letters.map((i) => i.ratio))).toBeGreaterThanOrEqual(4.5);
});

test('profile tabs keep their counts on narrow screens', async ({ page, context }) => {
  await sweepFixtures(page, 'profile');
  await openRoute(page, context, {
    id: 'profile',
    path: '/u/other-player',
    ready: '.up-tabs',
    signedIn: true,
  });
  await page.setViewportSize({ width: 320, height: 667 });
  await textScale(page, 2);
  await noHorizontalScroll(page, 'tabs', true);
  await capture(page, 'profile-tabs-large', page.locator('.up-tabs'));
  await noCutText(page, '.up-tabs', { where: 'tabs' });
  await expect(page.locator('.up-tab')).toHaveCount(2);
  for (const tab of await page.locator('.up-tab').all())
    expect((await tab.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

test('period fits beside its caption without growing the filter bar', async ({
  page,
  context,
  hasTouch,
}) => {
  await openRoute(page, context, {
    id: 'commanders',
    path: '/community/commanders',
    ready: '.commander-card',
  });
  const group = page.locator('.clf-date-group');
  for (const filtered of [false, true]) {
    await sweep(page, {
      widths: [
        320,
        360,
        { width: 375, height: 667 },
        412,
        { width: 667, height: 375 },
        744,
        { width: 1280, height: 800 },
        1920,
      ],
      scales: [1, 2],
      each: async ({ width, scale, where }) => {
        if (scale === 2 && width > 412) return;
        const menu = page.locator('.clf-menu-btn');
        if ((await menu.isVisible()) && (await menu.getAttribute('aria-expanded')) === 'false')
          await menu.click();
        const bar = page.locator('.cl-filters');
        if (filtered) await expect(bar.locator('.clf-clear')).toBeVisible();
        const button = (await group.getByRole('radio').first().boundingBox())!;
        expect.soft(button.height, where).toBeGreaterThanOrEqual(hasTouch || width < 640 ? 44 : 36);
        await expect(bar.locator('.clf-color-btn')).toHaveCount(6);
        if (scale === 1 && width >= 667) {
          const rows = await bar
            .locator('.clf-search-wrap,.clf-color-btn,.clf-date-group,.clf-clear,.clf-result-count')
            .evaluateAll((elements) => {
              const centers = elements.map((el) => {
                const r = el.getBoundingClientRect();
                return r.y + r.height / 2;
              });
              return centers.filter((y, i) =>
                centers.slice(0, i).every((other) => Math.abs(y - other) > 2),
              ).length;
            });
          expect.soft(rows, where).toBe(width >= 1280 ? 1 : 2);
          expect
            .soft((await bar.boundingBox())!.height, where)
            .toBeLessThanOrEqual(width >= 1280 ? (hasTouch ? 72 : 64) : hasTouch ? 126 : 98);
        }
        if (scale === 1 && width >= 360 && width <= 412) {
          const label = (await bar.getByText('Period', { exact: true }).boundingBox())!;
          expect
            .soft(Math.abs(label.y + label.height / 2 - button.y - button.height / 2), where)
            .toBeLessThan(2);
        }
        if ([320, 375, 667, 1280].includes(width))
          await capture(page, 'period-' + width + '-' + scale + '-' + filtered, bar);
        await noHorizontalScroll(page, where, true);
        // Past 100% text the placeholder may end in an ellipsis (search-field-room.spec.ts).
        await noCutText(page, '.cl-filters', {
          where,
          skip: scale === 1 ? [] : ['.clf-search-wrap input'],
        });
      },
    });
    if (!filtered) {
      await group.getByRole('radio').nth(1).click();
      await page.locator('.clf-color-btn').first().click();
    }
  }
});

for (const [id, prefix] of [
  ['commanders', 'clf'],
  ['forum', 'ff'],
]) {
  test(id + ' filter circles and Clear', async ({ page, context, hasTouch }) => {
    await openRoute(page, context, ROUTES.find((r) => r.id === id)!);
    const menu = page.locator('.' + prefix + '-menu-btn');
    const buttons = page.locator('.' + prefix + '-color-btn');
    if (await menu.isVisible()) await menu.click();
    await buttons.first().click();
    await page.mouse.move(0, 0);
    const clear = page.locator('.' + prefix + '-clear');
    await expect(clear).toBeVisible();
    await settle(page);
    await expect.soft(clear).toHaveCSS('font-family', /DejaVu Sans/, { timeout: 300 });
    if (hasTouch) expect.soft((await clear.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    if (!(await page.evaluate(() => matchMedia('(forced-colors: active)').matches))) {
      const { inks } = await readInk(page, '.' + prefix + '-clear');
      expect.soft(inks.length).toBeGreaterThan(0);
      expect.soft(faintInks(inks)).toEqual([]);
    }
    // Expanded bar heights at 100% with DejaVu Sans. Allow room for Clear at control height.
    const limits =
      id === 'forum'
        ? { touch: [616, 472, 472, 168], mouse: [551, 456, 456, 102] }
        : { touch: [384, 313, 313, 66], mouse: [320, 297, 297, 58] };
    const heights = hasTouch ? limits.touch : limits.mouse;
    for (const [index, width] of [320, 360, 375, 1280].entries()) {
      await resize(page, { width, height: 800 });
      if ((await menu.isVisible()) && !(await buttons.first().isVisible())) await menu.click();
      for (const scale of [1, 2] as const) {
        await textScale(page, scale);
        await settle(page);
        const pips = buttons.locator('.ms');
        await expect(pips).toHaveCount(6);
        const boxes = await pips.evaluateAll((es) =>
          es.map((e) => {
            const r = e.getBoundingClientRect();
            // The hovered symbol scales around its centre. Count rows by the button layout.
            return [r.width, r.height, e.parentElement!.offsetTop];
          }),
        );
        expect
          .soft(
            boxes.filter(([w, h]) => w <= 0 || Math.abs(w - h) > 0.5),
            width + ' x ' + scale,
          )
          .toEqual([]);
        const rows = new Set(boxes.map((b) => b[2])).size;
        expect
          .soft(rows, id + ' ' + width + ' x ' + scale)
          .toBeLessThanOrEqual(width === 320 && hasTouch ? 2 : 1);
        const bar = page.locator(id === 'forum' ? '.forum-filters' : '.cl-filters');
        if (scale === 1) {
          expect
            .soft((await bar.boundingBox())!.height, id + ' ' + width)
            .toBeLessThanOrEqual(heights[index]);
        }
        await capture(page, id + '-filters-' + width + '-' + scale, bar);
      }
    }
  });
}
for (const action of ['Report', 'Block']) {
  test('profile dialog ' + action + ' escapes containment', async ({ page, context }) => {
    await sweepFixtures(page, 'profile');
    await openRoute(page, context, {
      id: 'profile',
      path: '/u/other-player',
      ready: '.up-menu .content-menu-btn',
      signedIn: true,
    });
    await page.locator('.up-menu .content-menu-btn').click();
    await page.getByRole('menuitem', { name: new RegExp('^' + action) }).click();
    const dialog = page.getByRole(action === 'Block' ? 'alertdialog' : 'dialog');
    await expect(dialog).toBeVisible();
    // The dialogs move to body on init. Check their original host as well.
    for (const target of [dialog, page.locator('.up-menu')])
      expect(
        await target.evaluate((el) => {
          const traps = [];
          for (let p = el.parentElement; p; p = p.parentElement)
            if (getComputedStyle(p).containerType !== 'normal') traps.push(p.className);
          return traps;
        }),
      ).toEqual([]);
  });
}

test('forced chart fills in both views', async ({ page, context }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await routeCommanderPage(page);
  await openRoute(page, context, COMMANDER_ROUTE);
  await expect(page.locator('.chart-card app-chart-type-toggle')).toHaveCount(3);
  for (const alternate of [false, true]) {
    if (alternate)
      for (const group of await page.locator('.chart-card app-chart-type-toggle').all())
        await group.getByRole('radio', { checked: true }).press('ArrowRight');
    await settle(page);
    const ink = await page.evaluate(() => {
      if (!matchMedia('(forced-colors: active)').matches)
        throw new Error('Forced colours inactive');
      const probe = document.createElement('div');
      probe.style.color = 'CanvasText';
      document.body.append(probe);
      const value = getComputedStyle(probe).color;
      probe.remove();
      return value;
    });
    for (const sel of alternate
      ? ['.type-bar-fill']
      : ['.bar-fill', '.type-bar-fill', '.history-bar-fill']) {
      const bars = page.locator(sel + ':visible');
      expect(await bars.count()).toBeGreaterThan(0);
      expect
        .soft(
          await bars.evaluateAll((es) => [
            ...new Set(es.map((e) => getComputedStyle(e).backgroundColor)),
          ]),
          sel,
        )
        .toEqual([ink]);
    }
    if (alternate) {
      await expect
        .soft(page.locator('.area-svg path[stroke]'))
        .toHaveCSS('stroke', ink, { timeout: 500 });
      const ring = page.locator('.ring');
      await expect.soft(ring).toHaveCSS('background-image', /conic-gradient/, { timeout: 500 });
      const dots = await page
        .locator('.ring-dot')
        .evaluateAll((es) => es.map((e) => getComputedStyle(e).backgroundColor));
      expect.soft(new Set(dots).size).toBeGreaterThan(1);
      const gradient = await ring.evaluate((e) => getComputedStyle(e).backgroundImage);
      for (const color of dots) expect.soft(gradient).toContain(color);
    }
    for (const [i, chart] of (
      await page.locator('.chart-card:has(app-chart-type-toggle)').all()
    ).entries()) {
      await chart.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await capture(page, 'forced-chart-' + i + '-' + alternate, chart);
    }
  }
});
