import type { BrowserContext, Page } from '@playwright/test';
import { FORUM_POST } from './support/forum-post';
import deck from './fixtures/deck-detail.json';
import {
  sweep,
  sweepFixtures,
  noHorizontalScroll,
  capture,
  test,
  expect,
  fonts,
  routeFixtures,
  openRoute,
  openScreen,
  settleLayout,
  textScale,
  settle,
} from './support/kit';

for (const count of [0, 3, 4]) {
  test('deck tags clear both actions with ' + count + ' tags', async ({ page, context }) => {
    const tags = ['Tribal aggro', 'Budget', 'Kitchen table', 'Commander'].slice(0, count);
    await fonts(page, 'dejavu');
    await routeFixtures(page);
    await page.route('**/api/decks/' + deck.id, (r) =>
      r.fulfill({ json: { ...deck, tags, isPublished: false } }),
    );
    await openRoute(page, context, {
      id: 'deck-detail',
      path: '/deck/' + deck.id,
      ready: '.publish-btn',
      signedIn: true,
    });
    const original = page.viewportSize()!;
    for (const [width, height, scale] of [
      [original.width, original.height, 1],
      [375, 667, 1.25],
      [667, 375, 2],
      [320, 667, 2],
    ] as const) {
      if ((width === 667 || scale === 1.25) && count !== 3) continue;
      await page.setViewportSize({ width, height });
      await textScale(page, scale);
      await settle(page);
      const header = page.locator('.detail-header');
      await expect(header.locator('.deck-tag')).toHaveText(tags);
      const items = header.locator('.deck-tag,.deck-tag-input,.publish-btn,.export-btn');
      await expect(items).toHaveCount(count + 3);
      const boxes = await items.evaluateAll((nodes) =>
        nodes.map((n) => {
          const { x, y, right, bottom } = n.getBoundingClientRect();
          return { x, y, right, bottom, overflow: n.scrollWidth - n.clientWidth };
        }),
      );

      await capture(page, 'deck-actions-' + count + '-' + width + '-' + scale);
      if (width === 667 && scale === 2) {
        for (const button of await header.locator('.export-btn,.publish-btn').all()) {
          await button.scrollIntoViewIfNeeded();
          await button.click({ trial: true });
        }
        await capture(page, 'deck-actions-landscape-scrolled');
      }
      if (width === 320 && scale === 2 && count) {
        const row = (await header.locator('.header-actions').boundingBox())!;
        for (const action of boxes.slice(-2)) {
          expect.soft(action.x).toBeCloseTo(row.x, 0);
          expect.soft(action.right - action.x).toBeCloseTo(row.width, 0);
        }
      }
      for (const box of boxes) {
        expect(box.right).toBeGreaterThan(box.x);
        expect(box.right).toBeLessThanOrEqual(page.viewportSize()!.width);
        expect(box.overflow).toBeLessThanOrEqual(1);
      }
      for (const [i, tag] of boxes.entries()) {
        for (const action of boxes.slice(i + 1))
          expect
            .soft(
              tag.right <= action.x ||
                action.right <= tag.x ||
                tag.bottom <= action.y ||
                tag.y >= action.bottom,
            )
            .toBe(true);
      }
    }
  });
}

const phones = [
  { width: 375, height: 667 },
  { width: 360, height: 640 },
  { width: 667, height: 375 },
  { width: 320, height: 667 },
];

