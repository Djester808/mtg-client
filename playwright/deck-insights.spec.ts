import { type Page, type BrowserContext } from '@playwright/test';
import {
  test,
  expect,
  openRoute,
  routeFixtures,
  settleLayout,
  sweep,
  capture,
  fonts,
  noCutText,
  noOverlappingText,
  ctlHeight,
  textScale,
  resize,
} from './support/kit';
import { openInsights, DECK_READY } from './support/deck-page';
import { brokenTableWords, showTables } from './support/insights';
import fixture from './fixtures/deck-detail.json';
const panel = 'app-deck-insights';
const article = (key: string) => panel + ' [data-section="' + key + '"]';
async function start(
  page: Page,
  context: BrowserContext,
  prepare?: (deck: typeof fixture) => void,
) {
  await routeFixtures(page);
  const deck = structuredClone(fixture);
  deck.cards[0].cardDetails.rarity = 'rare';
  prepare?.(deck);
  await page.route('**/api/decks/' + deck.id, (r) => r.fulfill({ json: deck }));
  await openRoute(page, context, {
    id: 'deck-detail',
    path: '/deck/' + deck.id,
    ready: DECK_READY,
    signedIn: true,
  });
  await openInsights(page);
  await expect(page.locator(panel)).toBeVisible({ timeout: 3000 });
  await settleLayout(page);
}
test('the same mark follows the board and counts partners only on Mainboard', async ({
  page,
  context,
}) => {
  await start(page, context, (deck) => {
    const [first, second] = deck.cards;
    Object.assign(deck, {
      format: 'commander',
      commanderOracleId: first.oracleId,
      secondaryCommanderOracleId: second.oracleId,
    });
    first.quantity = second.quantity = 1;
    Object.assign(second.cardDetails, {
      cardTypes: ['Creature'],
      manaValue: 2,
      manaCost: '{1}{U}',
    });
    for (const [i, board] of ['main', 'side', 'maybe'].entries()) {
      const id = 'fe000000-0000-4000-8000-00000000000' + i;
      const card = structuredClone(first);
      Object.assign(card, { id, oracleId: id, board, quantity: i + 1 });
      Object.assign(card.cardDetails, { cardId: id, oracleId: id, name: 'Wizard ' + i });
      deck.cards.push(card);
    }
  });
  const mark = page.locator(article('manaCurve') + ' .sc-vbar-col').nth(2);
  await mark.click();
  for (const [i, result] of ['1 card and both commanders', '2 cards', '3 cards'].entries()) {
    if (i) {
      await page.locator('.side-panel-close').click();
      await page.locator('.deck-board .board-tab:visible').nth(i).click();
      await openInsights(page);
    }
    await expect(mark).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator(panel + ' .selection [role=status] span')).toHaveText(result);
    await expect(page.locator('.filter-token')).toHaveCount(1);
    await expect(page.locator('.visual-card')).toHaveCount(i + 1);
    await expect(
      page.locator('.visual-card').getByRole('button', { name: 'Wizard ' + i, exact: true }),
    ).toHaveCount(i + 1);
  }
});
test('all five colors and forty long subtypes fit at double text', async ({ page, context }) => {
  await fonts(page, 'dejavu');
  await start(page, context, (deck) => {
    const card = deck.cards[0].cardDetails;
    card.manaCost = '{W}{U}{B}{R}{G}';
    card.subtypes = Array.from({ length: 40 }, (_, i) => 'Longcreaturesubtype'.repeat(2) + i);
  });
  await sweep(page, {
    widths: [320],
    scales: [2],
    each: async ({ where }) => {
      await expect(page.locator(article('subtypes'))).toContainText('top 5 of 40');
      await expect(page.locator(article('colorBalance') + ' tbody tr')).toHaveCount(5);
      await noCutText(page, panel, { where });
      await noOverlappingText(page, panel, { where });
      expect(
        await page.locator('.insights-body').evaluate((e) => e.scrollWidth - e.clientWidth),
      ).toBe(0);
    },
  });
});
for (const [key, label] of [
  ['manaCurve', '2'],
  ['types', 'Creature'],
  ['colorBalance', 'Blue'],
  ['deckRarity', 'Rare'],
]) {
  test('select and undo ' + key + ' on the board', async ({ page, context }) => {
    await start(page, context);
    const mark = page
      .locator(article(key) + ' [aria-pressed]')
      .filter({ hasText: label })
      .first();
    const count = page.locator('.visual-card');
    const total = await count.count();
    expect(total).toBeGreaterThan(1);
    await mark.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await settleLayout(page);
    // Where they stand on the screen: the chip takes the tool row, so the drawer stays put.
    const boxes = () =>
      page
        .locator('.side-panel, ' + panel + ' .summary, ' + panel + ' article')
        .evaluateAll((nodes) =>
          nodes.map((e) => {
            const { x, y, width, height } = e.getBoundingClientRect();
            return { x, y, width, height };
          }),
        );
    const before = await boxes();
    await mark.click();
    await expect(mark).toHaveAttribute('aria-pressed', 'true');
    if (key === 'manaCurve') {
      expect(await mark.evaluate((e) => getComputedStyle(e).outlineStyle)).toBe('solid');
      if (await page.evaluate(() => matchMedia('(forced-colors: active)').matches)) {
        expect(await mark.evaluate((e) => getComputedStyle(e).outlineWidth)).toBe('3px');
        await capture(page, 'selected-curve');
      }
    }
    await settleLayout(page);
    expect(await count.count()).toBeLessThan(total);
    expect(await count.count()).toBeGreaterThan(0);
    await expect(page.locator(panel + ' .summary')).toContainText('4 cards');
    await expect(page.locator('.filters-trigger .badge-count')).toHaveText('1');
    await expect(page.locator('.filter-token')).toHaveCount(1);
    await expect(
      page.locator('.visual-card').getByRole('button', { name: 'Island', exact: true }),
    ).toHaveCount(0);
    expect(await boxes()).toEqual(before);
    await mark.click();
    await expect(mark).toHaveAttribute('aria-pressed', 'false');
    await expect(count).toHaveCount(total);
  });
}
test('a focused tip scrolls under the fixed Stats switch and summary', async ({
  page,
  context,
}) => {
  // Nothing scrolls unless the cards outgrow the tallest panel here, a tablet's.
  await page.addInitScript(() => localStorage.setItem('deck-show-prices', 'true'));
  await start(page, context, (deck) => {
    priced(deck);
    deck.cards[0].cardDetails.manaCost = '{W}{U}{B}{R}{G}{C}';
    // A row of Tokens needed for each card.
    for (const [i, name] of ['Soldier', 'Goblin', 'Zombie', 'Wolf', 'Cat', 'Elf'].entries())
      deck.cards[i].cardDetails.oracleText = 'Create a 1/1 white ' + name + ' creature token.';
  });
  const mark = page.locator(article('manaCurve') + ' .sc-vbar-col').nth(2);
  await mark.focus();
  const tip = mark.locator('[role=tooltip]');
  await expect(tip).toBeAttached();
  // On a short screen the summary scrolls away with the charts; only the switch is pinned.
  const short = page.viewportSize()!.height <= 540;
  for (const selector of short
    ? ['app-deck-insights-tabs']
    : ['.summary', 'app-deck-insights-tabs']) {
    const covered = await tip.evaluate((hint, selector) => {
      const pinned = hint.closest('.side-panel-body')!.querySelector(selector)!;
      const middle = (e: Element) => {
        const box = e.getBoundingClientRect();
        return box.y + box.height / 2;
      };
      const scroller = hint.closest('.side-panel-body')!;
      scroller.scrollTop += middle(hint) - middle(pinned);
      // Include the otherwise pointer-transparent hint in the paint order probe.
      hint.style.pointerEvents = 'auto';
      const box = hint.getBoundingClientRect();
      const layers = document.elementsFromPoint(box.x + box.width / 2, middle(hint));
      hint.style.removeProperty('pointer-events');
      return (
        layers.includes(hint) &&
        layers.includes(pinned) &&
        layers.indexOf(pinned) < layers.indexOf(hint)
      );
    }, selector);
    expect.soft(covered, selector).toBe(true);
  }
});
test('the summary scrolls away on a short screen', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'se-375');
  await start(page, context);
  // Turned on its side, the pinned switch and summary would leave the charts a third.
  await resize(page, { width: 667, height: 375 });
  await settleLayout(page);
  const tops = () =>
    page
      .locator(panel + ' .summary, app-deck-insights-tabs')
      .evaluateAll((nodes) => nodes.map((e) => e.getBoundingClientRect().top));
  const before = await tops();
  await page.locator('.side-panel-body').evaluate((e) => (e.scrollTop = 120));
  const after = await tops();
  // The Stats switch stays; the summary goes with the charts.
  expect(after[0]).toBeCloseTo(before[0], 0);
  expect(after[1]).toBeCloseTo(before[1] - 120, 0);
});
test('on a phone held sideways the curve keeps its own height', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'se-375');
  await start(page, context, (deck) => {
    // Every color, so that the card beside the curve is tall.
    deck.cards[0].cardDetails.manaCost = '{W}{U}{B}{R}{G}{C}';
  });
  await resize(page, { width: 667, height: 375 });
  await settleLayout(page);
  const box = async (key: string) => (await page.locator(article(key)).boundingBox())!;
  const [curve, colors] = [await box('manaCurve'), await box('colorBalance')];
  expect(curve.y, 'the two share a row').toBeCloseTo(colors.y, 0);
  expect(curve.height).toBeLessThanOrEqual(375);
  expect(curve.height).toBeLessThan(colors.height);
  // The color card takes two rows, so the next card stands under the curve, not under both.
  const types = await box('types');
  expect(types.x).toBeCloseTo(curve.x, 0);
  expect(types.y - curve.y - curve.height).toBeLessThanOrEqual(16);
  expect(types.y).toBeLessThan(colors.y + colors.height);
  // A card left alone on the last row takes the whole of it.
  const all = await page.locator(panel + ' article[data-section]').evaluateAll((cards) =>
    cards.map((c) => {
      const r = c.getBoundingClientRect();
      return { top: Math.round(r.top), right: Math.round(r.right) };
    }),
  );
  const right = Math.max(...all.map((c) => c.right));
  expect(all.at(-1)!.right, 'no hole beside the last card').toBe(right);
});
test('at double text the colors only made are counted under Made', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375');
  await start(page, context, (deck) => {
    // One card alone makes red and green, equally, so the two share the folded row.
    for (const card of deck.cards) Object.assign(card.cardDetails, { producedMana: [] });
    Object.assign(deck.cards[0].cardDetails, { manaCost: '{W}', producedMana: ['R', 'G'] });
  });
  await textScale(page, 2);
  const table = page.locator(article('colorBalance') + ' table');
  const words = table.locator('.rest td > span:last-child');
  await expect(words).toContainText('each made');
  const left = (e: Element) => {
    const range = document.createRange();
    range.selectNodeContents(e);
    return range.getBoundingClientRect().left;
  };
  expect(await words.evaluate(left)).toBeGreaterThanOrEqual(
    (await table.locator('thead th').nth(2).evaluate(left)) - 1,
  );
});
/** A deck with columns at 2 and 4 and none at 0, 1 or 3. */
function twoColumns(deck: typeof fixture) {
  const id = 'ce000000-0000-4000-8000-000000000004';
  const card = structuredClone(deck.cards[0]);
  Object.assign(card, { id, oracleId: id, quantity: 1 });
  Object.assign(card.cardDetails, { cardId: id, oracleId: id, name: 'Four', manaValue: 4 });
  deck.cards.push(card);
}
test('a column with no cards is no button and no keyboard stop', async ({ page, context }) => {
  await start(page, context, twoColumns);
  const columns = page.locator(article('manaCurve') + ' .sc-vbar-col');
  const empty = columns.nth(0);
  await expect(empty).toHaveAttribute('role', 'img');
  await expect(empty).toHaveAttribute('aria-label', 'Mana value 0, 0 cards, 0%');
  await expect(empty).not.toHaveAttribute('tabindex');
  await expect(empty).not.toHaveAttribute('aria-pressed');
  await expect(page.locator(article('manaCurve') + ' [role=button]')).toHaveCount(2);
  for (let i = 0; i < 15; i++) {
    if (await columns.nth(2).evaluate((e) => e === document.activeElement)) break;
    await page.keyboard.press('Tab');
  }
  await expect(columns.nth(2)).toBeFocused();
  for (const [key, at] of [
    ['ArrowRight', 4],
    ['ArrowRight', 2],
    ['ArrowLeft', 4],
  ] as const) {
    await page.keyboard.press(key);
    await expect(columns.nth(at)).toBeFocused();
  }
  await page.keyboard.press('Enter');
  await expect(columns.nth(4)).toHaveAttribute('aria-pressed', 'true');
  const clear = page.locator(panel).getByRole('button', { name: 'Clear', exact: true });
  for (let i = 0; i < 4 && !(await clear.evaluate((e) => e === document.activeElement)); i++)
    await page.keyboard.press('Shift+Tab');
  await expect(clear).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(columns.nth(4)).toBeFocused();
  await expect(columns.nth(4)).toHaveAttribute('aria-pressed', 'false');
});
test('the curve is the chart purple, like every other bar', async ({ page, context }, info) => {
  test.skip(info.project.name === 'forced-colors');
  await start(page, context);
  const fills = await page
    .locator(article('manaCurve') + ' .sc-vbar-fill')
    .evaluateAll((all) => all.map((e) => getComputedStyle(e).backgroundColor));
  expect(fills.length).toBeGreaterThan(0);
  for (const fill of fills) expect(fill).toBe('rgb(160, 90, 180)');
});
test('a chosen color keeps room between its outline and its name', async ({ page, context }) => {
  await start(page, context);
  const mark = page.locator(article('colorBalance') + ' tbody th [role=button]').first();
  await mark.click();
  await expect(mark).toHaveAttribute('aria-pressed', 'true');
  await settleLayout(page);
  const room = await mark.evaluate((e) => {
    const range = document.createRange();
    range.selectNodeContents(e);
    const ink = range.getBoundingClientRect();
    const box = e.getBoundingClientRect();
    // The ring card has no visible name heading, so the cell's own content edge is the column.
    const cell = e.closest('th')!;
    const column =
      cell.getBoundingClientRect().left + parseFloat(getComputedStyle(cell).paddingLeft);
    return {
      left: ink.left - box.left,
      right: box.right - ink.right,
      edge: ink.left - column,
    };
  });
  expect(room.left).toBeGreaterThanOrEqual(6);
  expect(room.right).toBeGreaterThanOrEqual(6);
  // The room is outside the column: the names still start at its edge.
  expect(room.edge).toBeCloseTo(0, 0);
});
for (const face of ['system', 'dejavu'] as const) {
  const title = 'no word in the color table breaks at double text in ' + face;
  test(title, async ({ page, context }, info) => {
    test.skip(!['desktop-1280', 'se-375'].includes(info.project.name));
    test.setTimeout(120000);
    await fonts(page, face);
    await start(page, context, (deck) => {
      deck.cards[0].cardDetails.manaCost = '{W}{U}{B}{R}{G}{C}';
    });
    await sweep(page, {
      widths:
        info.project.name === 'se-375' ? [320, 360, 375, { width: 667, height: 375 }] : [1920],
      scales: [2],
      each: async ({ where }) => {
        const broken = await page.locator(article('colorBalance') + ' table').evaluate((table) => {
          const walker = document.createTreeWalker(table, NodeFilter.SHOW_TEXT);
          const found: string[] = [];
          for (let node = walker.nextNode(); node; node = walker.nextNode())
            for (const word of node.textContent!.matchAll(/[^\s]+/g)) {
              const range = document.createRange();
              range.setStart(node, word.index);
              range.setEnd(node, word.index + word[0].length);
              if (range.getClientRects().length > 1) found.push(word[0]);
            }
          return found;
        });
        expect(broken, where).toEqual([]);
        // A share leaves its count only where the two do not fit side by side.
        const parted = await page.locator(article('colorBalance') + ' tbody td').evaluateAll(
          (all) =>
            all.filter((td) => {
              const [count, share] = [td.querySelector('b'), td.querySelector('b + span')];
              if (!count || !share?.textContent) return false;
              // The words' own boxes: a block share is as wide as its cell.
              const words = (e: Element) => {
                const range = document.createRange();
                range.selectNodeContents(e);
                return range.getBoundingClientRect();
              };
              const a = words(count);
              const b = words(share);
              const gap = parseFloat(getComputedStyle(td).fontSize);
              const under = b.top >= a.bottom - 1;
              // Side by side, the two must not read as one number.
              return under ? a.width + b.width + gap <= td.clientWidth : b.left - a.right < gap / 4;
            }).length,
        );
        expect(parted, where).toBe(0);
        await noCutText(page, article('colorBalance'), { where });
        await noOverlappingText(page, article('colorBalance'), { where });
        await capture(page, 'colors-' + face + '-' + where.replace(/\W+/g, '-'));
      },
    });
  });
}
test('the switch, the summary and the cards start on one edge', async ({ page, context }) => {
  await start(page, context);
  const from = (selector: string) =>
    page
      .locator(selector)
      .first()
      .evaluate((e) => {
        const drawer = e.closest('.side-panel')!.getBoundingClientRect().left;
        return Math.round(e.getBoundingClientRect().left - drawer);
      });
  const edge = await from(panel + ' article');
  expect(await from('app-deck-insights-tabs .insights-tabs')).toBe(edge);
  expect(await from(panel + ' .overview')).toBe(edge);
  await page.locator('app-deck-insights-tabs [data-tab=mana]').click();
  await expect(page.locator('.mana-section').first()).toBeVisible();
  await settleLayout(page);
  expect(await from('.mana-section .mana-heading')).toBe(edge);
});
test('Show cards closes the phone sheet with the filtered cards', async ({ page, context }) => {
  test.skip(page.viewportSize()!.width >= 900);
  await start(page, context);
  await page
    .locator(article('colorBalance') + ' [aria-pressed]')
    .first()
    .click();
  await page.getByRole('button', { name: 'Show cards' }).click();
  await expect(page.locator('.deck-insights-btn')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('.visual-card').first()).toBeInViewport();
});
test('a lower view holds its position and survives reload', async ({ page, context }) => {
  await start(page, context);
  let views: Record<string, string> = {};
  await page.route('**/api/preferences', (r) => {
    if (r.request().method() === 'PUT') {
      const changes = r.request().postDataJSON().insightViews;
      expect(changes).toEqual({ types: 'table' });
      views = { ...views, ...changes };
    }
    return r.fulfill({ json: { insightViews: views } });
  });
  const button = page.locator(article('types') + ' app-view-menu button').first();
  await button.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await settleLayout(page);
  const top = async () => (await button.boundingBox())!.y;
  const y = await top();
  const behind = () =>
    page.locator('.detail-shell,.app-content').evaluateAll((es) => es.map((e) => e.scrollTop));
  const scroll = await behind();
  await button.click();
  await page.getByRole('menuitemradio', { name: 'Table' }).click();
  await settleLayout(page);
  expect(await top()).toBe(y);
  expect(await behind()).toEqual(scroll);
  await expect(button).toContainText('Table');
  await expect.poll(() => views).toEqual({ types: 'table' });
  await page.reload();
  await expect(page.locator(DECK_READY)).toBeVisible();
  await settleLayout(page);
  if (page.viewportSize()!.width >= 900) await openInsights(page);
  else await expect(page.locator('.side-panel.is-open')).toBeVisible();
  await expect(button).toContainText('Table');
});
for (const face of ['system', 'dejavu'] as const)
  test('compact charts fit at both text sizes in ' + face, async ({ page, context }, info) => {
    test.skip(!['desktop-1280', 'se-375'].includes(info.project.name));
    test.setTimeout(120000);
    await fonts(page, face);
    await start(page, context);
    await sweep(page, {
      widths:
        info.project.name === 'se-375'
          ? [320, 375, { width: 667, height: 375 }, 744]
          : [1280, 1600, 1920],
      scales: [1, 2],
      each: async ({ where, width, scale }) => {
        await expect(page.locator(panel + ' article')).toHaveCount(5);
        await noCutText(page, panel, { where });
        await noOverlappingText(page, panel, { where });
        expect(
          await page.locator('.insights-body').evaluate((e) => e.scrollWidth - e.clientWidth),
          where,
        ).toBe(0);
        await capture(page, 'deck-' + face + '-' + width + '-' + scale);
      },
    });
  });

