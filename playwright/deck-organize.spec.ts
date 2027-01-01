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
  resize,
  settle,
  sweep,
  test,
  textScale,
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
    folderId: folderCount > 1 && i >= Math.ceil(count / 2) ? 'f1' : null,
    unpricedCount: 0,
    coverUri: 'https://cards.scryfall.io/art_crop/front/a/b/card.jpg',
    ...(examples[i] ?? { name: 'Deck ' + i, cardCount: 100, priceUsd: 100, brokenRuleCount: 0 }),
    updatedAt: '2025-01-01',
  }));
  const folders = Array.from({ length: folderCount }, (_, i) => ({
    id: 'f' + i,
    name: i === 11 ? 'Z'.repeat(60) : (['Friday', 'Draft', 'EDH'][i] ?? 'Folder ' + i),
  }));
  const bodies: unknown[] = [];
  // The first deck is unranked until its group is saved.
  const rank = new Map(decks.slice(1).map((deck, i) => [deck.id, i]));
  function ordered() {
    const position = (id: string | null) => folders.findIndex((f) => f.id === id);
    return decks
      .slice()
      .sort(
        (a, b) =>
          position(a.folderId) - position(b.folderId) ||
          (rank.get(a.id) ?? -1) - (rank.get(b.id) ?? -1) ||
          Date.parse(b.updatedAt) - Date.parse(a.updatedAt) ||
          a.id.localeCompare(b.id),
      );
  }
  await page.route('**/api/decks/folders/order', (r) => {
    const ids: string[] = r.request().postDataJSON().folderIds;
    bodies.push(r.request().postDataJSON());
    if (ids.length !== folders.length || !folders.every((f) => ids.includes(f.id)))
      return r.fulfill({ status: 409, json: { detail: 'The folders changed. Reload the list.' } });
    folders.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    return r.fulfill({ status: 204 });
  });
  await page.route('**/api/decks/order', (r) => {
    const body = r.request().postDataJSON();
    bodies.push(body);
    const { folderId, seen, deckIds } = body;
    const group = ordered().filter((d) => d.folderId === (folderId ?? null));
    const ranked = group.filter((d) => rank.has(d.id));
    const seenRanked = seen.filter((id: string) => rank.has(id));
    const complete = (ids: string[]) =>
      ids.length === group.length && group.every((d) => ids.includes(d.id));
    if (!complete(seen) || !complete(deckIds) || !ranked.every((d, i) => seenRanked[i] === d.id))
      return r.fulfill({ status: 409, json: { detail: 'The decks changed. Reload the list.' } });
    deckIds.forEach((id: string, i: number) => rank.set(id, i));
    return r.fulfill({ status: 204 });
  });
  await page.route('**/api/decks', (r) => r.fulfill({ json: ordered() }));
  await page.route('**/api/decks/folders', (r) => r.fulfill({ json: folders }));
  return bodies;
}

async function checkPhoneHeader(page: Page, count: number, scale: number, where: string) {
  const header = page.locator('.list-header');
  const title = header.locator('.header-title');
  await expect(title.locator('span')).toBeVisible();
  await expect(title.locator('span')).toHaveText(count.toLocaleString('en-US'));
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
  // At 320 px Back, the title and three buttons do not share a line (MtgEngine#1098): the
  // buttons take the second one together.
  if (scale === 1 && page.viewportSize()!.width >= 375) {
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
        // The title stands beside Back on every width, as on My collections (MtgEngine#1098).
        expect(await header.locator('.back-btn').isVisible(), where).toBe(true);
        if (phone) await checkPhoneHeader(page, count, scale!, where);
        else
          expect(await actions.allInnerTexts(), where).toEqual([
            'Import',
            'Build with AI',
            'New deck',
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
        if (!count && fullSweep && [320, 375, 1280].includes(width))
          await capture(page, `empty-${width}-${scale}`);
      },
    });
  });
}