test('Build split keeps each board and its cards reachable', async ({ page, context }, info) => {
  test.skip(!['se-375', 'forced-colors'].includes(info.project.name));
  test.setTimeout(120_000);
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  const cards = Array.from({ length: 62 }, (_, i) => {
    const board = i < 60 ? 'main' : i === 60 ? 'side' : 'maybe';
    const card = deck.cards[1];
    return {
      ...card,
      id: 'card-' + i,
      oracleId: 'oracle-' + i,
      board,
      quantity: 1,
      cardDetails: { ...card.cardDetails, name: board + ' card ' + i },
    };
  });
  await page.route('**/api/decks/' + deck.id, (r) => r.fulfill({ json: { ...deck, cards } }));
  await openRoute(page, context, {
    id: 'deck-detail',
    path: '/deck/' + deck.id,
    ready: '.tool-btn',
    signedIn: true,
  });
  await page.locator('.cgf-menu-btn').click();
  await page.locator('.cgf-clusters .build-toggle').click();
  const side = page.locator('app-card-side-list');
  const search = page.locator('app-card-search-panel.is-open');
  const tabs = side.locator('.board-tab');
  const rows = side.locator('.side-list-row');
  await expect(rows).toHaveCount(60);
  await sweep(page, {
    widths: [...phones, { width: 844, height: 390 }],
    scales: [1, 2],
    each: async ({ width, scale, where }) => {
      for (const open of [false, true]) {
        const toggle = search.locator('.fx-toggle');
        if ((await toggle.getAttribute('aria-expanded')) !== String(open)) await toggle.click();
        await expect(toggle).toHaveAttribute('aria-expanded', String(open));
        await settle(page);
        await capture(page, 'build-' + where + '-' + open);
        await noHorizontalScroll(page, where);
        if (width >= 640) {
          const body = (await page.locator('.detail-body').boundingBox())!;
          const listWidth = (await side.boundingBox())!.width;
          expect
            .soft(listWidth, where)
            .toBeCloseTo(width === 844 ? 280 : Math.min(280, body.width / 2), 0);
          expect
            .soft(
              await search.locator('.panel-title').evaluate((n) => {
                const node = n.lastChild!;
                const range = document.createRange();
                range.setStart(node, node.textContent!.indexOf('Cards'));
                range.setEnd(node, node.textContent!.indexOf('Cards') + 5);
                return range.getClientRects().length;
              }),
              where,
            )
            .toBe(1);
        } else {
          const list = side.locator('.side-list-rows');
          expect.soft(await list.evaluate((n) => n.clientHeight), where).toBe(96);
          expect.soft(await list.evaluate((n) => getComputedStyle(n).overflowY)).toBe('auto');
          if (scale === 1 && width >= 360) {
            const tops = await tabs.evaluateAll((ns) =>
              ns.map((n) => n.getBoundingClientRect().top),
            );
            expect.soft(new Set(tops).size, where).toBe(1);
            await expect.soft(tabs.first()).toHaveCSS('font-size', '12px');
            // The shell yields only the extra height needed to finish the filter rows.
            const shell = page.locator('.detail-shell');
            const extra = await shell.evaluate((n) => n.scrollHeight - n.clientHeight);
            const available = width === 375 ? 254 : 227;
            expect.soft(extra, where).toBe(Math.max(0, (open ? 300 : 250) - available));
            await shell.evaluate((n) => (n.scrollTop = n.scrollHeight));
            expect
              .soft(
                await rows.evaluateAll(
                  (ns) =>
                    ns.filter((n) => {
                      const r = n.getBoundingClientRect();
                      const box = n.closest('.side-list-rows')!.getBoundingClientRect();
                      return r.top >= box.top && r.bottom <= Math.min(box.bottom, innerHeight);
                    }).length,
                ),
                where,
              )
              .toBe(2);
            const third = (await rows.nth(2).boundingBox())!;
            const block = (await list.boundingBox())!;
            expect.soft(block.y + block.height - third.y, where).toBeGreaterThan(0);
            if (width === 375) {
              const panel = (await search.boundingBox())!;
              expect.soft(panel.height, where).toBeGreaterThanOrEqual(250);
              if (open) {
                const chips = search.locator('.fx-colors button');
                await expect(chips).toHaveCount(7);
                for (const chip of await chips.all()) {
                  await expect.soft(chip).toBeInViewport({ ratio: 1, timeout: 300 });
                }
              } else {
                const hint = search.locator('.search-hint');
                await expect(hint).toHaveText('Search cards or use filters above');
                const visible = await hint.evaluate((n, bottom) => {
                  const range = document.createRange();
                  range.selectNodeContents(n);
                  const text = range.getBoundingClientRect();
                  const body = n.closest('.panel-body')!.getBoundingClientRect();
                  return (
                    text.height > 0 &&
                    text.top >= body.top &&
                    text.bottom <= Math.min(body.bottom, bottom)
                  );
                }, panel.y + panel.height);
                expect.soft(visible, where).toBe(true);
              }
            }
          }
        }
        for (const button of [
          side.locator('.build-toggle'),
          search.locator('.panel-close'),
          toggle,
        ]) {
          await button.click({ trial: true });
          const box = (await button.boundingBox())!;
          expect(Math.min(box.width, box.height), where).toBeGreaterThanOrEqual(44);
        }
        for (const [index, name] of [
          [1, 'side'],
          [2, 'maybe'],
          [0, 'main'],
        ] as const) {
          const tab = tabs.nth(index);
          await tab.click();
          await expect(tab).toHaveAttribute('aria-checked', 'true');
          expect((await tab.boundingBox())!.height).toBeGreaterThanOrEqual(44);
          await expect(rows.first().locator('.row-name')).toHaveText(
            new RegExp('^' + name + ' card '),
          );
          await rows.first().click({ trial: true });
        }
      }
    },
  });
});

