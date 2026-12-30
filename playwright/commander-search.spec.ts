import type { Page } from '@playwright/test';
import {
  capture,
  ctlHeight,
  expect,
  fonts,
  noCutText,
  noHorizontalScroll,
  tokenDump,
  openRoute,
  resize,
  routeFixtures,
  settleLayout,
  test,
  textScale,
} from './support/kit';
import { ruleDeck } from './support/rule-deck';
import { deck100 } from './support/deck-100';
import { openAddCards, openCommander, openDeckFormat, DECK_READY } from './support/deck-page';
import { openDeckView } from './support/deck-view';

async function panel(
  page: Page,
  format = 'commander',
  existing = false,
  add = false,
  owned = false,
  draggable = false,
) {
  await routeFixtures(page);
  if (owned)
    await page.route('**/api/collections/owned', (r) =>
      r.fulfill({
        json: [
          {
            oracleId: '0000aaaa-0000-4000-8001-000000000001',
            scryfallId: null,
            language: 'en',
            quantity: 1,
            quantityFoil: 1,
            quantityEtched: 0,
          },
        ],
      }),
    );

  if (process.env['CAPTURE_DIR'] && process.env['REAL_ART'])
    await page.route('https://cards.scryfall.io/**', (r) => r.continue());
  const deck = deck100();
  const first = deck.cards[0];
  const background = deck.cards.pop()!;
  for (const row of [...deck.cards, background])
    Object.assign(row.cardDetails, { cardId: row.oracleId, commanderFormats: [] });
  const legendary = { supertypes: ['Legendary'] };
  Object.assign(
    first.cardDetails,
    legendary,
    {
      imageUriNormal:
        'https://cards.scryfall.io/normal/front/d/f/dfe0daf8-43da-484b-baa1-76f8313c5a0c.jpg?1783922700',
    },
    {
      name: 'Wilson, Refined Grizzly',
      colorIdentity: ['G'],
      cardTypes: ['Creature'],
      commanderFormats: [format],
    },
  );
  Object.assign(background.cardDetails, legendary, {
    name: 'Raised by Giants',
    imageUriNormal:
      'https://cards.scryfall.io/normal/front/1/1/11c93414-935e-462b-ad89-27ca21d01bf9.jpg?1783922704',
    cardTypes: ['Enchantment'],
    subtypes: ['Background'],
    colorIdentity: ['G'],
  });
  if (draggable)
    await page.route('**/api/preferences', (r) => r.fulfill({ json: { deckLayout: 'visual' } }));
  if (draggable)
    Object.assign(deck.cards[1].cardDetails, legendary, {
      name: 'Shorikai, Genesis Engine',
      commanderFormats: [format],
      cardTypes: ['Artifact'],
    });
  if (existing) deck.cards.push(background);
  const data = {
    ...deck,
    name: 'Bear country',
    format,
    commanderOracleId: first.oracleId,
    secondaryCommanderOracleId: null,
    legality: { isLegal: false, issues: ['DeckSize'], cards: [], cardCount: deck.cards.length },
  };
  const writes: unknown[] = [];
  await page.route('**/api/decks/' + deck.id, (r) => {
    if (r.request().method() === 'PUT') {
      const patch = r.request().postDataJSON();
      writes.push(patch);
      Object.assign(data, patch);
    }
    return r.fulfill({ json: data });
  });
  await page.route('**/api/decks/' + deck.id + '/cards', (r) => {
    const body = r.request().postDataJSON();
    writes.push(body);
    if (body.oracleId !== background.oracleId || deck.cards.includes(background))
      return r.fulfill({ status: 409 });
    deck.cards.push(background);
    data.legality =
      data.format === 'brawl'
        ? { ...data.legality, cardCount: 100 }
        : { isLegal: true, issues: [], cards: [], cardCount: 100 };
    return r.fulfill({ status: 201, json: background });
  });
  await page.route('**/api/decks/*/legality', (r) => r.fulfill({ json: data.legality }));
  await page.route('**/api/commanders/' + first.oracleId + '/partners*', (r) => {
    const p = new URL(r.request().url()).searchParams;
    const q = p.get('q')?.trim().toLowerCase() ?? '';
    const limit = Number(p.get('limit') ?? 20),
      offset = Number(p.get('offset'));
    if (
      p.get('format') !== data.format ||
      limit < 1 ||
      limit > 60 ||
      offset < 0 ||
      offset > 10000 ||
      q.length > 200
    )
      return r.fulfill({ status: 400 });
    const canPair = format === 'commander' || format === 'brawl';
    const names = [
      'Raised by Giants',
      'Acolyte of Bahamut',
      'Agent of the Iron Throne',
      'Candlekeep Sage',
      'Clan Crafter',
      'Cloakwood Hermit',
      'Criminal Past',
      'Dragon Cultist',
      'Folk Hero',
      'Guild Artisan',
      'Haunted One',
      'Inspiring Leader',
    ];
    const cards = canPair
      ? names
          .map((name, i) => {
            const cardId = i
              ? '0000aaaa-0000-4000-8000-' + String(i).padStart(12, '0')
              : background.oracleId;
            return {
              ...background.cardDetails,
              commanderFormats: undefined,
              cardId,
              oracleId: cardId,
              name,
              colorIdentity: [
                ['G'],
                ['G'],
                ['B'],
                ['U'],
                ['U'],
                ['G'],
                ['B'],
                ['R'],
                ['W'],
                ['R'],
                ['B'],
                ['W'],
              ][i],
            };
          })
          .sort((a, b) => a.name.localeCompare(b.name))
          .filter((c) => c.name.toLowerCase().includes(q))
      : [];
    return r.fulfill({
      json: { canPair, total: cards.length, cards: cards.slice(offset, offset + limit) },
    });
  });
  const queries: string[] = [];
  await page.route('**/api/cards/search*', (r) => {
    const p = new URL(r.request().url()).searchParams;
    const q = p.get('q') ?? '';
    queries.push(q);
    const card = (i: number, name: string, type: string, commanderFormats: string[]) => {
      const oracleId = '0000aaaa-0000-4000-8001-' + String(i).padStart(12, '0');
      return {
        ...first.cardDetails,
        imageUriNormal:
          'https://cards.scryfall.io/normal/front/9/6/969ac7dd-f3aa-4888-9ff0-d16a31b5e7a9.jpg?1783923999',
        imageUriSmall:
          'https://cards.scryfall.io/small/front/9/6/969ac7dd-f3aa-4888-9ff0-d16a31b5e7a9.jpg?1783923999',
        cardId: oracleId,
        oracleId,
        name,
        cardTypes: [type],
        subtypes: type === 'Artifact' ? ['Vehicle'] : [],
        commanderFormats,
      };
    };
    const cards = [
      card(1, 'Shorikai, Genesis Engine', 'Artifact', ['commander']),
      card(2, 'Jace Beleren', 'Planeswalker', ['brawl']),
      background.cardDetails,
    ];
    return r.fulfill({
      json:
        ['t:legendary f:commander', 't:vehicle t:legendary f:commander'].includes(q) &&
        !Number(p.get('offset'))
          ? cards
          : [],
    });
  });
  await page.route('**/api/cards/*/printings', (r) =>
    r.fulfill({
      json: [
        {
          scryfallId: first.scryfallId,
          setCode: 'NEC',
          setName: 'Neon Dynasty Commander',
          collectorNumber: '4',
        },
      ],
    }),
  );
  await fonts(page, 'dejavu');
  await openRoute(page, page.context(), {
    id: 'commander-search',
    path: '/deck/' + deck.id,
    ready: DECK_READY,
    signedIn: true,
  });
  if (add) await openAddCards(page);
  else await openCommander(page);
  if (!add) await expect(page.locator('.cp-search-btn')).toBeVisible();
  return { writes, queries, id: background.oracleId, deck };
}