test('empty decks offer AI as a text link with a full target', async ({ page, context }, info) => {
  await list(page, 0, 0);
  await fonts(page, 'dejavu');
  await openRoute(page, context, { ...route, ready: '.empty-state' });
  const link = page.getByRole('link', { name: 'Or build one with AI' });
  await expect(link).toHaveAttribute('href', '/deck/build');
  for (const scale of [1, 2] as const) {
    await textScale(page, scale);
    await link.scrollIntoViewIfNeeded();
    await page.locator('.empty-state .create-btn').focus();
    await page.keyboard.press('Tab');
    await expect(link).toBeFocused();
    await expect(link).toHaveCSS('outline-style', 'solid');
    await settle(page);
    await page.keyboard.press('Shift+Tab');
    await page.locator('.empty-state .create-btn').blur();
    await settle(page);
    await capture(page, 'empty-actions-' + scale);
    const style = await link.evaluate((n) => {
      const s = getComputedStyle(n);
      return [s.textDecorationLine, s.borderTopWidth, s.backgroundColor];
    });
    if (info.project.use.forcedColors !== 'active') {
      expect.soft(style).toEqual(['underline', '0px', 'rgba(0, 0, 0, 0)']);
      const { inks, unread } = await readInk(page, '.empty-state a');
      expect(inks.length).toBeGreaterThan(0);
      expect([...unread, ...faintInks(inks)]).toEqual([]);
    }
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(
      ctlHeight(info.project.use.hasTouch, page.viewportSize()!.width),
    );
    await noHorizontalScroll(page, 'empty actions');
  }
});

test('My order menu hints at scrolling and reaches Delete by touch and keyboard', async ({
  page,
  context,
}, info) => {
  await list(page, 12, 3);
  await fonts(page, 'dejavu');
  await page.addInitScript(() => localStorage.setItem('deck-sort', 'manual'));
  await openRoute(page, context, route);
  const button = page.locator('[data-deck-id=d1] .menu-btn');
  const menu = page.locator('.tile-menu');
  const last = menu.getByRole('menuitem', { name: 'Delete' });
  for (const scale of [1, 2] as const) {
    await textScale(page, scale);
    await button.evaluate((n) => n.scrollIntoView({ block: 'center' }));
    await settle(page);
    await button.click();
    await settle(page);
    await expect(menu.getByRole('menuitem')).toHaveCount(8);
    await capture(page, 'menu-' + scale);
    const { over, cut } = await menu.evaluate((n) => {
      const edge = n.getBoundingClientRect().top + n.clientTop + n.clientHeight;
      const boxes = Array.from(n.querySelectorAll('.menu-item'), (row) =>
        row.getBoundingClientRect(),
      );
      const row = boxes.find((r) => r.top < edge && r.bottom > edge);
      return {
        over: n.scrollHeight > n.clientHeight,
        cut: row ? Math.abs(edge - row.top - row.height / 2) : null,
      };
    });
    if (scale === 2 && [375, 667].includes(page.viewportSize()!.width)) expect(over).toBe(true);
    if (over) expect.soft(cut ?? Infinity, 'distance from row midpoint').toBeLessThanOrEqual(1);
    await noHorizontalScroll(page, 'menu');
    await page.keyboard.press('End');
    await expect(last).toBeFocused();
    await expect(last).toBeInViewport({ ratio: 0.98 });
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText('Delete deck?');
    await page.keyboard.press('Escape');
    await expect(button).toBeFocused();
    if (!info.project.use.hasTouch) continue;
    await button.tap();
    await settle(page);
    if (over) {
      const cdp = await context.newCDPSession(page);
      const box = (await menu.boundingBox())!;
      const x = box.x + box.width / 2;
      for (let i = 0; i < 6; i++) {
        if (await menu.evaluate((n) => n.scrollTop + n.clientHeight >= n.scrollHeight - 1)) break;
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [{ x, y: box.y + box.height - 8 }],
        });
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x, y: box.y + 8 }],
        });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      }
      await cdp.detach();
    }
    await expect(last).toBeInViewport({ ratio: 0.98 });
    await last.tap();
    await expect(dialog).toContainText('Delete deck?');
    await page.keyboard.press('Escape');
  }
});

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

