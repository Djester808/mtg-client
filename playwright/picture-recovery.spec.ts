import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import {
  capture,
  expect,
  fonts,
  openRoute,
  openScreen,
  settleLayout,
  test,
  textScale,
} from './support/kit';
import { openDeckDrawer, DECK_READY } from './support/deck-page';
import { pickDeckLayout } from './support/deck-view';
import { openFirstCard } from './support/open-card-modal';
import { open, artCards } from './support/insights';
import { deck100 } from './support/deck-100';
import { FIXTURE_USER } from './support/session';
import binder from './fixtures/collection-detail.json';
import collections from './fixtures/collections.json';
import deck from './fixtures/deck-detail.json';

const cards = binder.cards.map((c) => c.cardDetails);
const [first, second] = cards;
const coverUri = first.imageUriArtCrop;
const pool = deck100()
  .cards.slice(0, 4)
  .map(({ oracleId, scryfallId, cardDetails }) => ({
    card: {
      ...cardDetails,
      cardId: oracleId,
      name: String(cardDetails['name']),
      imageUriArtCrop: String(cardDetails['imageUriSmall']).replace('/small/', '/art_crop/'),
    },
    scryfallId,
    setCode: 'm21',
    setName: 'Core Set 2021',
    score: 74,
  }));
const screens = {
  decks: ['.deck-cover', 'Goblin Avalanche'],
  binders: ['.col-cover', 'Binder'],
  binder: ['.header-cover-art', 'Binder'],
  search: ['app-binder-search .art', 'Acorn Stash'],
  tools: ['.picker-target-cover', 'Bulk'],
  insights: ['app-top-cards .art', 'Rhystic Study'],
  cover: ['.cp-thumb', 'Acorn Stash'],
  window: ['.modal-art', 'Acorn Stash'],
  printings: ['.chip-thumb', 'Acorn Stash'],
  commanders: ['.ab-cmd-art', 'Acorn Stash'],
  plan: ['.ab-row-art', 'Acorn Stash'],
  deck: ['.header-cover-art', deck.name],
  list: ['.card-thumb', first.name],
  commander: ['app-chosen-commander .picture', second.name],
  stats: ['.stats-extras .stats-extra-row', 'Squirrel'],
  rules: ['.status-thumb', first.name],
  mana: ['.mana-land-art', 'Shivan Reef'],
  suggest: ['.sugg-cmdr-art-wrap', second.name],
  generated: ['.sugg-results .sugg-card-art-wrap', pool[0].card.name],
  more: ['.sugg-more-list .sugg-card-art-wrap', pool[2].card.name],
} as const;
type Screen = keyof typeof screens;

