import { ROUTES } from './routes';
import {
  capture,
  ctlHeight,
  expect,
  findCutText,
  fonts,
  openRoute,
  readInk,
  resize,
  routeFixtures,
  settle,
  sweepFixtures,
  test,
  textScale,
} from './support/kit';

test('deck counts stay on one line with space before the format', async ({ page, context }) => {
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  await openRoute(page, context, ROUTES.find((r) => r.id === 'deck')!);
  const tile = page
    .locator('.deck-card')
    .filter({ has: page.locator('.format-badge') })
    .first();
  for (const width of [1280, 200, 320]) {
    if (width === 1280) await resize(page, { width, height: 800 });
    if (width === 200)
      await tile.evaluate((el) => {
        el.style.width = '200px';
        el.querySelector('.card-count')!.textContent = '100 cards';
        el.querySelector('.format-badge')!.textContent = 'standard';
      });
    if (width === 320) {
      await resize(page, { width, height: 667 });
      await textScale(page, 2);
    }
    await expect(tile.locator('.card-count')).toHaveText('100 cards');
    if (width !== 1280) {
      await expect(tile.locator('.format-badge')).toHaveText('standard');
      await expect(tile).toHaveCSS('width', '200px');
    }
    await capture(page, 'count-' + width, tile.locator('.deck-meta'));
    const tiles = width === 1280 ? await page.locator('.deck-card').all() : [tile];
    if (width === 1280) expect(tiles).toHaveLength(2);
    for (const card of tiles) {
      const result = await card.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el.querySelector('.card-count')!);
        const a = range.getBoundingClientRect();
        const b = el.querySelector('.format-badge')!.getBoundingClientRect();
        return {
          lines: range.getClientRects().length,
          gap: b.top >= a.bottom ? b.top - a.bottom : b.left - a.right,
          overflow: el.scrollWidth - el.clientWidth,
          menuDrop:
            el.querySelector('.menu-btn')!.getBoundingClientRect().top -
            el.querySelector('.card-count')!.getBoundingClientRect().bottom,
        };
      });
      // At 200% the badge alone is wider than the room beside the menu.
      if (width !== 320) expect.soft(result.menuDrop).toBeLessThan(0);
      expect.soft(result.lines).toBe(1);
      expect.soft(result.gap).toBeGreaterThanOrEqual(8);
      expect.soft(result.overflow).toBe(0);
    }
  }
});

test('active and hovered community tabs have at least the resting contrast', async ({
  page,
  context,
}) => {
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  await openRoute(page, context, ROUTES.find((r) => r.id === 'forum')!);
  const inactive = '.community-tab:not(.active)';
  const contrast = async (selector: string) => {
    const { inks, unread } = await readInk(page, selector);
    expect(unread).toEqual([]);
    const text = inks.filter((i) => i.what.startsWith('text'));
    expect(text.length).toBeGreaterThan(0);
    return Math.min(...text.map((i) => i.ratio));
  };
  await capture(page, 'community-tabs', page.locator('.community-tabs'));
  const rest = await contrast(inactive);
  expect.soft(rest).toBeGreaterThanOrEqual(4.5);
  expect.soft(await contrast('.community-tab.active')).toBeGreaterThanOrEqual(rest);
  await page.locator(inactive).first().hover();
  await page
    .locator(inactive)
    .first()
    .evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  expect(await contrast(inactive + ':hover')).toBeGreaterThanOrEqual(rest);
});

