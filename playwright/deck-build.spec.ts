import {
  capture,
  expect,
  fonts,
  noHorizontalScroll,
  noCutText,
  noOverlappingText,
  openRoute,
  resize,
  routeFixtures,
  settle,
  test,
  textScale,
  ctlHeight,
} from './support/kit';
import type { Page, BrowserContext, Route } from '@playwright/test';
import { deck100 } from './support/deck-100';
import { DECK } from './support/deck-layout-dialogs';
import { DECK_READY, openRules } from './support/deck-page';
import { openDeckView, viewTrigger } from './support/deck-view';

// openRoute freezes Date.now. Advance it past the panel's RxJS debounce after each edit.
async function searchTick(page: Page) {
  await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);
}

type CardRow = ReturnType<typeof deck100>['cards'][number];
const colors = ['W', 'U', 'B', 'R', 'G'];
const LEGAL = { commander: 'legal', standardbrawl: 'legal', modern: 'legal' };
// The compact fixture has costs and land types but no rules text. Supply the
// coloured symbols in abilities that would otherwise be missing from identity.
const abilities: Record<string, string> = {
  'Talisman of Dominance': 'UB',
  'Talisman of Creativity': 'UR',
  'Bojuka Bog': 'B',
  'Boseiju, Who Endures': 'G',
  'Sulfur Falls': 'UR',
  'Clifftop Retreat': 'WR',
};
const basics = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'];
function identity(row: CardRow) {
  const card = row.cardDetails;
  const symbols = String(card['manaCost']) + (abilities[String(card['name'])] ?? '');
  const types = card['subtypes'] as string[];
  return colors.filter((color, i) => symbols.includes(color) || types.includes(basics[i]));
}

function verdict(cards: CardRow[], commander?: CardRow) {
  if (!commander) return [];
  const allowed = commander.cardDetails['colorIdentity'] as string[];
  return cards.flatMap((c) => {
    const outsideColors = (c.cardDetails['colorIdentity'] as string[]).filter(
      (color) => !allowed.includes(color),
    );
    const issues = [
      ...(c.quantity > 1 ? ['TooManyCopies'] : []),
      ...(outsideColors.length ? ['ColorIdentity'] : []),
    ];
    return issues.length
      ? [
          {
            name: c.cardDetails['name'],
            oracleId: c.oracleId,
            copies: c.quantity,
            issues,
            outsideColors,
          },
        ]
      : [];
  });
}

/** A test's own search answers replace the ones `open` sets up: the later route wins. */
async function replaceSearch(page: Page, search?: (r: Route) => Promise<void>) {
  if (search) await page.route('**/api/cards/search*', search);
}

test.setTimeout(150000);
async function open(
  page: Page,
  context: BrowserContext,
  count = 3,
  edgeCases = false,
  format = 'commander',
  printings?: (r: Route) => Promise<void>,
  search?: (r: Route) => Promise<void>,
) {
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  const sets = Array.from({ length: 12 }, (_, i) => ({
    code: 'T' + i,
    name: 'A long expansion name for the Set list ' + i,
    cardCount: 1234,
  }));
  await page.route('**/api/cards/sets*', (r) => r.fulfill({ json: sets }));
  await page.route('**/api/cards/*/printings', printings ?? ((r) => r.fulfill({ json: [] })));
  const deck = deck100();
  const [first, second] = deck.cards;
  first.cardDetails['cardTypes'] = ['Creature'];
  first.cardDetails['manaCost'] = '{3}{G}{G}';
  first.cardDetails['name'] = 'Acidic Slime';
  second.cardDetails['name'] = 'The Very Long Name of a Legendary Creature with Five Colors';
  second.cardDetails['manaCost'] = '{W}{U}{B}{R}{G}';
  second.cardDetails['cardTypes'] = ['Creature'];
  const ownedElf = deck.cards.find((c) => c.cardDetails['name'] === 'Elvish Mystic')!;
  if (count === 24) {
    for (const row of deck.cards.slice(0, count)) row.cardDetails['cardTypes'] = ['Creature'];
    second.cardDetails['name'] = 'Arcane Signet';
    second.cardDetails['manaCost'] = '{2}';
  }
  if (format === 'commander') {
    Object.assign(deck.cards[2].cardDetails, {
      name: 'Meren of Clan Nel Toth',
      manaCost: '{2}{B}{G}',
      supertypes: ['Legendary'],
      cardTypes: ['Creature'],
      subtypes: ['Human', 'Shaman'],
    });
  }
  if (edgeCases) {
    second.cardDetails['name'] = 'W'.repeat(40);
    deck.cards[2].cardDetails['cardTypes'] = ['Creature'];
    Object.assign(deck.cards[3].cardDetails, {
      name: 'Kuja, Genome Sorcerer // Trance Kuja, Fate Defied',
      cardTypes: ['Creature'],
      manaCost: '{2}{B}{R}',
      imageUriNormalBack:
        'https://cards.scryfall.io/normal/back/0/0/008782d2-72b0-4554-b1ce-2db99969a4d8.jpg',
    });
    if (count === 4) first.quantity = 4;
  }
  const cards = deck.cards.slice(0, count);
  for (const row of deck.cards) {
    row.cardDetails['cardId'] = row.oracleId;
    // As the API does: a real card has a status for each format, and a gap reads as not legal.
    row.cardDetails['legalities'] = LEGAL;
    row.cardDetails['colorIdentity'] = identity(row);
    row.cardDetails['prices'] = edgeCases && row === deck.cards[2] ? null : { usd: 9.44 };
  }
  const commander = format === 'commander' ? cards[2] : undefined;
  const violations = verdict(cards, commander);
  const data = {
    ...deck,
    name: 'Meren Sacrifice',
    format,
    commanderOracleId: commander?.oracleId ?? null,
    cards,
    legality: {
      isLegal: count === 100 && !violations.length,
      cardCount: cards.reduce((n, c) => n + c.quantity, 0),
      issues: [
        ...(count === 100 ? [] : ['DeckSize']),
        ...(format === 'commander' && !commander ? ['NoCommander'] : []),
      ],
      cards: violations,
    },
  };
  await page.route('**/api/decks/' + deck.id, (r) => r.fulfill({ json: data }));
  await page.route('**/api/collections/owned-oracle-ids', (r) =>
    r.fulfill({ json: [second.oracleId, ownedElf.oracleId] }),
  );
  await page.route('**/api/decks/*/legality', (r) => r.fulfill({ json: data.legality }));
  const queries: string[] = [];
  await page.route('**/api/cards/search*', (r) => {
    const q = new URL(r.request().url()).searchParams.get('q') ?? '';
    queries.push(q);
    if (!q.trim()) return r.fulfill({ status: 400 });
    // An empty search asks for the format's cards: every one, or the commander's colors (`c:…`).
    const asked = q.replace(/ f:[a-z]+$/, '');
    const hits = deck.cards
      .slice(0, 12)
      .filter(
        (c) => asked === 'cmc>=0' || /^c:\w+$/.test(asked) || (q.includes('Acidic') && c === first),
      );
    return r.fulfill({ json: hits.map((c) => c.cardDetails) });
  });
  await replaceSearch(page, search);
  await openRoute(page, context, {
    id: 'deck-detail',
    path: DECK,
    ready: DECK_READY,
    signedIn: true,
  });
  const area = page.locator('.groups-area');
  const original = area.locator('app-card-grid-filters .filter-input');
  const remember = count === 100 && page.viewportSize()?.width === 375;
  if (remember) {
    await original.fill('a');
    await original.blur();
    await settle(page);
  }
  const entry = page.locator('app-collection-view app-build-toggle button');
  await openDeckView(page);
  if (remember) {
    await settle(page);
    await area.evaluate((el) => (el.scrollTop = 128));
  }
  // Playwright scrolls the trigger into view before pointerdown. Record where the
  // board actually stands at the press, once the controls menu has settled.
  const [place] = await Promise.all([
    entry.evaluate(
      (el) =>
        new Promise<{ scroll: number; layout: string }>((resolve) => {
          el.addEventListener(
            'pointerdown',
            () => {
              const grid = el.closest('.groups-area')!;
              resolve({ scroll: grid.scrollTop, layout: grid.className });
            },
            { once: true },
          );
        }),
    ),
    entry.click(),
  ]);
  await searchTick(page);
  await expect(page.locator('app-deck-build')).toBeVisible({ timeout: 2500 });
  return { data, first, entry, place, area, original, queries };
}
const tab = (p: Page) => p.getByRole('tab', { name: /Deck \(/ });
const row = (p: Page) => p.locator('app-deck-build-row:visible').first();

async function checkToolHeights(page: Page, phone: boolean, scale: number, where: string) {
  if (scale !== 2) return;
  const tools = await page
    .locator('.tools :is(.si-wrap, .asm-btn, .filters)')
    .evaluateAll((controls) =>
      controls.map((control) => {
        const { top, bottom, height } = control.getBoundingClientRect();
        return { top, bottom, height };
      }),
    );
  expect(tools).toHaveLength(3);
  const pairs = tools.flatMap((a, i) =>
    tools
      .slice(i + 1)
      .filter((b) => a.top < b.bottom && b.top < a.bottom)
      .map((b) => Math.abs(a.height - b.height)),
  );
  // At 200% the desktop Filters button can wrap onto its own line.
  if (phone) expect.soft(pairs.length, where).toBeGreaterThan(0);
  for (const gap of pairs) expect.soft(gap, where).toBeLessThanOrEqual(0.5);
}

test('Build gives landscape search the whole available width beside the deck', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'phone-landscape');
  await open(page, context);
  await expect(page.locator('.results app-deck-build-row')).toHaveCount(12);
  for (const [width, height] of [
    [932, 430],
    [844, 390],
  ]) {
    await resize(page, { width, height });
    for (const scale of [1, 2] as const) {
      await textScale(page, scale);
      const where = 'landscape-' + width + '-' + scale;
      await capture(page, where);
      const results = page.locator('#build-results');
      expect.soft((await results.boundingBox())!.width, where).toBeGreaterThanOrEqual(300);
      if (scale === 1) {
        const pane = (await results.boundingBox())!;
        const tile = (await results.locator('app-deck-build-row').first().boundingBox())!;
        expect
          .soft(tile.y + tile.height, where + ' first card and its button are in view')
          .toBeLessThanOrEqual(pane.y + pane.height);
      }
      const spare = await page.locator('.tools .si-input').evaluate((field) => {
        const input = field as HTMLInputElement;
        const style = getComputedStyle(input);
        const canvas = document.createElement('canvas').getContext('2d')!;
        canvas.font = style.fontSize + ' ' + style.fontFamily;
        const box = input.getBoundingClientRect();
        const switches = input.closest('.si-wrap')!.querySelector('app-search-toggles');
        const end = switches
          ? switches.getBoundingClientRect().left - 4
          : box.right - parseFloat(style.paddingRight);
        const available =
          end - box.left - parseFloat(style.paddingLeft) - parseFloat(style.borderLeftWidth);
        return {
          available,
          needed: canvas.measureText(input.placeholder).width,
          placeholder: input.placeholder,
        };
      });
      expect
        .soft(spare.available, where + JSON.stringify(spare))
        .toBeGreaterThanOrEqual(spare.needed);
      await noHorizontalScroll(page, where, true);
      expect
        .soft(
          await page
            .locator('.workspace, .build-head, #build-results, #build-deck')
            .evaluateAll((els) =>
              els.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.className),
            ),
          where,
        )
        .toEqual([]);
      await noCutText(page, '.workspace', { where });
      await noOverlappingText(page, '.workspace', { where });
    }
  }
});

