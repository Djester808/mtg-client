import type { Page } from '@playwright/test';
import binder from './fixtures/collection-detail.json';
import deck from './fixtures/deck-detail.json';
import collections from './fixtures/collections.json';
import decks from './fixtures/decks.json';
import { deck100 } from './support/deck-100';
import {
  readInk,
  faintInks,
  openDialog,
  capture,
  ctlHeight,
  expect,
  fonts,
  noHorizontalScroll,
  openRoute,
  openScreen,
  resize,
  routeFixtures,
  settleLayout,
  sweep,
  test,
  textScale,
  tokenDump,
} from './support/kit';

const probe = '/api/rules/meta';
const retry = (page: Page) =>
  page.locator('.status-line').getByRole('button', { name: 'Try again' });
const line = (page: Page) => page.locator('.status-line');
const routes = {
  binder: '/api/collections/' + binder.id + '/query',
  deck: '/api/decks/' + deck.id,
  binders: '/api/collections',
  decks: '/api/decks',
};
type Screen = keyof typeof routes;

async function saved(page: Page, screen: Screen) {
  await fonts(page, 'dejavu');
  if (screen === 'deck') {
    await routeFixtures(page);
    await openRoute(page, page.context(), {
      id: 'deck',
      path: '/deck/' + deck.id,
      ready: '.view-trigger',
      signedIn: true,
    });
  } else await openScreen(page, page.context(), screen);
  await page.route('**/api/**', (r) => r.abort('connectionrefused'));
  await page.reload();
  await page.locator('.intro-skip').press('Enter');
  await expect(line(page)).toContainText('Can’t reach the server. Lists from');
  await expect(
    page.locator(screen === 'binder' || screen === 'deck' ? '.header-name' : '.card-count').first(),
  ).toBeVisible();
  await settleLayout(page);
}

/** Counts the "Back online." toasts drawn from now on, those already gone included. */
async function countBackToasts(page: Page): Promise<() => number> {
  let toasts = 0;
  await page.exposeFunction('countBack', () => toasts++);
  await page.evaluate(() =>
    new MutationObserver((changes) => {
      for (const change of changes)
        for (const node of Array.from(change.addedNodes))
          if (node instanceof HTMLElement && node.textContent!.includes('Back online.'))
            (window as unknown as { countBack(): void }).countBack();
    }).observe(document.body, { childList: true, subtree: true }),
  );
  return () => toasts;
}

test.beforeEach(({}, info) =>
  test.skip(
    !['se-375', 'phone-landscape', 'desktop-1280', 'forced-colors'].includes(info.project.name),
  ),
);

