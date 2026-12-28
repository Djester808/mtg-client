import {
  capture,
  ctlHeight,
  expect,
  faintInks,
  fonts,
  noHorizontalScroll,
  noSmallText,
  openRoute,
  readInk,
  settle,
  sweep,
  test,
  tokenDump,
} from './support/kit';
import type { Page } from '@playwright/test';

const route = { id: 'deck', path: '/deck', ready: '.deck-card', signedIn: true };
const longName = 'A'.repeat(90);
async function list(page: Page, count: number, folderCount: number) {
  const examples = [
    {
      name: 'Meren Sacrifice',
      cardCount: 95,
      priceUsd: 377.35,
      brokenRuleCount: 4,
      unpricedCount: 3,
    },
    { name: 'Krenko Goblins', cardCount: 100, priceUsd: 312.4, brokenRuleCount: 0 },
    { name: 'Atraxa Counters', cardCount: 100, priceUsd: 641.1, brokenRuleCount: 0 },
    { name: 'Burn', format: 'modern', cardCount: 75, priceUsd: 388.9, brokenRuleCount: 0 },
    { name: 'Pauper Faeries', format: 'pauper', cardCount: 75, priceUsd: 61.2, brokenRuleCount: 1 },
    { name: 'Dragon Tribal', cardCount: 94, priceUsd: 508.6, brokenRuleCount: 2 },
    { name: 'Omnath Landfall', cardCount: 100, priceUsd: 452.3, brokenRuleCount: 0 },
    {
      name: 'Empty deck',
      format: null,
      cardCount: 0,
      priceUsd: null,
      brokenRuleCount: null,
      coverUri: null,
    },
    {
      name: longName,
      cardCount: 100,
      priceUsd: null,
      unpricedCount: 100,
      brokenRuleCount: 0,
      secondaryCommanderName: 'Partner',
    },
  ];
  const decks = Array.from({ length: count }, (_, i) => ({
    id: 'd' + i,
    format: 'commander',
    folderId: folderCount > 1 && i % 2 ? 'f1' : null,
    unpricedCount: 0,
    coverUri: 'https://cards.scryfall.io/art_crop/front/a/b/card.jpg',
    ...(examples[i] ?? { name: 'Deck ' + i, cardCount: 100, priceUsd: 100, brokenRuleCount: 0 }),
    updatedAt: '2025-01-01',
  }));
  const folders = Array.from({ length: folderCount }, (_, i) => ({
    id: 'f' + i,
    name: i === 11 ? 'Z'.repeat(60) : (['Friday', 'Draft', 'EDH'][i] ?? 'Folder ' + i),
  }));
  await page.route('**/api/decks', (r) => r.fulfill({ json: decks }));
  await page.route('**/api/decks/folders', (r) => r.fulfill({ json: folders }));
}

async function checkPhoneHeader(page: Page, count: number, scale: number, where: string) {
  const header = page.locator('.list-header');
  const title = header.locator('.header-title');
  await expect(title.locator('span')).toBeVisible();
  await expect(title.locator('span')).toHaveText(String(count));
  const buttons = await header.locator('.header-actions > *').evaluateAll((nodes) =>
    nodes.map((n) => {
      const { y, width, height } = n.getBoundingClientRect();
      return {
        y,
        width,
        height,
        icon: n.querySelector('i')!.getBoundingClientRect().width > 0,
        label: (n as HTMLElement).innerText.trim(),
        tooltip: n.getAttribute('title'),
      };
    }),
  );
  const y = buttons[0].y;
  const square = { y, width: 44, height: 44, icon: true, label: '' };
  expect(buttons, where).toMatchObject([
    { ...square, tooltip: 'Import' },
    { ...square, tooltip: 'Build with AI' },
    { y, height: 44, icon: true, label: 'New' },
  ]);
  if (scale === 1) {
    const box = (await title.boundingBox())!;
    expect(box.y + box.height / 2, where).toBeCloseTo(y + 22, 0);
  }
}