async function sharedDeck(page: Page, context: BrowserContext) {
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  await sweepFixtures(page, 'forum-post');
  await openRoute(page, context, {
    id: 'forum-post',
    path: '/forum/' + FORUM_POST,
    ready: '.copy-deck-btn',
    signedIn: true,
  });
  const trigger = page.locator('.cgf-menu-btn');
  const panel = page.locator('.cgf-clusters');
  const close = panel.getByRole('button', { name: 'Close filters' });
  const toggle = panel.locator('.fx-toggle');
  return { trigger, panel, close, toggle };
}

test('Shared deck expanded chips fit below navigation and close to the trigger', async ({
  page,
  context,
}, info) => {
  test.skip(!['se-375', 'forced-colors'].includes(info.project.name));
  const { trigger, panel, close, toggle } = await sharedDeck(page, context);
  await sweep(page, {
    widths: phones,
    scales: [1, 2],
    each: async ({ width, height, where, scale }) => {
      await trigger.click();
      await settle(page);
      await expect(close).toBeHidden();
      await capture(page, 'shared-closed-' + where);
      await toggle.click();
      await settle(page);
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      const box = (await panel.boundingBox())!;
      const nav = (await page.locator('main.app-content').boundingBox())!;
      expect.soft(box.y, where).toBeGreaterThanOrEqual(nav.y);
      expect.soft(box.y + box.height, where).toBeLessThanOrEqual(height);
      expect.soft(box.x, where).toBeGreaterThanOrEqual(0);
      expect.soft(box.x + box.width, where).toBeLessThanOrEqual(width);
      await capture(page, 'shared-open-' + where);
      if (scale === 1 && (width === 375 || width === 360))
        expect.soft(await panel.evaluate((n) => n.scrollHeight - n.clientHeight), where).toBe(0);
      await expect(close).toBeVisible({ timeout: 1000 });
      const corner = (await close.boundingBox())!;
      expect(Math.min(corner.height, corner.width)).toBeGreaterThanOrEqual(44);
      expect(corner.y - box.y).toBeLessThanOrEqual(14);
      expect(box.x + box.width - corner.x - corner.width).toBeLessThanOrEqual(16);
      // A sticky Close must not take a tap from a picker beside it.
      const covered = await panel
        .locator('.cgf-controls-line button:visible')
        .evaluateAll((buttons, close) => {
          return buttons
            .filter((button) => {
              const b = button.getBoundingClientRect();
              return b.right > close.x && b.top < close.y + close.height && b.bottom > close.y;
            })
            .map((b) => b.getAttribute('title'));
        }, corner);
      expect.soft(covered, where).toEqual([]);
      await panel.getByRole('button', { name: 'Blue', exact: true }).click();
      await settle(page);
      if (scale === 1 && (width === 375 || width === 360))
        expect(await panel.evaluate((n) => n.scrollHeight - n.clientHeight)).toBe(0);
      await panel.evaluate((n) => (n.scrollTop = n.scrollHeight));
      await capture(page, 'shared-scrolled-' + where);
      await expect(close).toBeInViewport({ ratio: 1 });
      const main = page.locator('main.app-content');
      const scroll = await main.evaluate((n) => n.scrollTop);
      if (scale === 2) await close.press('Enter');
      else await close.click();
      await expect(trigger).toBeFocused();
      await expect(panel).toBeHidden();
      expect(await main.evaluate((n) => n.scrollTop)).toBe(scroll);
      // Reopening remembers the disclosure. Exercise both ways out before
      // collapsing it again for the next size.
      await trigger.click();
      await expect(close).toBeVisible();
      if (scale === 1) await page.keyboard.press('Escape');
      else await page.touchscreen.tap(2, 100);
      await expect(panel).toBeHidden();
      await trigger.click();
      await toggle.click();
      await expect(close).toBeHidden();
      await page.keyboard.press('Escape');
      await expect(panel).toBeHidden();
      await noHorizontalScroll(page, where);
    },
  });
});

