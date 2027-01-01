import type { Page } from '@playwright/test';
import binder from './fixtures/collection-detail.json';
import {
  capture,
  expect,
  fonts,
  openRoute,
  resize,
  settle,
  settleLayout,
  test,
} from './support/kit';
import { names, openPage, pageData, screens, type Size } from './support/page-data';
import { DECK } from './support/deck-layout-dialogs';

// The header and the board under it stand where they are when a deck or binder arrives
// (MtgEngine#1194): with what the list knows, and with nothing known from a direct link.
// A deck's own name is as long as the reader made it, so a direct link checks the usual one.

const deckId = DECK.split('/').pop()!;

/** What the list answers for the page's deck or binder, from `pageData`'s own numbers. */
function listRow(kind: 'deck' | 'binder', size: Size) {
  const full = size === 'full';
  const name = full ? names.words : 'Layout check';
  const at = '2026-06-14T22:00:00Z';
  if (kind === 'binder')
    return {
      id: binder.id,
      name,
      kind: 'collection',
      description: full
        ? 'Trade inventory for the winter Commander league. Ask before moving signed cards, showcase printings or anything marked for a tournament. Keep all reserved cards in their original sleeves.'
        : null,
      coverUri: null,
      cardCount: full ? 10000 : 300,
      createdAt: at,
      updatedAt: at,
    };
  return {
    id: deckId,
    name,
    coverUri: null,
    format: 'commander',
    commanderOracleId: 'x',
    commanderName: full ? 'Brinelin, the Moon Kraken' : 'Kenrith, the Returned King',
    secondaryCommanderName: full ? 'Tormod, the Desecrator' : null,
    cardCount: full ? 250 : 100,
    priceUsd: full ? 277776 : 125,
    unpricedCount: full ? 25 : 0,
    isPublished: false,
    createdAt: at,
    updatedAt: at,
  };
}

async function boxes(page: Page) {
  return page.evaluate(() => {
    const top = (sel: string) => {
      const r = document.querySelector(sel)!.getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y), h: Math.round(r.height) };
    };
    return {
      header: top('.detail-header').h,
      back: top('.detail-header .back-btn'),
      name: top('.detail-header .header-name'),
      board: top('.detail-body').y,
    };
  });
}

/** Open the page with its detail held back; measure, let it answer, measure again. */
async function arrive(
  page: Page,
  kind: 'deck' | 'binder',
  size: Size,
  from: 'list' | 'link',
  unpriced = false,
) {
  await pageData(page, size, 'words', true, unpriced);
  let release!: () => void;
  const held = new Promise<void>((done) => (release = done));
  const path =
    kind === 'deck' ? '**/api/decks/' + deckId : '**/api/collections/' + binder.id + '/query';
  await page.route(path, async (route) => {
    await held;
    await route.fallback();
  });
  // A direct link is idle only after the held read answers: open, measure, then await.
  let opening: Promise<unknown> | undefined;
  if (from === 'list') {
    const list = kind === 'deck' ? '**/api/decks' : '**/api/collections';
    await page.route(list, (route) => route.fulfill({ json: [listRow(kind, size)] }));
    const screen = kind === 'deck' ? screens.decks : screens.collections;
    await openRoute(page, page.context(), {
      id: kind + '-list',
      path: screen.path,
      ready: screen.item,
      signedIn: true,
    });
    await page.locator(screen.item).first().click();
  } else {
    // Nothing of this page is known: no list holds it.
    await page.route(/\/api\/(decks|collections)$/, (route) => route.fulfill({ json: [] }));
    opening = openRoute(page, page.context(), {
      id: kind,
      path: screens[kind].path,
      ready: '.detail-header .header-name',
      signedIn: true,
    });
  }
  await page.locator('.detail-header .header-name').waitFor();
  await settle(page);
  await settleLayout(page);
  const before = await boxes(page);
  await capture(page, `${kind}-${size}-${from}-loading`);
  release();
  await opening;
  await expect(page.locator('.detail-header .header-name')).toHaveText(
    size === 'full' ? names.words : 'Layout check',
  );
  await expect(page.locator(screens[kind].item).first()).toBeVisible();
  await settle(page);
  await settleLayout(page);
  await capture(page, `${kind}-${size}-${from}-loaded`);
  return { before, after: await boxes(page) };
}