async function visit(page: Page, screen: Screen) {
  const context = page.context();
  if (screen === 'decks' || screen === 'binders') return openScreen(page, context, screen);
  if (screen === 'commanders' || screen === 'plan') {
    const suggestions = cards.map((card) => ({
      ...card,
      colorIdentity: ['B'],
      typeLine: 'Legendary Creature',
    }));
    const picked = suggestions[0];
    const plan =
      screen === 'plan'
        ? {
            commanderName: picked.name,
            commanderOracleId: picked.oracleId,
            cards: suggestions.map((c) => ({ ...c, board: 'main', quantity: 1 })),
            assessment: { verdict: '', findings: [], facts: { colorSources: [] } },
          }
        : null;
    await page.addInitScript(({ key, draft }) => localStorage.setItem(key, JSON.stringify(draft)), {
      key: 'compleat.draft.v1.' + FIXTURE_USER + '.builder.current',
      draft: {
        version: 1,
        brief: 'Squirrels',
        colors: [],
        bracket: 3,
        ownedOnly: false,
        step: screen,
        suggestions,
        picked: plan ? picked : null,
        plan,
        saveAttemptDeckId: null,
        stageLabel: '',
        stageStep: 0,
      },
    });
    return openRoute(page, context, {
      id: screen,
      path: '/deck/build',
      signedIn: true,
      ready: screens[screen][0],
    });
  }
  if (screen === 'insights') {
    await open(page, 12, 500, 9, undefined, {
      summary: [{ title: 'Most valuable', money: true, points: artCards }],
    });

    return;
  }
  if (screen === 'window' || screen === 'printings' || screen === 'tools') {
    await page.route('**/api/cards/*/rulings', (r) => r.fulfill({ json: [] }));
    await page.route('**/api/collections/owned', (r) => r.fulfill({ json: [] }));
    await page.route('**/api/explore/cards/*', (r) => r.fulfill({ status: 404, json: {} }));
    await page.route('**/api/collections', (r) =>
      r.fulfill({ json: collections.map((c) => ({ ...c, coverUri })) }),
    );
    await openFirstCard(page, context, 'collection', (own) => [
      own,
      {
        ...own,
        scryfallId: binder.cards[1].scryfallId,
        setCode: 'm21',
        imageUriSmall: second.imageUriSmall,
      },
    ]);
    if (screen === 'tools') await page.getByRole('button', { name: /Move to/ }).click();
    return;
  }
  if (screen === 'binder' || screen === 'search' || screen === 'cover') {
    await page.route('**/api/collections/*/query', (r) =>
      r.fulfill({ json: { ...binder, coverUri } }),
    );
    await openScreen(page, context, 'binder');
    if (screen === 'search') await page.locator('app-binder-search:visible input').fill('Acorn');
    if (screen === 'cover') {
      await page.route('**/api/cards/search*', (r) => {
        const params = new URL(r.request().url()).searchParams;
        expect(params.get('q')).toBe('name:"Acorn"');
        expect(params.get('limit')).toBe('40');
        // Different printings from the cached grid scans.
        return r.fulfill({
          json: cards.map((card) => ({ ...card, imageUriNormal: card.imageUriLarge })),
        });
      });
      await page.locator('.header-cover').click();
      await page.locator('.cp-search-input').fill('Acorn');
    }
    return;
  }
  return visitDeck(page, screen);
}