for (const screen of ['binder', 'deck', 'binders', 'decks'] as const) {
  const detail = screen === 'binder' || screen === 'deck';
  for (const manual of detail ? [false, true] : [true]) {
    test(screen + (manual ? ' retries by keyboard' : ' recovers while idle'), async ({ page }) => {
      test.skip(test.info().project.name === 'forced-colors');
      await saved(page, screen);
      const target = page
        .locator(detail ? 'input[placeholder^="Search this"]' : '[aria-label^="Options for "]')
        .first();
      if (screen === 'deck') await target.fill('is');
      await target.focus();
      await expect(target).toBeFocused();
      // A deck's compact header (a sideways phone) draws no cover button.
      const control = detail
        ? page.locator(screen === 'deck' ? '.header-add-btn' : '.header-cover')
        : page.getByRole('button', { name: /New (Deck|Collection)/ }).first();
      await expect(control).toBeDisabled();
      let probes = 0,
        reads = 0;
      let finish!: () => void;
      const waiting = new Promise<void>((resolve) => (finish = resolve));
      await page.unroute('**/api/**');
      await page.route('**' + probe, async (r) => {
        expect(r.request().method()).toBe('GET');
        expect(r.request().headers()['authorization']).toBeUndefined();
        expect(r.request().headers()['cache-control']).toBe('no-cache');
        probes++;
        await waiting;
        await r.fulfill({ status: 401 });
      });
      // The Move picker, ownership marks and folders also come from cached reads.
      const companion = {
        binder: '/api/collections',
        deck: '/api/collections/owned-oracle-ids',
        decks: '/api/decks/folders',
        binders: '',
      }[screen];
      let related = 0;
      if (companion)
        await page.route('**' + companion, (r) => {
          expect(r.request().method()).toBe('GET');
          related++;
          return r.fallback();
        });
      await page.route('**' + routes[screen], (r) => {
        expect(r.request().method()).toBe(screen === 'binder' ? 'POST' : 'GET');
        if (screen === 'binder')
          expect(r.request().postDataJSON()).toEqual({
            page: 1,
            pageSize: 100,
            query: '',
            matchCase: false,
            matchWord: false,
            regex: false,
            colors: [],
            types: [],
            rarities: [],
            cmc: null,
            set: null,
            finish: '',
            condition: '',
            language: '',
            tag: '',
            duplicatesOnly: false,
            sort: 'name',
            sortDir: 'asc',
            groupSameCard: false,
            group: 'none',
          });
        reads++;
        const name = 'Updated elsewhere';
        const json = detail
          ? { ...(screen === 'binder' ? binder : deck), name }
          : (screen === 'binders' ? collections : decks).map((item, i) =>
              i ? item : { ...item, name },
            );
        if ('cards' in json) for (const c of json.cards) c.cardDetails.cardId = c.oracleId;
        return r.fulfill({ json });
      });
      const button = retry(page);
      if (manual) {
        await expect(button).toBeVisible();
        const before = await button.boundingBox();
        await button.focus();
        await page.keyboard.press('Enter');
        await expect(button).toHaveAttribute('aria-busy', 'true');
        await page.keyboard.press('Enter');
        await settleLayout(page);
        expect((await button.boundingBox())!.width).toBe(before!.width);
        await expect(button).toBeFocused();
        expect(await button.evaluate((el) => getComputedStyle(el, '::after').content)).toBe('""');
      }
      await expect.poll(() => probes, { timeout: 15000 }).toBe(1);
      const main = page.locator('#main');
      const hold = screen === 'binder' && !manual;
      const top = (await main.boundingBox())!.y;
      if (hold) {
        await target.hover();
        await page.mouse.down();
      }
      finish();
      await expect(page.getByText('Updated elsewhere', { exact: true }).first()).toBeVisible();
      if (hold) {
        await settleLayout(page);
        expect((await main.boundingBox())!.y).toBe(top);
        await page.mouse.up();
        await expect.poll(async () => (await main.boundingBox())!.y).toBeLessThan(top);
      }
      await expect(control).toBeEnabled();
      await expect(target).toBeFocused();
      if (screen === 'deck') await expect(target).toHaveValue('is');
      await expect(line(page)).toBeHidden();
      await expect(page.locator('.toast-msg', { hasText: 'Back online.' })).toHaveCount(1);
      expect([probes, reads]).toEqual([1, 1]);
      if (companion) expect(related, companion).toBe(1);
    });
  }
}

test('a missing binder keeps the last rows read-only with the normal refresh error', async ({
  page,
}) => {
  await saved(page, 'binder');
  await page.unroute('**/api/**');
  await page.route('**' + routes.binder, (r) => r.fulfill({ status: 404 }));
  await expect(retry(page)).toBeVisible();
  await retry(page).click();
  await expect(page.locator('.stale-rows')).toContainText('Showing what was last loaded.');
  await expect(page.locator('.card-wrap').first()).toBeVisible();
  await expect(page.locator('.header-cover')).toBeDisabled();
});

