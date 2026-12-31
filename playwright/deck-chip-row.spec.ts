import type { Page } from '@playwright/test';
import { deck100 } from './support/deck-100';
import { DECK } from './support/deck-layout-dialogs';
import { openDeckView, closeDeckView } from './support/deck-view';
import {
  capture,
  expect,
  fonts,
  openRoute,
  resize,
  routeFixtures,
  settleLayout,
  sweepFixtures,
  test,
  textScale,
} from './support/kit';

const trigger = '.filters-trigger';
const panel = '.binder-panel';
const chips = '.filter-tokens button:visible';
const stack = '.groups-list > .cmc-group';

async function open(page: Page, width: number, height: number) {
  await resize(page, { width, height });
  await routeFixtures(page);
  await sweepFixtures(page, 'deck-detail');
  const deck = deck100();
  // Seven mana buckets and lands, as on sister-pages.
  deck.cards.forEach(({ cardDetails, oracleId }, i) => {
    cardDetails['cardId'] = oracleId;
    cardDetails['manaValue'] = i < 64 ? 1 + (i % 7) : 0;
  });
  await page.route('**/api/decks/' + deck.id, (r) => {
    expect(r.request().method()).toBe('GET');
    return r.fulfill({
      json: {
        ...deck,
        name: 'Layout check deck',
        format: 'commander',
        commanderOracleId: deck.cards[0].oracleId,
      },
    });
  });
  await openRoute(page, page.context(), {
    id: 'deck',
    path: DECK,
    ready: '.visual-card',
    signedIn: true,
  });
  const view = await openDeckView(page);
  await view.getByRole('radio', { name: 'Stacks', exact: true }).click();
  await closeDeckView(page);
  await expect(page.locator(stack)).toHaveCount(8);
  await settleLayout(page);
}

async function mana(page: Page) {
  await page.locator(trigger).click();
  await page
    .locator('.binder-panel [data-chips="cmc"] button')
    .filter({ hasText: /^\s*3\s*$/ })
    .click();
  await page.locator(panel + ' .done').click();
  await expect(page.locator(stack)).toHaveCount(1);
  await settleLayout(page);
}

async function boxes(page: Page) {
  return page.evaluate(() => {
    const rect = (s: string) => document.querySelector(s)!.getBoundingClientRect();
    const tool = (s: string) => {
      const { x, y, width, height } = rect(s);
      return [x, y, width, height];
    };
    return {
      board: rect('.groups-list').top,
      search: tool('app-binder-search input'),
      filters: tool('.filters-trigger'),
      view: tool('.view-trigger'),
      tabs: tool('.board-tabs'),
      panel: document.querySelector('.side-panel')?.getBoundingClientRect().top,
      chart: document.querySelector('app-stats-chart[type="vbar"]')?.getBoundingClientRect().top,
    };
  });
}