async function visitDeck(
  page: Page,
  screen:
    | 'deck'
    | 'list'
    | 'stats'
    | 'mana'
    | 'commander'
    | 'rules'
    | 'suggest'
    | 'generated'
    | 'more',
) {
  const context = page.context();
  const rows = binder.cards.map((c, i) => ({
    ...c,
    quantity: i ? 1 : 2,
    cardDetails: {
      ...c.cardDetails,
      oracleText: screen === 'stats' ? 'Create a Squirrel token. You get an emblem.' : '',
      cardTypes: ['Creature'],
      supertypes: i ? ['Legendary'] : [],
    },
  }));
  const legality = {
    isLegal: false,
    issues: [],
    cards: [
      {
        oracleId: first.oracleId,
        name: first.name,
        copies: 2,
        issues: ['TooManyCopies'],
        outsideColors: [],
      },
    ],
  };
  await page.route('**/api/decks/' + deck.id, (r) =>
    r.fulfill({
      json: {
        ...deck,
        coverUri,
        cards: rows,
        format: 'commander',
        commanderOracleId: second.oracleId,
        legality,
      },
    }),
  );
  await page.route('**/api/collections/owned-oracle-ids', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/preferences', (r) => r.fulfill({ json: {} }));
  await page.route('**/api/cards/by-name*', (r) => {
    expect(new URL(r.request().url()).searchParams.get('name')).toBe('Squirrel');
    return r.fulfill({ json: { ...first, name: 'Squirrel', imageUriSmall: second.imageUriSmall } });
  });
  await page.route('**/api/decks/mana-tune', (r) =>
    r.fulfill({
      json: {
        advice: [],
        landSuggestions: artCards.slice(0, 2).map((c, i) => {
          const name = i ? 'Island' : 'Shivan Reef';
          return {
            name,
            reason: 'Adds blue mana.',
            scryfallId: c.scryfallId,
            card: { ...cards[i], name, cardTypes: ['Land'], imageUriArtCrop: c.artUri },
          };
        }),
      },
    }),
  );
  await openRoute(page, context, {
    id: 'deck-detail',
    path: '/deck/' + deck.id,
    signedIn: true,
    ready: DECK_READY,
  });
  if (screen === 'generated' || screen === 'more') {
    const suggestions = pool
      .slice(0, 2)
      .map((row) => ({ ...row, name: row.card.name, reason: 'Fits this deck.' }));
    await page.route('**/api/decks/suggestions/stream', (r) => {
      expect(r.request().postDataJSON().commanderOracleId).toBe(second.oracleId);
      return r.fulfill({
        contentType: 'text/event-stream',
        body:
          'event: final\ndata: ' +
          JSON.stringify({ latestSet: suggestions, topSynergy: [], gameChangers: [] }) +
          '\n\n',
      });
    });
    await page.route('**/api/cards/candidates*', (r) => {
      expect(new URL(r.request().url()).searchParams.get('commanderOracleId')).toBe(
        second.oracleId,
      );
      return r.fulfill({ json: { cards: pool.slice(2), total: 2 } });
    });
    await openDeckDrawer(page, 'suggest');
    await page.locator('.sugg-generate-btn').click();
    if (screen === 'more') await page.locator('.sugg-more-btn').first().click();
    return;
  }
  if (screen === 'list') return pickDeckLayout(page, 'List');
  if (screen !== 'deck') await openDeckDrawer(page, screen);
}

for (const screen of Object.keys(screens) as Screen[]) {
  test('picture recovery in ' + screen, async ({ page, context }, info) => {
    test.skip(!['se-375', 'desktop-1280'].includes(info.project.name));
    await fonts(page, 'dejavu');
    const artDir = process.env['PICTURE_ART'];
    // Alternate the starting side so a single picture (e.g. the Rules row) is refused.
    let online = false,
      requests = ['commander', 'rules', 'suggest', 'tools', 'list'].includes(screen) ? 1 : 0;
    const refused = new Set<string>();
    await page.route('https://cards.scryfall.io/**', (r) => {
      const url = r.request().url();
      if (!online && ++requests % 2 === 1) {
        refused.add(url);
        return r.abort('internetdisconnected');
      }
      if (artDir)
        return r.fulfill({
          path: join(artDir, url.includes('/art_crop/') ? 'crop.svg' : 'scan.svg'),
        });
      return r.fallback();
    });
    await visit(page, screen);
    if (screen === 'cover' || screen === 'mana')
      await page.clock.setFixedTime(await page.evaluate(() => Date.now() + 5000));
    const [selector, name] = screens[screen];
    const slots = page.locator(selector);
    await slots.first().scrollIntoViewIfNeeded({ timeout: 4000 });
    await settleLayout(page);
    await capture(page, screen);
    expect(refused.size).toBeGreaterThan(0);
    const art = page.locator(selector + ' app-tile-art,' + selector + ':is(app-tile-art)');
    await expect(art.first()).toBeVisible({ timeout: 1000 });
    await expect(
      page
        .getByText(name, { exact: false })
        .or(page.getByRole('radio', { name }))
        .filter({ visible: true })
        .first(),
    ).toBeVisible();
    const tile = art.and(page.locator('.no-cover')).first();
    await expect(tile).toBeVisible({ timeout: 2000 });
    await tile.scrollIntoViewIfNeeded();
    await expect(tile).toBeInViewport();
    await expect(tile).toHaveAttribute('aria-hidden', 'true');
    if (screen === 'stats') {
      await expect(page.locator('.stats-extras app-tile-art')).toHaveCount(3);
    }
    const index = await art.evaluateAll((els) =>
      els.findIndex((el) => el.classList.contains('no-cover')),
    );
    const target = art.nth(index);
    const size = () =>
      target.evaluate((el) => {
        const { width, height } = el.getBoundingClientRect();
        return [width, height];
      });
    const before = await size();
    if (before[0] < 90) await expect(target.getByText("Picture didn't load")).toBeHidden();
    if (['window', 'cover', 'commanders'].includes(screen))
      await expect(target).toContainText("Picture didn't load");
    // The commander's name stands beside its picture: the icon, and the words for a reader.
    if (screen === 'commander') {
      await expect(target.locator('.bi-image')).toBeVisible();
      await expect(slots).toHaveAttribute('aria-description', "Picture didn't load");
    }
    expect(Math.min(...before)).toBeGreaterThan(0);
    if ((await target.getAttribute('framed')) !== null)
      await expect(target).toHaveCSS('outline-style', 'solid');
    expect(
      await slots
        .locator('img:visible')
        .evaluateAll((images) => images.some((i) => !(i as HTMLImageElement).naturalWidth)),
    ).toBe(false);
    online = true;
    await context.setOffline(true);
    await context.setOffline(false);
    const image = target.locator('img');
    await expect
      .poll(() =>
        image.evaluateAll((els) =>
          els.some((el) => el instanceof HTMLImageElement && el.complete && el.naturalWidth > 0),
        ),
      )
      .toBe(true);
    await expect(image).toBeVisible();
    expect(refused.has((await image.getAttribute('src'))!)).toBe(true);
    expect(await size()).toEqual(before);
    // A list row's picture travels with the card that is dragged.
    if (screen === 'list' && !info.project.use.hasTouch) {
      const at = (await target.boundingBox())!;
      await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
      await page.mouse.down();
      await page.mouse.move(at.x + 60, at.y + 90, { steps: 8 });
      const src = (await image.getAttribute('src'))!;
      expect(
        await page
          .locator('.drag-ghost')
          .evaluate((el) => (el as HTMLElement).style.backgroundImage),
      ).toContain(src);
      await page.mouse.up();
    }
    if (screen === 'window' && info.project.use.hasTouch) {
      await image.tap();
      await expect(page.locator('.img-magnifier-lens')).toHaveCount(0);
    }
    if (screen === 'window' && !info.project.use.hasTouch) {
      await image.hover();
      await expect(page.locator('.img-magnifier-lens app-tile-art img')).toBeVisible();
      await capture(page, 'zoom');
    }
  });
}

/** The words of an element that are cut across two lines: such a word draws two boxes. */
function cutWords(name: Locator) {
  return name.evaluate((el) => {
    const text = Array.from(el.childNodes).find((n) => n.textContent!.trim()) as Text;
    const range = document.createRange();
    return Array.from(text.data.matchAll(/\S+/g))
      .filter((word) => {
        range.setStart(text, word.index!);
        range.setEnd(text, word.index! + word[0].length);
        return range.getClientRects().length > 1;
      })
      .map((word) => word[0]);
  });
}

test('a failed binder tile keeps each word of its name whole', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await fonts(page, 'dejavu');
  const was = first.name;
  first.name = 'Acornelia, Fashionable Filcher';
  try {
    await page.route('https://cards.scryfall.io/**', (r) => r.abort('internetdisconnected'));
    await visit(page, 'binder');
    for (const width of [1280, 1440, 1600, 1960]) {
      await page.setViewportSize({ width, height: 900 });
      const name = page.locator('.ct-placeholder > span', { hasText: 'Fashionable' }).first();
      await name.scrollIntoViewIfNeeded();
      await settleLayout(page);
      await capture(page, `binder-name-${width}`);
      expect(await cutWords(name), `words cut at ${width}`).toEqual([]);
    }
  } finally {
    first.name = was;
  }
});