for (const screen of ['binder', 'deck', 'decks'] as const) {
  test(screen + ': a failed reread leaves a reason and a way on', async ({ page }, info) => {
    const full = deck100();
    for (const c of full.cards) c.cardDetails['cardId'] = c.oracleId;
    if (process.env['CAPTURE_DIR'])
      await page.route('https://cards.scryfall.io/**', (r) => r.continue());
    const json =
      screen === 'deck'
        ? full
        : screen === 'decks'
          ? // Real art on the tiles, for the pictures.
            decks.map((d, i) => ({
              ...d,
              coverUri: String(full.cards[i + 3].cardDetails['imageUriNormal']).replace(
                '/normal/',
                '/art_crop/',
              ),
            }))
          : { ...binder, cards: full.cards.map((c) => ({ ...binder.cards[0], ...c })) };
    await page.route('**' + routes[screen], (r) => r.fulfill({ json }));
    await saved(page, screen);
    await page.unroute('**/api/**');
    let broken = true;
    await page.route('**' + routes[screen], (r) =>
      broken ? r.fulfill({ status: 500 }) : r.fulfill({ json }),
    );
    const toasts = await countBackToasts(page);
    await retry(page).click();
    const failed = page.locator('app-load-error').filter({ hasText: 'last loaded' });
    const again = failed.getByRole('button', { name: 'Try again' });
    await expect(again).toBeEnabled();
    await expect(line(page)).toBeHidden();
    const control =
      screen === 'decks'
        ? page.getByRole('button', { name: /New Deck/i }).first()
        : page.locator(screen === 'deck' ? '.header-add-btn' : '.header-cover');
    await expect(control).toBeDisabled();
    await expect(control).toHaveAttribute('title', 'Needs the latest cards');
    await expect(page.locator('#needs-connection-reason')).toHaveText('Needs the latest cards');
    // Not "back" while what is shown is still the old copy.
    expect(toasts()).toBe(0);
    await sweep(page, {
      // The project's own screen: a sideways phone stays sideways.
      widths: [info.project.use.viewport!],
      scales: [1, 2],
      each: async ({ width, scale, where }) => {
        // At the foot of its scroller, under a pinned toolbar: that is where a reader brings it.
        await again.evaluate((el) => el.scrollIntoView({ block: 'end' }));
        await settleLayout(page);
        const covered = await again.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return [
            [r.left + 4, r.top + 4],
            [r.right - 4, r.bottom - 4],
            [r.left + r.width / 2, r.top + r.height / 2],
          ]
            .map(([x, y]) => document.elementFromPoint(x, y))
            .filter((hit) => !el.contains(hit))
            .map((hit) => hit?.outerHTML.slice(0, 160) ?? 'outside the screen');
        });
        await capture(page, 'failed-' + screen + '-' + width + '-' + scale);
        expect(covered, where).toEqual([]);
        await noHorizontalScroll(page, where);
      },
    });
    broken = false;
    await again.click();
    await expect(control).toBeEnabled();
    await expect(failed).toHaveCount(0);
    await expect.poll(toasts).toBe(1);
  });

  // A companion read, and the screen's own, whose saved copy then comes back each time.
  for (const own of [false, true])
    test(`${screen}: one read that stays broken does not loop (${own ? 'its own' : 'a companion'})`, async ({
      page,
    }) => {
      test.skip(test.info().project.name !== 'se-375');
      await saved(page, screen);
      await page.unroute('**/api/**');
      const other = own
        ? routes[screen]
        : {
            binder: '/api/collections',
            deck: '/api/collections/owned-oracle-ids',
            decks: '/api/decks/folders',
          }[screen];
      let reads = 0;
      await page.route('**' + other, (r) => {
        reads++;
        return r.fulfill({ status: 502, contentType: 'text/html', body: '<p>gateway</p>' });
      });
      const toasts = await countBackToasts(page);
      await retry(page).click();
      await page.waitForTimeout(20000);
      expect(reads).toBeLessThanOrEqual(3);
      expect(toasts()).toBeLessThanOrEqual(1);
    });
}

