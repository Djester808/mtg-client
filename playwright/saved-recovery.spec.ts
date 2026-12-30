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

test.beforeEach(({}, info) =>
  test.skip(!['se-375', 'desktop-1280', 'forced-colors'].includes(info.project.name)),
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
      const control = detail
        ? page.locator('.header-cover')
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
      await expect.poll(() => probes, { timeout: 8000 }).toBe(1);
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

test('a failed reread leaves a reason and a way on', async ({ page }) => {
  await saved(page, 'binder');
  await page.unroute('**/api/**');
  await page.route('**' + routes.binder, (r) => r.fulfill({ status: 500 }));
  await expect(retry(page)).toBeVisible();
  await retry(page).click();
  const failed = page.locator('.stale-rows');
  await expect(failed).toContainText('Showing what was last loaded.');
  await expect(failed.getByRole('button', { name: 'Try again' })).toBeEnabled();
  await expect(line(page)).toBeHidden();
  const cover = page.locator('.header-cover');
  await expect(cover).toBeDisabled();
  await expect(cover).toHaveAttribute('title', 'Needs the latest cards');
  await expect(page.locator('#needs-connection-reason')).toHaveText('Needs the latest cards');
  await capture(page, 'binder-failed-reread');
  await page.unroute('**' + routes.binder);
  await failed.getByRole('button', { name: 'Try again' }).click();
  await expect(cover).toBeEnabled();
});

test('idle recovery leaves the open Filters window and its focus alone', async ({ page }) => {
  await saved(page, 'binder');
  const dialog = await openDialog(page, 'Filters');
  const focus = dialog.locator('button:enabled:visible').first();
  await focus.focus();
  await page.unroute('**/api/**');
  await expect(line(page)).toBeHidden({ timeout: 8000 });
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