for (const screen of ['cover', 'find'] as const) {
  test(`a failed ${screen} picture shows all its words at 200% text`, async ({ page }, info) => {
    test.skip(!['se-375', 'desktop-1280'].includes(info.project.name));
    // Not at 375: a phone lists Find Commander's results as rows with a 44 px thumbnail,
    // which is too small for words. The row's button says them to a screen reader.
    test.skip(screen === 'find' && !!info.project.use.hasTouch);
    await fonts(page, 'dejavu');
    await page.route('https://cards.scryfall.io/**', (r) => r.abort('internetdisconnected'));
    await visit(page, screen === 'find' ? 'commander' : screen);
    // The search waits on the clock, which stands still until it is moved on.
    const later = async () => page.clock.setFixedTime(await page.evaluate(() => Date.now() + 5000));
    if (screen === 'cover') await later();
    if (screen === 'find') {
      await page.route('**/api/collections/owned', (r) => r.fulfill({ json: [] }));
      await page.route('**/api/cards/*/printings', (r) => r.fulfill({ json: [] }));
      await page.route('**/api/cards/search*', (r) =>
        r.fulfill({
          json: cards.map((card) => ({
            ...card,
            cardTypes: ['Creature'],
            supertypes: ['Legendary'],
            commanderFormats: ['commander'],
          })),
        }),
      );
      await page.locator('app-chosen-commander .change').click();
      await page.getByRole('textbox', { name: 'Search cards' }).fill('Acorn');
      await later();
    }
    const slot = screen === 'find' ? '.commander-result' : screens[screen][0];
    const art = page.locator(slot + ' app-tile-art.no-cover').first();
    await expect(art).toContainText("Picture didn't load");
    await textScale(page, 2);
    const widths = info.project.use.hasTouch ? [320, 375] : [1280];
    for (const width of widths) {
      await page.setViewportSize({ width, height: info.project.use.hasTouch ? 568 : 800 });
      await art.scrollIntoViewIfNeeded();
      await settleLayout(page);
      await capture(page, `${screen}-200-${width}`);
      // The words end inside every box that could clip them: the picture and its button.
      const under = await art.evaluate((el) => {
        const end = el.querySelector('.message')!.getBoundingClientRect().bottom;
        return Math.max(
          end - el.getBoundingClientRect().bottom,
          end - el.closest('button')!.getBoundingClientRect().bottom,
        );
      });
      expect(under, `words cut off at ${width}`).toBeLessThanOrEqual(0.5);
      // The cover picker prints the name under the box, where it has to be whole too.
      const names =
        screen === 'cover' ? page.locator(slot + ' .cp-name').first() : art.locator('b');
      expect(await cutWords(names), `words cut at ${width}`).toEqual([]);
      if (screen === 'cover') {
        expect(await cutWords(art.locator('.message span')), `words cut at ${width}`).toEqual([]);
      }
    }
  });
}