test('forum sort, Clear and list metadata remain legible', async ({ page, context }) => {
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  await openRoute(page, context, ROUTES.find((r) => r.id === 'forum')!);
  const toggle = page.locator('.ff-menu-btn');
  const touch = !!test.info().project.use.hasTouch;
  const height = ctlHeight(touch, page.viewportSize()!.width);
  const checkPills = async (selector: string, visible: number) => {
    const pills = page.locator(selector);
    await expect(pills.first()).toBeVisible();
    for (const pill of await pills.all()) {
      // The hit area extends beyond the border box that scrollIntoViewIfNeeded checks.
      await pill.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
      const result = await pill.evaluate((el, h) => {
        const r = el.getBoundingClientRect();
        const y = r.top + r.height / 2;
        return {
          height: r.height,
          edges: [y - h / 2 + 0.5, y + h / 2 - 0.5].map((top) =>
            el.contains(document.elementFromPoint(r.left + r.width / 2, top)),
          ),
        };
      }, height);
      expect.soft(result, selector).toEqual({ height: visible, edges: [true, true] });
    }
  };
  if (await toggle.isVisible()) {
    await checkPills('.ff-menu-btn', 32);
    await toggle.click();
  }
  await checkPills('.ff-chip', height === 44 ? 32 : 28);
  if (page.viewportSize()!.width === 1280 && !touch) {
    const [bar, search, colors, formats, sort, view] = await page
      .locator('.forum-filters')
      .evaluate((el) =>
        [
          el,
          ...Array.from(
            el.querySelectorAll(
              '.ff-search-wrap,.ff-colors,.ff-formats,.ff-sort-group,.ff-view-toggle',
            ),
          ),
        ].map((n) => {
          const r = n.getBoundingClientRect();
          return { height: r.height, center: r.top + r.height / 2 };
        }),
      );

    const spare = await page
      .locator('.ff-search-wrap input')
      .evaluate((input: HTMLInputElement) => {
        const style = getComputedStyle(input);
        const ctx = document.createElement('canvas').getContext('2d')!;
        const placeholder = getComputedStyle(input, '::placeholder');
        ctx.font = placeholder.font;
        return (
          input.getBoundingClientRect().width -
          parseFloat(style.borderLeftWidth) -
          parseFloat(style.borderRightWidth) -
          parseFloat(style.paddingLeft) -
          parseFloat(style.paddingRight) -
          ctx.measureText(input.placeholder).width
        );
      });
    expect.soft(spare).toBeGreaterThanOrEqual(0);
    expect.soft(bar.height).toBeLessThanOrEqual(104);
    expect.soft(colors.center).toBe(search.center);
    expect.soft(formats.center).toBe(search.center);
    expect.soft(view.center).toBe(sort.center);
    expect.soft(sort.center).toBeGreaterThan(search.center);
  }
  const measure = async (selector: string) => {
    const elements = page.locator(selector);
    await expect(elements.first()).toBeVisible();
    const sizes = await elements.evaluateAll((nodes) =>
      nodes.map((n) => parseFloat(getComputedStyle(n).fontSize)),
    );
    expect.soft(Math.min(...sizes), selector).toBeGreaterThanOrEqual(12);
    const { inks, unread } = await readInk(page, selector);
    expect(unread).toEqual([]);
    const ratios = inks.filter((i) => i.what.startsWith('text')).map((i) => i.ratio);
    expect(ratios.length, selector).toBeGreaterThan(0);
    const ratio = Math.min(...ratios);
    expect.soft(ratio, selector).toBeGreaterThanOrEqual(4.5);
    return ratio;
  };
  const active = await measure('.ff-sort-btn.is-active');
  const resting = await measure('.ff-sort-btn:not(.is-active)');
  const forced = await page.evaluate(() => matchMedia('(forced-colors: active)').matches);
  if (!forced) expect.soft(active).toBeGreaterThan(resting);
  await page.locator('.ff-chip').first().click();
  await page.mouse.move(0, 0);
  await capture(page, 'forum-filter-options', page.locator('.forum-filters'));

  const buttons = page.locator('.ff-view-btn');
  await expect(buttons).toHaveCount(2);
  for (const button of await buttons.all()) {
    expect.soft(await button.boundingBox()).toMatchObject({ width: height, height });
  }
  expect
    .soft(
      await page
        .locator('.ff-chip')
        .first()
        .evaluate((el) => getComputedStyle(el).borderRadius),
    )
    .toBe('999px');
  expect
    .soft((await page.locator('.ff-formats').boundingBox())!.height)
    .toBeLessThanOrEqual(3 * height + 10);
  if (forced) {
    const highlight = await page.evaluate(() => {
      const probe = document.createElement('span');
      probe.style.cssText =
        'background: Highlight; color: HighlightText; forced-color-adjust: none';
      document.body.append(probe);
      const { backgroundColor, color } = getComputedStyle(probe);
      probe.remove();
      return { backgroundColor, color };
    });
    for (const selector of ['.ff-sort-btn', '.ff-chip', '.ff-view-btn']) {
      const chosen = ':is(.is-active, [aria-pressed="true"])';
      const selected = page.locator(selector + chosen);
      // The chip fades to its pressed colours; read them once the transition has ended.
      await settle(selected);
      const paint = await selected.evaluate((el) => {
        const { backgroundColor, color } = getComputedStyle(el);
        return { backgroundColor, color };
      });
      expect.soft(paint, selector).toEqual(highlight);
      const others = await page
        .locator(selector + ':not(' + chosen + ')')
        .evaluateAll((nodes) => nodes.map((el) => getComputedStyle(el).backgroundColor));
      expect(others.length).toBeGreaterThan(0);
      expect.soft(others, selector).not.toContain(paint.backgroundColor);
    }
  }
  const labels = await page.locator('.ff-sort-btn').evaluateAll((buttons) =>
    buttons.map((button) => {
      const range = document.createRange();
      range.selectNodeContents(button);
      const { left, right, top, bottom } = range.getBoundingClientRect();
      return { left, right, top, bottom };
    }),
  );
  expect(labels).toHaveLength(3);
  for (const [i, label] of labels.slice(1).entries()) {
    const prev = labels[i];
    const gap = label.top === prev.top ? label.left - prev.right : label.top - prev.bottom;
    expect.soft(gap).toBeGreaterThanOrEqual(8);
  }
  if (labels[2].top > labels[1].top) {
    const group = (await page.locator('.ff-sort-group').boundingBox())!;
    expect.soft((labels[2].left + labels[2].right) / 2).toBeCloseTo(group.x + group.width / 2, 0);
  }
  await measure('.ff-clear');
  await page.locator('.ff-clear').click();
  await page.getByTitle('List view').click();
  await capture(page, 'forum-list-row', page.locator('.post-row').first());
  for (const selector of ['.pr-deck-name', '.pr-author', '.pr-badge', '.pr-desc'])
    await measure(selector);
});

