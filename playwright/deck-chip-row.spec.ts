import type { Page, Route } from '@playwright/test';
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

async function open(page: Page, width: number, height: number, longName?: string) {
  await resize(page, { width, height });
  await routeFixtures(page);
  await sweepFixtures(page, 'deck-detail');
  const deck = deck100();
  // Seven mana buckets and lands, as on sister-pages.
  deck.cards.forEach(({ cardDetails, oracleId }, i) => {
    cardDetails['cardId'] = oracleId;
    cardDetails['manaValue'] = i < 64 ? 1 + (i % 7) : 0;
  });
  // Mana value 3, so it stays in the one stack the filter leaves.
  if (longName) deck.cards[2].cardDetails['name'] = longName;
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

/** The row's room, and what the first chip and Clear all need of it at their own widths. */
async function rowRoom(page: Page) {
  return page.evaluate(() => {
    const row = document.querySelector<HTMLElement>('.filter-tokens.deck-tokens')!;
    const width = (s: string) => row.querySelector(s)!.getBoundingClientRect().width;
    return {
      clear: width('.clear'),
      both: width('.filter-token') + parseFloat(getComputedStyle(row).columnGap) + width('.clear'),
      room: row.getBoundingClientRect().width,
    };
  });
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
      // A closed drawer is drawn off the screen, so only an open one can jump.
      chart: document
        .querySelector('.side-panel.is-open app-deck-insights [data-section="manaCurve"]')
        ?.getBoundingClientRect().top,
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
  [1600, 900, 1, true, 'dejavu'],
  [1600, 900, 2, true, 'system'],
  [1920, 1080, 1, true, 'dejavu'],
] as const) {
  const wide = width === 1600 && face === 'dejavu' ? '-dejavu' : '';
  const name = width + '-' + scale + '-' + (insights ? 'open' : 'closed') + wide;
  test('deck tools stay in place with one, two and six filters ' + name, async ({ page }, info) => {
    test.skip(
      info.project.name !==
        (width < 700
          ? 'se-375'
          : width === 744
            ? 'ipad-744'
            : width === 1920
              ? 'desktop-1920'
              : 'desktop-1280'),
    );
    await fonts(page, face);
    await open(page, width, height);
    await textScale(page, scale);
    if (insights) {
      await page.locator('.deck-insights-btn').click();
      await expect(page.locator('.side-panel')).toBeVisible();
      await expect(page.locator('app-deck-insights [data-section="manaCurve"]')).toBeVisible();
    }
    await settleLayout(page);
    // At 320px with doubled text, the bar itself starts below the fold.
    await page.locator(trigger).scrollIntoViewIfNeeded();
    await settleLayout(page);
    const before = await boxes(page);
    await capture(page, name + '-0');
    // A filter that is only a search adds nothing to the row: the field's × clears it.
    await page.locator('app-binder-search input').fill('a');
    await page.keyboard.press('Escape');
    await expect(page.locator('.filters-trigger .badge-count')).toHaveText('1');
    await settleLayout(page);
    await expect(page.locator(chips)).toHaveCount(0);
    expect(await boxes(page)).toEqual(before);
    await capture(page, name + '-search');
    await page.locator('app-binder-search input').fill('');
    await page.keyboard.press('Escape');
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
      const labels = buttons.map((b) => b.label);
      // The field shows the search, so the row never repeats it.
      expect.soft(labels.filter((label) => label.startsWith('Search'))).toEqual([]);
      const shown = labels.filter((label) => label.includes(':')).length;
      // Filters in the row: all but the search. A count only ever follows a chip.
      const rowFilters = n === 1 ? 1 : n - 1;
      expect
        .soft(labels.filter((label) => label.startsWith('+')))
        .toEqual(shown && shown < rowFilters ? ['+' + (rowFilters - shown)] : []);
      if (width === 1600) {
        if (n === 1) expect(labels).toEqual(['Mana value: 3']);
        if (n === 2) {
          // The system face is the platform's: Linux draws it as wide as DejaVu, which
          // leaves no room for Clear all beside the chip.
          const { both, room } = await rowRoom(page);
          if (wide) expect(both).toBeGreaterThan(room);
          const clear = both <= room ? ['Clear all'] : [];
          expect(labels).toEqual(['Mana value: 3', ...clear]);
        }
        if (n === 6) expect(shown).toBeGreaterThan(0);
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

/** Each stack's cards against the grid track it stands in, and anything that leaves it. */
async function stackWidths(page: Page) {
  await settleLayout(page);
  return page.evaluate(() => {
    const list = document.querySelector<HTMLElement>('.groups-list')!;
    const track = parseFloat(getComputedStyle(list).gridTemplateColumns);
    const off: string[] = [];
    for (const group of Array.from(list.querySelectorAll<HTMLElement>(':scope > .cmc-group'))) {
      const right = group.getBoundingClientRect().right;
      for (const card of Array.from(group.querySelectorAll<HTMLElement>('.visual-card'))) {
        if (Math.abs(card.offsetWidth - track) > 1) off.push('card ' + card.offsetWidth);
        const name = card.querySelector<HTMLElement>('.ct-placeholder > span');
        if (name && name.getBoundingClientRect().right > right + 0.5) off.push('name past stack');
        if (name && name.scrollWidth > name.clientWidth) off.push('name cut');
      }
    }
    return Array.from(new Set(off));
  });
}

for (const outcome of ['loaded', 'failed'] as const)
  test(`stacks keep their track while pictures are pending and once ${outcome}`, async ({
    page,
  }, info) => {
    test.skip(info.project.name !== 'desktop-1280');
    const held: Route[] = [];
    let holding = true;
    const answer = (route: Route) =>
      outcome === 'loaded'
        ? route.fulfill({ contentType: 'image/png', path: 'playwright/fixtures/placeholder.png' })
        : route.abort();
    await open(page, 1600, 900, 'Wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww of the Long Name');
    // The first load waits for a quiet network, so the pictures are held on a reload.
    await page.route('https://cards.scryfall.io/**', (route) => {
      if (holding) held.push(route);
      else return answer(route);
      return undefined;
    });
    await page.reload();
    await page.locator('.intro-skip').press('Enter');
    await expect(page.locator(stack)).toHaveCount(8);
    await expect.poll(() => held.length).toBeGreaterThan(0);
    expect.soft(await stackWidths(page), 'pending, unfiltered').toEqual([]);
    await mana(page);
    expect.soft(await stackWidths(page), 'pending, filtered').toEqual([]);
    await capture(page, 'pictures-pending');

    holding = false;
    await Promise.all(held.splice(0).map(answer));
    if (outcome === 'failed') await expect(page.locator('.picture-note').first()).toBeVisible();
    expect.soft(await stackWidths(page), outcome + ', filtered').toEqual([]);
    await page.locator('.filter-tokens button').filter({ hasText: 'Mana value' }).click();
    await expect(page.locator(stack)).toHaveCount(8);
    expect.soft(await stackWidths(page), outcome + ', unfiltered').toEqual([]);
  });

test('Filters is as tall as View at 200% text, with and without a filter', async ({
  page,
}, info) => {
  test.skip(!['desktop-1280', 'se-375'].includes(info.project.name));
  const phone = info.project.name === 'se-375';
  await open(page, phone ? 375 : 1600, phone ? 667 : 900);
  await textScale(page, 2);
  const heights = () =>
    page.evaluate(() =>
      ['.filters-trigger', '.view-trigger'].map(
        (s) => document.querySelector(s)!.getBoundingClientRect().height,
      ),
    );
  await settleLayout(page);
  const [atRest, view] = await heights();
  expect.soft(atRest, 'at rest').toBeCloseTo(view, 0);
  await mana(page);
  const [filtered, beside] = await heights();
  expect.soft(filtered, 'filtered').toBeCloseTo(beside, 0);
});

test('a two-digit count has room and "Filters" stands level with View', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await open(page, 1600, 900);
  await mana(page);
  const measure = (digits: string) =>
    page.evaluate((digits) => {
      const ink = (node: Node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return range.getBoundingClientRect();
      };
      const word = (host: string, text: string) => {
        const walker = document.createTreeWalker(
          document.querySelector(host)!,
          NodeFilter.SHOW_TEXT,
        );
        while (walker.nextNode())
          if (walker.currentNode.textContent!.includes(text)) return ink(walker.currentNode).y;
        throw new Error('no ' + text);
      };
      const badge = document.querySelector('.filters-trigger .badge-count')!;
      badge.textContent = digits;
      const box = badge.getBoundingClientRect();
      return {
        width: box.width,
        height: box.height,
        room: (box.width - ink(badge).width) / 2,
        filters: word('.filters-trigger', 'Filters'),
        view: word('.view-trigger', 'Stacks'),
      };
    }, digits);
  for (const scale of [1, 2] as const) {
    await textScale(page, scale);
    await settleLayout(page);
    const one = await measure('1');
    const two = await measure('12');
    // One digit stays a circle; two make a pill of the same height.
    expect.soft(one.width, 'circle ' + scale).toBeCloseTo(one.height, 0);
    expect.soft(two.height, 'height ' + scale).toBeCloseTo(one.height, 1);
    expect.soft(two.room, 'room ' + scale).toBeGreaterThanOrEqual(2.5 * scale);
    expect.soft(one.filters, 'level ' + scale).toBeCloseTo(one.view, 1);
  }
});

for (const face of ['system', 'dejavu'] as const)
  test(
    'keyboard reaches overflow, removes filters and clears without losing focus in ' + face,
    async ({ page }, info) => {
      test.skip(!['desktop-1280', 'forced-colors'].includes(info.project.name));
      await fonts(page, face);
      await open(page, 1600, 900);
      await mana(page);
      await page.locator(trigger).click();
      for (const type of ['Creature', 'Instant', 'Artifact', 'Enchantment']) {
        await page
          .locator('.binder-panel [data-chips="types"]')
          .getByRole('button', { name: type, exact: true })
          .click();
      }
      await page.locator(panel + ' .done').click();
      const search = page.locator('app-binder-search input');
      await search.fill('a'.repeat(40));
      await page.keyboard.press('Escape');
      await settleLayout(page);
      const row = page.locator(chips);
      await expect(row.first()).toHaveAccessibleName(/^Remove /);
      const names = await row.evaluateAll((els) =>
        els.map((el) => el.getAttribute('aria-label') ?? el.textContent!.trim()),
      );
      const shown = names.filter((name) => name.startsWith('Remove ')).length;
      // The count follows the chips. Clear all comes after it only where it still fits.
      expect(shown).toBeGreaterThan(0);
      expect(names[shown]).toBe(5 - shown + ' more filters');
      expect([[], ['Clear all']]).toContainEqual(names.slice(shown + 1));

      // Tab goes from View through the chips to the count, in the order they are drawn.
      await page.locator('.view-trigger').focus();
      for (let i = 0; i <= shown; i++) {
        await page.keyboard.press('Tab');
        await expect(row.nth(i)).toBeFocused();
      }
      await capture(page, 'focus-more');
      await page.keyboard.press('Enter');
      await expect(page.locator(panel + ' .done')).toBeFocused();
      await settleLayout(page);
      await capture(page, 'overflow-panel');
      await page.keyboard.press('Escape');
      await expect(page.locator(trigger)).toBeFocused();

      // Focus goes to the next chip in the row, and to Filters where the row holds no next chip.
      await row.first().focus();
      const chip = page.locator('.filter-tokens .filter-token:visible');
      let left = 5;
      let onFilters = false;
      while (!onFilters) {
        await page.keyboard.press('Enter');
        left--;
        await expect(page.locator('.filters-trigger .badge-count')).toHaveText(String(left + 1));
        onFilters = (await chip.count()) === 0;
        await expect(onFilters ? page.locator(trigger) : chip.first()).toBeFocused();
      }
      // In the wide face Enchantment has no room once it is first, with two chips still on.
      if (face === 'dejavu') expect(left).toBe(2);
      if (left) {
        // From Filters the panel clears the rest.
        await page.keyboard.press('Enter');
        await page.locator(panel).getByRole('button', { name: 'Clear all filters' }).click();
        await page.locator(panel + ' .done').click();
        await expect(page.locator(stack)).toHaveCount(8);
      }
      await expect(row).toHaveCount(0);

      // A search the cards match, so choosing the mana value leaves a stack to wait for.
      await search.fill('a');
      await page.keyboard.press('Escape');
      await mana(page);
      const clear = page.locator('.filter-tokens .clear');
      const { both, room } = await rowRoom(page);
      if (face === 'dejavu') expect(both).toBeGreaterThan(room);
      if (both <= room) {
        await clear.click();
        await expect(page.locator(trigger)).toBeFocused();
        await expect(search).toHaveValue('');
        await expect(page.locator(stack)).toHaveCount(8);
      } else {
        // No room for Clear all: the chip goes, and only the search is left.
        await expect(clear).toBeHidden();
        await row.first().focus();
        await page.keyboard.press('Enter');
        await expect(page.locator(trigger)).toBeFocused();
        await expect(row).toHaveCount(0);
        await expect(search).toHaveValue('a');
      }
    },
  );

for (const face of ['system', 'dejavu'] as const)
  test(
    'removing the second of two chips leaves the focus on Filters in ' + face,
    async ({ page }, info) => {
      test.skip(!['desktop-1280', 'forced-colors'].includes(info.project.name));
      await fonts(page, face);
      // Wide enough for both chips and Clear all.
      await open(page, 1920, 900);
      await mana(page);
      await page.locator(trigger).click();
      await page
        .locator('.binder-panel [data-chips="types"]')
        .getByRole('button', { name: 'Creature', exact: true })
        .click();
      await page.locator(panel + ' .done').click();
      await settleLayout(page);
      const chip = page.locator('.filter-tokens .filter-token:visible');
      await expect(chip).toHaveCount(2);
      await chip.nth(1).focus();
      await page.keyboard.press('Enter');
      await expect(chip).toHaveCount(1);
      await expect(page.locator(trigger)).toBeFocused();
    },
  );

// The wide face is what Linux and a reader's own font draw (MtgEngine#1202).
for (const face of ['system', 'dejavu'] as const)
  test('at 1280 the row has room for a chip and Clear all in ' + face, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-1280');
    await fonts(page, face);
    await open(page, 1280, 800);
    const before = await boxes(page);
    const held = async () => {
      await settleLayout(page);
      expect(await boxes(page)).toEqual(before);
      // The field drops to "Search" when its own full placeholder no longer fits.
      await expect(page.locator('app-binder-search input')).toHaveAttribute(
        'placeholder',
        'Search this deck',
      );
    };
    await held();
    await capture(page, 'room-' + face + '-0');

    await mana(page);
    await expect(page.locator(chips)).toHaveText(['Mana value: 3']);
    await held();
    await capture(page, 'room-' + face + '-1');

    await page.locator(trigger).click();
    const types = page.locator('.binder-panel [data-chips="types"]');
    for (const type of ['Creature', 'Instant', 'Artifact', 'Enchantment'])
      await types.getByRole('button', { name: type, exact: true }).click();
    await page.locator(panel + ' .done').click();
    await page.locator('app-binder-search input').fill('a');
    await page.keyboard.press('Escape');
    await expect(page.locator('.filters-trigger .badge-count')).toHaveText('6');
    await expect(page.locator(chips).last()).toHaveText('Clear all');
    await held();
    await capture(page, 'room-' + face + '-6');
    await page.locator('.filter-tokens .clear').click();
    await expect(page.locator(stack)).toHaveCount(8);
    await held();
  });

for (const [face, width, wanted] of [
  ['system', 1280, null],
  ['dejavu', 1024, []],
  ['dejavu', 1280, ['Clear all']],
  ['dejavu', 1440, ['Clear all']],
] as const)
  test(`with no room for a chip the row offers Clear all or nothing, ${face} ${width}`, async ({
    page,
  }, info) => {
    test.skip(info.project.name !== 'desktop-1280');
    await fonts(page, face);
    await open(page, width, 800);
    await page.locator('.deck-insights-btn').click();
    await mana(page);
    await page.locator(trigger).click();
    await page
      .locator('.binder-panel [data-chips="types"]')
      .getByRole('button', { name: 'Creature', exact: true })
      .click();
    await page.locator(panel + ' .done').click();
    // A name too long for the space behind View at this width.
    await page.evaluate(() => {
      const first = document.querySelector('.filter-token span')!;
      first.textContent = 'W'.repeat(40);
    });
    await settleLayout(page);
    // The system face is the platform's, so its room decides: Clear all where it fits.
    const { clear, room } = await rowRoom(page);
    if (face === 'dejavu' && width === 1024) expect(clear).toBeGreaterThan(room);
    await expect(page.locator(chips)).toHaveText(
      wanted ? [...wanted] : clear <= room ? ['Clear all'] : [],
    );
    await capture(page, 'clear-only-' + face + '-' + width);
    // With or without it, the count stays and the panel offers Clear all.
    await expect(page.locator('.filters-trigger .badge-count')).toHaveText('2');
    await page.locator(trigger).click();
    await expect(
      page.locator(panel).getByRole('button', { name: 'Clear all filters' }),
    ).toBeVisible();
  });
