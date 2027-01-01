import { FORUM_POST } from './support/forum-post';
import deck from './fixtures/deck-detail.json';
import { ROUTES } from './routes';
import {
  capture,
  ctlHeight,
  expect,
  findCutText,
  fonts,
  openRoute,
  openScreen,
  openDialog,
  settleLayout,
  readInk,
  resize,
  routeFixtures,
  settle,
  sweepFixtures,
  test,
  textScale,
} from './support/kit';

test('deck counts stay on one line with space after the format', async ({ page, context }) => {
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
          gap: a.top >= b.bottom ? a.top - b.bottom : a.left - b.right,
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
  // Both read at 4.5:1; chosen-contrast.spec tells the chosen one from the other by its fill.
  await measure('.ff-sort-btn.is-active');
  await measure('.ff-sort-btn:not(.is-active)');
  const forced = await page.evaluate(() => matchMedia('(forced-colors: active)').matches);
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
    ready: '.card-preview',
  });
  const hint = 'Names or oracle IDs, separated by commas';
  // A phone, upright or on its side, keeps these fields in the Filters sheet (MtgEngine#1195).
  const { width: across, height: down } = page.viewportSize()!;
  const narrow = across < 640 || (down <= 540 && across > down);
  const filters = page.locator('.filters-trigger').first();
  const openSheet = async () => {
    if (!narrow) return;
    await filters.click();
    await settleLayout(page);
  };
  const closeSheet = async () => {
    if (!narrow) return;
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByRole('dialog', { name: 'Filters' })).toBeHidden();
  };
  const fields = narrow ? '.sheet-fields' : '.explore-filters';
  await openSheet();
  await capture(page, 'explore-fields', page.locator(fields).last());
  expect.soft(await page.getByText(hint, { exact: true }).isVisible()).toBe(true);
  for (const label of ['WITH cards', 'WITHOUT cards']) {
    const field = page.getByLabel(label, { exact: true });
    await expect(field).toBeVisible();
    expect
      .soft(
        await field.evaluate(
          (el) =>
            document.getElementById('card-filter-hint')!.getBoundingClientRect().top >=
            el.closest('label')!.getBoundingClientRect().bottom,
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
  expect.soft(await findCutText(page, fields + ':has(#card-filter-hint)')).toEqual([]);
  await closeSheet();
  const button = page.locator('.card-preview').filter({ hasText: "Atraxa, Praetors' Voice" });
  const view = async (mode: string) => {
    await openSheet();
    const trigger = page.getByRole('combobox', { name: /^View:/ });
    await trigger.click();
    const label = mode === 'grid' ? 'Cards' : 'List';
    await page.getByRole('option', { name: label, exact: true }).click();
    await expect(trigger).toHaveText(label);
    await closeSheet();
  };
  await view('grid');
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
      await view(mode);
      const entry = button.locator('..');
      await capture(page, 'explore-no-art-double-' + mode + '-' + size, entry);
      // The grid's face has room for the name. A row's thumbnail shows the icon alone and the
      // name stands beside it (MtgEngine#1114).
      const thumbnail = mode === 'rows';
      await expect(button.locator('b')).toBeVisible({ visible: !thumbnail });
      await expect(button.locator('i.bi')).toBeVisible({ visible: thumbnail });
      const words = entry.locator(thumbnail ? '.entry-info a' : 'b');
      const fits = await words.evaluate((el, thumbnail) => {
        const range = document.createRange();
        const node = el.firstChild!;
        const box = el
          .closest(thumbnail ? '.explore-entry' : '.card-preview')!
          .getBoundingClientRect();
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
      }, thumbnail);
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

// The deck page's filters are the collection's panel, covered as 'binder'.
for (const host of ['home', 'add', 'deck-add', 'forum-post', 'binder']) {
  test('filter proof readable and separate ' + host, async ({ page, context }, info) => {
    await routeFixtures(page);
    const add = host.includes('add');
    const home = host === 'home';
    const forum = host === 'forum-post';
    const binder = host === 'binder';
    await test.step('Open the filter host', async () => {
      if (home) await openRoute(page, context, ROUTES.find((r) => r.id === 'home')!);
      else if (binder || host === 'add') await openScreen(page, context, 'binder');
      else {
        if (!forum)
          await page.route('**/api/decks/' + deck.id, (r) =>
            r.fulfill({
              json: { ...deck, format: 'commander', commanderOracleId: deck.cards[0].oracleId },
            }),
          );
        if (forum) await sweepFixtures(page, 'forum-post');
        await openRoute(
          page,
          context,
          forum
            ? { id: host, path: '/forum/' + FORUM_POST, ready: '.copy-deck-btn', signedIn: true }
            : {
                id: 'deck-detail',
                path: '/deck/' + deck.id,
                ready: '.header-add-btn',
                signedIn: true,
              },
        );
      }
      await fonts(page, 'dejavu');

      if (add)
        await page.locator(host === 'add' ? '.header-actions .add-btn' : '.header-add-btn').click();
    });
    // At 12 px the hint wraps on a narrow phone, and must stay centred with the rest of the header.
    if (home) await expect(page.locator('.search-hint')).toHaveCSS('text-align', 'center');
    const scope = home
      ? 'app-home'
      : add
        ? 'app-card-search-panel.is-open'
        : binder
          ? '.binder-panel'
          : 'app-card-grid-filters';
    const root = page.locator(scope).first();
    const bar = home
      ? root.locator('.search-header .filter-row')
      : add
        ? root.locator('.panel-filters')
        : root;
    const desktop = info.project.name === 'desktop-1280';
    const forced = info.project.name === 'forced-colors';
    for (const width of desktop ? [1280, 1920] : forced ? [375, 1280] : [375, 320]) {
      await resize(page, { width, height: width > 400 ? 800 : 667 });
      for (const scale of [1, 2] as const) {
        await test.step(
          'Reveal filters at ' + width + 'px and ' + scale * 100 + '% text',
          async () => {
            await textScale(page, scale);
            await settleLayout(page);
            if (binder && !(await root.isVisible())) await openDialog(page, 'Filters');
            for (const button of ['.cgf-menu-btn', '.fx-toggle']) {
              const toggle = root.locator(button + '[aria-expanded=false]');
              if (await toggle.isVisible()) await toggle.click();
            }
            await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);
            await settleLayout(page);
            await expect(root.locator('.rarity-badge').first()).toBeVisible({ timeout: 2500 });
          },
        );
        const labels =
          !home && !add
            ? ':is(.text-chip,.rarity-badge,.chip-row-label)'
            : ':is(.text-chip,.rarity-badge,.chip-row-label,.filter-label,.sort-btn,.sort-dir-btn,.clear-btn,.search-hint,app-set-picker .asm-label)';
        await test.step('Check type and row budgets', async () => {
          const stats = await root.evaluate((el, sel) => {
            const visible = (s: string) =>
              Array.from(el.querySelectorAll(s)).filter((e) => e.getClientRects().length);
            const rows = (s: string) => {
              const centers: number[] = [];
              for (const e of visible(s)) {
                const r = e.getBoundingClientRect();
                const y = r.top + r.height / 2;
                if (!centers.some((c) => Math.abs(c - y) < 5)) centers.push(y);
              }
              return centers.length;
            };
            const nodes = visible(sel);
            return {
              min: Math.min(...nodes.map((e) => parseFloat(getComputedStyle(e).fontSize))),
              types: rows('.fx-types button'),
              typeCount: visible('.fx-types button').length,
              line: rows('.rarity-badge,.fx-cmc button,app-set-picker .asm-btn'),
              overflow: visible('.filter-row,.panel-filters,.binder-panel')
                .filter((e) => e.scrollWidth > e.clientWidth + 1)
                .map((e) => e.className),
              rows: rows(
                '.fx-toggle,app-color-mode button:first-of-type,.color-chip,.rarity-badge,.text-chip,.sort-btn,app-set-picker .asm-btn',
              ),
            };
          }, labels);
          const h = (await bar.boundingBox())!.height;

          if ((home || add) && scale === 1 && (width === 375 || width === 1280)) {
            const costs = bar.locator('.fx-cmc button');
            await expect(costs).toHaveCount(8);
            const one = costs.filter({ hasText: /^\s*1\s*$/ });
            await expect(one).toBeVisible();
            await one.scrollIntoViewIfNeeded();
            const size = await one.boundingBox();

            expect.soft(size!.width).toBeGreaterThanOrEqual(24);
            expect.soft(size!.height).toBeGreaterThanOrEqual(24);
            if (width === 375 && info.project.use.hasTouch) {
              const missed = await costs.evaluateAll((buttons) =>
                buttons
                  .filter((b) => {
                    const r = b.getBoundingClientRect();
                    const x = r.left + r.width / 2;
                    const y = r.top + r.height / 2;
                    return [
                      [r.left + 1, y],
                      [r.right - 1, y],
                      [x, r.top + 1],
                      [x, r.bottom - 1],
                    ].some(([px, py]) => !b.contains(document.elementFromPoint(px, py)));
                  })
                  .map((b) => b.textContent),
              );
              expect.soft(missed).toEqual([]);
            }
            if (width === 375) {
              await one.click();
              const clear = bar.locator('.clear-btn');
              await expect(clear).toBeVisible();
              await capture(page, 'filters-active-' + host + '-' + width, bar);
              const labels = await bar.evaluate((el) => {
                const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
                const result = [];
                while (walker.nextNode()) {
                  const node = walker.currentNode;
                  const text = node.textContent?.trim();
                  const parent = node.parentElement!;
                  if (
                    text &&
                    parent.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
                  )
                    result.push({ text, transform: getComputedStyle(parent).textTransform });
                }
                return result;
              });
              expect
                .soft(labels.map((l) => l.text))
                .toEqual(expect.arrayContaining(['Filters', 'CMC', 'Sort']));
              expect.soft(labels.some((l) => l.text.includes('Clear'))).toBe(true);
              expect.soft(labels.filter((l) => l.transform !== 'none')).toEqual([]);
              await clear.click();
              await settleLayout(page);
            }
          }
          info.annotations.push({
            type: 'layout',
            description: JSON.stringify({ host, width, scale, height: h, ...stats }),
          });
          expect.soft(stats.min).toBeGreaterThanOrEqual(12 * scale);
          expect.soft(stats.overflow).toEqual([]);
          // Sentence-case type words keep the phone's chip rows at 12 px.
          if ((home || add) && width === 375) {
            const first = root.locator('.fx-types button').first();
            if (scale === 1) expect.soft(stats.types).toBe(add ? 2 : 3);
            await expect.soft(first).toHaveCSS('text-transform', 'none');
          }
          if (add && width === 1280 && scale === 1) {
            await root.locator('.fx-types button').first().click();
            const clear = root.locator('.clear-btn');
            await expect(clear).toBeVisible();
            expect.soft(await clear.evaluate((e) => getComputedStyle(e).fontSize)).toBe('12px');
            const centers = await root
              .locator('[data-chips^=sort] :is(button,.chip-row-label),.clear-btn')
              .evaluateAll((nodes) =>
                nodes.map((n) => {
                  const r = n.getBoundingClientRect();
                  return r.y + r.height / 2;
                }),
              );
            expect.soft(centers.length).toBeGreaterThan(3);
            expect.soft(Math.max(...centers) - Math.min(...centers)).toBeLessThan(2);
            await capture(page, 'filters-active-' + host + '-' + width, bar);
            await clear.click();
          }
          if (width >= 1280 && scale === 1) {
            if (home) {
              expect.soft(stats.typeCount).toBe(9);
              expect.soft(stats.types).toBe(1);
              expect.soft(stats.rows).toBe(forced ? 4 : 3);
              expect.soft(h).toBeLessThanOrEqual(forced ? 139 : 99);
            }
            if (add && desktop) {
              await expect(bar.locator('.rarity-badge:visible')).toHaveCount(4);
              await expect(bar.locator('app-set-picker .asm-btn')).toBeVisible();
              expect.soft(stats.line).toBe(1);
              expect.soft(stats.rows).toBe(width === 1280 ? 6 : 5);
              expect.soft(h).toBeLessThanOrEqual(width === 1280 ? 278.8 : 230.8);
            }
          }
        });
        await test.step('Check contrast and selection', async () => {
          if (scale === 1 || width <= 375) {
            await capture(
              page,
              'filters-' + info.project.name + '-' + host + '-' + width + '-' + scale,
              home || add || binder ? bar : root.locator('app-filter-facets'),
            );
            if (!forced && scale === 1) {
              const { inks, unread } = await readInk(page, scope + ' ' + labels);
              const ratios = inks.filter((i) => i.what.startsWith('text')).map((i) => i.ratio);
              expect.soft(unread).toEqual([]);
              expect.soft(ratios.length).toBeGreaterThan(0);
              expect.soft(Math.min(...ratios)).toBeGreaterThanOrEqual(4.5);
            }
          }
          if (home && width === 1280 && scale === 1 && !forced) {
            await expect(root.locator('.sort-btn.is-active')).toHaveCSS(
              'color',
              await root.evaluate((e) => {
                const probe = document.createElement('span');
                probe.style.color = 'var(--on-accent)';
                e.append(probe);
                const color = getComputedStyle(probe).color;
                probe.remove();
                return color;
              }),
            );
            if (desktop) {
              const rare = root.locator('.rarity-badge').nth(2);
              await rare.hover();
              await settle(rare);
              const lit = await root.evaluate((e) => {
                const probe = document.createElement('span');
                probe.style.color = 'var(--border-lit)';
                e.append(probe);
                const color = getComputedStyle(probe).color;
                probe.remove();
                return color;
              });
              await expect.soft(rare).toHaveCSS('border-top-color', lit);
              await page.mouse.move(0, 0);
            }
            for (const selector of ['.fx-rarities', '.fx-types', '.fx-colors']) {
              const button = root.locator(selector + ' button').first();
              await button.click();
              await page.mouse.move(0, 0);
              await settle(button);
              const paint = await button.evaluate((e) => {
                const c = getComputedStyle(e);
                const probe = document.createElement('span');
                e.append(probe);
                const token = (name: string) => {
                  probe.style.color = 'var(' + name + ')';
                  return getComputedStyle(probe).color;
                };
                const value = {
                  ink: c.color,
                  edge: c.borderColor,
                  opacity: c.opacity,
                  shadow: c.boxShadow,
                  inkOnAccent: token('--on-accent'),
                  accent: token('--accent'),
                  void: token('--bg-void'),
                };
                probe.remove();
                return value;
              });
              expect.soft(paint.opacity).toBe('1');
              if (selector === '.fx-rarities')
                expect
                  .soft(paint.shadow)
                  .toBe(
                    paint.accent +
                      ' 0px 0px 0px 2px inset, ' +
                      paint.void +
                      ' 0px 0px 0px 3px inset',
                  );
              expect.soft(paint.edge).toBe(paint.accent);
              if (selector === '.fx-types') expect.soft(paint.ink).toBe(paint.inkOnAccent);
              await expect(root.locator('.clear-btn')).toHaveCSS('font-size', '12px');
              await button.click();
              await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);
            }
          }
        });
        await test.step('Check scrolling and chip hit areas', async () => {
          if ((home || add) && width <= 375) {
            const scroller = home ? root.locator('.search-shell') : root;
            const last = bar.locator('button:visible').last();
            await scroller.evaluate((e) => (e.scrollTop = e.scrollHeight));
            await expect.soft(last).toBeInViewport({ ratio: 0.99, timeout: 500 });
            expect.soft(await scroller.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
            await scroller.evaluate((e) => (e.scrollTop = 0));
          }
          // Scroll the open menu itself. Moving the page as well can put the popup behind the pinned deck header.
          const missed = await root.locator('.chip-row button:visible').evaluateAll((nodes) =>
            nodes
              .filter((e) => {
                const menu = e.closest('.cgf-clusters');
                if (menu && menu.scrollHeight > menu.clientHeight) {
                  menu.scrollTop +=
                    e.getBoundingClientRect().top -
                    menu.getBoundingClientRect().top -
                    menu.clientHeight / 2 +
                    e.clientHeight / 2;
                } else e.scrollIntoView({ block: 'center', behavior: 'instant' });
                const r = e.getBoundingClientRect();
                return [
                  [1, r.height / 2],
                  [r.width - 1, r.height / 2],
                  [r.width / 2, 1],
                  [r.width / 2, r.height - 1],
                ].some(([x, y]) => {
                  const hit = document.elementFromPoint(r.x + x, r.y + y)?.closest('button');
                  return hit && hit !== e;
                });
              })
              .map((e) => e.className),
          );
          expect.soft(missed).toEqual([]);
          const menu = root.locator('.cgf-menu-btn[aria-expanded=true]');
          // A covering panel is a dialog over its own button: Close is the way out of it.
          const close = root.getByRole('button', { name: 'Close filters' });
          if (await close.isVisible()) await close.click();
          else if (await menu.isVisible()) await menu.click();
        });
      }
    }
  });
}