test('Commander reopens on reload and Forward, and one Back closes it each time', async ({
  page,
}) => {
  await panel(page);
  const open = page.locator('.side-panel.is-open .side-panel-close');
  await settleLayout(page);
  await capture(page, 'commander-open');
  await page.reload();
  await page.locator('.intro-skip').press('Enter');
  await expect(page.locator(DECK_READY).first()).toBeVisible();
  await expect(open).toBeInViewport();
  await expect(open).toBeFocused();
  await settleLayout(page);
  await capture(page, 'commander-restored');
  await page.goBack();
  await expect(open).toHaveCount(0);
  await page.goForward();
  await expect(open).toBeFocused();
  await page.goBack();
  await expect(open).toHaveCount(0);
  await expect(page.locator('.tool-btn--cmdr:focus,.deck-more-btn:focus')).toHaveCount(1);
});

test('a reload in Build leaves the drawer the build screen replaced shut', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'Build sits beside the drawer on a computer');
  await panel(page);
  await (await openDeckView(page)).getByRole('button', { name: 'Build' }).click();
  await expect(page.locator('.side-panel.is-open')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => !!history.state?.deckCommander)).toBe(false);
  await page.reload();
  await page.locator('.intro-skip').press('Enter');
  await expect(page.locator(DECK_READY).first()).toBeVisible();
  await settleLayout(page);
  await capture(page, 'build-reloaded');
  await expect(page.locator('.side-panel.is-open')).toHaveCount(0);
});