// The smallest screens the reader may hold a saved deck on, at the text they chose.
for (const [width, height, scale] of [
  [320, 568, 1],
  [320, 568, 2],
  [375, 667, 2],
  [667, 375, 1],
  [667, 375, 2],
] as const)
  test(`a held deck stays readable at ${width}x${height} and ${scale * 100}% text`, async ({
    page,
  }) => {
    test.skip(test.info().project.name !== 'se-375');
    const full = deck100();
    for (const c of full.cards) c.cardDetails['cardId'] = c.oracleId;
    if (process.env['CAPTURE_DIR'])
      await page.route('https://cards.scryfall.io/**', (r) => r.continue());
    await page.route('**' + routes.deck, (r) => r.fulfill({ json: full }));
    await saved(page, 'deck');
    await page.unroute('**/api/**');
    await page.route('**' + routes.deck, (r) => r.fulfill({ status: 500 }));
    await retry(page).click();
    const again = page.locator('app-load-error').getByRole('button', { name: 'Try again' });
    await expect(again).toBeEnabled();
    await resize(page, { width, height });
    await textScale(page, scale);
    await settleLayout(page);
    const body = page.locator('.detail-body');
    expect((await body.boundingBox())!.height).toBeGreaterThan(0);
    // Try again is on screen as the page comes, with nothing over it.
    const uncovered = (el: Element) => {
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return el.contains(hit);
    };
    await capture(page, `held-deck-${width}x${height}-${scale}`);
    expect(await again.evaluate(uncovered)).toBe(true);
    const card = page.locator('.groups-area img').first();
    // At their own text size the cards show without a scroll.
    if (scale === 1) expect((await card.boundingBox())!.y).toBeLessThan(height - 40);
    // And at any size a card can be brought onto the screen.
    await card.evaluate((el) => el.scrollIntoView({ block: 'end' }));
    await settleLayout(page);
    const seen = await card.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2;
      return [r.bottom - 8, r.bottom - 24].some((y) => {
        const hit = document.elementFromPoint(x, y);
        return !!hit && (el.parentElement!.contains(hit) || hit.contains(el));
      });
    });
    expect(seen).toBe(true);
    await capture(page, `held-deck-card-${width}x${height}-${scale}`);
    await noHorizontalScroll(page, `${width}x${height}`);
  });

// Build covers the board (deck) or replaces the grid (binder): the way on has to be in it.
for (const screen of ['binder', 'deck'] as const)
  for (const [width, height, scale] of [
    [375, 667, 1],
    [1280, 800, 1],
    [320, 568, 2],
  ] as const)
    test(`${screen}: a held Build page offers Try again at ${width}x${height}, ${scale * 100}%`, async ({
      page,
    }) => {
      test.skip(test.info().project.name !== 'se-375');
      const full = deck100();
      for (const c of full.cards) c.cardDetails['cardId'] = c.oracleId;
      if (process.env['CAPTURE_DIR'])
        await page.route('https://cards.scryfall.io/**', (r) => r.continue());
      const json =
        screen === 'deck'
          ? full
          : { ...binder, cards: full.cards.map((c) => ({ ...binder.cards[0], ...c })) };
      await page.route('**' + routes[screen], (r) => r.fulfill({ json }));
      await saved(page, screen);
      await resize(page, { width, height });
      // The header's toggle where there is room, else the one in the View panel.
      const toggle = page.locator('app-build-toggle button').filter({ visible: true });
      if (await toggle.count()) await toggle.first().click();
      else {
        await page.locator('app-collection-view .view-trigger').click();
        await page
          .getByRole('dialog', { name: 'View' })
          .getByRole('button', { name: 'Build' })
          .click();
      }
      // Build is remembered: a plain open of the saved page lands in it.
      await page.reload();
      await page.locator('.intro-skip').press('Enter');
      await expect(line(page)).toContainText('Lists from');
      await textScale(page, scale);
      await page.unroute('**/api/**');
      let broken = true;
      await page.route('**' + routes[screen], (r) =>
        broken ? r.fulfill({ status: 500 }) : r.fulfill({ json }),
      );
      await retry(page).click();
      const panel = page.locator('.stale-rows').filter({ visible: true });
      const again = panel.getByRole('button', { name: 'Try again' });
      await expect(again).toBeEnabled();
      await settleLayout(page);
      await capture(page, `build-first-${screen}-${width}x${height}-${scale}`);
      // At the reader's own text size the whole line is on screen as it comes.
      if (scale === 1) {
        const box = (await panel.boundingBox())!;
        expect(box.y + box.height).toBeLessThanOrEqual(height);
      }
      await again.evaluate((el) => el.scrollIntoView({ block: 'nearest' }));
      await settleLayout(page);
      await capture(page, `build-${screen}-${width}x${height}-${scale}`);
      expect(
        await again.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
        }),
      ).toBe(true);
      broken = false;
      await again.click();
      await expect(page.locator('.stale-rows')).toHaveCount(0);
    });

test('idle recovery leaves the open Filters window and its focus alone', async ({ page }) => {
  await saved(page, 'binder');
  const dialog = await openDialog(page, 'Filters');
  const focus = dialog.locator('button:enabled:visible').first();
  await focus.focus();
  await page.unroute('**/api/**');
  await expect(line(page)).toBeHidden({ timeout: 15000 });
  await expect(page.locator('.header-cover')).toBeEnabled();
  await expect(dialog).toBeVisible();
  await expect(focus).toBeFocused();
});