for (const count of [0, 12, 1234]) {
  test(`deck header keeps the actions together with ${count} decks`, async ({
    page,
    context,
  }, info) => {
    await list(page, count, count ? 3 : 0);
    await fonts(page, 'dejavu');
    await openRoute(page, context, { ...route, ready: count ? '.deck-card' : '.empty-state' });
    const header = page.locator('.list-header');
    const actions = header.locator('.header-actions > *');
    await expect(actions).toHaveCount(3);
    await expect(actions.nth(0)).toHaveAccessibleName('Import');
    await expect(actions.nth(1)).toHaveAccessibleName('Build with AI');
    await expect(actions.nth(2)).toHaveAccessibleName('New Deck');
    const forced = info.project.use.forcedColors === 'active';
    const fullSweep = ['se-375', 'desktop-1280'].includes(info.project.name);
    await sweep(page, {
      widths: fullSweep ? [320, 375, 414, 639, 640, 1280] : [page.viewportSize()!],
      scales: [1, 2],
      each: async ({ width, scale, where }) => {
        const phone = width < 640;
        expect(await header.locator('.back-btn').isVisible(), where).toBe(!phone);
        if (phone) await checkPhoneHeader(page, count, scale!, where);
        else
          expect(await actions.allInnerTexts(), where).toEqual([
            'Import',
            'Build with AI',
            'New Deck',
          ]);
        if (count === 12 && width === 320 && scale === 2) {
          const [first] = await tokenDump(
            page.locator('.deck-card').first(),
            'first-deck-320-double',
          );
          // With three folders and DejaVu, the old header pushed the first card to y=478.19.
          expect(first.box.y, where).toBeLessThan(478);
        }
        if (width === 375 && !forced) {
          const { inks, unread } = await readInk(page, '.list-header');
          expect(inks.length).toBeGreaterThan(0);
          expect([...unread, ...faintInks(inks)], where).toEqual([]);
        }
        if (!count && !forced) {
          const fill = (n: Element) => getComputedStyle(n).backgroundColor;
          const secondary = await page.locator('.empty-state button').evaluate(fill);
          expect(secondary, where).not.toBe(await actions.nth(2).evaluate(fill));
        }
        if (!count) {
          // The empty page's own choices wrap inside the screen, never off both sides of it.
          const link = (await page.locator('.empty-state a').boundingBox())!;
          expect(link.x, where).toBeGreaterThanOrEqual(0);
          expect(link.x + link.width, where).toBeLessThanOrEqual(width);
        }
        await noHorizontalScroll(page, where);
        if (info.project.name === 'se-375' && phone && count === 12)
          await capture(page, `header-${width}-${scale}`);
        if (!count && fullSweep && scale === 1 && width === info.project.use.viewport?.width)
          await capture(page, `empty-${width}`);
      },
    });
  });
}

test('the search field and the folder choices wear the shared looks', async ({
  page,
  context,
}, info) => {
  await list(page, 3, 6);
  await openRoute(page, context, route);
  const { width } = page.viewportSize()!;
  const touch = info.project.use.hasTouch || width < 640;
  const search = page.locator('.deck-tools input');
  await expect(search).toHaveCSS('font-size', touch ? '16px' : '13px');
  // One border in use, drawn on the field itself: no second ring outside it.
  await search.focus();
  await expect(search).toHaveCSS('outline-width', '2px');
  await expect(search).toHaveCSS('outline-offset', '-2px');

  await page.locator('.folder-trigger').click();
  const option = page.getByRole('button', { name: 'Friday', exact: true });
  await expect(option).toHaveCSS('border-top-width', '0px');
  await expect(option).toHaveCSS('font-weight', '400');
  await expect(option).toHaveCSS('min-height', `${ctlHeight(info.project.use.hasTouch, width)}px`);
});