for (const [width, height, scale, insights, face] of [
  [320, 568, 2, false, 'dejavu'],
  [375, 667, 1, false, 'system'],
  [667, 375, 1, false, 'system'],
  [744, 1024, 1, false, 'system'],
  [900, 800, 2, false, 'dejavu'],
  [1024, 800, 1, false, 'dejavu'],
  [1280, 800, 1, false, 'system'],
  [1280, 800, 1, true, 'system'],
  [1600, 900, 1, true, 'system'],
  [1600, 900, 2, true, 'system'],
  [1920, 1080, 1, true, 'dejavu'],
] as const) {
  const name = width + '-' + scale + '-' + (insights ? 'open' : 'closed');
  test('deck tools stay in place with one, two and six filters ' + name, async ({ page }, info) => {
    test.skip(
      info.project.name !== (width < 700 ? 'se-375' : width === 744 ? 'ipad-744' : 'desktop-1280'),
    );
    await fonts(page, face);
    await open(page, width, height);
    await textScale(page, scale);
    if (insights) {
      await page.locator('.deck-insights-btn').click();
      await expect(page.locator('.side-panel')).toBeVisible();
      await expect(page.locator('app-stats-chart[type="vbar"]')).toBeVisible();
    }
    await settleLayout(page);
    // At 320px with doubled text, the bar itself starts below the fold.
    await page.locator(trigger).scrollIntoViewIfNeeded();
    await settleLayout(page);
    const before = await boxes(page);
    await capture(page, name + '-0');
    let manaWidth = 0;
    for (const n of [1, 2, 6]) {
      if (n === 1) await mana(page);
      if (n === 2) {
        await page.locator('app-binder-search input').fill('a');
        await page.keyboard.press('Escape');
      }
      if (n === 6) {
        await page.locator(trigger).click();
        for (const type of ['Creature', 'Instant', 'Artifact', 'Enchantment']) {
          await page
            .locator('.binder-panel [data-chips="types"]')
            .getByRole('button', { name: type, exact: true })
            .click();
        }
        await page.locator(panel + ' .done').click();
      }
      await expect(page.locator('.filters-trigger .badge-count')).toHaveText(String(n));
      await expect(page.locator(stack)).toHaveCount(1);
      await settleLayout(page);
      await capture(page, name + '-' + n);
      if (n === 6 && width === 1600) {
        const labels = await page.locator(chips).allTextContents();
        for (const from of [1920, 1024]) {
          await resize(page, { width: from, height });
          await settleLayout(page);
          await resize(page, { width, height });
          await settleLayout(page);
          expect(await page.locator(chips).allTextContents()).toEqual(labels);
          expect(await boxes(page)).toEqual(before);
        }
      }
      const after = await boxes(page);
      expect.soft(after, name + ' / ' + n).toEqual(before);
      const buttons = await page.locator(chips).evaluateAll((els) =>
        els
          .filter((el) => getComputedStyle(el).visibility === 'visible')
          .map((el) => {
            const { x, y, right, height } = el.getBoundingClientRect();
            return {
              x,
              y,
              right,
              height,
              label: el.textContent!.trim(),
              cut: el.scrollWidth > el.clientWidth,
            };
          }),
      );
      if (width < 900) expect.soft(buttons).toEqual([]);
      if (width === 1600) {
        const labels = buttons.map((b) => b.label);
        if (n === 1) {
          expect(labels).toEqual(['Mana value: 3']);
          manaWidth = buttons[0].right - buttons[0].x;
        }
        if (n === 2) {
          // At double size the system face fits both on Windows, DejaVu needs +1.
          // Compare the actual label with the 8px gap and the 32px page gutter.
          const fits = buttons[0].right + 8 + manaWidth <= width - 32;
          expect(labels.slice(0, 2)).toEqual(['Search: a', fits ? 'Mana value: 3' : '+1']);
        }
        if (n === 6) {
          const hidden = 6 - labels.filter((label) => label.includes(':')).length;
          expect.soft(labels).toContain('+' + hidden);
        }
      }
      let end = before.view[0] + before.view[2];
      for (const b of buttons) {
        expect.soft(b.x - end).toBe(8);
        expect.soft(b.y).toBe(before.view[1]);
        expect.soft(b.height).toBe(before.view[3]);
        expect.soft(b.right).toBeLessThanOrEqual(width - 32);
        expect.soft(b.cut).toBe(false);
        end = b.right;
      }
    }
  });
}

test('one stack keeps the width of eight at three card sizes', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await open(page, 1600, 900);
  const measure = async () => {
    const sizes = [];
    for (const width of [1280, 1920, 1600]) {
      await resize(page, { width, height: 900 });
      await settleLayout(page);
      const { x, width: w } = (await page
        .locator(stack + ' .visual-card')
        .first()
        .boundingBox())!;
      sizes.push([x, w]);
    }
    return sizes;
  };
  const normal = await measure();
  const change = async (title: string) => {
    const view = await openDeckView(page);
    await view.locator('[title="' + title + '"]').click();
    await closeDeckView(page);
  };
  await change('Smaller cards');
  const small = await measure();
  expect(small[2][1]).toBeLessThan(normal[2][1]);
  await change('Larger cards');
  await change('Larger cards');
  const large = await measure();
  expect(large[2][1]).toBeGreaterThan(normal[2][1]);
  await mana(page);
  expect.soft(await measure()).toEqual(large);
  await change('Smaller cards');
  expect.soft(await measure()).toEqual(normal);
  await change('Smaller cards');
  expect.soft(await measure()).toEqual(small);
});

test('keyboard reaches overflow, removes filters and clears without losing focus', async ({
  page,
}, info) => {
  test.skip(!['desktop-1280', 'forced-colors'].includes(info.project.name));
  await open(page, 1600, 900);
  await mana(page);
  const search = page.locator('app-binder-search input');
  await search.fill('a'.repeat(40));
  await page.keyboard.press('Escape');
  await settleLayout(page);
  const more = page.getByRole('button', { name: '2 more filters' });
  await expect(more).toBeVisible({ timeout: 2000 });
  await page.locator('.view-trigger').focus();
  await page.keyboard.press('Tab');
  await expect(more).toBeFocused();
  await capture(page, 'focus-more');
  await page.keyboard.press('Enter');
  await expect(page.locator(panel + ' .done')).toBeFocused();
  await settleLayout(page);
  await capture(page, 'overflow-panel');
  await page.keyboard.press('Escape');
  await expect(page.locator(trigger)).toBeFocused();
  await search.fill('a');
  await page.keyboard.press('Escape');
  await settleLayout(page);
  await page.locator('.view-trigger').focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Remove Search: a', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Remove Mana value: 3' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator(trigger)).toBeFocused();
  await mana(page);
  await resize(page, { width: 1920, height: 900 });
  await search.fill('a');
  await page.keyboard.press('Escape');
  await page.locator('.filter-tokens .clear').click();
  await expect(page.locator(trigger)).toBeFocused();
  await expect(page.locator(stack)).toHaveCount(8);
});