test('Build measures both panes with long names and all warnings', async ({
  page,
  context,
}, info) => {
  const { place, area, original } = await open(page, context, 100);
  const base = page.viewportSize()!;
  for (const width of base.width === 375 && info.project.name === 'se-375'
    ? [375, 320, 768]
    : [base.width]) {
    await resize(page, { width, height: base.height });
    const phone = width < 900;
    for (const scale of [1, 2] as const) {
      await textScale(page, scale);
      for (const pane of phone ? ['Search', 'Deck'] : ['Both']) {
        if (phone) await page.getByRole('tab', { name: new RegExp('^' + pane) }).click();
        await expect(
          page
            .locator(
              pane === 'Deck' ? '.deck-list app-deck-build-row' : '.results app-deck-build-row',
            )
            .first(),
        ).toBeVisible();
        await settle(page);
        const where = 'build-' + width + '-' + scale + '-' + pane;
        await capture(page, where);
        await checkToolHeights(page, phone, scale, where);
        await noHorizontalScroll(page, where);
        await noCutText(page, '.workspace', { where });
        await noOverlappingText(page, '.workspace', { where });
        if (width === 375 && scale === 1 && pane === 'Search') {
          const paneTop = (await page.locator('#build-results').boundingBox())!.y;
          expect(paneTop).toBeLessThanOrEqual(113);
          const heading = (await page.locator('#build-results h2').boundingBox())!;
          expect((await row(page).boundingBox())!.y).toBeCloseTo(heading.y + heading.height + 6, 1);
        }
        if (phone)
          expect((await tab(page).boundingBox())!.height).toBeGreaterThanOrEqual(
            base.height <= 480 ? 44 : 56,
          );
        const paneRows = page.locator(
          (pane === 'Deck' ? '.deck-list' : '.results') + ' app-deck-build-row',
        );
        const warned = paneRows.filter({ hasText: 'Very Long' });
        // A search tile hides its label from readers, so read the words off it.
        await expect(warned.locator('.warning')).toHaveAttribute(
          'aria-label',
          pane === 'Deck' ? reason : nextCopy,
        );
        if (phone) await expect(warned.locator('.price')).toHaveText('$9.44');
        if (width === 667 && scale === 2)
          await expect
            .soft(paneRows.first().locator('.steps button').last())
            .toBeInViewport({ ratio: 1, timeout: 500 });
        if (pane === 'Deck')
          await expect(paneRows.first().locator('.unowned')).toHaveText('Not owned');
        const size = ctlHeight(!!info.project.use.hasTouch, width);
        const measurements = await page
          .locator('app-deck-build-row:visible:not(.compact)')
          .evaluateAll((rows) =>
            rows.map((el) => {
              const buttons = Array.from(el.querySelectorAll('.steps button'), (b) =>
                b.getBoundingClientRect(),
              );
              const picture = el.querySelector('.details app-tile-art')?.getBoundingClientRect();
              const words = el.querySelector('.text')!.getBoundingClientRect();
              return {
                offset:
                  picture &&
                  Math.abs(words.top + words.height / 2 - picture.top - picture.height / 2),
                small: Math.min(...buttons.flatMap((b) => [b.width, b.height])),
                overlap: buttons.length > 1 && buttons[0].right > buttons[1].left,
              };
            }),
          );
        expect(measurements.length).toBeGreaterThan(0);
        expect
          .soft(
            measurements.filter(
              (m) => m.small < size || m.overlap || (phone && (m.offset == null || m.offset > 0.5)),
            ),
            where,
          )
          .toEqual([]);
      }
    }
  }
  if (base.width === 375) {
    await resize(page, base);
    await textScale(page, 1);
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await settle(page);
    await expect(original).toHaveValue('a');
    expect(place.scroll).toBeGreaterThan(0);
    expect(await area.evaluate((el) => ({ scroll: el.scrollTop, layout: el.className }))).toEqual(
      place,
    );
  }
});
async function checkVerdict(page: Page) {
  // A multi-type card appears under each type but counts once in the verdict.
  expect(new Set(await page.locator('.deck-list .row-name').allTextContents()).size).toBe(100);
  await expect(page.locator('.results app-deck-build-row')).toHaveCount(12);
  // The fixture includes coloured abilities and lands without printed mana costs.
  const marked = await page
    .locator('.deck-list app-deck-build-row')
    .evaluateAll((els) =>
      els
        .filter((el) => el.querySelector('.warning')?.getAttribute('aria-label') === 'Off color')
        .map((el) => el.querySelector('.row-name')!.textContent!.trim()),
    );
  const rows = [...new Set(marked)];
  expect.soft(rows).toHaveLength(39);
  expect
    .soft(rows)
    .toEqual(
      expect.arrayContaining([
        'Esper Sentinel',
        'Arcane Denial',
        'Watery Grave',
        'Talisman of Dominance',
      ]),
    );
  expect.soft(rows).not.toContain('Acidic Slime');
  expect.soft(rows).not.toContain('Meren of Clan Nel Toth');
  const rules = await openRules(page);
  await expect
    .soft(rules.locator('.status-problem').filter({ hasText: "Outside your commander's colors" }))
    .toHaveCount(rows.length);
  await page.getByRole('button', { name: /^Close .*rules$/ }).click();
  await expect(page.locator('.side-panel.is-open')).toHaveCount(0);
  const tiles = await page.locator('.results app-deck-build-row').evaluateAll((els) =>
    els.map((el) => ({
      name: el.querySelector('.row-name')!.textContent!.trim(),
      warning: el.querySelector('.warning')?.getAttribute('aria-label') ?? null,
    })),
  );
  expect
    .soft(tiles.filter((tile) => tile.warning === nextCopy).map((tile) => tile.name))
    .toEqual([
      'The Very Long Name of a Legendary Creature with Five Colors',
      'Path to Exile',
      'Counterspell',
      'Blasphemous Act',
    ]);
  for (const tile of tiles)
    expect
      .soft(tile.warning, tile.name)
      .toBe(rows.includes(tile.name) ? nextCopy : 'Limit reached');
}