async function deckPage(page: Page, context: BrowserContext, tall = false) {
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  if (tall) {
    const tags = ['Tribal aggro', 'Budget', 'Kitchen table', 'Commander'];
    const name = 'Pauper Faeries and the Very Long Road to the Championship';
    await page.route('**/api/decks/' + deck.id, (r) =>
      r.fulfill({ json: { ...deck, name, tags } }),
    );
  }
  await openRoute(page, context, {
    id: 'deck-detail',
    path: '/deck/' + deck.id,
    ready: '.tool-btn',
    signedIn: true,
  });
  if (tall) await expect(page.locator('.detail-header .deck-tag')).toHaveCount(4);
  await page.locator('.cgf-menu-btn').click();
}

for (const tall of [false, true]) {
  test(
    'Build shows whole filter rows with ' +
      (tall ? 'four tags and a long name' : 'normal and doubled text'),
    async ({ page, context }, info) => {
      test.skip(!['se-375', 'forced-colors'].includes(info.project.name));
      await deckPage(page, context, tall);
      await page.locator('.cgf-clusters .build-toggle').click();
      const search = page.locator('app-card-search-panel.is-open');
      const toggle = search.locator('.fx-toggle');
      if (tall && info.project.name === 'se-375') {
        await textScale(page, 2);
        for (const suffix of ['', '-filters']) {
          if (suffix) await toggle.click();
          await settleLayout(page);
          await page.screenshot({
            path: 'node_modules/.cache/after3/build-375x667-200-longname' + suffix + '.png',
          });
        }
        await textScale(page, 1);
      }
      await sweep(page, {
        widths: phones.slice(0, 2),
        scales: tall ? [1] : [1, 2],
        each: async ({ where }) => {
          for (const open of [false, true]) {
            if ((await toggle.getAttribute('aria-expanded')) !== String(open)) await toggle.click();
            await settleLayout(page);
            const measured = await search.evaluate((el, open) => {
              el.scrollTop = 0;
              const top = el.getBoundingClientRect().top + el.clientTop;
              const bottom = top + el.clientHeight;
              const rows = (selector: string) =>
                Array.from(el.querySelectorAll(selector), (n) => {
                  const r = n.getBoundingClientRect();
                  return {
                    top: r.top - top,
                    bottom: r.bottom - top,
                    whole: r.height > 0 && r.top >= top && r.bottom <= bottom,
                    partial: r.top < bottom && r.bottom > bottom,
                  };
                });
              const required = rows(
                open ? '.fx-toggle,.fx-colors button' : '.fx-toggle,[data-chips^="sort"] .chip-row',
              );
              return {
                height: el.clientHeight,
                required,
                cut: rows('app-filter-chips button,[role=radiogroup]').filter((r) => r.partial),
              };
            }, open);
            const id = where + ' tall=' + tall + ' open=' + open;
            await capture(page, 'build-rows-' + id);
            expect.soft(measured.height, id).toBeGreaterThanOrEqual(250);
            expect(measured.required, id).toHaveLength(open ? 8 : 3);
            expect
              .soft(
                measured.required.filter((r) => !r.whole),
                id,
              )
              .toEqual([]);
            if (open) expect.soft(measured.cut, id).toEqual([]);
          }
        },
      });
    },
  );
}

for (const mode of ['click', 'tap', 'keyboard'])
  test('Covering filters isolate navigation with ' + mode, async ({ page, context }, info) => {
    await page.setViewportSize(phones[0]);
    const { trigger, panel, toggle, close } = await sharedDeck(page, context);
    test.skip(mode === 'tap' && !info.project.use.hasTouch);
    await trigger.click();
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') {
      if (mode === 'keyboard') await toggle.press('Enter');
      else if (mode === 'tap') await toggle.tap();
      else await toggle.click();
    }
    await expect(close).toBeFocused();
    await settleLayout(page);
    if (info.project.name === 'se-375')
      await page.screenshot({ path: 'node_modules/.cache/after3/close-' + mode + '.png' });
    expect
      .soft(await close.evaluate((n) => getComputedStyle(n).outlineStyle !== 'none'), mode)
      .toBe(mode === 'keyboard');
    const nav = page.locator('app-navbar .nav-logo');
    const box = (await nav.boundingBox())!;
    const url = page.url();
    await nav.evaluate((n) =>
      n.addEventListener('click', () => n.setAttribute('data-hit', 'yes'), { once: true }),
    );
    await (mode === 'tap'
      ? page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
      : page.mouse.click(box.x + box.width / 2, box.y + box.height / 2));
    await expect(panel).toBeHidden({ timeout: 1500 });
    await expect(page).toHaveURL(url);
    expect(await nav.getAttribute('data-hit')).toBeNull();
  });

