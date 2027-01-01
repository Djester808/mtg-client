import type { BrowserContext, Page } from '@playwright/test';
import { FORUM_POST } from './support/forum-post';
import deck from './fixtures/deck-detail.json';
import {
  sweep,
  sweepFixtures,
  resize,
  ctlHeight,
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
import { DECK_READY, moreItem, openMore, pickMore } from './support/deck-page';
import { openDeckView } from './support/deck-view';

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
      ready: DECK_READY,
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
      const summary = header.locator('.deck-tag-summary');
      if (await summary.count()) await summary.click();
      else await pickMore(page, 'Tags');
      const home = page.locator('.side-panel.is-open');
      await settle(page);
      await expect(home.locator('.deck-tag')).toHaveText(tags);
      const items = home.locator('.deck-tag,.deck-tag-input');
      await expect(items).toHaveCount(count + 1);
      const boxes = await items.evaluateAll((nodes) =>
        nodes.map((n) => {
          const { x, y, right, bottom } = n.getBoundingClientRect();
          // A chip's remove button has a full-size target around its mark (a pseudo-element),
          // so a chip is measured by what it draws: its text and the button's own box.
          let overflow = n.scrollWidth - n.clientWidth;
          if (n.matches('.deck-tag')) {
            const content = document.createRange();
            content.selectNodeContents(n);
            const drawn = content.getBoundingClientRect();
            overflow = Math.max(drawn.right - right, x - drawn.left);
          }
          return { x, y, right, bottom, overflow };
        }),
      );

      await capture(page, 'deck-actions-' + count + '-' + width + '-' + scale);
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
      await page.getByRole('button', { name: 'Close tags' }).click();
      const menu = await openMore(page);
      for (const item of ['Publish', 'Export'] as const)
        await moreItem(menu, item).click({ trial: true });
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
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
    ready: DECK_READY,
    signedIn: true,
  });
  await openBuild(page);
  await page.getByRole('tab', { name: 'Deck (60)' }).click();
  const rows = page.locator('.deck-list app-deck-build-row');
  await expect(rows).toHaveCount(60);
  await sweep(page, {
    widths: [...phones, { width: 844, height: 390 }],
    scales: [1, 2],
    each: async ({ where }) => {
      await noHorizontalScroll(page, where);
      await capture(page, 'build-' + where);
      for (const board of ['Side', 'Maybe', 'Main']) {
        const menu = page.getByRole('combobox', { name: /Board/ });
        await menu.click();
        await page.getByRole('option', { name: new RegExp('^' + board) }).click();
        await expect(rows.first().locator('.row-name')).toHaveText(
          new RegExp('^' + board.toLowerCase() + ' card '),
        );
        await expect(page.getByRole('tab', { name: 'Deck (60)' })).toHaveAttribute(
          'aria-selected',
          'true',
        );
        for (const [name, button] of [
          ['Board', menu],
          ['Done', page.getByRole('button', { name: 'Done' })],
          ['first step', rows.first().locator('.steps button').first()],
        ] as const) {
          await button.click({ trial: true });
          // A press or a hand-over still easing reads a hair under the settled size.
          await settleLayout(page);
          const box = (await button.boundingBox())!;
          expect(
            Math.min(box.height, box.width),
            `${where}: ${board}, ${name}`,
          ).toBeGreaterThanOrEqual(44);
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
    ready: DECK_READY,
    signedIn: true,
  });
  if (tall) await expect(page.locator('.detail-header .header-name')).toContainText('Championship');
}

/** Build, the way a reader reaches it: through the deck's View panel. */
async function openBuild(page: Page) {
  await (await openDeckView(page)).getByRole('button', { name: 'Build' }).click();
}

for (const tall of [false, true]) {
  test(
    'Build shows whole filter rows with ' +
      (tall ? 'four tags and a long name' : 'normal and doubled text'),
    async ({ page, context }, info) => {
      test.skip(!['se-375', 'forced-colors'].includes(info.project.name));
      await deckPage(page, context, tall);
      await openBuild(page);
      const toggle = page.locator('.build-head .filters');
      const sheet = page.getByRole('dialog', { name: 'Filters' });
      await sweep(page, {
        widths: phones.slice(0, 2),
        scales: [1, 2],
        each: async ({ where }) => {
          const id = where + (tall ? '-long' : '-normal');
          await settleLayout(page);
          await noHorizontalScroll(page, id);
          await capture(page, 'build-closed-' + id);
          expect(
            await page.locator('.build-head').evaluate((el) => el.scrollHeight - el.clientHeight),
            id,
          ).toBeLessThanOrEqual(1);
          await expect(toggle).toHaveAttribute('aria-expanded', 'false');
          const rest = await toggle.evaluate((el) => getComputedStyle(el).backgroundColor);
          await toggle.click();
          await expect(toggle).toHaveAttribute('aria-expanded', 'true');
          await settleLayout(page);
          if (info.project.use.forcedColors !== 'active')
            expect(await toggle.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe(
              rest,
            );
          await expect(sheet.locator('[data-chips="colors"] button')).toHaveCount(7);
          await expect(sheet.locator('[data-chips="sort"] .chip-row')).toHaveCount(1);
          await capture(page, 'build-filters-' + id);
          await noHorizontalScroll(page, id);
          const close = sheet.getByRole('button', { name: 'Done', exact: true });
          const top = (await close.boundingBox())!.y;
          for (const button of [
            sheet.locator('[data-chips="colors"] button').first(),
            sheet.locator('button[data-chips="sort-dir"]'),
          ]) {
            await button.scrollIntoViewIfNeeded();
            await button.click({ trial: true });
            // 0.99: a quarter of a pixel is lost to fractional layout under the sheet's head.
            await expect(button).toBeInViewport({ ratio: 0.99 });
            await expect(close).toBeInViewport({ ratio: 1 });
          }
          expect(Math.abs((await close.boundingBox())!.y - top)).toBeLessThanOrEqual(1);
          await capture(page, 'build-sort-' + id);
          await close.click();
          await expect(toggle).toBeFocused();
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

// The deck page's filters are the collection's panel, with its own specs.
for (const host of ['shared', 'build', 'home', 'binder']) {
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
      if (host === 'build') await openBuild(page);
    }
    const facets = page.locator(
      (host === 'build' || host === 'binder' ? 'app-card-search-panel.is-open ' : '') +
        'app-filter-facets:visible',
    );
    const toggle = facets.locator('.fx-toggle');
    if (host === 'build') {
      const filters = page.locator('.build-head .filters');
      await filters.press('Enter');
      await settleLayout(page);
      const close = page
        .getByRole('dialog', { name: 'Filters' })
        .getByRole('button', { name: 'Done', exact: true });
      await expect(close).toBeFocused();
      await capture(page, 'build-facet-focus-375');
      await expect(close).toHaveCSS('outline-style', 'solid');
      await page.keyboard.press('Escape');
      await expect(filters).toBeFocused();
      // Build draws labelled chip rows, not the facet drawer the checks below measure.
      return;
    } else {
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
            await toggle
              .locator('.fx-toggle-pill')
              .evaluate((n) => getComputedStyle(n).outlineColor),
          )
          .toBe(ink);
      }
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
  // The shared deck keeps the grid button beside its search.
  await sharedDeck(page, context);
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

test('landscape flags share Filters and leave room to type', async ({ page, context }, info) => {
  await resize(page, { width: 667, height: 375 });
  await deckPage(page, context);
  await openBuild(page);
  const build = page.locator('app-deck-build');
  const input = build.getByRole('textbox', { name: 'Search cards' });
  const toggle = build.getByRole('button', { name: 'Filters', exact: true });
  const sheet = build.getByRole('dialog', { name: 'Filters' });
  const flags = sheet.getByRole('switch');
  await input.fill('lightning bo');
  await sweep(page, {
    widths: [
      { width: 667, height: 375 },
      { width: 740, height: 360 },
      { width: 844, height: 390 },
    ],
    scales: [1, 2],
    each: async ({ width, where }) => {
      await expect(input).toHaveValue('lightning bo');
      expect.soft(await input.evaluate((el) => el.scrollWidth - el.clientWidth), where).toBe(0);
      await expect(input).toBeInViewport({ ratio: 1 });
      await expect(toggle).toBeInViewport({ ratio: 1 });
      expect
        .soft((await build.locator('.results').boundingBox())!.height, where)
        .toBeGreaterThanOrEqual(132);
      await noHorizontalScroll(page, where);
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await expect(flags).toHaveCount(3);
      await settle(page);
      const size = ctlHeight(!!info.project.use.hasTouch, width);
      for (const flag of await flags.all()) {
        await flag.scrollIntoViewIfNeeded();
        const box = (await flag.boundingBox())!;
        expect.soft(box.width, where).toBeGreaterThanOrEqual(size);
        expect.soft(box.height, where).toBeGreaterThanOrEqual(size);
        await expect(flag).toBeInViewport({ ratio: 1 });
        await flag.click({ trial: true });
      }
      await sheet.getByRole('button', { name: 'Done', exact: true }).click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(toggle).toBeFocused();
    },
  });
});