async function pendingPartner(page: Page) {
  const result = await panel(page, 'commander', false, false, false, true);
  let hold!: (route: import('@playwright/test').Route) => void;
  const held = new Promise<import('@playwright/test').Route>((resolve) => (hold = resolve));
  await page.route('**/api/decks/*/cards', hold);
  const partners = page.locator('app-secondary-commander');
  await partners.locator('input').fill('Giants');
  await expect(partners.locator('.partner-row')).toHaveCount(1);
  await partners.locator('.partner-row').click();
  await expect(page.locator('.cp-search-btn')).toHaveAttribute('aria-disabled', 'true');
  const route = await held;
  expect(route.request().postDataJSON()).toEqual({
    oracleId: result.id,
    quantity: 1,
    board: 'main',
  });
  return { ...result, route };
}

test('a pending partner leaves the commander slot unlit and refuses a deck drop', async ({
  page,
}) => {
  const { writes, route, deck } = await pendingPartner(page);
  const slot = page.locator('.cp-portrait-wrap');
  await slot.scrollIntoViewIfNeeded();
  const picture = slot.locator('.picture');
  const outline = await picture.evaluate((el) => getComputedStyle(el).outline);
  const tile = page.locator('.visual-card:has([aria-label*="Shorikai"])').first();
  // On a phone the drawer covers the board. Deliver the same pointer sequence to its real tile.
  const drag = async () => {
    await tile.dispatchEvent('pointerdown', { clientX: 1, clientY: 1 });
    const box = (await picture.boundingBox())!;
    await tile.dispatchEvent('pointermove', { clientX: box.x + 10, clientY: box.y + 10 });
    await expect(page.locator('.visual-card.is-stack-dragging')).toHaveCount(1);
  };
  await drag();
  await capture(page, 'commander-busy');
  expect.soft(await picture.evaluate((el) => getComputedStyle(el).outline)).toBe(outline);
  await tile.dispatchEvent('pointerup');
  await expect(page.locator('.visual-card.is-stack-dragging')).toHaveCount(0);
  await route.fulfill({ status: 409, json: { detail: 'The deck changed.' } });
  await expect(page.locator('.toast')).toContainText('The deck changed.');
  expect(writes).toEqual([]);
  await drag();
  await expect(slot).toHaveClass(/is-cmdr-drop-target/);
  await tile.dispatchEvent('pointerup');
  await expect.poll(() => writes).toEqual([{ commanderOracleId: deck.cards[1].oracleId }]);
});

test('a partner added across a format change explains the result after the panel closes', async ({
  page,
}) => {
  const { route, writes, id } = await pendingPartner(page);
  await page.locator('.side-panel.is-open .side-panel-close').click();
  await textScale(page, 2);
  await openDeckFormat(page);
  await page.locator('.format-menu-item').filter({ hasText: 'Brawl' }).click();
  await expect.poll(() => writes).toEqual([{ format: 'brawl' }]);
  await page.locator('.side-panel.is-open .side-panel-close').click();
  await route.fallback();
  const toast = page.locator('.toast');
  await expect(toast.locator('.toast-msg')).toHaveText(
    'Raised by Giants was added to the deck, but not made commander.',
  );
  expect(writes).toEqual([{ format: 'brawl' }, { oracleId: id, quantity: 1, board: 'main' }]);
  for (const size of [page.viewportSize()!, { width: 320, height: 568 }]) {
    await resize(page, size);
    await settleLayout(page);
    await expect(toast).toBeInViewport({ ratio: 1 });
    await noHorizontalScroll(page, 'partner result');
    await noCutText(page, '.toast');
    const [notice] = await tokenDump(
      page.locator('.toast, .toast *'),
      'partner-result-' + size.width,
    );
    expect(notice.box.height).toBeLessThan(size.height * 0.4);
    await capture(page, 'partner-result-' + size.width);
  }
});

/** The kit freezes Date.now, so the search's debounce ends only as the clock is moved on; moved
 * again on each try, because the panel may not have asked yet the first time. */