test('Covering Set options stay inside the dialog and dismiss first', async ({ page, context }) => {
  await page.setViewportSize(phones[0]);
  const { trigger, panel, toggle } = await sharedDeck(page, context);
  await trigger.click();
  await toggle.click();
  const set = panel.locator('.set-filter-menu button').first();
  await set.click();
  const options = page.locator('.asm-menu [role=option]');
  await expect(options.first()).toBeVisible();
  expect.soft(await panel.locator('.asm-menu').count()).toBe(1);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Escape');
  await expect(options).toHaveCount(0);
  await expect(panel).toBeVisible();
  await set.click();
  await page.keyboard.press('ArrowDown');
  const choice = options.nth(1);
  await expect(choice).toBeInViewport({ ratio: 1 });
  const name = await choice.innerText();
  await choice.click();
  await expect(set).toContainText(name.trim());
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
});

test('Shared Close clears every covering panel control throughout scrolling', async ({
  page,
  context,
}) => {
  const { trigger, panel, toggle } = await sharedDeck(page, context);
  await sweep(page, {
    widths: phones,
    scales: [1, 2],
    each: async ({ where, width }) => {
      await trigger.click();
      if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
      await expect(panel.locator('.cgf-close')).toBeVisible();
      await settle(page);
      await settleLayout(page);
      const result = await panel.evaluate((el) => {
        const close = el.querySelector('.cgf-close')!;
        const controls = Array.from(
          el.querySelectorAll('button,input,select,textarea,a[href],[tabindex],[role=button]'),
        ).filter((c) => c !== close && c.getClientRects().length);
        const end = el.scrollHeight - el.clientHeight;
        for (let i = 0; i <= end; i++) {
          el.scrollTop = i;
          const a = close.getBoundingClientRect();
          for (const control of controls) {
            const b = control.getBoundingClientRect();
            if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top)
              return {
                end,
                count: controls.length,
                overlap: {
                  i,
                  control: control.getAttribute('title'),
                  a: a.toJSON(),
                  b: b.toJSON(),
                },
              };
          }
        }
        return { end, count: controls.length, overlap: null };
      });
      expect
        .soft(
          await panel.evaluate(
            (el) => getComputedStyle(el).paddingLeft === getComputedStyle(el).paddingRight,
          ),
          where,
        )
        .toBe(true);
      await capture(page, 'cover-scroll-' + where);
      expect(result.count).toBeGreaterThan(0);
      if (width === 667) expect(result.end).toBeGreaterThan(0);
      expect.soft(result.overlap, where).toBeNull();
      await panel.locator('.cgf-close').click();
      await settleLayout(page);
    },
  });
});

test('Shared covering filters escape every size container', async ({ page, context }) => {
  const { trigger, panel, toggle } = await sharedDeck(page, context);
  await page.setViewportSize(phones[0]);
  await trigger.click();
  await toggle.click();
  for (const size of [phones[0], phones[2]]) {
    await page.setViewportSize(size);
    await settleLayout(page);
    await expect(panel).toHaveCSS('position', 'fixed');
    expect
      .soft(
        await panel.evaluate((el) => {
          const containers = [];
          for (let n = el.parentElement; n; n = n.parentElement)
            if (getComputedStyle(n).containerType !== 'normal') containers.push(n.tagName);
          return containers;
        }),
      )
      .toEqual([]);
  }
});