test('Build color identity agrees across the validation header, deck and search', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await open(page, context, 100);
  await checkVerdict(page);
});

async function checkSetMenu(page: Page, where: string) {
  const menu = page.locator('.asm-menu');
  // "All sets" leads the twelve.
  await expect(menu.getByRole('option')).toHaveCount(13);
  const search = menu.getByRole('combobox');
  // The shared menu focuses its Find box for a mouse only (a keyboard would cover a phone),
  // and on a phone it is a sheet that reaches the screen's edges.
  const fine = await page.evaluate(() => matchMedia('(pointer: fine)').matches);
  if (fine) await expect.soft(search, where).toBeFocused({ timeout: 500 });
  const floor = page.viewportSize()!.width < 640 ? 0 : 8;
  for (const part of [menu, search]) {
    const edges = await part.evaluate((el) => {
      const { top, left, right, bottom, width, height } = el.getBoundingClientRect();
      const x = left + width / 2,
        y = top + height / 2;
      const hit = (x: number, y: number) => el.contains(document.elementFromPoint(x, y));
      return {
        clearance: Math.min(top, left, innerWidth - right, innerHeight - bottom),
        top: hit(x, top + 2),
        bottom: hit(x, bottom - 2),
        left: hit(left + 2, y),
        right: hit(right - 2, y),
      };
    });
    const { clearance, ...hits } = edges;
    expect.soft(clearance, where + ' ' + part).toBeGreaterThanOrEqual(floor);
    expect.soft(hits, where + ' ' + part).toEqual({
      top: true,
      bottom: true,
      left: true,
      right: true,
    });
  }
  const last = menu.getByRole('option').last();
  await last.scrollIntoViewIfNeeded();
  await expect.soft(last, where).toBeInViewport({ ratio: 1, timeout: 500 });
}

test('Build opens on all cards and keeps Filters, Sets and Rules above the page', async ({
  page,
  context,
}) => {
  const { queries } = await open(page, context, 3, false, 'modern');
  await expect.poll(() => queries.length).toBeGreaterThan(0);
  expect.soft(queries).toEqual(['cmc>=0 f:modern']);
  const base = page.viewportSize()!;
  const sizes = [base];
  if (base.width === 375) sizes.push({ width: 320, height: 568 });
  if (base.width === 1280) sizes.push({ width: 1280, height: 600 });
  for (const { width, height } of sizes) {
    for (const scale of [1, 2] as const) {
      await resize(page, { width, height });
      await textScale(page, scale);
      for (const name of ['Filters', 'Rules']) {
        await page.locator('.workspace .' + name.toLowerCase()).click();
        const sheet = page.locator('.sheet');
        await settle(page);
        const suffix = width + '-' + scale + (height === 800 ? '-800' : '');
        await capture(page, name + '-' + suffix);
        await expect.soft(sheet.locator('header')).toBeInViewport({ ratio: 1, timeout: 500 });
        expect
          .soft(
            await page.evaluate(() => !!document.elementFromPoint(5, 5)?.closest('.shade, .sheet')),
          )
          .toBe(true);
        if (name === 'Filters') {
          const trigger = sheet.locator('.set-choice .asm-btn');
          await trigger.click();
          await settle(page);
          const menu = page.locator('.asm-menu');
          await capture(page, 'sets-' + suffix);
          await checkSetMenu(page, suffix);
          await page.keyboard.press('Escape');
          await expect.soft(menu).toBeHidden({ timeout: 500 });
          await expect(trigger).toBeFocused();
          await expect(sheet).toBeVisible();
        }
        await page.keyboard.press('Escape');
        await expect(sheet).toHaveCount(0);
        await expect(page.locator('.workspace .' + name.toLowerCase())).toBeFocused();
      }
    }
  }
});