test('loads 200 decks lazily and restores folder and sort with a clear search', async ({
  page,
  context,
}) => {
  await list(page, 200, 12);
  await openRoute(page, context, route);
  const cards = page.locator('.deck-card');
  await expect(cards).toHaveCount(200);
  await expect(cards.first().locator('img')).toHaveAttribute('loading', 'lazy');
  const search = page.locator('.deck-tools input');
  await search.fill('partner');
  await expect(cards).toHaveCount(1);
  await search.fill('missing');
  await expect(page.getByText('No matching decks')).toBeVisible();
  await search.fill('');
  const trigger = page.locator('.folder-trigger');
  await trigger.click();
  await settle(page);
  await capture(page, 'folders-full');
  const longFolder = page.getByRole('button', { name: 'Z'.repeat(60) });
  await longFolder.scrollIntoViewIfNeeded();
  await capture(page, 'folders-end');
  await longFolder.click();
  await expect(page.getByText('This folder is empty')).toBeVisible();
  await page.getByRole('combobox', { name: /Sort decks/ }).click();
  await page.getByRole('option', { name: 'My order' }).click();
  await settle(page);
  await capture(page, 'empty-folder');
  await page.reload();
  await expect(page.getByText('This folder is empty')).toBeVisible();
  await page.getByRole('button', { name: 'Show all decks' }).click();
  await expect(page.locator('.drag-handle')).toHaveCount(200);
  await search.fill('partner');
  await expect(page.locator('.drag-handle')).toHaveCount(0);
});
test('pointer and keyboard reorder from My order and restore focus', async ({
  page,
  context,
}, info) => {
  await list(page, 3, 0);
  const bodies: unknown[] = [];
  await page.route('**/api/decks/order', (r) => {
    bodies.push(r.request().postDataJSON());
    return r.fulfill({ status: 204 });
  });
  await openRoute(page, context, route);
  await expect(page.locator('.folder-trigger')).toHaveCount(0);
  await page.getByRole('combobox', { name: /Sort decks/ }).click();
  await page.getByRole('option', { name: 'My order' }).click();
  const cards = page.locator('.deck-card');
  const handle = cards.first().locator('.drag-handle');
  if (info.project.use.hasTouch) {
    await handle.evaluate((n) => n.scrollIntoView({ block: 'center' }));
    const cdp = await context.newCDPSession(page);
    // Drop on the next card's own handle: its top edge can sit under the header.
    const start = (await handle.boundingBox())!,
      end = (await cards.nth(1).locator('.drag-handle').boundingBox())!;
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: start.x + 16, y: start.y + 16 }],
    });
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: end.x + 16, y: end.y + 16 }],
    });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
  } else await handle.dragTo(cards.nth(1));
  await expect(cards.first()).toHaveAttribute('data-deck-id', 'd1');
  const button = page.locator('[data-deck-id=d0] .menu-btn');
  await button.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: 'Move up' }).press('Enter');
  await expect(cards.first()).toHaveAttribute('data-deck-id', 'd0');
  await expect(button).toBeFocused();
  expect(bodies).toEqual([
    { seen: ['d0', 'd1', 'd2'], deckIds: ['d1', 'd0', 'd2'], folderId: null },
    { seen: ['d1', 'd0', 'd2'], deckIds: ['d0', 'd1', 'd2'], folderId: null },
  ]);
});
async function checkToolbar(page: Page, where: string) {
  const right = (selector: string) =>
    page.locator(selector).evaluate((n) => n.getBoundingClientRect().right);
  const sort = page.getByRole('combobox', { name: /Sort decks/ });
  const box = (await sort.boundingBox())!;
  expect
    .soft(box.x + box.width, where + ' sort aligned with New Deck')
    .toBeCloseTo(await right('.list-header .create-btn'), 0);
  expect
    .soft(box.x - (await right('.folder-trigger')), where + ' folder to sort gap')
    .toBeCloseTo(8, 0);
}

async function checkPhoneRows(page: Page) {
  const rows = await page.locator('.deck-info').evaluateAll((nodes) =>
    nodes.map((node) => {
      const box = (selector: string) => node.querySelector(selector)!.getBoundingClientRect();
      const facts = box('.deck-facts');
      const verdict = node.querySelector('.verdict')?.getBoundingClientRect();
      return {
        lines: facts.height / box('.card-count').height,
        before: facts.top - box('.deck-name').bottom,
        after: verdict && verdict.top - facts.bottom,
        bottom: node.getBoundingClientRect().bottom - (verdict ?? facts).bottom,
      };
    }),
  );
  expect
    .soft(
      rows.map((r) => r.lines),
      'one facts line per deck',
    )
    .toEqual(Array(12).fill(1));
  for (const row of rows) {
    if (row.after != null) expect.soft(row.after, 'even gaps').toBe(row.before);
    else expect.soft(row.bottom, 'no reserved status line').toBeCloseTo(10, 0);
  }
}