test('Shared dialog contains focus and page scroll only while covering', async ({
  page,
  context,
}, info) => {
  await page.setViewportSize(phones[0]);
  const { trigger, panel, toggle, close } = await sharedDeck(page, context);
  const main = page.locator('main.app-content');
  const scroll = () => main.evaluate((n) => n.scrollTop);
  await trigger.click();
  await toggle.press('Enter');
  await settleLayout(page);
  const start = await scroll();
  expect(await main.evaluate((n) => n.scrollHeight - n.clientHeight)).toBeGreaterThan(0);
  await page.mouse.move(2, 150);
  await page.mouse.wheel(0, 180);
  await settleLayout(page);
  expect.soft(await scroll(), 'wheel outside').toBe(start);
  if (info.project.use.hasTouch) {
    const cdp = await context.newCDPSession(page);
    for (const y of [450, 410, 370, 330, 290]) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: y === 450 ? 'touchStart' : 'touchMove',
        touchPoints: [{ x: 2, y }],
      });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    await settleLayout(page);
    expect.soft(await scroll(), 'swipe outside').toBe(start);
  }
  await expect.soft(panel).toHaveRole('dialog', { timeout: 500 });
  await expect.soft(panel).toHaveAccessibleName('Deck filters', { timeout: 500 });
  await expect.soft(panel).toHaveAttribute('aria-modal', 'true', { timeout: 500 });
  await expect.soft(close).toBeFocused({ timeout: 500 });
  await page.keyboard.press('Shift+Tab');
  await expect.soft(panel.locator('.set-filter-menu button').first()).toBeFocused({ timeout: 500 });
  await page.keyboard.press('Tab');
  await expect.soft(close).toBeFocused({ timeout: 500 });
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect.soft(trigger).toBeFocused({ timeout: 500 });
  expect.soft(await scroll()).toBe(start);
  await trigger.click();
  await expect(close).toBeFocused();
  await page.setViewportSize(phones[2]);
  await expect(panel).toHaveAttribute('role', 'dialog');
  await settleLayout(page);
  await page.keyboard.press('Shift+Tab');
  await expect.soft(panel.locator('.fx-cmc button').last()).toBeFocused({ timeout: 500 });
  await page.keyboard.press('Tab');
  await expect.soft(close).toBeFocused({ timeout: 500 });
  await page.setViewportSize({ width: 1280, height: 800 });
  await settleLayout(page);
  await expect(close).toBeHidden();
  await expect(panel).toBeVisible();
  for (const attr of ['role', 'aria-modal', 'aria-label'])
    expect(await panel.getAttribute(attr)).toBeNull();
  await expect(main).toHaveCSS('overflow-y', 'auto');
  await expect(trigger).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(panel.locator('button:focus')).toHaveCount(1);
  await page.keyboard.press('Shift+Tab');
  await expect(trigger).toBeFocused();
  await page.setViewportSize(phones[0]);
  await expect(close).toBeFocused();
  await toggle.click();
  await expect(toggle).toBeFocused();
  await expect(main).toHaveCSS('overflow-y', 'auto');
  expect(await panel.getAttribute('role')).toBeNull();
  await toggle.press('Enter');
  await close.click();
  await expect(trigger).toBeFocused();
});

for (const host of ['shared', 'deck', 'build', 'home', 'binder']) {
  test('Facet focus and alignment in ' + host, async ({ page, context }, info) => {
    test.skip(!['se-375', 'desktop-1280', 'forced-colors'].includes(info.project.name));
    await page.setViewportSize(phones[0]);
    if (host === 'shared') {
      const { trigger } = await sharedDeck(page, context);
      await trigger.click();
    } else if (host === 'home' || host === 'binder') {
      await fonts(page, 'dejavu');
      if (host === 'home') {
        await routeFixtures(page);
        await openRoute(page, context, { id: 'home', path: '/', ready: '.fx-toggle' });
      } else {
        await openScreen(page, context, 'binder');
        await page.getByRole('button', { name: /^View:/ }).click();
        await page
          .getByRole('dialog', { name: 'View' })
          .getByRole('button', { name: 'Build' })
          .click();
      }
    } else {
      await deckPage(page, context);
      if (host === 'build') await page.locator('.cgf-clusters .build-toggle').click();
    }
    const facets = page.locator(
      (host === 'build' || host === 'binder' ? 'app-card-search-panel.is-open ' : '') +
        'app-filter-facets:visible',
    );
    const toggle = facets.locator('.fx-toggle');
    await toggle.press('Enter');
    await settleLayout(page);
    if (host === 'shared') {
      await toggle.press('Tab');
      await page.keyboard.press('Shift+Tab');
    }
    await expect(toggle).toBeFocused();
    await capture(page, host + '-facet-focus-375');
    expect.soft(await toggle.evaluate((n) => getComputedStyle(n).outlineStyle)).toBe('none');
    await expect(toggle.locator('.fx-toggle-pill')).toHaveCSS('outline-width', '2px');
    await expect(toggle.locator('.fx-toggle-pill')).toHaveCSS('outline-style', 'solid');
    if (info.project.use.forcedColors === 'active') {
      const ink = await page.locator('body').evaluate((n) => getComputedStyle(n).color);
      expect
        .soft(
          await toggle.locator('.fx-toggle-pill').evaluate((n) => getComputedStyle(n).outlineColor),
        )
        .toBe(ink);
    }
    const cmc = facets.locator('.fx-cmc');
    await expect(cmc.locator('button')).toHaveCount(8);
    if ((host === 'shared' || host === 'deck') && info.project.use.hasTouch) {
      for (const size of [phones[0], phones[2]]) {
        await page.setViewportSize(size);
        await settleLayout(page);
        await expect(cmc.locator('button')).toHaveCount(size.width === 375 ? 8 : 2);
        await cmc.scrollIntoViewIfNeeded();
        await capture(page, host + '-cmc-' + size.width);
        const delta = await cmc.evaluate((el) => {
          const range = document.createRange();
          range.selectNodeContents(el.querySelector('.chip-row-label')!);
          const text = range.getBoundingClientRect();
          const chips = Array.from(el.querySelectorAll('button'), (n) => n.getBoundingClientRect());
          return (
            (text.left +
              text.right -
              Math.min(...chips.map((r) => r.left)) -
              Math.max(...chips.map((r) => r.right))) /
            2
          );
        });
        expect.soft(Math.abs(delta), String(size.width)).toBeLessThanOrEqual(0.5);
      }
    }
    await page.setViewportSize({ width: 1280, height: 800 });
    await settleLayout(page);
    await expect(toggle).toBeHidden();
    await expect(cmc.locator('button').first()).toBeVisible();
    await capture(page, host + '-facets-1280');
    if (host === 'deck' || host === 'shared') {
      const group = page.locator('.sort-group:has(.sort-select-menu)');
      expect(
        await group.evaluate((el) => {
          const { borderWidth, boxShadow } = getComputedStyle(el);
          return { borderWidth, boxShadow };
        }),
      ).toEqual({ borderWidth: '0px', boxShadow: 'none' });
    }
    await noHorizontalScroll(page, host);
    if (host === 'deck') {
      const panel = page.locator('.cgf-clusters');
      await expect(panel).toHaveCSS('display', 'flex');
      await expect(panel).toHaveCSS('position', 'absolute');
      await page.setViewportSize({ width: 1920, height: 1080 });
      await settleLayout(page);
      await expect(panel).toHaveCSS('display', 'contents');
      await expect(page.locator('.cgf-menu-btn')).toBeHidden();
      await expect(panel.locator('.build-toggle')).toBeVisible();
      await capture(page, 'deck-inline-1920');
    }
  });
}