test('Build posts null before and after a failed lookup and the selected id once loaded', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  const deck = deck100();
  const [waiting, failed, loaded] = deck.cards;
  let release!: () => void;
  const wait = new Promise<void>((resolve) => (release = resolve));
  const requests: unknown[] = [];
  const { data } = await open(page, context, 0, false, 'commander', async (r) => {
    const url = r.request().url();
    if (url.includes(waiting.oracleId)) await wait;
    if (url.includes(failed.oracleId)) return r.fulfill({ status: 503 });
    return r.fulfill({
      json: url.includes(loaded.oracleId)
        ? [
            {
              scryfallId: loaded.scryfallId,
              prices: { usd: 4.56 },
              imageUriNormal: loaded.cardDetails['imageUriNormal'],
            },
          ]
        : [],
    });
  });
  await page.route('**/api/decks/*/cards', (r) => {
    const body = r.request().postDataJSON();
    requests.push(body);
    const card = deck.cards.find((c) => c.oracleId === body.oracleId);
    if (!card || (body.scryfallId !== null && body.scryfallId !== card.scryfallId))
      return r.fulfill({ status: 400 });
    const saved = { ...card, ...body, cardDetails: { ...card.cardDetails, cardId: card.oracleId } };
    data.cards.push(saved);
    return r.fulfill({ json: saved });
  });
  const tiles = page.locator('.results .steps');
  await expect(tiles.nth(2)).toContainText('$4.56');
  for (const [i, c] of [waiting, failed, loaded].entries()) {
    await tiles
      .nth(i)
      .getByRole('button', { name: /Add one/ })
      .click();
    await expect
      .poll(() => requests[i])
      .toEqual({
        oracleId: c.oracleId,
        scryfallId: i === 2 ? c.scryfallId : null,
        board: 'main',
        quantity: 1,
      });
  }
  release();
});
test('Build mobile tabs, Side destination, rotation and Back preserve the deck', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375');
  const { first, data } = await open(page, context);
  const url = page.url();
  const search = page.getByRole('tab', { name: 'Search' });
  const board = page.getByRole('combobox', { name: /Board/ });
  await board.click();
  await expect(board).toHaveAttribute('aria-expanded', 'true');
  await page.goBack();
  await expect(board).toHaveAttribute('aria-expanded', 'false');
  await expect(board).toBeFocused();
  await search.press('ArrowRight');
  await expect(tab(page)).toBeFocused();
  await expect(page.getByRole('tabpanel', { name: 'Deck (3)' })).toBeVisible();
  await page.getByRole('button', { name: '2 broken rules' }).click();
  await expect(page.getByRole('dialog', { name: 'Rules' })).toContainText(
    'Main must have 100 cards.',
  );
  await settle(page);
  await capture(page, 'rules');
  await page.keyboard.press('Escape');
  await page.getByRole('combobox', { name: /Board/ }).click();
  await settle(page);
  await capture(page, 'board-choices');
  // With the arrow keys the active choice wears the ring, not the whole list as well.
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp');
  const list = page.getByRole('listbox', { name: 'Board' });
  await expect(list).toBeFocused();
  await expect(list.locator('.is-key-active')).toHaveCSS('outline-style', 'solid');
  await expect(list).toHaveCSS('outline-style', 'none');
  await page.getByRole('option', { name: /Side/ }).click();
  await expect(page.getByText('Side is empty.')).toBeVisible();
  await capture(page, 'side-empty');
  await page.getByRole('button', { name: 'Find cards' }).click();
  const field = page.getByRole('textbox', { name: 'Search cards' });
  await field.fill('Acidic');
  await searchTick(page);
  let posted = '';
  await page.route('**/api/decks/*/cards', (r) => {
    const body = r.request().postDataJSON();
    if (
      body.oracleId !== first.oracleId ||
      body.scryfallId !== null ||
      body.board !== 'side' ||
      body.quantity !== 1
    )
      return r.fulfill({ status: 400 });
    posted = body.board;
    const saved = { ...first, ...body, id: 's' };
    data.cards.push(saved);
    return r.fulfill({ json: saved });
  });
  await row(page).getByRole('button', { name: /Add/ }).click();
  await expect.poll(() => posted).toBe('side');
  await expect(tab(page)).toHaveText('Deck (3)');
  await tab(page).click();
  for (const [width, height] of [
    [667, 375],
    [1280, 800],
    [375, 667],
  ]) {
    await resize(page, { width, height });
    await expect(page.locator('.deck-list')).toContainText('Acidic Slime');
    if (width === 1280) await expect(field).toHaveValue('Acidic');
    else await expect(tab(page)).toHaveAttribute('aria-selected', 'true');
  }
  await search.click();
  await expect(field).toHaveValue('Acidic');
  const entries = await page.evaluate(() => history.length);
  await page.reload();
  await page.locator('.intro-skip').press('Enter');
  await expect(page.getByRole('dialog', { name: 'Build deck' })).toBeVisible();
  expect.soft(await page.evaluate(() => history.length)).toBe(entries);
  await page.goBack();
  await expect(page.locator('app-deck-build')).toHaveCount(0);
  expect(await page.evaluate(() => history.state?.deckBuild)).toBeFalsy();
  await expect(page).toHaveURL(url);
});
test('Build rapid adds roll back just one failed press, remove to zero and Undo', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375');
  const { first, data } = await open(page, context);
  let calls = 0,
    release!: () => void;
  const wait = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/api/decks/*/cards', async (r) => {
    const body = r.request().postDataJSON();
    if (
      body.oracleId !== first.oracleId ||
      body.scryfallId !== first.scryfallId ||
      body.board !== 'main' ||
      body.quantity !== 1
    )
      return r.fulfill({ status: 400 });
    calls++;
    if (calls === 1) await wait;
    if (calls === 3) return r.fulfill({ status: 409, json: { message: 'Try again.' } });
    first.quantity = calls + 1;
    data.legality.cardCount++;
    data.legality.cards = verdict(data.cards, data.cards[2]);
    return r.fulfill({ json: first });
  });
  const add = row(page).getByRole('button', { name: /Add/ });
  for (let n = 2; n <= 4; n++) {
    await add.click();
    await expect(tab(page)).toHaveText('Deck (' + (n + 2) + ')');
  }
  release();
  await expect(tab(page)).toHaveText('Deck (5)');
  await expect(page.getByText(/Could not change/).first()).toBeVisible();
  await settle(page);
  await capture(page, 'failed-add');
  await tab(page).click();
  const rows = page.locator('.deck-list app-deck-build-row');
  const victim = rows.filter({ hasText: 'Very Long' });
  const token = '00000000-0000-4000-8000-000000000042';
  const removed = data.cards[1];
  await page.route('**/api/decks/*/cards/*', (r) => {
    if (
      r.request().method() !== 'DELETE' ||
      !new URL(r.request().url()).pathname.endsWith('/' + removed.id) ||
      data.cards[1] !== removed
    )
      return r.fulfill({ status: 404 });
    expect(Object.fromEntries(new URL(r.request().url()).searchParams)).toEqual({
      'seen.board': removed.board ?? 'main',
      'seen.quantity': String(removed.quantity),
      'seen.quantityFoil': '0',
      'seen.quantityEtched': '0',
    });
    data.cards.splice(1, 1);
    data.legality.cardCount--;
    data.legality.cards = verdict(data.cards, data.cards[1]);
    return r.fulfill({
      status: 204,
      headers: {
        'X-Compleat-Undo': token,
        'X-Compleat-Undo-Kind': 'remove',
        'X-Compleat-Undo-Collections': data.id,
        'X-Compleat-Undo-Expires': '2099-01-01T00:00:00Z',
      },
    });
  });
  await page.route('**/api/collections/undo/' + token, (r) => {
    if (r.request().method() !== 'POST' || data.cards.includes(removed))
      return r.fulfill({ status: 409 });
    data.cards.splice(1, 0, removed);
    data.legality.cardCount++;
    data.legality.cards = verdict(data.cards, data.cards[2]);
    return r.fulfill({ status: 204 });
  });
  expect(data.cards[0].quantity).toBe(3);
  await victim.getByRole('button', { name: /Remove/ }).click();
  await expect(victim).toHaveCount(0);
  await expect(page.locator('.deck-list button:focus')).toHaveCount(1);
  await expect(
    page
      .getByRole('dialog', { name: 'Build deck' })
      .getByRole('button', { name: 'Undo', exact: true }),
  ).toBeVisible();
  expect(data.cards).not.toContain(removed);
  await capture(page, 'undo');
  await rows.first().locator('.details').click();
  const preview = page.locator('.card-modal');
  const previewUndo = preview.getByRole('button', { name: 'Undo', exact: true });
  await expect(previewUndo).toBeInViewport({ ratio: 1, timeout: 1000 });
  await expect(page.locator('app-deck-build .workspace .collection-undo-banner')).toHaveCount(0, {
    timeout: 500,
  });
  await settle(preview);
  await previewUndo.click({ trial: true });
  await capture(page, 'preview-undo');
  await page.keyboard.press('Escape');
  await expect(preview).toHaveCount(0);
  await page.locator('.tools .filters').click();
  await expect(
    page.locator('.sheet').getByRole('button', { name: 'Undo', exact: true }),
  ).toBeVisible({ timeout: 1000 });
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(() => data.cards[1].id).toBe(removed.id);
  await page.locator('.sheet header button').click();
  await expect(victim).toHaveCount(1);
  await expect(tab(page)).toHaveText('Deck (5)');
});
test('Build search loading, offline, retry, empty, Clear and Done', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375');
  await open(page, context, 0);
  await expect(row(page)).toBeVisible();
  let tries = 0;
  await page.route('**/api/cards/search*', async (r) => {
    if (!new URL(r.request().url()).searchParams.get('q')?.includes('xyz')) return r.fallback();
    if (!tries++) {
      await new Promise((resolve) => setTimeout(resolve, 900));
      return r.abort('internetdisconnected');
    }
    return r.fulfill({ json: [] });
  });
  const field = page.getByRole('textbox', { name: 'Search cards' });
  await field.fill('xyz');
  await searchTick(page);
  await expect(page.getByText('Searching…')).toBeVisible();
  await capture(page, 'loading');
  await expect(page.getByText('Search needs a connection', { exact: true })).toBeVisible();
  await capture(page, 'offline');
  // The status line has its own Try again (MtgEngine#1110): this is the panel's.
  await page
    .getByRole('tabpanel', { name: 'Search' })
    .getByRole('button', { name: 'Try again' })
    .click();
  await searchTick(page);
  await expect(page.getByText('No card matches "xyz".')).toBeVisible();
  await capture(page, 'no-match');
  await page.getByText('Clear search', { exact: true }).click();
  await expect(field).toHaveValue('');
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await expect(page.getByRole('switch', { name: 'Match case' })).toBeVisible();
  await capture(page, 'filters');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.locator('app-deck-build')).toHaveCount(0);
  // Build sits in View, which has shut: the View button takes focus back.
  await expect(viewTrigger(page)).toBeFocused();
});