const windowSizes = [
  { width: 375, height: 667 },
  { width: 667, height: 375 },
  { width: 1280, height: 800 },
];
const scrollers = ['.folder-options', '.folder-dialog .modal-body'];

/** An edge is marked (line and fade) exactly when rows are hidden past it. */
async function checkCues(page: Page, where: string) {
  for (const selector of scrollers) {
    await expect
      .poll(
        () =>
          page.locator(selector).evaluate((el) => {
            const style = getComputedStyle(el);
            // Forced colors turn an unused line the window's own colour, not transparent.
            const probe = el.appendChild(document.createElement('i'));
            probe.style.color = 'Canvas';
            const canvas = getComputedStyle(probe).color;
            probe.remove();
            // They also take a plain line alone: a fade is not drawn there.
            const forced = matchMedia('(forced-colors: active)').matches;
            const hidden = forced ? canvas : 'rgba(0, 0, 0, 0)';
            const drawn = (colour: string) => colour !== hidden;
            const above = el.scrollTop > 2;
            const below = el.scrollTop + el.clientHeight < el.scrollHeight - 2;
            return {
              top: drawn(style.borderTopColor) === above,
              bottom: drawn(style.borderBottomColor) === below,
              fade: (style.maskImage !== 'none') === (!forced && (above || below)),
            };
          }),
        { message: `${where}: ${selector}`, timeout: 2000 },
      )
      .toEqual({ top: true, bottom: true, fade: true });
  }
}

const scrollBoth = (page: Page, to: 'start' | 'end') =>
  page.evaluate(
    ({ selectors, end }) => {
      for (const selector of selectors) {
        const el = document.querySelector(selector)!;
        el.scrollTop = end ? el.scrollHeight : 0;
      }
    },
    { selectors: scrollers, end: to === 'end' },
  );

/** The focused row stays clear of every faded edge, so the fade never covers its ring. */
const focusUnderFade = (page: Page) =>
  page.evaluate((selectors) => {
    const row = document.activeElement!.getBoundingClientRect();
    return selectors.filter((selector) => {
      const el = document.querySelector(selector)!;
      if (!el.contains(document.activeElement)) return false;
      const box = el.getBoundingClientRect();
      return (
        (el.classList.contains('can-scroll-up') && row.top < box.top + 23) ||
        (el.classList.contains('can-scroll-down') && row.bottom > box.bottom - 23)
      );
    });
  }, scrollers);

for (const [chosen, id] of [
  ['All', ''],
  ['the fifth folder', 'f4'],
  ['the last folder', 'f11'],
]) {
  test(`the folder window marks its hidden rows with ${chosen} chosen`, async ({
    page,
    context,
  }) => {
    await list(page, 3, 12);
    await fonts(page, 'dejavu');
    await page.addInitScript((f) => localStorage.setItem('deck-folder', f), id);
    await openRoute(page, context, { ...route, ready: '.folder-trigger' });
    await sweep(page, {
      widths: windowSizes,
      each: async ({ where }) => {
        await page.locator('.folder-trigger').click();
        await checkCues(page, where);
        for (const to of ['end', 'start'] as const) {
          await scrollBoth(page, to);
          await checkCues(page, `${where}, scrolled to the ${to}`);
        }
        const rows = page.locator('.folder-options button');
        await rows.first().focus();
        for (const key of ['Tab', 'Shift+Tab']) {
          for (let i = 0; i < 12; i++) {
            await page.keyboard.press(key);
            await expect
              .poll(() => focusUnderFade(page), { message: `${where}, ${key} ${i}` })
              .toEqual([]);
          }
        }
        await page.keyboard.press('Escape');
      },
    });
  });
}