test('Shared deck chips and Clear leave every other control in place', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  const { trigger, panel, close } = await sharedDeck(page, context);
  await sweep(page, {
    widths: [1280, 1024],
    height: 800,
    scales: [1, 2],
    each: async ({ where, scale }) => {
      await trigger.click();
      await settle(page);
      await expect(close).toBeHidden();
      await capture(page, 'shared-closed-' + where);
      const positions = () =>
        panel
          .locator('button:visible')
          .filter({ hasNotText: 'Clear' })
          .evaluateAll((ns) =>
            ns.map((n) => {
              const { x, y } = n.getBoundingClientRect();
              return [x, y];
            }),
          );
      const before = await positions();
      expect(before.length).toBeGreaterThan(10);
      const original = await panel.boundingBox();
      for (const chip of ['.color-chip', '.fx-types button', '.rarity-badge']) {
        await panel.locator(chip).first().click();
        await settle(page);
        const clear = panel.getByRole('button', { name: 'Clear', exact: true });
        await expect(clear).toBeVisible();
        if (chip === '.color-chip') await capture(page, 'shared-active-' + where);
        for (const active of [true, false]) {
          if (!active) {
            await clear.click();
            await settle(page);
            await expect(clear).toBeHidden();
          }
          expect.soft(await panel.boundingBox(), where).toEqual(original);
          expect.soft(await positions(), where).toEqual(before);
          if (scale === 1)
            expect.soft(await panel.evaluate((n) => n.scrollHeight - n.clientHeight)).toBe(0);
        }
      }
      await page.keyboard.press('Escape');
      await expect(panel).toBeHidden();
      await noHorizontalScroll(page, where);
    },
  });
});