const reason = 'Off color';
const nextCopy = 'Off color · Limit reached';

async function checkFonts(page: Page) {
  const controls = page.locator(
    'app-deck-build :is(button, select, [role=combobox], .row-name, .unowned, .warning):visible',
  );
  const family = await page.locator('.workspace').evaluate((el) => getComputedStyle(el).fontFamily);
  expect(family).toContain('DejaVu Sans');
  expect(await controls.count()).toBeGreaterThan(3);
  expect
    .soft(
      await controls.evaluateAll(
        (els, font) => [
          ...new Set(
            els.filter((el) => getComputedStyle(el).fontFamily !== font).map((el) => el.className),
          ),
        ],
        family,
      ),
    )
    .toEqual([]);
}

test('Build phone prices follow the metadata and warnings have a separate line', async ({
  page,
  context,
}, info) => {
  test.skip(!['se-375', 'forced-colors'].includes(info.project.name));
  await open(page, context, 100);
  for (const deck of [false, true]) {
    if (deck) await tab(page).click();
    const rows = page.locator((deck ? '.deck-list' : '.results') + ' app-deck-build-row');
    await expect(rows.first()).toBeVisible();
    await checkFonts(page);
    const first = rows.filter({ hasText: 'Very Long' });
    await expect
      .soft(first.locator('.warning'))
      .toHaveText(deck ? reason : nextCopy, { timeout: 500 });
    await expect.soft(first.locator('.bi-exclamation-triangle')).toBeVisible({ timeout: 500 });
    const lines = await rows.evaluateAll((els) =>
      els.map((el) => {
        const price = el.querySelector('.meta .price')!;
        const box = price.getBoundingClientRect();
        const before = price.previousElementSibling?.getBoundingClientRect();
        const mana = el.querySelector('app-mana-cost')?.getBoundingClientRect();
        const warning = el.querySelector('.warning')?.getBoundingClientRect();
        return {
          gap: before ? box.left - before.right : 0,
          stacked: mana && (mana.bottom <= box.top || mana.top >= box.bottom),
          collision: warning && warning.top < box.bottom,
        };
      }),
    );
    expect
      .soft(lines.filter((m) => m.stacked || m.collision || m.gap < 0 || m.gap > 8))
      .toEqual([]);
    if (deck) {
      const missing = rows.filter({ hasText: 'Birds of Paradise' });
      await expect.soft(missing.locator('.unowned')).toHaveText('Not owned', { timeout: 500 });
      if (info.project.name === 'se-375')
        await expect
          .soft(missing.locator('.unowned'))
          .toHaveCSS('color', 'rgb(196, 184, 168)', { timeout: 500 });
      const owned = rows.filter({ hasText: 'Elvish Mystic' });
      expect((await missing.boundingBox())!.height).toBe((await owned.boundingBox())!.height);
    }
  }
});