test('forum shows the full grid name and list badge at 320px with double text', async ({
  page,
  context,
}) => {
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  await resize(page, { width: 320, height: 667 });
  await openRoute(page, context, ROUTES.find((r) => r.id === 'forum')!);
  await page.locator('.ff-menu-btn').click();
  const formats = page.locator('.ff-formats');
  await capture(page, 'forum-formats-320', formats);
  expect
    .soft((await formats.boundingBox())!.height)
    .toBeLessThanOrEqual(3 * ctlHeight(true, 320) + 10);
  await textScale(page, 2);
  await expect(
    page.locator('.post-deck-name').filter({ hasText: 'Goblin Avalanche' }),
  ).toBeVisible();
  await capture(page, 'forum-double-grid', page.locator('.post-deck-name').last());
  expect.soft(await findCutText(page, '.posts-grid', ['.post-desc'])).toEqual([]);
  await page.getByTitle('List view').click();
  const badge = page.locator('.pr-badge').first();
  await expect(badge).toHaveText(/commander/i);
  await capture(page, 'forum-double-list', page.locator('.post-row').first());
  expect.soft(await findCutText(page, '.pr-author')).toEqual([]);
});

test('Explore explains both card filters and wraps missing art names at double size', async ({
  page,
  context,
}) => {
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  await sweepFixtures(page, 'explore');
  await openRoute(page, context, {
    id: 'explore',
    path: '/community/explore',
    ready: '.card-preview span',
  });
  const hint = 'Names or oracle IDs, separated by commas';
  await capture(page, 'explore-fields', page.locator('.explore-filters').last());
  expect.soft(await page.getByText(hint, { exact: true }).isVisible()).toBe(true);
  for (const label of ['WITH cards', 'WITHOUT cards']) {
    const field = page.getByLabel(label, { exact: true });
    await expect(field).toBeVisible();
    expect
      .soft(
        await field.evaluate(
          (el) =>
            document.getElementById('card-filter-hint')!.getBoundingClientRect().bottom <=
            el.closest('label')!.getBoundingClientRect().top,
        ),
      )
      .toBe(true);
    expect.soft(await field.getAttribute('placeholder')).toBe('Name or ID');
    expect
      .soft(
        await field.evaluate((el) =>
          document.getElementById(el.getAttribute('aria-describedby') ?? '')?.textContent?.trim(),
        ),
      )
      .toBe(hint);
  }
  expect.soft(await findCutText(page, '.explore-filters:has(#card-filter-hint)')).toEqual([]);
  const button = page.locator('.card-preview').filter({ hasText: "Atraxa, Praetors' Voice" });
  const view = page.locator('select:has(option[value=grid])');
  await view.selectOption('grid');
  const card = page.locator('.card-grid .explore-entry').first();
  await capture(page, 'explore-grid-no-art', card);
  expect
    .soft(
      await card.evaluate((el) => {
        const style = getComputedStyle(el);
        return (
          el.getBoundingClientRect().width -
          parseFloat(style.paddingLeft) -
          parseFloat(style.paddingRight) -
          parseFloat(style.borderLeftWidth) -
          parseFloat(style.borderRightWidth)
        );
      }),
    )
    .toBe((await button.boundingBox())!.width);

  await textScale(page, 2);
  const width = page.viewportSize()!.width;
  for (const size of width === 375 ? [375, 320] : [width]) {
    if (size !== width) await resize(page, { width: size, height: 667 });
    for (const mode of ['grid', 'rows']) {
      await view.selectOption(mode);
      await capture(page, 'explore-no-art-double-' + mode + '-' + size, button.locator('..'));
      const fits = await button.evaluate((el) => {
        const range = document.createRange();
        const node = el.querySelector('span')!.firstChild!;
        const box = el.getBoundingClientRect();
        return Array.from(node.textContent!.matchAll(/\S+/g), (m) => {
          range.setStart(node, m.index!);
          range.setEnd(node, m.index! + m[0].length);
          const r = range.getBoundingClientRect();
          return (
            range.getClientRects().length === 1 &&
            r.left >= box.left + 4 &&
            r.right <= box.right - 4 &&
            r.top >= box.top &&
            r.bottom <= box.bottom
          );
        });
      });
      expect.soft(fits, mode + ' ' + size).toEqual([true, true, true]);
    }
  }
});

