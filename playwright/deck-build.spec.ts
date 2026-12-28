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
import type { Page, BrowserContext } from '@playwright/test';
import { deck100 } from './support/deck-100';
import { DECK } from './support/deck-layout-dialogs';

// openRoute freezes Date.now. Advance it past the panel's RxJS debounce after each edit.
async function searchTick(page: Page) {
  await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);
}

test.setTimeout(150000);
async function open(page: Page, context: BrowserContext, count = 3, edgeCases = false) {
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  await page.route('**/api/cards/sets*', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/cards/*/printings', (r) => r.fulfill({ json: [] }));
  const deck = deck100();
  const [first, second] = deck.cards;
  first.cardDetails['cardTypes'] = ['Creature'];
  first.cardDetails['manaCost'] = '{3}{G}{G}';
  first.cardDetails['name'] = 'Acidic Slime';
  second.cardDetails['name'] = 'The Very Long Name of a Legendary Creature with Five Colors';
  second.cardDetails['manaCost'] = '{W}{U}{B}{R}{G}';
  second.cardDetails['cardTypes'] = ['Creature'];
  for (const row of deck.cards) row.cardDetails['prices'] = { usd: 9.44 };
  for (const row of deck.cards) row.cardDetails['colorIdentity'] = [];
  const ownedElf = deck.cards.find((c) => c.cardDetails['name'] === 'Elvish Mystic')!;
  if (count === 24) {
    for (const row of deck.cards.slice(0, count)) row.cardDetails['cardTypes'] = ['Creature'];
    second.cardDetails['name'] = 'Arcane Signet';
    second.cardDetails['manaCost'] = '{2}';
  }
  deck.cards[3].cardDetails['colorIdentity'] = ['U'];
  first.cardDetails['colorIdentity'] = ['G'];
  if (edgeCases) {
    second.cardDetails['name'] = 'W'.repeat(40);
    deck.cards[2].cardDetails['prices'] = null;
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
  const data = {
    ...deck,
    name: 'Meren Sacrifice',
    format: 'commander',
    commanderOracleId: first.oracleId,
    cards: deck.cards.slice(0, count),
    legality: {
      isLegal: false,
      issues: ['DeckSize'],
      cards: [
        {
          name: first.cardDetails['name'],
          oracleId: first.oracleId,
          issues: ['ColorIdentity', 'TooManyCopies'],
          outsideColors: ['U'],
        },
      ],
    },
  };
  await page.route('**/api/decks/' + deck.id, (r) => r.fulfill({ json: data }));
  await page.route('**/api/collections/owned-oracle-ids', (r) =>
    r.fulfill({ json: [second.oracleId, ownedElf.oracleId] }),
  );
  await page.route('**/api/decks/*/legality', (r) => r.fulfill({ json: data.legality }));
  await page.route('**/api/cards/search*', (r) =>
    r.fulfill({ json: deck.cards.slice(0, 12).map((c) => c.cardDetails) }),
  );
  await openRoute(page, context, {
    id: 'deck-detail',
    path: DECK,
    ready: '.tool-btn',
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
  const entry = page.locator('app-card-grid-filters app-build-toggle button');
  if (!(await entry.isVisible())) await page.locator('.cgf-menu-btn').click();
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
  return { data, first, entry, place, area, original };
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
  expect(tools).toHaveLength(phone ? 3 : 2);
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
        if (width === 375 && scale === 1 && pane === 'Search')
          expect((await row(page).boundingBox())!.y).toBeLessThanOrEqual(113);
        if (phone)
          expect((await tab(page).boundingBox())!.height).toBeGreaterThanOrEqual(
            base.height <= 480 ? 44 : 56,
          );
        const warned = page
          .locator((pane === 'Deck' ? '.deck-list' : '.results') + ' app-deck-build-row')
          .first();
        await expect(warned.locator('.warning')).toHaveAccessibleName(reason);
        if (phone) await expect(warned.locator('.price')).toHaveText('$9.44');
        if (width === 667 && scale === 2)
          await expect
            .soft(warned.locator('.steps button').last())
            .toBeInViewport({ ratio: 1, timeout: 500 });
        if (pane === 'Deck') await expect(warned.locator('.unowned')).toHaveText('Not owned');
        const size = ctlHeight(!!info.project.use.hasTouch, width);
        const measurements = await page
          .locator('app-deck-build-row:visible:not(.compact)')
          .evaluateAll((rows) =>
            rows.map((el) => {
              const buttons = Array.from(el.querySelectorAll('.steps button'), (b) =>
                b.getBoundingClientRect(),
              );
              const picture = el.querySelector('.details img')?.getBoundingClientRect();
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
test('Build mobile tabs, Side destination, rotation and Back preserve the deck', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375');
  const { first } = await open(page, context);
  const url = page.url();
  const search = page.getByRole('tab', { name: 'Search' });
  await search.press('ArrowRight');
  await expect(tab(page)).toBeFocused();
  await expect(page.getByRole('tabpanel', { name: 'Deck (3)' })).toBeVisible();
  await page.getByRole('button', { name: '3 broken rules' }).click();
  await expect(page.getByRole('dialog', { name: 'Rules' })).toContainText(
    'Main must have 100 cards.',
  );
  await settle(page);
  await capture(page, 'rules');
  await page.keyboard.press('Escape');
  await page.getByRole('combobox', { name: /Board/ }).click();
  await settle(page);
  await capture(page, 'board-choices');
  await page.getByRole('option', { name: /Side/ }).click();
  await expect(page.getByText('Side is empty.')).toBeVisible();
  await capture(page, 'side-empty');
  await page.getByRole('button', { name: 'Find cards' }).click();
  const field = page.getByRole('textbox', { name: 'Search cards' });
  await field.fill('Acidic');
  await searchTick(page);
  let posted = '';
  await page.route('**/api/decks/*/cards', (r) => {
    posted = r.request().postDataJSON().board;
    return r.fulfill({ json: { ...first, id: 's', board: posted } });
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
    calls++;
    if (calls === 1) await wait;
    if (calls === 3) return r.fulfill({ status: 409, json: { message: 'Try again.' } });
    return r.fulfill({ json: { ...first, quantity: calls + 1 } });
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
  await page.route('**/api/decks/*/cards/*', (r) =>
    r.fulfill({
      status: 204,
      headers: {
        'X-Compleat-Undo': 'restore',
        'X-Compleat-Undo-Kind': 'remove',
        'X-Compleat-Undo-Collections': data.id,
        'X-Compleat-Undo-Expires': '2099-01-01T00:00:00Z',
      },
    }),
  );
  await page.route('**/api/collections/undo/restore', (r) => r.fulfill({ status: 204 }));
  data.cards[0].quantity = 3;
  await victim.getByRole('button', { name: /Remove/ }).click();
  await expect(victim).toHaveCount(0);
  await expect(page.locator('.deck-list button:focus')).toHaveCount(1);
  await expect(
    page
      .getByRole('dialog', { name: 'Build deck' })
      .getByRole('button', { name: 'Undo', exact: true }),
  ).toBeVisible();
  await capture(page, 'undo');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(victim).toHaveCount(1);
  await expect(tab(page)).toHaveText('Deck (5)');
});
test('Build search loading, offline, retry, empty, Clear and Done', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375');
  const { entry } = await open(page, context, 0);
  await expect(row(page)).toBeVisible();
  let tries = 0;
  await page.route('**/api/cards/search*', async (r) => {
    if (!new URL(r.request().url()).searchParams.get('q')) return r.fallback();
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
  await expect(page.getByText('Search needs a connection')).toBeVisible();
  await capture(page, 'offline');
  await page.getByRole('button', { name: 'Try again' }).click();
  await searchTick(page);
  await expect(page.getByText('No card matches "xyz".')).toBeVisible();
  await capture(page, 'no-match');
  await page.getByText('Clear search', { exact: true }).click();
  await expect(field).toHaveValue('');
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Match case' })).toBeVisible();
  await capture(page, 'filters');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.locator('app-deck-build')).toHaveCount(0);
  await expect((await entry.isVisible()) ? entry : page.locator('.cgf-menu-btn')).toBeFocused();
});

const reason = 'Off color · Too many';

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
    const first = rows.first();
    await expect.soft(first.locator('.warning')).toHaveText(reason, { timeout: 500 });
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
          .toHaveCSS('color', 'rgb(251, 191, 36)', { timeout: 500 });
      const owned = rows.filter({ hasText: 'Elvish Mystic' });
      expect((await missing.boundingBox())!.height).toBe((await owned.boundingBox())!.height);
    }
  }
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
  await expect(page.locator('.validation-bar')).toBeVisible();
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
  const bad = tiles.first();
  // A warned tile with a stepper says why in words and keeps its price.
  await expect.soft(bad.locator('.price')).toHaveText('$9.44', { timeout: 500 });
  await expect.soft(bad.getByRole('img', { name: reason })).toHaveText(reason, { timeout: 500 });
  await expect.soft(tiles.nth(3).locator('.warning')).toHaveText('Off color', { timeout: 500 });
  await expect(tiles.nth(4).locator('.steps')).toContainText('$9.44');
  await bad.locator('.details').click();
  await expect.soft(page.locator('app-card-modal')).toContainText(reason, { timeout: 1500 });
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
      if (!touch && !count) {
        const warning = page.locator('.results app-deck-build-row').first().locator('.warning');
        await expect(warning).toHaveText(reason);
        await expect(warning).toHaveAccessibleName(reason);
      }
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