test('a type chosen in Filters is pressed in Insights and can be cleared there', async ({
  page,
  context,
}) => {
  await start(page, context);
  await page.locator('.side-panel-close').click();
  await page.locator('.filters-trigger').click();
  await page.locator('[data-chips=types]').getByRole('button', { name: 'Creature' }).click();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await openInsights(page);
  await expect(page.locator(article('types') + ' [aria-pressed=true]')).toContainText('Creature');
  await page.locator(panel + ' .clear').click();
  await expect(page.locator('.filter-token')).toHaveCount(0);
  await expect(page.locator('.visual-card').first()).toBeAttached();
});

test('the 0 column, the board and the 0 chip all leave lands out', async ({ page, context }) => {
  await start(page, context, (deck) => {
    const [first] = deck.cards;
    for (const [i, [name, cardTypes, quantity]] of (
      [
        ['Sol Ring', ['Artifact'], 2],
        ['Wastes', ['Land'], 10],
        ['Dryad Arbor', ['Land', 'Creature'], 1],
      ] as const
    ).entries()) {
      const id = 'cd000000-0000-4000-8000-00000000000' + i;
      const card = structuredClone(first);
      Object.assign(card, { id, oracleId: id, quantity });
      Object.assign(card.cardDetails, {
        cardId: id,
        oracleId: id,
        name,
        cardTypes: [...cardTypes],
        manaValue: 0,
        manaCost: '{0}',
      });
      deck.cards.push(card);
    }
  });
  const column = page.locator(article('manaCurve') + ' [aria-pressed]').first();
  await column.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await expect(column).toContainText('2');
  await column.click();
  await expect(page.locator(panel + ' .selection [role=status] span')).toHaveText('2 cards');
  // One tile per copy.
  const shown = page.locator('.visual-card');
  await expect(shown).toHaveCount(2);
  await expect(shown.getByRole('button', { name: 'Sol Ring', exact: true })).toHaveCount(2);
  await expect(page.locator('.filter-token')).toContainText('0');
  await capture(page, 'zero-column');
  await page.locator('.side-panel-close').click();
  await page.locator('.filters-trigger').click();
  const chip = page.locator('[data-chips=cmc]').getByRole('button', { name: '0', exact: true });
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  await capture(page, 'zero-filters');
});