test('Shared deck covering panel closes where it stands', async ({ page, context }, info) => {
  test.skip(!['se-375', 'forced-colors'].includes(info.project.name));
  const { trigger, panel, close, toggle } = await sharedDeck(page, context);
  for (const way of ['Close', 'Escape']) {
    await trigger.click();
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
    await expect(close).toBeVisible();
    await settle(page);
    const top = Math.round((await panel.boundingBox())!.y);
    // Every painted frame after the dismissal: gone, or still where it was.
    await panel.evaluate((n) => {
      const seen: number[] = ((window as unknown as { tops: number[] }).tops = []);
      let frames = 0;
      const tick = () => {
        if (getComputedStyle(n).display !== 'none')
          seen.push(Math.round(n.getBoundingClientRect().y));
        if (frames++ < 20) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    if (way === 'Close') await close.click();
    else await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    const tops = await page.evaluate(() => (window as unknown as { tops: number[] }).tops);
    expect(
      tops.filter((y) => Math.abs(y - top) > 2),
      way,
    ).toEqual([]);
  }
});

test('grid menu gap follows text size', async ({ page, context }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await deckPage(page, context);
  await page.keyboard.press('Escape');
  for (const width of [320, 375])
    for (const scale of [1, 1.6, 2] as const) {
      await page.setViewportSize({ width, height: 667 });
      await textScale(page, scale);
      await settle(page);
      const row = page.locator('.cgf-row:visible').first();
      const input = (await row.locator('.filter-input').boundingBox())!;
      const menu = (await row.locator('.cgf-menu-btn').boundingBox())!;
      if (scale === 1) expect.soft(input.x - (await row.boundingBox())!.x).toBe(52);
      expect.soft(input.x - menu.x - menu.width).toBeGreaterThanOrEqual(4);
    }
});

test('landscape flags share Filters and leave room to type', async ({ page, context }) => {
  await page.setViewportSize({ width: 667, height: 375 });
  await deckPage(page, context);
  await page.locator('.cgf-clusters .build-toggle').click();
  const panel = page.locator('app-card-search-panel.is-board');
  const input = panel.locator('.search-input');
  await input.fill('lightning bo');
  const toggle = panel.locator('.fx-toggle');
  for (const [width, height] of [
    [667, 375],
    [740, 360],
    [844, 390],
  ])
    for (const scale of [1, 2] as const) {
      await page.setViewportSize({ width, height });
      await textScale(page, scale);
      await settle(page);
      const matchMouse = await page.evaluate(() => matchMedia('(hover: hover)').matches);
      const bounds = (await panel.boundingBox())!;
      const line = (await toggle.boundingBox())!;
      const label = toggle.locator('.fx-label');
      // At 200% text every one of these panels has room for the word beside the flags.
      if (width === 844 || scale === 2) await expect.soft(label).toBeVisible({ timeout: 500 });
      if (width === 667 && scale === 1) await expect.soft(label).toBeHidden({ timeout: 500 });
      const flags = panel.locator('app-search-toggles button:visible');
      await expect(flags).toHaveCount(3);
      const room = await input.evaluate((el) => {
        const s = getComputedStyle(el);
        const probe = document.createElement('span');
        probe.style.cssText = 'position:fixed;visibility:hidden;white-space:pre';
        probe.style.fontFamily = s.fontFamily;
        probe.style.fontSize = s.fontSize;
        probe.style.fontWeight = s.fontWeight;
        probe.style.width = 'max-content';
        probe.textContent = 'lightning bo';
        document.body.append(probe);
        const needed = probe.getBoundingClientRect().width;
        probe.remove();
        return (
          el.getBoundingClientRect().width -
          parseFloat(s.borderLeftWidth) -
          parseFloat(s.borderRightWidth) -
          parseFloat(s.paddingLeft) -
          parseFloat(s.paddingRight) -
          needed
        );
      });
      const body = (await panel.locator('.panel-body').boundingBox())!.height;

      expect.soft(room).toBeGreaterThanOrEqual(0);
      expect
        .soft(body)
        .toBeGreaterThanOrEqual(
          scale === 1 ? (matchMouse ? (width === 667 ? 108 : height - 247) : 132) : height - 58,
        );
      for (const control of [input, toggle, ...(await flags.all())]) {
        const box = (await control.boundingBox())!;
        expect.soft(box.x).toBeGreaterThanOrEqual(bounds.x);
        expect.soft(box.x + box.width).toBeLessThanOrEqual(bounds.x + bounds.width);
        if (control === input) continue;
        expect.soft(box.width).toBeGreaterThanOrEqual(44);
        expect.soft(box.height).toBe(44);
        expect.soft(box.y).toBeCloseTo(line.y, 0);
      }
      // Trial clicks scroll the panel at large text. Measure the whole line first.
      for (const flag of await flags.all()) await flag.click({ trial: true });
    }
  // With its word hidden the pill keeps its name, and the icon glyphs stay out of it.
  await expect(toggle).toHaveAccessibleName(/^\s*Filters\s*$/);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
});