/** Records the background of every card that flies, as it is put on the page. */
async function watchFlights(page: Page) {
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { flights: string[] }).flights = seen;
    new MutationObserver((changes) => {
      for (const node of changes.flatMap((c) => Array.from(c.addedNodes)))
        if (node instanceof HTMLElement && node.classList.contains('fly-card-ghost'))
          seen.push(node.style.backgroundImage);
    }).observe(document.body, { childList: true });
  });
}

test('a card moved out of a binder flies with its picture', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.route('**/api/collections', (r) =>
    r.fulfill({ json: [...collections, { id: 'target', name: 'Trade binder', cardCount: 0 }] }),
  );
  await page.route('**/api/collections/*/cards/move', (r) =>
    r.fulfill({
      json: { removedCardIds: r.request().postDataJSON().cardIds, copiesTransferred: 1 },
    }),
  );
  await visit(page, 'binder');
  const picture = page.locator('.card-wrap app-tile-art img').first();
  await expect
    .poll(() => picture.evaluate((el) => (el as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);
  const src = (await picture.getAttribute('src'))!;
  await watchFlights(page);
  await page.locator('.collection-select').press('Enter');
  await page.locator('.tile-select').first().press('Space');
  await page.locator('.select-move-btn').press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Move 1 card' });
  await dialog.getByRole('radio', { name: /Trade binder/ }).press('Space');
  await dialog.getByRole('button', { name: 'Move to Trade binder' }).press('Enter');
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { flights: string[] }).flights.join()))
    .toContain(src);
});

for (const layout of ['Stacks', 'Free arrange'] as const) {
  test(`a card dragged in ${layout} carries its picture`, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-1280');
    await visit(page, 'deck');
    await pickDeckLayout(page, layout);
    const picture = page.locator('.ct-art app-tile-art img').last();
    await expect
      .poll(() => picture.evaluate((el) => (el as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
    const src = (await picture.getAttribute('src'))!;
    const at = (await picture.boundingBox())!;
    await page.mouse.move(at.x + at.width / 2, at.y + 20);
    await page.mouse.down();
    await page.mouse.move(at.x + 90, at.y + 110, { steps: 10 });
    expect(
      await page.locator('.drag-ghost').evaluate((el) => (el as HTMLElement).style.backgroundImage),
    ).toContain(src);
    await page.mouse.up();
  });
}