test('Build opens on widely played cards, and a tile mark stays off its card', async ({
  page,
  context,
}, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name));
  const base = deck100().cards[0].cardDetails;
  const cards = (
    [
      ['A Good Day to Die', 24628, ['B']],
      ['Arcane Signet', 3, []],
      ['Command Tower', 2, []],
      ['Counterspell', 16, ['U']],
      ['Sol Ring', 1, []],
    ] as const
  ).map(([name, edhrecRank, colorIdentity], i) => {
    const oracleId = `0000cccc-0000-4000-8000-00000000000${i}`;
    return {
      ...base,
      name,
      edhrecRank,
      colorIdentity,
      oracleId,
      cardId: oracleId,
      legalities: LEGAL,
    };
  });
  // As the API does: the start list is inside the commander's colors, a typed name finds any card.
  await open(page, context, 3, false, 'commander', undefined, (r) => {
    const params = new URL(r.request().url()).searchParams;
    const sort = params.get('sortBy') ?? 'name';
    if (!['name', 'cmc', 'popular'].includes(sort)) return r.fulfill({ status: 400 });
    const typed = /name:"([^"]+)"/.exec(params.get('q')!)?.[1];
    const hits = cards.filter((c) =>
      typed ? c.name.includes(typed) : c.colorIdentity.every((color) => color === 'B'),
    );
    hits.sort((a, b) =>
      sort === 'popular' ? a.edhrecRank - b.edhrecRank : a.name.localeCompare(b.name),
    );
    return r.fulfill({ json: hits });
  });
  const names = page.locator('.results app-deck-build-row .row-name');
  await expect(names).toHaveText([
    'Sol Ring',
    'Command Tower',
    'Arcane Signet',
    'A Good Day to Die',
  ]);
  await page.locator('.workspace .filters').click();
  if (info.project.name === 'se-375') {
    await expect(page.locator('[data-chips="sort"]:visible button.is-active')).toHaveText(
      'Popular',
    );
  } else {
    await expect(page.locator('.tools .asm-btn')).toHaveText('Sort: Popular');
    await expect(page.locator('.sheet [data-chips="sort"]')).toHaveCount(0);
  }
  await capture(page, 'popular-sort');
  await page.keyboard.press('Escape');

  await page.getByRole('textbox', { name: /Search (cards|every card)/ }).fill('Counterspell');
  await searchTick(page);
  await expect(names).toHaveText(['Counterspell']);
  const mark = page.locator('.results app-deck-build-row .warning');
  await expect(mark).toHaveText('Off color');
  if (info.project.name !== 'desktop-1280') return;
  // A phone held sideways, wide enough for tiles.
  await resize(page, { width: 932, height: 430 });
  await textScale(page, 2);
  await settle(page);
  const field = (await page.locator('.tools app-search-input').boundingBox())!;
  const switches = (await page.locator('.tools app-search-toggles button').first().boundingBox())!;
  const textStart = await page
    .locator('.tools input')
    .evaluate(
      (input) => input.getBoundingClientRect().x + parseFloat(getComputedStyle(input).paddingLeft),
    );
  expect(switches.x).toBeGreaterThan(textStart);
  expect(field.y + field.height).toBeLessThanOrEqual(
    (await page.locator('.tools .filters').boundingBox())!.y,
  );
  // The cropped scan extends past the visible card on all four sides.
  const art = (await page.locator('.results app-deck-build-row app-tile-art').boundingBox())!;
  const label = (await mark.boundingBox())!;
  expect(label.y).toBeGreaterThanOrEqual(art.y + art.height - 0.5);
  await capture(page, 'mark-under-card');
});

test('Build desktop has one exit, aligned gutters and uniform warning tiles', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await open(page, context, 3);
  const tiles = page.locator('.results app-deck-build-row');
  await expect(tiles).toHaveCount(12);
  await settle(page);
  await checkFonts(page);
  // The name stands in for art that is missing, never over art that loaded.
  await expect.soft(tiles.nth(4).locator('.row-name')).toBeHidden({ timeout: 500 });
  await expect(page.locator('.deck-status-btn')).toBeVisible();
  expect
    .soft(await page.getByRole('button', { name: /Done adding|Close Build/i }).allTextContents())
    .toHaveLength(1);
  await expect.soft(page.locator('.side-list-header .rules')).toHaveCount(0, { timeout: 500 });
  const close = page.getByRole('button', { name: 'Close Build' });
  const left = (await page.locator('.detail-header .back-btn').boundingBox())!.x;
  expect.soft(left).toBe(32);
  expect.soft((await tiles.first().boundingBox())!.x).toBe(left);
  expect.soft((await page.locator('.tools').boundingBox())!.x).toBe(left);
  const end = (await close.boundingBox())!;
  expect.soft(end.x + end.width).toBe(1280 - left);
  const sizes = await tiles.evaluateAll((els) =>
    els.slice(0, 5).map((el) => {
      const box = el.getBoundingClientRect();
      const steps = el.querySelector('.steps')!.getBoundingClientRect();
      return [box.top, box.height, steps.top, steps.height];
    }),
  );
  expect.soft(new Set(sizes.map((s) => s.join())).size).toBe(1);
  const bad = tiles.nth(1);
  const mark = page.locator('.deck-list .warning').first();
  await expect.soft(mark.locator('i')).toHaveAttribute('title', reason, { timeout: 500 });
  await expect.soft(mark).toHaveAccessibleName(reason);
  await expect
    .soft(page.locator('.side-list-header .board-tab').first())
    .toHaveAccessibleName(/^Main \(/, { timeout: 500 });
  const plain = tiles.first();
  const box = (await plain.locator('.details').boundingBox())!;
  expect
    .soft((await plain.locator('.steps').boundingBox())!.y - box.y - box.height)
    .toBeLessThanOrEqual(5);
  // A warned tile with a stepper says why in words and keeps its price.
  await expect.soft(bad.locator('.price')).toHaveText('$9.44', { timeout: 500 });
  await expect.soft(bad.locator('.warning')).toHaveText(nextCopy, { timeout: 500 });
  await expect.soft(tiles.nth(5).locator('.warning')).toHaveText('Off color', { timeout: 500 });
  await expect(tiles.nth(4).locator('.steps')).toContainText('$9.44');
  await bad.locator('.details').click();
  await expect.soft(page.locator('app-card-modal')).toContainText(nextCopy, { timeout: 1500 });
  await capture(page, 'tile-preview');
});

test('Build compact deck keeps its density and swaps mana for controls without moving rows', async ({
  page,
  context,
}, info) => {
  test.skip(!['desktop-1280', 'se-375'].includes(info.project.name));
  await resize(page, { width: 1280, height: 800 });
  await open(page, context, 24);
  await expect(page.locator('.results app-deck-build-row')).toHaveCount(12);
  await settle(page);
  const rows = page.locator('.deck-list app-deck-build-row');
  await expect(rows).toHaveCount(24);
  const first = rows.first();
  const name = first.getByRole('button', { name: 'View Acidic Slime' });
  const steps = first.locator('.steps button');
  const mana = first.locator('app-mana-cost');
  const top = (await rows.nth(1).boundingBox())!.y;
  const touch = !!info.project.use.hasTouch;
  await capture(page, 'compact-rest');
  // The off-color mark stands beside its name, not beside "Not owned".
  const marks = await rows.evaluateAll((els) =>
    els.flatMap((el) => {
      const mark = el.querySelector('.badges .warning');
      const text = el.querySelector('.row-name')!.getBoundingClientRect();
      return mark ? [mark.getBoundingClientRect().left - text.right] : [];
    }),
  );
  expect(marks.length).toBeGreaterThan(1);
  expect.soft(Math.min(...marks)).toBeGreaterThanOrEqual(0);
  expect.soft(Math.max(...marks)).toBeLessThanOrEqual(8);
  await expect.soft(first.locator('img')).toHaveCount(0, { timeout: 500 });
  await expect.soft(first.locator('.row-name')).toHaveText('Acidic Slime', { timeout: 500 });
  if (!touch) {
    // At 800px the eighteenth row starts on screen but its bottom edge is below it.
    await expect(rows.nth(16)).toBeInViewport({ ratio: 1 });
    await expect(rows.nth(17)).toBeInViewport();
    await resize(page, { width: 1280, height: 820 });
    await expect(rows.nth(17)).toBeInViewport({ ratio: 1 });
    await resize(page, { width: 1280, height: 800 });
    expect.soft((await first.boundingBox())!.height).toBeLessThanOrEqual(31);
    await expect(mana).toBeVisible();
    await expect.soft(steps.first()).toBeHidden({ timeout: 500 });
    const gaps = await rows.evaluateAll((els) =>
      els.flatMap((el) => {
        const mana = el.querySelector('app-mana-cost .ms');
        const badge = el.querySelector('.unowned');
        return mana && badge
          ? [mana.getBoundingClientRect().left - badge.getBoundingClientRect().right]
          : [];
      }),
    );
    expect(gaps.length).toBeGreaterThan(1);
    expect.soft(Math.min(...gaps)).toBeGreaterThanOrEqual(0);
    expect.soft(Math.max(...gaps)).toBeLessThanOrEqual(8);
    const long = rows.filter({ hasText: 'An Offer You' });
    const height = (await long.boundingBox())!.height;
    await long.hover();
    expect.soft((await long.boundingBox())!.height).toBe(height);
    await name.hover();
    await expect.soft(steps.first()).toBeVisible();
    await expect.soft(mana).toBeHidden({ timeout: 500 });
    await page.mouse.move(0, 0);
    await name.focus();
    await page.keyboard.press('Tab');
    await expect(steps.first()).toBeFocused();
  }
  await expect(steps.last()).toBeVisible();
  await expect.soft(mana).toBeHidden({ timeout: 500 });
  expect.soft((await steps.last().boundingBox())!.height).toBeGreaterThanOrEqual(touch ? 44 : 28);
  expect.soft((await rows.nth(1).boundingBox())!.y).toBe(top);
  await capture(page, 'compact-edit');
  await name.click();
  await expect(page.locator('app-card-modal')).toBeVisible();
});