for (const count of [3, 9, 12]) {
  test(`the folder window lines up and keeps no control alone with ${count} folders`, async ({
    page,
    context,
  }) => {
    await list(page, 3, count);
    await fonts(page, 'dejavu');
    await page.addInitScript(() => localStorage.setItem('deck-folder', 'f1'));
    await openRoute(page, context, { ...route, ready: '.folder-trigger' });
    await sweep(page, {
      widths: windowSizes,
      scales: [1, 2],
      each: async ({ where, width, scale }) => {
        await page.locator('.folder-trigger').click();
        await settle(page);
        await checkCues(page, where);
        await capture(page, `window-${count}-${width}-${scale! * 100}`);
        const found = await page.locator('.folder-dialog').evaluate((dialog) => {
          const textLeft = (el: Element) => {
            const range = document.createRange();
            range.selectNodeContents(el);
            return range.getBoundingClientRect().left;
          };
          const tops = Array.from(dialog.querySelectorAll('.folder-manage button'), (b) =>
            Math.round(b.getBoundingClientRect().top),
          );
          return {
            spilled: Array.from(dialog.querySelectorAll('.folder-manage button'))
              .filter((b) => b.scrollWidth > b.clientWidth)
              .map((b) => b.textContent!.trim()),
            title: textLeft(dialog.querySelector('h2')!),
            name: textLeft(dialog.querySelector('.folder-options button')!),
            alone: tops.filter((top) => tops.filter((t) => t === top).length < 2).length,
            buttons: tops.length,
          };
        });
        expect(found.spilled, `${where}: labels past their buttons`).toEqual([]);
        expect(found.buttons, where).toBe(4);
        expect(found.alone, `${where}: a control alone on a row`).toBe(0);
        expect(Math.abs(found.name - found.title), `${where}: left edges`).toBeLessThan(1.5);
        await noHorizontalScroll(page, where);
        await page.keyboard.press('Escape');
      },
    });
  });
}

for (const count of [8, 9, 12]) {
  test(`every folder button is on the first view of a phone with ${count} folders`, async ({
    page,
    context,
  }) => {
    await list(page, 3, count);
    await fonts(page, 'dejavu');
    await page.addInitScript(() => localStorage.setItem('deck-folder', 'f5'));
    await openRoute(page, context, { ...route, ready: '.folder-trigger' });
    for (const [height, rows] of [
      [667, 6.5],
      [750, 8.5],
    ]) {
      await resize(page, { width: 375, height });
      await page.locator('.folder-trigger').click();
      await settle(page);
      const hidden = await page
        .locator('.folder-dialog .modal-body')
        .evaluate((el) => el.scrollHeight - el.clientHeight);
      expect(hidden, `${height}: the window has nothing to scroll`).toBeLessThanOrEqual(1);
      for (const button of await page.locator('.folder-manage button').all())
        await expect(button).toBeInViewport({ ratio: 1 });
      const listed = (await page.locator('.folder-options').boundingBox())!.height / 44;
      const expected = height === 750 && count === 8 ? count + 1 : rows;
      expect(Math.abs(listed - expected), `${height}: ${listed} rows`).toBeLessThan(0.1);
      await page.keyboard.press('Escape');
    }
  });
}

test('a folder deleted under Rename says so where a short window shows it', async ({
  page,
  context,
}) => {
  await list(page, 3, 12);
  await fonts(page, 'dejavu');
  let answer!: () => void;
  const held = new Promise<void>((resolve) => (answer = resolve));
  let deleted = false;
  await page.route('**/api/decks/folders/f8', async (r) => {
    await held;
    deleted = true;
    await r.fulfill({ status: 204 });
  });
  await page.route('**/api/decks/folders', (r) =>
    r.fulfill({
      json: Array.from({ length: 12 }, (_, i) => ({ id: 'f' + i, name: 'Folder ' + i })).filter(
        (f) => !deleted || f.id !== 'f8',
      ),
    }),
  );
  await page.addInitScript(() => localStorage.setItem('deck-folder', 'f8'));
  await openRoute(page, context, { ...route, ready: '.folder-trigger' });
  await resize(page, { width: 667, height: 375 });
  await page.locator('.folder-trigger').click();
  await page.locator('.folder-delete').click();
  await page.locator('.folder-dialog .submit-btn').click();
  await page.keyboard.press('Escape');
  // Leave and return while the delete is still under way.
  for (const [path, pages] of [
    ['/tools', 0],
    ['/deck', 1],
  ] as const) {
    await page.evaluate((to) => {
      history.pushState({}, '', to);
      dispatchEvent(new PopStateEvent('popstate', { state: {} }));
    }, path);
    await expect(page.locator('app-deck-list')).toHaveCount(pages);
  }
  await page.locator('.folder-trigger').click();
  await page.locator('.folder-rename').click();
  answer();
  const message = page.locator('.folder-dialog .folder-error');
  await expect(message).toHaveText('That folder no longer exists.');
  await expect(message).toBeInViewport({ ratio: 1 });
  await capture(page, 'folder-gone-667');
});