test('a wrapped format badge sits close under the author in a phone list row', async ({
  page,
  context,
}) => {
  test.skip(page.viewportSize()!.width !== 375, 'the width where fixture-planeswalker wraps');
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  await openRoute(page, context, ROUTES.find((r) => r.id === 'forum')!);
  await page.locator('.ff-menu-btn').click();
  await page.getByTitle('List view').click();
  const row = page.locator('.post-row').nth(1);
  await expect(row).toContainText('fixture-planeswalker');
  await row.scrollIntoViewIfNeeded();
  // One, two and three lines of name: the badge follows the last of them.
  for (const repeat of [0, 1, 2]) {
    const result = await row.evaluate((el, repeat) => {
      const link = el.querySelector('.author-link')!;
      if (repeat) link.textContent = 'an-extraordinarily-long-planeswalker-name-'.repeat(repeat);
      const range = document.createRange();
      range.selectNodeContents(link);
      const name = range.getBoundingClientRect();
      const box = link.getBoundingClientRect();
      const badge = el.querySelector('.pr-badge')!.getBoundingClientRect();
      const x = box.left + box.width / 2;
      return {
        gap: badge.top - name.bottom,
        height: box.height,
        // The whole tap area still belongs to the author link.
        edges: [box.top + 0.5, box.bottom - 0.5].map((y) =>
          link.contains(document.elementFromPoint(x, y)),
        ),
      };
    }, repeat);
    expect(result.gap, 'the badge sits under the name, not on it').toBeGreaterThanOrEqual(0);
    expect(result.gap).toBeLessThanOrEqual(8);
    expect(result.height).toBeGreaterThanOrEqual(24);
    expect(result.edges).toEqual([true, true]);
  }
});

test('the author link in a list row leaves the deck name and description to the row', async ({
  page,
  context,
}) => {
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  await openRoute(page, context, ROUTES.find((r) => r.id === 'forum')!);
  const menu = page.locator('.ff-menu-btn');
  if (await menu.isVisible()) await menu.click();
  await page.getByTitle('List view').click();
  const rows = page.locator('.post-row');
  await expect(rows).toHaveCount(2);
  for (const row of await rows.all()) {
    for (const long of [false, true]) {
      await row.scrollIntoViewIfNeeded();
      const result = await row.evaluate((el, long) => {
        const link = el.querySelector('.author-link')!;
        if (long) link.textContent = 'an-extraordinarily-long-planeswalker-name-'.repeat(2);
        el.scrollIntoView({ block: 'center' });
        const lines = (node: Element) => {
          const range = document.createRange();
          range.selectNodeContents(node);
          return Array.from(range.getClientRects());
        };
        const owner = (x: number, y: number) => {
          const hit = document.elementFromPoint(x, y)!;
          if (hit.closest('.author-link')) return 'author';
          return hit.closest('.post-row') === el ? 'row' : 'other';
        };
        const box = link.getBoundingClientRect();
        const linkX = box.left + box.width / 2;
        // The middle of a line, and the point of it that lies over or under the author link.
        const points = (line: DOMRect, ys: number[]) =>
          [line.left + line.width / 2, Math.min(linkX, line.right - 1)].flatMap((x) =>
            ys.map((y) => owner(x, y)),
          );
        const name = lines(el.querySelector('.pr-deck-name')!).at(-1)!;
        const desc = el.querySelector('.pr-desc');
        const first = desc && lines(desc)[0];
        const own = lines(link)[0];
        return {
          name: points(name, [name.top + name.height / 2, name.bottom - 1]),
          desc: first ? points(first, [first.top + 1, first.top + first.height / 2]) : [],
          own: owner(own.left + own.width / 2, own.top + own.height / 2),
          height: box.height,
          lineHeight: parseFloat(getComputedStyle(link).lineHeight),
          mouse: matchMedia('(hover: hover) and (pointer: fine)').matches,
        };
      }, long);
      expect(result.name, 'deck name').toEqual(result.name.map(() => 'row'));
      expect(result.desc, 'description').toEqual(result.desc.map(() => 'row'));
      expect(result.own).toBe('author');
      // A mouse gets the text lines alone; a finger gets at least 24px (WCAG 2.5.8).
      if (result.mouse) expect(result.height % result.lineHeight).toBeCloseTo(0, 0);
      else expect(result.height).toBeGreaterThanOrEqual(24);
    }
  }
});