for (const screen of ['binder', 'deck'] as const) {
  test(screen + ' retry fits the status line', async ({ page }, info) => {
    const full = deck100();
    for (const c of full.cards) c.cardDetails['cardId'] = c.oracleId;
    if (process.env['CAPTURE_DIR'])
      await page.route('https://cards.scryfall.io/**', (r) => r.continue());
    await page.route('**' + routes[screen], (r) =>
      r.fulfill({
        json:
          screen === 'deck'
            ? full
            : {
                ...binder,
                cards: full.cards.map((c) => ({ ...binder.cards[0], ...c })),
                pageData: { ...binder.pageData, total: 100, totalRows: 100, matchingCopies: 100 },
              },
      }),
    );
    await saved(page, screen);
    const button = retry(page);
    await expect(button).toBeVisible();
    await page.keyboard.press('Tab');
    await button.focus();
    const touch = !!info.project.use.hasTouch;
    await sweep(page, {
      widths: touch
        ? [
            { width: 320, height: 568 },
            { width: 375, height: 667 },
            { width: 414, height: 896 },
            { width: 744, height: 1133 },
          ]
        : [
            { width: 1280, height: 800 },
            { width: 1920, height: 1080 },
          ],
      scales: [1, 2],
      each: async ({ width, scale, where }) => {
        const name = screen + '-' + width + '-' + scale;
        const bar = (await line(page).boundingBox())!;
        const box = (await button.boundingBox())!;
        // Alone on its line the button starts where the words do; beside them, about 8 px off.
        const gap = await page.locator('.status-words').evaluate((words) => {
          const retry = words.nextElementSibling!.getBoundingClientRect();
          const lines = Array.from(words.getClientRects());
          const last = lines[lines.length - 1];
          const beside = retry.top < last.bottom - 1 && retry.bottom > last.top + 1;
          return beside
            ? { beside, off: retry.left - last.right }
            : { beside, off: retry.left - words.getBoundingClientRect().left };
        });
        if (gap.beside) expect(Math.abs(gap.off - 8), where).toBeLessThanOrEqual(2);
        else expect(Math.abs(gap.off), where).toBeLessThan(1);
        expect(box.height, where).toBeGreaterThanOrEqual(ctlHeight(touch, width));
        expect(box.x + box.width + 4, where).toBeLessThanOrEqual(width);
        expect((await page.locator('#main').boundingBox())!.y, where).toBeGreaterThanOrEqual(
          Math.floor(bar.y + bar.height),
        );
        expect(await button.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('solid');
        const { inks, unread } = await readInk(page, '.status-line');
        expect(unread).toEqual([]);
        expect(inks.some((i) => i.text === 'Try again')).toBe(true);
        expect(faintInks(inks)).toEqual([]);
        const clockLines = await page.locator('.status-msg').evaluate((el) => {
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          while (walker.nextNode()) {
            const node = walker.currentNode;
            const match = /\d+:\d+\s[AP]M/.exec(node.textContent!);
            if (!match) continue;
            const range = new Range();
            range.setStart(node, match.index);
            range.setEnd(node, match.index + match[0].length);
            return range.getClientRects().length;
          }
          return 0;
        });
        expect(clockLines, where).toBe(1);
        await capture(page, name);
        await capture(page, name + '-line', line(page));
        await tokenDump(page.locator('.status-line,.status-line *'), name);
        await noHorizontalScroll(page, where);
        // A small phone at the largest text keeps most of itself for the page.
        if (width === 320 && scale === 2) expect(bar.height, where).toBeLessThan(230);
      },
    });
    if (screen === 'binder') {
      await resize(page, { width: 744, height: 1133 });
      const grid = page.locator('.grid-area');
      const scroll = await grid.evaluate((el) => {
        el.scrollTop = 240;
        return el.scrollTop;
      });
      expect(scroll).toBe(240);
      await page.unroute('**/api/**');
      await button.press('Enter');
      await expect(page.locator('.header-cover')).toBeEnabled();
      await settleLayout(page);
      expect(await grid.evaluate((el) => el.scrollTop)).toBe(scroll);
    }
  });
}