test('rows, grid and last right-hand menu fit at both text sizes', async ({
  page,
  context,
}, info) => {
  const desktop = info.project.name === 'desktop-1280',
    phone = info.project.name === 'se-375';
  await list(page, 12, 3);
  await fonts(page, 'dejavu');
  await openRoute(page, context, route);
  const cards = page.locator('.deck-card');
  await expect(cards).toHaveCount(12);
  const sizes = phone
    ? [320, { width: 375, height: 667 }, { width: 667, height: 375 }]
    : desktop
      ? [768, 1280, 1920]
      : [page.viewportSize()!];
  await sweep(page, {
    widths: sizes,
    scales: [1, 2],
    each: async ({ width, scale, where }) => {
      await page.locator('.list-content').evaluate((n) => (n.scrollTop = 0));
      await settle(page);
      const name = 'decks-' + width + '-' + scale;
      await capture(page, name);
      if (width >= 768) await checkToolbar(page, where);
      // Beside the whole switch, the button that manages folders says so: a folder, not a
      // lone arrow.
      if (width === 1280 && scale === 1) {
        await expect(page.locator('.folder-trigger .bi-folder')).toBeVisible();
        await expect(page.locator('.folder-trigger .bi-chevron-down')).toBeHidden();
      }
      if (scale === 1 && width === 375) {
        await checkPhoneRows(page);
        const segments = page.getByRole('radiogroup', { name: 'Deck folders' }).getByRole('radio');
        await expect(segments).toHaveCount(4);
        for (const segment of await segments.all()) {
          await expect(segment).toHaveCSS('padding-inline', '12px');
        }
        await expect(cards.first().locator('.deck-facts > span')).toHaveText([
          'Commander',
          '95 cards',
          '$377.35+',
        ]);
        const empty = cards.nth(7);
        await expect(empty.locator('.card-count')).toHaveText('0 cards');
        expect.soft(await empty.locator('.deck-price,.verdict').count(), 'empty deck').toBe(0);
      }
      expect(
        await page.locator('.list-content').evaluate((n) => n.scrollWidth - n.clientWidth),
        where,
      ).toBe(0);
      await noHorizontalScroll(page, where);
      if (scale === 1) {
        await noSmallText(page, 'app-deck-list', { where });
        const sort = page.getByRole('combobox', { name: /Sort decks/ });
        expect(await sort.evaluate((n) => n.getBoundingClientRect().height)).toBe(
          ctlHeight(info.project.use.hasTouch, width),
        );
        expect(await sort.evaluate((n) => getComputedStyle(n).borderRadius)).toBe('8px');
      }
      const title = page.getByText(longName, { exact: true });
      if (width < 640) {
        expect(
          await title.evaluate(
            (n) => n.parentElement!.scrollHeight <= n.parentElement!.clientHeight + 1,
          ),
        ).toBe(true);
        expect(
          await cards
            .first()
            .evaluate(
              (n) =>
                n.querySelector('.deck-cover')!.getBoundingClientRect().right <=
                n.querySelector('.deck-info')!.getBoundingClientRect().left,
            ),
        ).toBe(true);
      }
      const trigger = cards.last().locator('.menu-btn');
      await trigger.evaluate((n) => n.scrollIntoView({ block: 'end' }));
      await trigger.click();
      await settle(page);
      const menu = page.locator('.tile-menu');
      await expect(menu.getByRole('menuitem')).toHaveCount(6);
      await capture(page, name + '-menu');
      expect(await menu.evaluate((n) => n.scrollWidth <= n.clientWidth + 1), where).toBe(true);
      const first = menu.getByRole('menuitem', { name: 'Rename' });
      expect(
        await first.evaluate((n) => {
          const b = n.getBoundingClientRect();
          return n.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
        }),
        where + ' first menu item',
      ).toBe(true);
      const last = menu.getByRole('menuitem', { name: 'Delete' });
      await last.scrollIntoViewIfNeeded();
      expect(
        await last.evaluate((n) => {
          const b = n.getBoundingClientRect();
          return n.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
        }),
        where,
      ).toBe(true);
      await page.keyboard.press('Escape');
      await expect(trigger).toBeFocused();
    },
  });
});
/** Where the search, the folder control and the sort sit, in the toolbar's own coordinates. */
async function toolbar(page: Page) {
  return page.locator('.deck-tools').evaluate((tools) => {
    const bar = tools.getBoundingClientRect();
    const box = (selector: string) => {
      const node = tools.querySelector(selector);
      if (!node || getComputedStyle(node.closest('.switch-slot') ?? node).visibility === 'hidden')
        return null;
      const r = node.getBoundingClientRect();
      return {
        left: r.left - bar.left,
        right: bar.right - r.right,
        top: r.top - bar.top,
        bottom: r.bottom - bar.top,
        width: r.width,
        height: r.height,
      };
    };
    return {
      width: bar.width,
      search: box('app-search-input')!,
      segments: box('.switch-row'),
      button: box('.folder-trigger')!,
      sort: box('.sort-select-menu')!,
    };
  });
}