async function asked(page: Page, queries: string[]) {
  await expect
    .poll(async () => {
      await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);
      return queries;
    })
    .toEqual(['t:legendary f:commander']);
}

async function pictures(page: Page, name: string) {
  const size = page.viewportSize()!;
  for (const width of size.width === 375 ? [375, 320, 667] : [1280, 744, 1920]) {
    await resize(page, { width, height: width === 667 ? 375 : width < 640 ? 667 : 800 });
    for (const scale of [1, 2] as const) {
      await textScale(page, scale);
      await settleLayout(page);
      if (name === 'partners')
        await page
          .locator('app-secondary-commander')
          .evaluate((el) => el.scrollIntoView({ block: 'start' }));
      if (name === 'find')
        await page.locator('.commander-result .add-result-btn').scrollIntoViewIfNeeded();
      const surface = page.locator(name === 'find' ? 'app-card-search-panel' : '.side-panel-body');
      expect(await surface.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(
        1,
      );
      await capture(page, name + '-' + width + '-' + scale);
      await noHorizontalScroll(page, name);
      if (name === 'find' && width >= 900) {
        const art = await page.locator('.commander-result app-tile-art').boundingBox();
        const choose = await page.locator('.commander-result .add-result-btn').boundingBox();
        expect(choose!.y).toBeGreaterThanOrEqual(art!.y + art!.height - 1);
        // An owned count never narrows the button beside its neighbours.
        expect(choose!.width).toBeGreaterThanOrEqual(art!.width - 1);
      }
      if (name === 'partners' && width < 900) {
        // The art crop fills the available line, leaving the panel gutters.
        const portrait = await page.locator('.cp-portrait-wrap app-tile-art').boundingBox();
        expect(portrait!.width).toBeGreaterThanOrEqual(width - 40);
      }
      const button = page
        .locator(name === 'find' ? '.commander-result .add-result-btn' : '.partner-row')
        .first();
      await expect(button).toBeInViewport();
      expect(await button.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      if (width === 375 && scale === 1) {
        await page.emulateMedia({ forcedColors: 'active' });
        await capture(page, name + '-forced');
        await page.emulateMedia({ forcedColors: 'none' });
      }
    }
  }
  await resize(page, size);
  await textScale(page, 1);
}

test('Find Commander offers a Vehicle but excludes an unmarked planeswalker and Background', async ({
  page,
}) => {
  const { queries } = await panel(page, 'commander', false, false, true);
  await page.locator('.cp-search-btn').click();
  const search = page.locator('app-card-search-panel');
  await expect(search.locator('.panel-title')).toContainText('Find Commander');
  await asked(page, queries);
  await expect(search.locator('.commander-result')).toHaveCount(1);
  await expect(search).toContainText('Shorikai');
  await expect(search.locator('.results-count')).toHaveText('1 commander');
  await expect(
    search.getByRole('button', { name: 'Make commander: Shorikai, Genesis Engine' }),
  ).toBeVisible();
  await expect(search.locator('app-owned-card-badge')).toHaveText('Owned 2');
  await pictures(page, 'find');
  await search.locator('.tools input').press('Escape');
  await expect(page.locator('.tool-btn--cmdr:focus,.deck-more-btn:focus')).toHaveCount(1);
  await expect(search.locator('.panel-close')).not.toBeInViewport();
});

for (const existing of [false, true]) {
  test(
    'choosing a Background ' +
      (existing ? 'already in the deck' : 'adds one copy') +
      ' at 200% text',
    async ({ page }) => {
      const { writes, id } = await panel(page, 'commander', existing);
      const partners = page.locator('app-secondary-commander');
      const input = partners.getByRole('textbox', { name: 'Search partners' });
      await expect(input).toBeVisible();
      if (!existing) await pictures(page, 'partners');
      await textScale(page, 2);
      await input.fill('Giants');
      const row = partners.locator('.partner-row');
      await expect(row).toHaveCount(1);
      await expect(row).toContainText('Raised by Giants');
      await row.click();
      await expect(partners.locator('input')).toHaveCount(0);
      await expect(partners.locator('app-chosen-commander')).toContainText('Raised by Giants');
      expect(writes).toEqual([
        ...(existing ? [] : [{ oracleId: id, quantity: 1, board: 'main' }]),
        { secondaryCommanderOracleId: id },
      ]);
      await page.goBack();
      await expect(page.locator('.side-panel')).not.toHaveClass(/is-open/);
      await expect(page.locator('.tool-btn--cmdr:focus,.deck-more-btn:focus')).toHaveCount(1);
    },
  );
}

test('Brawl offers the pair the server allows', async ({ page }) => {
  const { writes, id } = await panel(page, 'brawl');
  const partners = page.locator('app-secondary-commander');
  await partners.locator('input').fill('Raised');
  await partners.locator('.partner-row', { hasText: 'Raised by Giants' }).click();
  await expect(partners.locator('app-chosen-commander')).toContainText('Raised by Giants');
  expect(writes).toEqual([
    { oracleId: id, quantity: 1, board: 'main' },
    { secondaryCommanderOracleId: id },
  ]);
  await capture(page, 'brawl-pair');
});

// The global sheet is scoped to the page's host, which only a browser has.
test('a running commander add is said as the other status lines are', async ({ page }) => {
  await panel(page);
  await page.route('**/api/decks/*/cards', () => {});
  await page.evaluate(() => {
    // The dev build's debug handle: how the pick was made is not what is measured.
    const ng = (window as never as { ng: Record<string, (x: unknown) => never> }).ng;
    const deck = ng['getComponent'](document.querySelector('app-deck-detail')) as {
      openCommanderSearch(): void;
      onPanelCardAdd(pick: object): void;
    };
    deck.openCommanderSearch();
    ng['applyChanges'](deck);
    deck.onPanelCardAdd({ oracleId: 'new', scryfallId: 's', isCommanderEligible: true });
    ng['applyChanges'](deck);
  });
  const status = page.locator('.cp-saving');
  await expect(status).toHaveText('Saving…');
  await expect(status).toHaveCSS('font-size', '12px');
  await expect(status).toHaveCSS(
    'color',
    await status.evaluate((el) => {
      const probe = el.appendChild(document.createElement('span'));
      probe.style.color = 'var(--text-secondary)';
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    }),
  );
});

test('ordinary Add cards retains its original field and facets', async ({ page }) => {
  await panel(page, 'commander', false, true);
  const search = page.locator('app-card-search-panel.is-open');
  await expect(search.locator('.search-wrap input')).toBeVisible();
  await expect(search.locator('.panel-filters app-filter-facets')).toBeVisible();
  await expect(search.locator('.tools')).toHaveCount(0);
  await settleLayout(page);
  await capture(page, 'add-' + (process.env['BEFORE'] ? 'before' : 'after'));
});
test('In deck comes first and keyboard selection, change and removal move focus', async ({
  page,
}) => {
  const { writes, id } = await panel(page, 'commander', true);
  const partners = page.locator('app-secondary-commander');
  const first = partners.locator('.partner-row').first();
  await expect(first).toContainText('Raised by Giants');
  await expect(first).toContainText('In deck');
  await expect(first).toContainText('Background');
  await expect(first.locator('app-tile-art')).toHaveCount(1);
  await expect(partners.locator('app-select-menu')).toHaveCount(0);
  if (page.viewportSize()!.width === 1280) {
    await expect(partners.locator('.partner-row')).toHaveCount(8);
    await partners.getByText('Show more').click();
    await expect(partners.locator('.partner-row')).toHaveCount(12);
  }
  await first.press('Enter');
  const change = partners.getByRole('button', { name: 'Change' });
  await expect(change).toBeFocused();
  await capture(page, 'chosen');
  await change.press('Enter');
  await expect(partners.locator('input')).toBeFocused();
  await first.press('Enter');
  await expect(change).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(partners.getByRole('button', { name: 'Remove' })).toBeFocused();
  await page.keyboard.press('Space');
  // The second asks as the first does.
  await page.locator('app-confirm-dialog .confirm-ok').click();
  await expect(partners.locator('input')).toBeFocused();
  await expect
    .poll(() => writes)
    .toEqual([{ secondaryCommanderOracleId: id }, { secondaryCommanderOracleId: null }]);
});
test('commander Filters sends Vehicle and keeps format and eligibility', async ({ page }) => {
  const { queries } = await panel(page);
  await page.locator('.cp-search-btn').click();
  const search = page.locator('app-card-search-panel');
  await asked(page, queries);
  await expect(search.locator('.tools .sort')).toContainText('Name');
  const filters = search.locator('.tools .filters');
  await expect(filters).toHaveAttribute('aria-expanded', 'false');
  await filters.click();
  const sheet = search.locator('.filter-sheet');
  await expect(sheet.locator('[data-chips=types] button')).toHaveText([
    'Creature',
    'Planeswalker',
    'Vehicle',
    'Spacecraft',
  ]);
  if (page.viewportSize()!.width >= 900) {
    // The panel is too narrow for three switches in a row: they stand in one column.
    const lefts = await sheet
      .locator('.flag-row button')
      .evaluateAll((all) => all.map((el) => Math.round(el.getBoundingClientRect().left)));
    expect(new Set(lefts).size).toBe(1);
  }
  await sheet.getByText('Vehicle', { exact: true }).click();
  // The kit freezes Date.now. Advance past the second query's RxJS debounce too.
  await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);
  await capture(page, 'filters');
  await sheet.getByText('Done').click();
  await expect(filters).toBeFocused();
  await expect.poll(() => queries.at(-1)).toBe('t:vehicle t:legendary f:commander');
  await expect(search.locator('.results-count')).toHaveText('1 commander');
  await expect(search).not.toContainText('Owned');
});

for (const scale of [1, 2] as const) {
  test(
    'chosen commanders share art crops and actions at ' + scale * 100 + '%',
    async ({ page }, info) => {
      await panel(page, 'commander', true);
      await textScale(page, scale);
      const body = page.locator('.side-panel-body');
      const rows = body.locator('app-chosen-commander');
      const { width } = page.viewportSize()!;
      const captureState = async (name: string) => {
        await settleLayout(page);
        await capture(page, name + '-' + width + '-' + scale);
      };
      await expect(body.locator('.partner-row').first()).toContainText('Raised by Giants');
      await captureState('one');
      await expect(rows).toHaveCount(1);
      await expect(rows.locator('.picture')).toHaveAccessibleName(
        'View details of Wilson, Refined Grizzly',
      );
      await expect(rows.locator('app-tile-art img')).toHaveCSS('object-fit', 'cover');
      // Cut above the middle, where the face is.
      await expect(rows.locator('app-tile-art img')).toHaveCSS('object-position', '50% 25%');
      await expect(rows.locator('.picture')).toHaveCSS('outline-style', 'solid');
      await expect(body.getByText('Second commander', { exact: true })).toBeVisible();
      expect(await body.evaluate((el) => el.scrollTop)).toBe(0);
      await body.locator('.partner-row').first().click();
      await expect(body.locator('app-secondary-commander .change')).toBeFocused();
      await settleLayout(page);
      // At double text both art crops no longer fit. The new partner's action must be visible.
      await expect(body.locator('app-secondary-commander .change')).toBeInViewport();
      if (width === 375 && scale === 1) expect(await body.evaluate((el) => el.scrollTop)).toBe(0);
      await body.locator('textarea').scrollIntoViewIfNeeded();
      await page.locator('.side-panel-close').click();
      await openCommander(page);
      await captureState('two');
      expect(await body.evaluate((el) => el.scrollTop)).toBe(0);
      await expect(rows).toHaveCount(2);
      await expect(body.getByText('Second commander', { exact: true })).toHaveCount(0);
      await expect(rows.locator('strong')).toHaveText([
        'Wilson, Refined Grizzly',
        'Raised by Giants',
      ]);
      await expect(rows.locator('.meta')).toHaveText(['Creature', 'Background']);
      await expect(rows.locator('.meta .ms-g')).toHaveCount(2);
      await expect(rows.locator('.picture').last()).toHaveAccessibleName(
        'View details of Raised by Giants',
      );
      expect((await body.locator('textarea').boundingBox())!.width).toBeCloseTo(
        (await rows.first().boundingBox())!.width,
        0,
      );
      expect((await body.locator('.cp-bracket').boundingBox())!.width).toBeLessThan(
        (await body.locator('textarea').boundingBox())!.width,
      );
      const measure = async (w: number) => {
        const where = w + 'px at ' + scale;

        const pics = rows.locator('button app-tile-art');
        await expect(pics).toHaveCount(2);
        const [a, b] = await pics.evaluateAll((all) =>
          all.map((el) => {
            const { width, height, top, left, bottom, right } = el.getBoundingClientRect();
            return { width, height, top, left, bottom, right };
          }),
        );
        expect(a.width, where).toBeGreaterThan(245);
        expect(b.width, where).toBeCloseTo(a.width, 1);
        expect(b.height, where).toEqual(a.height);
        // A band of the art 22% of the window high, between 96 and 240 px.
        const tall = Math.min(240, Math.max(96, 0.22 * page.viewportSize()!.height));
        expect(a.height, where).toBeCloseTo(tall, 0);
        expect(a.height, where).toBeLessThan(a.width);
        expect(b.left, where).toBeCloseTo(a.left, 1);
        expect(b.top).toBeGreaterThanOrEqual(a.bottom + 16);
        // A name wraps between its words, never inside one that fits the line.
        const split = await rows.locator('strong').evaluateAll((all) =>
          all.flatMap((el) => {
            const text = el.firstChild as Text;
            return Array.from(text.data.matchAll(/\S+/g))
              .filter((word) => {
                const range = document.createRange();
                range.setStart(text, word.index);
                range.setEnd(text, word.index + word[0].length);
                return range.getClientRects().length > 1;
              })
              .map((word) => word[0]);
          }),
        );
        expect(split, where).toEqual([]);
        const buttons = rows.locator('.change, .remove');
        if (w === 600 && scale === 2) {
          const lines = await rows
            .first()
            .locator('strong')
            .evaluate((el) => {
              const range = document.createRange();
              range.selectNodeContents(el);
              return range.getClientRects().length;
            });
          expect(lines, 'Wilson, Refined Grizzly fits one word per line').toBeLessThanOrEqual(3);
        }
        const height = ctlHeight(!!info.project.use.hasTouch, w);
        expect(
          await buttons.evaluateAll((all) => all.map((el) => el.getBoundingClientRect().height)),
          where,
        ).toEqual([height, height, height, height]);
        expect(await body.evaluate((el) => el.scrollWidth - el.clientWidth), where).toBe(0);
        await noHorizontalScroll(page, where);
      };
      await expect(rows.first().locator('app-tile-art')).toBeInViewport();
      if (scale === 1) {
        const first = (await rows.first().locator('.picture').boundingBox())!;
        expect(first.y + first.height).toBeLessThanOrEqual(page.viewportSize()!.height);
      }
      await measure(width);
      if (width === 375) {
        for (const w of [320, 599, 600]) {
          await resize(page, { width: w, height: 667 });
          await settleLayout(page);
          await measure(w);
          await capture(page, 'two-' + w + '-' + scale);
        }
      }
    },
  );
}

test('Escape dismisses the open Sort list and keeps Find Commander open', async ({ page }) => {
  const { queries } = await panel(page);
  await page.locator('.cp-search-btn').click();
  await asked(page, queries);
  const search = page.locator('app-card-search-panel.is-open');
  const sort = search.locator('.sort .asm-btn');
  await sort.click();
  await expect(sort).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('.asm-menu:visible')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.asm-menu:visible')).toHaveCount(0);
  await expect(sort).toHaveAttribute('aria-expanded', 'false');
  await expect(search.locator('.panel-title')).toContainText('Find Commander');
  await expect(sort).toBeFocused();
});

for (const scenario of ['partners', 'colorless', 'brawl', 'brawl-over']) {
  test('857 Add cards ' + scenario, async ({ page, context }, info) => {
    const deck = await ruleDeck(page);
    const [first, partner, result] = [deck.cards[98], deck.cards[99], deck.cards[8]];
    const brawl = scenario.startsWith('brawl');
    if (scenario === 'brawl-over') result.quantity = 2;
    const format = brawl ? 'brawl' : 'commander';
    Object.assign(first.cardDetails, {
      name: scenario === 'colorless' ? 'Kozilek, the Great Distortion' : 'Thrasios, Triton Hero',
      colorIdentity: scenario === 'colorless' ? [] : ['U', 'G'],
    });
    Object.assign(partner.cardDetails, { name: 'Tymna the Weaver', colorIdentity: ['W', 'B'] });
    Object.assign(result.cardDetails, {
      colorIdentity: ['G'],
      legalities: { commander: 'legal', standardbrawl: 'legal' },
    });
    const cards = [
      first,
      ...(scenario === 'partners' ? [partner] : []),
      ...(brawl ? [result] : []),
    ];
    const data = {
      ...deck,
      name: 'Search test',
      cards,
      format,
      commanderOracleId: first.oracleId,
      secondaryCommanderOracleId: scenario === 'partners' ? partner.oracleId : null,
      legality: {
        isLegal: false,
        isComplete: true,
        issues: ['DeckSize'],
        cards: [],
        cardCount: cards.length,
        minCards: brawl ? 60 : 100,
        maxCards: brawl ? 60 : 100,
      },
    };
    await page.route('**/api/decks/' + deck.id, (r) => r.fulfill({ json: data }));
    const query = scenario === 'partners' ? 'Dark Ritual' : 'Cultivate';
    const found =
      scenario === 'partners'
        ? {
            ...deck.cards[19].cardDetails,
            colorIdentity: ['B'],
            legalities: { commander: 'legal' },
          }
        : result.cardDetails;
    const queries: string[] = [];
    await page.route('**/api/cards/search*', (r) => {
      const q = new URL(r.request().url()).searchParams.get('q') ?? '';
      queries.push(q);
      return r.fulfill({
        json: q === '(name:"' + query + '" or o:"' + query + '")' ? [found] : [],
      });
    });
    await openRoute(page, context, {
      id: 'deck-detail',
      path: '/deck/' + deck.id,
      ready: DECK_READY,
      signedIn: true,
    });
    await openAddCards(page);
    const search = page.locator('app-card-search-panel.is-open');
    await search.locator('.search-wrap input').fill(query);
    await expect
      .poll(async () => {
        await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);
        return queries;
      })
      .toContain('(name:"' + query + '" or o:"' + query + '")');
    await expect(search.locator('.result-row,.result-tile').first()).toBeVisible();
    await settleLayout(page);
    await capture(page, 'search-' + scenario);
    const badges = search.locator('.violation-badge');
    const words =
      scenario === 'partners'
        ? []
        : [
            { brawl: 'Limit reached', 'brawl-over': 'Too many', colorless: 'Off color' }[
              scenario as 'brawl'
            ],
          ];
    await expect(badges).toHaveText(words, { timeout: 1200 });
    await noHorizontalScroll(page, scenario);
    if (!words.length) return;
    // Red is for a fault: a limit that is only reached takes the muted text colour.
    const colour = (token: string) =>
      page.evaluate((name) => {
        const probe = document.body.appendChild(document.createElement('i'));
        probe.style.color = `var(${name})`;
        const drawn = getComputedStyle(probe).color;
        probe.remove();
        return drawn;
      }, token);
    if (!(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)))
      await expect(badges.locator('app-rule-words span')).toHaveCSS(
        'color',
        await colour(scenario === 'brawl' ? '--text-secondary' : '--danger-text'),
      );
    if (info.project.name === 'se-375') {
      // A reason reads on one line and stays in its row, down to 320 px and at large text.
      for (const width of [375, 320]) {
        await resize(page, { width, height: 667 });
        for (const scale of [1, 2] as const) {
          await textScale(page, scale);
          await settleLayout(page);
          const where = scenario + '-' + width + '-' + scale;
          await capture(page, 'row-' + where);
          const drawn = await badges.locator('app-rule-words span').evaluateAll((spans) =>
            spans.map((span) => {
              const range = document.createRange();
              range.selectNodeContents(span);
              const row = span.closest('.result-row')!.getBoundingClientRect();
              return {
                lines: new Set(Array.from(range.getClientRects()).map((r) => Math.round(r.top)))
                  .size,
                inside: span.getBoundingClientRect().right <= row.right,
              };
            }),
          );
          expect.soft(drawn, where).toEqual([{ lines: 1, inside: true }]);
          await noHorizontalScroll(page, where, true);
          // The printing and the add button stay together, both under the words.
          const row = search.locator('.result-row').first();
          const info = (await row.locator('.result-info').boundingBox())!;
          const set = (await row.locator('.result-set-wrap').boundingBox())!;
          const add = (await row.locator('.result-action').boundingBox())!;
          expect.soft(set.y, where).toBeGreaterThanOrEqual(info.y + info.height);
          expect.soft(add.y, where).toBeGreaterThanOrEqual(info.y + info.height);
          expect
            .soft(Math.abs(set.y + set.height / 2 - add.y - add.height / 2), where)
            .toBeLessThan(8);
        }
      }
      await textScale(page, 1);
      await resize(page, { width: 375, height: 667 });
      await settleLayout(page);
    }
    // The card window says the same, for a reader with no pointer.
    await search.locator('.result-row .result-art, .result-tile app-tile-art').first().click();
    if (await page.locator('.qty-sheet').isVisible())
      await page.getByRole('button', { name: 'Card details' }).click();
    await expect(page.locator('app-card-modal .rule-reason')).toHaveText(words);
    await settleLayout(page);
    await capture(page, 'search-window-' + scenario);
  });
}