const GONE = 'https://cards.scryfall.io/art_crop/gone.jpg';
function priced(deck: typeof fixture) {
  const [first] = deck.cards;
  const names = [
    'Rhystic Study',
    'Smothering Tithe',
    'Asmoranomardicadaistinaculdacar the Unpronounceable',
    'Mana Crypt',
    'Lost Picture',
  ];
  deck.cards = names.map((name, i) => {
    const id = 'ab000000-0000-4000-8000-00000000000' + i;
    const card = structuredClone(first);
    Object.assign(card, { id, oracleId: id, quantity: i ? 1 : 3 });
    Object.assign(card.cardDetails, {
      cardId: id,
      oracleId: id,
      name,
      prices: { usd: 2000 - i * 100 },
      imageUriArtCrop: i === 3 ? null : i === 4 ? GONE : first.cardDetails.imageUriArtCrop,
    });
    return card;
  });
  const unpriced = structuredClone(deck.cards[0]);
  const id = 'ab000000-0000-4000-8000-000000000009';
  Object.assign(unpriced, { id, oracleId: id, quantity: 1 });
  Object.assign(unpriced.cardDetails, { cardId: id, oracleId: id, name: 'No Price', prices: {} });
  deck.cards.push(unpriced);
}
test('Most valuable is one row per card, each with its picture place', async ({
  page,
  context,
}) => {
  await page.addInitScript(() => localStorage.setItem('deck-show-prices', 'true'));
  await page.route(GONE, (r) => r.fulfill({ status: 404 }));
  await start(page, context, priced);
  const card = page.locator(article('mostValuable'));
  await card.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await expect(card.locator('li')).toHaveCount(5);
  await expect(page.locator(article('priceByGroup'))).toContainText('1 card has no price.');
  // The usual fallback icon, in the two places with no picture and only there.
  await expect(card.locator('li .bi-image')).toHaveCount(2);
  await expect(card.locator('li').nth(3).locator('.bi-image')).toBeVisible();
  await expect(card.locator('li').nth(4).locator('.bi-image')).toBeVisible();
  await settleLayout(page);
  const rows = await card.locator('li').evaluateAll((items) =>
    items.map((li) => {
      const box = (s: string) => li.querySelector(s)!.getBoundingClientRect();
      const { left, right, top, bottom } = li.getBoundingClientRect();
      const art = box('.art');
      const name = box('strong');
      const price = box('.amount');
      const copies = li.querySelector('.copies')?.getBoundingClientRect();
      return { left, right, top, bottom, art, name, price, copies };
    }),
  );
  for (const [i, row] of rows.entries()) {
    expect(row.art.width, 'art width').toBe(72);
    expect(row.art.height, 'art height').toBe(45);
    expect(row.art.left).toBeCloseTo(row.left, 0);
    expect(row.name.left).toBeGreaterThanOrEqual(row.art.right + 8);
    expect(row.price.right).toBeCloseTo(row.right, 0);
    expect(row.price.left).toBeGreaterThanOrEqual(row.name.right);
    if (i) expect(row.top).toBeGreaterThanOrEqual(rows[i - 1].bottom);
  }
  // Copies are said only from 2; a single name stands centred beside its picture.
  await expect(card.locator('.copies')).toHaveText(['3 copies']);
  expect(rows[0].copies!.top).toBeGreaterThanOrEqual(rows[0].name.bottom);
  expect(rows[0].copies!.left).toBeCloseTo(rows[0].name.left, 0);
  for (const { art, name } of rows.slice(1))
    expect(name.y + name.height / 2).toBeCloseTo(art.y + art.height / 2, 0);
  await noCutText(page, article('mostValuable'));
  await noOverlappingText(page, article('mostValuable'));
  await card.locator('li').nth(3).click();
  await expect(page.locator('.card-modal')).toContainText('Mana Crypt');
});
test('a chosen column keeps its hint only under the pointer or the keyboard', async ({
  page,
  context,
}, info) => {
  // Two columns, so the arrow keys leave this one and come back.
  await start(page, context, twoColumns);
  const mark = page.locator(article('manaCurve') + ' .sc-vbar-col').nth(2);
  await mark.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  const tip = mark.locator('[role=tooltip]');
  const clear = async (where: string) => {
    await expect(tip, where).toBeVisible();
    await settleLayout(page);
    const hint = (await tip.boundingBox())!;
    expect(hint.y + hint.height, where).toBeLessThanOrEqual((await mark.boundingBox())!.y);
  };
  await mark.click();
  await expect(mark).toHaveAttribute('aria-pressed', 'true');
  if (info.project.use.hasTouch) await expect(tip).toBeHidden();
  else {
    await clear('pointer on the chosen column');
    await page.mouse.move(0, 0);
    await expect(tip).toBeHidden();
  }
  for (const scale of [1, 2] as const) {
    await textScale(page, scale);
    await mark.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await mark.focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowLeft');
    await expect(mark).toBeFocused();
    await clear('keyboard on the chosen column, text ' + scale);
  }
});
test('Color balance rows are one control high', async ({ page, context }, info) => {
  await start(page, context);
  const height = ctlHeight(info.project.use.hasTouch, page.viewportSize()!.width);
  const sizes = await page
    .locator(article('colorBalance') + ' tbody tr')
    .evaluateAll((rows) =>
      rows.map((r) => [
        r.getBoundingClientRect().height,
        r.querySelector('[role=button]')!.getBoundingClientRect().height,
      ]),
    );
  expect(sizes.length).toBeGreaterThan(0);
  for (const [row, button] of sizes) {
    expect(row).toBeCloseTo(height, 0);
    expect(button).toBeCloseTo(height, 0);
  }
});
for (const face of ['system', 'dejavu'] as const)
  test(
    'no deck table breaks a word or runs its headings together in ' + face,
    async ({ page, context }, info) => {
      test.skip(!['desktop-1280', 'se-375'].includes(info.project.name));
      test.setTimeout(180000);
      await fonts(page, face);
      await start(page, context);
      await showTables(page, panel);
      await expect(page.locator(panel + ' app-insight-table table')).not.toHaveCount(0);
      await sweep(page, {
        widths:
          info.project.name === 'se-375'
            ? [320, 360, 375, 390, 412, { width: 667, height: 375 }]
            : [1280, 1920],
        scales: [1, 1.25, 1.5, 1.6, 2],
        each: async ({ where }) => {
          expect.soft(await brokenTableWords(page, panel), where).toEqual([]);
          await noOverlappingText(page, panel + ' app-insight-table', { where });
        },
      });
    },
  );