// Exercise the same workspace on rotation, including a touch device wide enough for two panes.
for (const count of [0, 1, 4]) {
  test(
    'Build fits the deck and search at both text sizes with ' + count + ' entries',
    async ({ page, context }, info) => {
      test.skip(!['se-375', 'desktop-1280'].includes(info.project.name));
      const touch = !!info.project.use.hasTouch;
      await open(page, context, count, true);
      await checkFonts(page);
      if (!touch && !count) await expect(page.locator('.results .warning')).toHaveCount(0);
      for (const [width, height] of touch
        ? [
            [320, 667],
            [375, 667],
            [667, 375],
            [768, 1024],
          ]
        : [
            [1280, 800],
            [1920, 1080],
          ]) {
        await resize(page, { width, height });
        for (const scale of [1, 2] as const) {
          await textScale(page, scale);
          for (const pane of touch ? ['Search', 'Deck'] : ['Both']) {
            if (touch) await page.getByRole('tab', { name: new RegExp('^' + pane) }).click();
            const where = 'matrix-' + count + '-' + width + '-' + scale + '-' + pane;
            const deck = pane !== 'Search';
            if (deck)
              await expect(page.locator('.deck-list app-deck-build-row')).toHaveCount(count);
            if (deck && !count)
              await expect(page.getByRole('button', { name: 'Find cards' })).toBeVisible();
            if (!deck || !touch)
              await expect(page.locator('.results app-deck-build-row')).toHaveCount(12);
            await settle(page);
            await capture(page, where);
            await noHorizontalScroll(page, where, true);
            await noCutText(page, '.workspace', { where });
            await noOverlappingText(page, '.workspace', { where });
            if (deck && count) {
              const first = page.locator('.deck-list app-deck-build-row').first();
              await expect
                .soft(first.locator('.unowned'))
                .toHaveText('Not owned', { timeout: 200 });
              if (count === 4) {
                await expect.soft(first.locator('b')).toHaveText('4', { timeout: 200 });
                await expect(page.locator('.deck-list')).toContainText('Trance Kuja');
              }
            }
          }
        }
      }
    },
  );
}

// The approved field rule: one frame round the whole search field, its switches inside.
test('Build search has one frame round its field, switches and clear button', async ({
  page,
  context,
}) => {
  await open(page, context);
  const search = page.locator('.tools app-search-input');
  const field = search.locator('.si-input');
  await field.fill('Acidic');
  await field.focus();
  const boxes = () =>
    search.evaluate((host) => {
      const box = (el: Element) => el.getBoundingClientRect();
      const input = host.querySelector<HTMLInputElement>('.si-input')!;
      const frame = box(input);
      const inside = Array.from(host.querySelectorAll('button'), (button) => {
        const b = box(button);
        return {
          name: button.getAttribute('aria-label'),
          inside:
            b.left >= frame.left &&
            b.right <= frame.right &&
            b.top >= frame.top &&
            b.bottom <= frame.bottom,
          left: b.left,
          right: b.right,
        };
      });
      const all = box(host);
      return {
        spare: [frame.left - all.left, all.right - frame.right, all.height - frame.height],
        textEnd: frame.right - parseFloat(getComputedStyle(input).paddingRight),
        second: getComputedStyle(host.querySelector('.si-wrap')!).boxShadow,
        inside,
      };
    });
  const { spare, textEnd, second, inside } = await boxes();
  const desktop = page.viewportSize()!.width >= 900;
  // Three switches and Clear with a mouse; Clear alone on a phone, where they are in Filters.
  expect(inside).toHaveLength(desktop ? 4 : 1);
  expect.soft(inside.filter((b) => !b.inside).map((b) => b.name)).toEqual([]);
  for (const gap of spare) expect.soft(Math.abs(gap)).toBeLessThanOrEqual(0.5);
  expect.soft(second).toBe('none');
  const ordered = [...inside].sort((a, b) => a.left - b.left);
  expect.soft(textEnd).toBeLessThanOrEqual(ordered[0].left);
  for (let i = 1; i < ordered.length; i++)
    expect.soft(ordered[i].left).toBeGreaterThanOrEqual(ordered[i - 1].right);
});