const LONG = 'Commander night at the long table';
for (const [label, names] of [
  ['no folders', []],
  ['one folder', ['EDH']],
  ['one long folder', [LONG]],
  ['three short folders', ['Friday', 'Draft', 'EDH']],
  ['eight folders', Array.from({ length: 8 }, (_, i) => 'Folder ' + i)],
] as const) {
  test(`phone toolbar order with ${label}`, async ({ page, context }, info) => {
    test.skip(info.project.name !== 'se-375');
    await list(page, 3, 0);
    await page.route('**/api/decks/folders', (r) =>
      r.fulfill({ json: names.map((name, i) => ({ id: 'f' + i, name })) }),
    );
    await fonts(page, 'dejavu');
    await openRoute(page, context, route);
    // 320 before 375 and 412: a row that collapsed when narrow must open again when wide.
    await sweep(page, {
      widths: [375, 320, 344, 375, 412],
      scales: [1, 2],
      each: async ({ width, scale, where }) => {
        await noHorizontalScroll(page, where);
        // Too many, too long, or three at double text or 320 px: the switch does not fit.
        const collapsed =
          names.length > 5 ||
          names[0] === LONG ||
          (names.length === 3 && (scale === 2 || width === 320));
        // The switch is measured a frame after a resize.
        await expect(page.locator('.folder-bar.compact'), where).toHaveCount(collapsed ? 1 : 0);
        const at = await toolbar(page);
        await capture(page, `order-${names.length}-${width}-${scale}`);
        if (!names.length) {
          if (scale === 1) expect(at.sort.top, where).toBeCloseTo(at.search.top, 0);
          return;
        }
        if (!collapsed) {
          // The whole switch keeps a row of its own under the search.
          expect(at.segments!.top, where).toBeGreaterThanOrEqual(at.search.bottom);
          return;
        }
        expect(at.search.width, where + ' search fills its row').toBeCloseTo(at.width, 0);
        expect(at.button.left, where + ' folder button at the left').toBeCloseTo(0, 0);
        expect(at.button.top - at.search.bottom, where + ' folder under search').toBeCloseTo(8, 0);
        if (scale === 1) {
          expect(at.sort.right, where + ' sort at the right').toBeCloseTo(0, 0);
          expect(at.sort.top, where + ' sort beside the folder').toBeCloseTo(at.button.top, 0);
          expect(at.sort.height, where).toBe(44);
          if (names[0] !== LONG) expect(at.button.height, where).toBe(44);
        }
      },
    });
  });
}

test('one deck and folder switch collapse by available space and count', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375');
  for (const count of [1, 4, 5, 6, 8, 12]) {
    await list(page, 1, count);
    await openRoute(page, context, route);
    await expect(page.locator('.folder-trigger')).toBeVisible();
    await sweep(page, {
      widths: [320, 375, { width: 667, height: 375 }, 1280],
      each: async ({ width, where }) => {
        await noHorizontalScroll(page, where);
        const group = page.getByRole('radiogroup', { name: 'Deck folders' });
        if (count > 5 || (width === 320 && count >= 4)) await expect(group).toBeHidden();
        if (count === 1 || (width === 1280 && count <= 5)) await expect(group).toBeVisible();
        await capture(page, 'one-' + count + '-' + width);
      },
    });
  }
});