const widths = (project: string) =>
  project === 'se-375' ? [375] : project === 'desktop-1280' ? [1000, 1180, 1280] : [];

for (const kind of ['deck', 'binder'] as const)
  for (const size of ['normal', 'full'] as const)
    for (const from of ['list', 'link'] as const) {
      if (from === 'link' && size === 'full') continue;
      test(`${kind} ${size} from a ${from} holds still`, async ({ page }, info) => {
        const sizes = widths(info.project.name);
        test.skip(!sizes.length);
        test.setTimeout(150000);
        const seen: Record<string, unknown> = {};
        for (const width of sizes) {
          await resize(page, { width, height: width < 640 ? 667 : 800 });
          const { before, after } = await arrive(page, kind, size, from);
          expect.soft(after, `${width} px`).toEqual(before);
          seen[width] = { before, after };
          await page.goto('about:blank');
          await page.unrouteAll({ behavior: 'ignoreErrors' });
        }
        await info.attach('boxes', { body: JSON.stringify(seen) });
      });
    }

// The button of a deck with no commander says its words wherever they fit, as a name does:
// a short deck name does not hold 21rem of the row back from them.
test('an empty Commander deck says "Choose commander"', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await pageData(page, 'empty');
  await fonts(page, 'dejavu');
  for (const width of [1200, 1280]) {
    await resize(page, { width, height: 800 });
    await openPage(page, 'deck', 'empty');
    await settle(page);
    await settleLayout(page);
    await capture(page, `empty-commander-${width}`);
    await expect
      .soft(page.locator('.tool-btn--cmdr .deck-cmdr-name:visible'), `${width} px`)
      .toHaveText('Choose commander');
    await page.goto('about:blank');
  }
});

/** What has the keyboard: its tag and its words. */
const focused = (page: Page) =>
  page.evaluate(
    () => `${document.activeElement?.tagName} ${document.activeElement?.textContent?.trim()}`,
  );

// Opening a deck or binder puts the focus on the heading that names it, and it stays there
// when the data arrives: from the list, and inside the app with no list row to name it.
for (const kind of ['deck', 'binder'] as const)
  for (const from of ['list', 'nothing known'] as const)
    test(`${kind} opened with ${from} keeps the focus on its name`, async ({ page }) => {
      await pageData(page, 'normal');
      let release!: () => void;
      const held = new Promise<void>((done) => (release = done));
      await page.route(
        kind === 'deck' ? '**/api/decks/' + deckId : '**/api/collections/' + binder.id + '/query',
        async (route) => {
          await held;
          await route.fallback();
        },
      );
      const screen = kind === 'deck' ? screens.decks : screens.collections;
      const rows = from === 'list' ? [listRow(kind, 'normal')] : [];
      await page.route(kind === 'deck' ? '**/api/decks' : '**/api/collections', (route) =>
        route.fulfill({ json: rows }),
      );
      await openRoute(page, page.context(), {
        id: kind + '-list',
        path: screen.path,
        ready: from === 'list' ? screen.item : screen.header,
        signedIn: true,
      });
      if (from === 'list') await page.locator(screen.item).first().locator('h2 a').press('Enter');
      // A move inside the app, as a card's menu or an import makes it.
      else
        await page.evaluate((path) => {
          history.pushState({}, '', path);
          dispatchEvent(new PopStateEvent('popstate'));
        }, screens[kind].path);
      await expect
        .poll(() => focused(page), { timeout: 4000 })
        .toBe(from === 'list' ? 'H1 Layout check' : 'H1 Loading…');
      release();
      await expect(page.locator(screens[kind].item).first()).toBeVisible();
      await expect.poll(() => focused(page)).toBe('H1 Layout check');
    });

// A phone wraps the count line for cards without a price, and the binder list does not carry
// the value, so the loading header cannot know that line (see MtgEngine#1194).
test.fixme('binder with unpriced cards from a list holds still', async ({ page }, info) => {
  test.skip(info.project.name !== 'se-375');
  const { before, after } = await arrive(page, 'binder', 'full', 'list', true);
  expect(after).toEqual(before);
});