test('Build keeps touch steps separate and lines up wrapped ownership', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'phone-landscape');
  await resize(page, { width: 932, height: 430 });
  await open(page, context, 100);
  const steps = page.locator('.deck-list .compact .steps').first();
  const minus = steps.locator('button').first();
  const plus = steps.locator('button').last();
  await expect(minus).toBeVisible();
  for (const scale of [1, 2] as const) {
    await textScale(page, scale);
    await settle(page);
    const summary = page.locator('.context');
    const missing = summary.locator('span');
    const box = (await summary.boundingBox())!;
    const line = (await missing.boundingBox())!;
    // Both parts fit on one line at normal text; larger text drops ownership to a line of its own.
    if (scale === 2) expect.soft(line.y).toBeGreaterThan(box.y);
    if (line.y > box.y) expect.soft(line.x).toBe(box.x);
    else expect.soft(box.height).toBeLessThan(line.height * 1.5);
    const a = (await minus.boundingBox())!;
    const b = (await plus.boundingBox())!;
    expect.soft(b.x - a.x - a.width).toBe(8);
    for (const button of [minus, plus]) {
      const rect = (await button.boundingBox())!;
      expect.soft(rect.width).toBeGreaterThanOrEqual(44);
      expect.soft(rect.height).toBeGreaterThanOrEqual(44);
      await expect.soft(button).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)', { timeout: 300 });
      await expect.soft(button).toHaveCSS('border-top-color', 'rgba(0, 0, 0, 0)', { timeout: 300 });
    }
    // An off-color mark stays with its name; only "Not owned" may drop to the next line.
    const marks = await page
      .locator('.deck-list app-deck-build-row')
      .filter({ has: page.locator('.badges .warning') })
      .filter({ has: page.locator('.badges .unowned') })
      .evaluateAll((els) =>
        els.map((el) => {
          const name = el.querySelector('.row-name')!.getBoundingClientRect();
          const mark = el.querySelector('.badges .warning')!.getBoundingClientRect();
          return {
            gap: mark.left - name.right,
            beside: mark.top < name.bottom && mark.bottom > name.top,
          };
        }),
      );
    expect(marks.length).toBeGreaterThan(0);
    expect.soft(marks.filter((m) => !m.beside)).toEqual([]);
    expect.soft(Math.min(...marks.map((m) => m.gap))).toBeGreaterThanOrEqual(0);
    expect.soft(Math.max(...marks.map((m) => m.gap))).toBeLessThanOrEqual(8);
    await noHorizontalScroll(page, 'compact ' + scale);
    await capture(page, 'compact-932-' + scale);
  }
  // At 200% the first row can start below the screen, and the mouse cannot press what is off it.
  await plus.scrollIntoViewIfNeeded();
  const center = (await plus.boundingBox())!;
  await page.mouse.move(center.x + center.width / 2, center.y + center.height / 2);
  await page.mouse.down();
  await settle(plus);
  await expect(plus).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await page.mouse.move(0, 0);
  await page.mouse.up();
  await settle(plus);
  await minus.focus();
  await page.keyboard.press('Tab');
  await expect(plus).toBeFocused();
  await expect(plus).toHaveCSS('outline-style', 'solid');
  await page.emulateMedia({ forcedColors: 'active' });
  await plus.blur();
  await expect(minus).toHaveCSS('border-top-style', 'solid');
  await expect(minus).not.toHaveCSS('border-top-color', 'rgba(0, 0, 0, 0)');
  await capture(page, 'compact-932-forced');
  await context.setOffline(true);
  await expect(minus).toBeDisabled();
  await expect(minus).toHaveCSS('opacity', '0.4');
});

for (const [width, height, project] of [
  [375, 667, 'se-375'],
  [320, 568, 'se-375'],
  [667, 375, 'phone-landscape'],
  [640, 360, 'phone-landscape'],
] as const) {
  test('Build preview keeps Remove clear of Undo at ' + width, async ({ page, context }, info) => {
    test.skip(info.project.name !== project);
    await resize(page, { width, height });
    const printings = Array.from({ length: 6 }, (_, i) => ({
      scryfallId: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
      setCode: 'm21',
      setName: 'Core Set ' + i,
      collectorNumber: String(100 + i),
    }));
    const { first, data } = await open(page, context, 1, false, 'modern', (r) =>
      r.fulfill({ json: printings }),
    );
    const preview = page.locator('.card-modal');
    await row(page).locator('.details').click();
    await settle(preview);
    const remove = preview.getByRole('button', { name: 'Remove', exact: true });
    const banner = preview.locator('.collection-undo-banner');
    await expect(remove).toBeEnabled();
    await page.route('**/api/decks/' + data.id + '/cards', (route) => {
      const request = route.request();
      expect(request.method()).toBe('POST');
      expect(request.postDataJSON()).toEqual({
        oracleId: first.oracleId,
        scryfallId: first.scryfallId,
        quantity: 1,
        board: 'main',
      });
      first.quantity++;
      data.legality.cardCount++;
      return route.fulfill({
        json: first,
        headers: {
          'X-Compleat-Undo': '00000000-0000-4000-8000-000000000042',
          'X-Compleat-Undo-Kind': 'add',
          'X-Compleat-Undo-Collections': data.id,
          'X-Compleat-Undo-Expires': '2099-01-01T00:00:00Z',
        },
      });
    });
    await preview.getByRole('button', { name: 'Add Another' }).click();
    await expect(banner).toBeVisible();
    await expect
      .soft(preview.locator('.collection-undo-banner[role=status] span'))
      .toHaveText(first.cardDetails['name'] + ' added', { timeout: 500 });
    // A phone with a home indicator: the docked bar still ends at the bottom edge.
    await page.addStyleTag({ content: ':root { --safe-bottom: 34px !important; }' });
    for (const scale of [1, 2] as const) {
      await textScale(page, scale);
      const name = preview.locator('.modal-name-row');
      await name.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await settle(page);
      const bar = (await banner.boundingBox())!;
      const target = (await remove.boundingBox())!;
      expect.soft(bar.x).toBe(0);
      expect.soft(bar.width).toBe(width);
      expect.soft(bar.y + bar.height).toBeCloseTo(height, 0);
      expect.soft(target.y + target.height).toBeLessThanOrEqual(bar.y);
      // Sideways, the two copy actions share one row: a wrapped Remove is pushed down (#1012).
      if (width > height) {
        const add = preview.getByRole('button', { name: 'Add Another' });
        expect.soft(target.y, 'one row').toBe((await add.boundingBox())!.y);
      }
      // At large text on the smallest phone the name is taller than half the room above the
      // bar, so it is scrolled to the top: what matters is that all of it can be read.
      await name.evaluate((el) => el.scrollIntoView({ block: 'start' }));
      await settle(page);
      const title = (await name.boundingBox())!;
      expect.soft(title.y).toBeGreaterThanOrEqual(0);
      expect.soft(title.y + title.height).toBeLessThanOrEqual(bar.y);
      await name.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await settle(page);
      expect
        .soft(
          await remove.evaluate((el) => {
            const r = el.getBoundingClientRect();
            return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
          }),
        )
        .toBe(true);
      await expect(banner.getByRole('button')).toBeInViewport({ ratio: 1 });
      await preview.evaluate((el) => {
        for (const node of [el, ...Array.from(el.querySelectorAll('*'))])
          node.scrollTop = node.scrollHeight;
      });
      await settle(page);
      const end = (await banner.boundingBox())!;
      expect.soft(end.y + end.height).toBeCloseTo(height, 0);
      // The printings end the panel: the last one is what the bar would hide.
      const chips = preview.locator('.modal-printing-chip');
      await expect(chips.last()).toBeVisible();
      const last = (await chips.last().boundingBox())!;
      expect.soft(last.y + last.height).toBeLessThanOrEqual(end.y);
      await noCutText(page, '.card-modal .collection-undo-banner', { where: 'preview Undo' });
      await capture(page, 'preview-' + width + '-' + scale);
    }
  });
}

test('Build Board button is 14px and Tab stays in its sheet', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'se-375');
  await open(page, context);
  const board = page.getByRole('combobox', { name: /Board/ });
  await expect(board).toHaveCSS('font-size', '14px');
  await board.click();
  const sheet = page.locator('.asm-menu:not([data-leaving])');
  await expect(sheet.getByRole('button', { name: 'Close' })).toBeFocused();
  const inside = () =>
    page.evaluate(() => !!document.activeElement?.closest('.asm-menu.sheet:not([data-leaving])'));
  const focused = () => page.evaluate(() => document.activeElement?.getAttribute('role') ?? '');
  for (const key of ['Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab']) {
    await page.keyboard.press(key);
    expect(await inside(), key).toBe(true);
  }
  // Tab moved between the sheet's two stops, it did not merely stay put.
  await sheet.getByRole('button', { name: 'Close' }).focus();
  await page.keyboard.press('Tab');
  expect(await focused()).toBe('listbox');
});