test('Cancel after Rename reveals the last of nine folders again', async ({ page, context }) => {
  await list(page, 3, 9);
  await fonts(page, 'dejavu');
  await page.addInitScript(() => localStorage.setItem('deck-folder', 'f8'));
  await openRoute(page, context, { ...route, ready: '.folder-trigger' });
  const current = page.locator('.folder-options [aria-current="true"]');
  await sweep(page, {
    widths: [
      { width: 667, height: 375 },
      { width: 320, height: 568 },
    ],
    scales: [1, 2],
    each: async ({ where }) => {
      await page.locator('.folder-trigger').click();
      await expect(current).toHaveText('Folder 8');
      await expect(current).toBeInViewport({ ratio: 0.99 });
      await page.locator('.folder-rename').click();
      await expect(page.locator('#folder-name')).toBeFocused();
      await page.locator('.folder-dialog .cancel-btn').click();
      await expect(page.locator('.folder-dialog .modal-close-btn')).toBeFocused();
      await expect.soft(current, where).toBeInViewport({ ratio: 0.99, timeout: 500 });
      await noHorizontalScroll(page, where);
      await page.keyboard.press('Escape');
      await expect(page.locator('.folder-trigger')).toBeFocused();
    },
  });
});

for (const count of [3, 8]) {
  test(`Folders opens with the current choice in view among ${count} folders`, async ({
    page,
    context,
  }, info) => {
    await list(page, 3, count);
    await fonts(page, 'dejavu');
    await page.addInitScript((id) => localStorage.setItem('deck-folder', id), 'f' + (count - 1));
    await openRoute(page, context, { ...route, ready: '.folder-trigger' });
    const dialog = page.locator('.folder-dialog');
    const widths = info.project.use.hasTouch
      ? [
          { width: 375, height: 667 },
          { width: 320, height: 568 },
          { width: 667, height: 375 },
          { width: 812, height: 375 },
        ]
      : [{ width: 1280, height: 800 }];
    await sweep(page, {
      widths,
      scales: [1, 2],
      each: async ({ width, height, scale, where }) => {
        await page.locator('.folder-trigger').click();
        await settle(page);
        await expect(dialog.locator('.modal-close-btn')).toBeFocused();
        await capture(page, `folders-r6-${width}x${height}-${scale! * 100}-${count}`);
        const choices = dialog.locator('.folder-options button');
        await expect(choices).toHaveCount(count + 1);
        await expect(choices.last()).toHaveAttribute('aria-current', 'true');
        await expect.soft(choices.last(), where).toBeInViewport({ ratio: 0.99, timeout: 500 });
        const view = await dialog.locator('.folder-options').evaluate((node) => {
          const list = node as HTMLElement;
          const body = list.parentElement!;
          const top = Math.max(body.getBoundingClientRect().top, list.getBoundingClientRect().top);
          const bottom = Math.min(
            body.getBoundingClientRect().bottom,
            list.getBoundingClientRect().bottom,
          );
          const rows = Array.from(list.children, (row) => row.getBoundingClientRect());
          const cut = rows.some((r) =>
            [top, bottom].some((edge) => r.top < edge - 1 && r.bottom > edge + 1),
          );
          const scrollbar = [body, list].some(
            (el) => el.offsetWidth > el.clientWidth && el.scrollHeight > el.clientHeight,
          );
          return {
            visible: rows.filter((r) => r.top >= top - 1 && r.bottom <= bottom + 1).length,
            more: cut || scrollbar,
          };
        });
        if (height === 375 && count === 8) {
          expect.soft(view.visible, where).toBeGreaterThanOrEqual(3);
          await expect.soft(dialog.locator('.new-folder'), where).toBeInViewport({ ratio: 0.99 });
        } else {
          // A phone caps the list at six rows and a half, to keep the folder buttons in view.
          expect.soft(view.visible, where).toBe(width < 640 ? Math.min(count + 1, 6) : count + 1);
        }
        if (view.visible < count + 1) expect.soft(view.more, where).toBe(true);
        await noHorizontalScroll(page, where);
        await page.keyboard.press('Escape');
        await expect(page.locator('.folder-trigger')).toBeFocused();
      },
    });
  });
}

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
  const bodies = await list(page, 3, 0);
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
  // The sort stands after the folders, no longer at the page's far edge (MtgEngine#1098).
  expect
    .soft(box.x - (await right('.folder-trigger')), where + ' folder to sort gap')
    .toBeCloseTo(8, 0);
}

async function checkPhoneRows(page: Page) {
  await expect(page.locator('[data-deck-id=d2] .deck-facts > :is(span, .deck-price)')).toHaveText([
    'Commander',
    '100 cards',
    '$641.10',
    // The verdict is a fact of the same line (MtgEngine#1098).
    'Legal',
  ]);
  const rows = await page.locator('.deck-info').evaluateAll((nodes) =>
    nodes.map((node) => {
      const box = (selector: string) => node.querySelector(selector)!.getBoundingClientRect();
      const facts = box('.deck-facts');
      return {
        before: facts.top - box('.deck-name').bottom,
        bottom: node.getBoundingClientRect().bottom - facts.bottom,
      };
    }),
  );
  expect(rows).toHaveLength(12);
  await expect(page.locator('.unpriced')).toHaveText('3 unpriced');
  await expect(page.locator('.unpriced')).toBeVisible();
  // The facts are one wrapping run under the name (MtgEngine#1098): every row starts it at
  // the same height and nothing is reserved under it.
  for (const row of rows) {
    expect.soft(row.before, 'facts under the name').toBeCloseTo(rows[0].before, 0);
    expect.soft(row.bottom, 'no reserved status line').toBeCloseTo(rows[0].bottom, 0);
  }
}

test('a row is as high with a cover as without one', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'se-375');
  await list(page, 8, 0);
  await openRoute(page, context, route);
  const row = page.locator('.deck-card', { hasText: 'Krenko Goblins' });
  await sweep(page, {
    widths: [320, 375, 412],
    scales: [1, 2],
    each: async ({ where }) => {
      const image = row.locator('.deck-cover img');
      await expect(image, where).toBeVisible();
      const heights = await image.evaluate((img) => {
        const card = img.closest('.deck-card')!;
        const covered = card.getBoundingClientRect().height;
        (img as HTMLElement).style.display = 'none';
        const bare = card.getBoundingClientRect().height;
        (img as HTMLElement).style.display = '';
        return { covered, bare };
      });
      expect(heights.covered, where).toBeCloseTo(heights.bare, 0);
    },
  });
});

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
      if (width === 375 || width === 1280) {
        const unpriced = cards.first().locator('.unpriced');
        await expect(unpriced).toHaveText('3 unpriced');
        if (scale === 2) {
          // A wrapped note starts where the first fact starts: under the name.
          const facts = (await cards.first().locator('.deck-facts > :first-child').boundingBox())!;
          const note = (await unpriced.boundingBox())!;
          expect(note.x, where).toBeCloseTo(facts.x, 0);
        }
        await capture(page, 'unpriced-' + width + '-' + scale, cards.first());
      }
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
        await expect(cards.first().locator('.deck-facts > :is(span, .deck-price)')).toHaveText([
          'Commander',
          '95 cards',
          '$377.35+',
          // The verdict and the unpriced count are facts of the same line (MtgEngine#1098).
          '4 to fix',
          '3 unpriced',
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
        await capture(page, `order-${label}-${width}-${scale}`);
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
        if (at.sort.top >= at.button.bottom) {
          expect(at.sort.left, where + ' stacked sort aligned with folder').toBeCloseTo(0, 0);
        }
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

test('keyboard keeps Move down focused during each save and Escape closes while busy', async ({
  page,
  context,
}) => {
  const bodies = await list(page, 4, 4);
  await page.addInitScript(() => localStorage.setItem('deck-folder', 'f0'));
  await fonts(page, 'dejavu');
  await openRoute(page, context, { ...route, ready: '.folder-trigger' });
  await expect(page.getByText('This folder is empty')).toBeVisible();
  await sweep(page, {
    widths: [1280, 320, page.viewportSize()!],
    each: async ({ width }) => {
      if (width === 1280 || width === 320) {
        await expect(page.locator('.folder-bar.compact')).toHaveCount(width === 320 ? 1 : 0);
      }
    },
  });
  const trigger = page.locator('.folder-trigger');
  await trigger.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.folder-dialog .modal-close-btn')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  const down = page.locator('.folder-down');
  await expect(down).toBeFocused();
  for (const step of [1, 2]) {
    let release!: () => void;
    const delay = new Promise<void>((resolve) => (release = resolve));
    await page.route(
      '**/api/decks/folders/order',
      async (r) => {
        await delay;
        await r.fallback();
      },
      { times: 1 },
    );
    const response = page.waitForResponse('**/api/decks/folders/order');
    await page.keyboard.press('Enter');
    try {
      await expect(down).toHaveAttribute('aria-disabled', 'true');
      await expect(down).toBeFocused({ timeout: 1000 });
      await page.keyboard.press('Enter');
      if (step === 2) {
        await page.keyboard.press('Escape');
        await expect(page.locator('.folder-dialog')).toHaveCount(0);
        await expect(trigger).toBeFocused();
      }
    } finally {
      release();
    }
    const saved = await response;
    expect(saved.request().method()).toBe('PUT');
    expect(saved.status()).toBe(204);
    if (step === 1) {
      await expect(down).toBeEnabled();
      await expect(down).toBeFocused();
    }
  }
  expect(bodies).toEqual([
    { folderIds: ['f1', 'f0', 'f2', 'f3'] },
    { folderIds: ['f1', 'f2', 'f0', 'f3'] },
  ]);
  await expect(trigger).toBeFocused();
});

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

test('All limits pointer drops and menu moves to the same folder', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  const bodies = await list(page, 4, 2);
  await openRoute(page, context, route);
  await page.getByRole('combobox', { name: /Sort decks/ }).click();
  await page.getByRole('option', { name: 'My order' }).click();
  const tile = (id: string) => page.locator('[data-deck-id=' + id + ']');
  await tile('d1').locator('.drag-handle').hover();
  await page.mouse.down();
  await tile('d0').hover();
  await expect(tile('d0')).toHaveCSS('outline-style', 'dashed');
  await tile('d2').hover();
  await expect.soft(tile('d2')).not.toHaveCSS('outline-style', 'dashed', { timeout: 500 });
  await page.mouse.up();
  const status = page.locator('app-deck-list [role=status]');
  await expect
    .soft(status)
    .toHaveText('Reorder decks within the same folder. Use Move to folder to change folders.', {
      timeout: 500,
    });
  expect.soft((await status.boundingBox())!.width).toBeGreaterThan(1);
  await expect.soft(status).toBeInViewport();
  expect.soft(bodies).toEqual([]);
  await tile('d2').locator('.menu-btn').click();
  await expect
    .soft(page.getByRole('menuitem', { name: 'Move up' }))
    .toHaveCount(0, { timeout: 500 });
  await page.getByRole('menuitem', { name: 'Move down' }).click();
  await expect(page.locator('.deck-card').nth(2)).toHaveAttribute('data-deck-id', 'd3');
  expect(bodies).toEqual([{ folderId: 'f1', seen: ['d2', 'd3'], deckIds: ['d3', 'd2'] }]);
  await expect(tile('d2').locator('.menu-btn')).toBeFocused();
  const result = 'Atraxa Counters moved to position 2 of 2.';
  await expect(page.getByText(result, { exact: true })).toHaveCount(1);
  await expect(status).toHaveText(result);
});

test('My order keeps phone facts together and folder names aligned', async ({
  page,
  context,
}, info) => {
  const desktop = info.project.name === 'desktop-1280';
  test.skip(!desktop && !['se-375', 'forced-colors'].includes(info.project.name));
  await list(page, 12, 12);
  await fonts(page, 'dejavu');
  await openRoute(page, context, route);
  await page.getByRole('combobox', { name: /Sort decks/ }).click();
  await page.getByRole('option', { name: 'My order' }).click();
  await sweep(page, {
    widths: desktop ? [1280] : [320, 344, 375],
    scales: [1, 2],
    each: async ({ width, scale, where }) => {
      await capture(page, 'manual-' + width + '-' + scale);
      if (width === 375 && scale === 1) await checkPhoneRows(page);
      await noHorizontalScroll(page, where);
      expect(
        await page.locator('.list-content').evaluate((n) => n.scrollWidth - n.clientWidth),
        where,
      ).toBe(0);
      const buttons = page.locator('.deck-actions').first().locator('.drag-handle,.menu-btn');
      const size = ctlHeight(info.project.use.hasTouch, width);
      const boxes = await buttons.evaluateAll((nodes) =>
        nodes.map((n) => {
          const { x, y, width, height } = n.getBoundingClientRect();
          return { x, y, width, height };
        }),
      );
      expect(boxes).toHaveLength(2);
      if (width < 640) {
        expect(boxes[0].y, where).toBe(boxes[1].y);
        expect(boxes[0].x + boxes[0].width, where).toBeLessThanOrEqual(boxes[1].x);
      }
      for (const b of boxes) {
        expect(b.width).toBeGreaterThanOrEqual(size);
        expect(b.height).toBeGreaterThanOrEqual(size);
      }
      if (width !== 344) {
        await page.locator('.folder-trigger').click();
        await settle(page);
        await capture(page, 'dialog-' + width + '-' + scale);
        const edges = await page.locator('.folder-options button').evaluateAll((nodes) =>
          nodes.map((n) => {
            const range = document.createRange();
            range.selectNodeContents(n);
            return range.getBoundingClientRect().left;
          }),
        );
        expect(edges).toHaveLength(13);
        expect.soft(new Set(edges).size, where + ' name columns').toBe(1);
        await page.getByRole('button', { name: 'Draft', exact: true }).click();
        await expect(page.locator('.deck-card')).toHaveCount(6);
        await settle(page);
        await capture(page, 'folder-' + width + '-' + scale);
        await page.locator('.folder-trigger').click();
        await page.locator('.folder-options button').first().click();
        await expect(page.locator('.deck-card')).toHaveCount(12);
        const input = page.locator('.deck-tools input');
        await input.fill('missing');
        await expect(page.getByText('No matching decks')).toBeVisible();
        await settle(page);
        await capture(page, 'no-match-' + width + '-' + scale);
        await input.fill('');
        await expect(page.locator('.deck-card')).toHaveCount(12);
      }
    },
  });
});

test('failed deck load offers retry at phone and desktop widths', async ({
  page,
  context,
}, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name));
  await page.route('**/api/decks', (r) =>
    r.fulfill({ status: 503, json: { detail: 'Unavailable' } }),
  );
  await openRoute(page, context, { ...route, ready: 'app-load-error' });
  await sweep(page, {
    widths: info.project.name === 'se-375' ? [320, 375] : [1280],
    scales: [1, 2],
    each: async ({ width, scale }) => {
      const retry = page.getByRole('button', { name: 'Try again' });
      await page.locator('.list-content').evaluate((n) => (n.scrollTop = 0));
      await capture(page, 'failed-' + width + '-' + scale);
      if (scale === 2) {
        await retry.scrollIntoViewIfNeeded();
        await capture(page, 'failed-retry-' + width + '-' + scale);
      }
      await expect(retry).toBeInViewport();
    },
  });
  await list(page, 1, 0);
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.getByRole('combobox', { name: /Sort decks/ }).click();
  await page.getByRole('option', { name: 'My order' }).click();
  await expect(page.locator('.deck-card')).toHaveCount(1);
  await expect(page.locator('.drag-handle')).toHaveCount(0);
});
