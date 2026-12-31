import type { Locator, Page } from '@playwright/test';
import {
  test,
  expect,
  capture,
  fonts,
  textScale,
  settle,
  ctlHeight,
  openRoute,
  routeFixtures,
  routeCommanderPage,
  COMMANDER_ROUTE,
  COMMANDER_PAGE,
  tokenDump,
  resize,
} from './support/kit';
import { openFirstCard } from './support/open-card-modal';
import { openAddCards, openDeckDrawer, DECK_READY } from './support/deck-page';
import { openDeckView } from './support/deck-view';
import { FORUM_POST, forumPost } from './support/forum-post';
import { FIXTURE_USER } from './support/session';
import { ROUTES } from './routes';
import deck from './fixtures/deck-detail.json';
import binder from './fixtures/collection-detail.json';
import { sharedTest, pagesFor } from './support/shared-parts';

// Hold the picture, name and printing constant across the entry points (#1156).
const oracleId = '4457ed35-7c10-48c8-9776-456485fdf070';
const scryfallId = 'e768c957-3a1f-42f5-853a-96942f645df5';
const scan = '/fixture/bolt.jpg';
const card = {
  ...deck.cards[0].cardDetails,
  name: 'Lightning Bolt',
  oracleId,
  cardId: oracleId,
  cardTypes: ['Instant'],
  subtypes: [],
  keywords: [],
  manaCost: '{R}',
  manaValue: 1,
  colors: ['R'],
  colorIdentity: ['R'],
  power: null,
  toughness: null,
  oracleText: 'Lightning Bolt deals 3 damage to any target.',
  legalities: { commander: 'legal', pauper: 'legal' },
  imageUriNormal: scan,
  imageUriLarge: scan,
  imageUriSmall: scan,
  imageUriArtCrop: scan,
  artist: 'Christopher Moeller',
  setCode: 'm11',
  collectorNumber: '149',
  setName: 'Magic 2011',
  finishes: ['nonfoil', 'foil'],
};
const printing = { ...card, scryfallId };
const copy = {
  oracleId,
  scryfallId,
  cardDetails: card,
  quantity: 1,
  quantityFoil: 0,
  quantityEtched: 0,
};
const hosts = pagesFor('card window').filter((host) => !host.startsWith('binder '));
/** Where the row captions, the finish names and the main button start. */
const edges = (block: Locator) =>
  block.evaluate((el) => {
    const words = '.board-row > span:first-child, .copy-language-label, .fc-label';
    const starts = Array.from(el.querySelectorAll(words), (e) => {
      // The words themselves: a label's box would count a mark's slot as its edge.
      const range = document.createRange();
      range.selectNodeContents(
        Array.from(e.childNodes).find((n) => n.nodeType === 3 && n.textContent!.trim())!,
      );
      return range.getBoundingClientRect().left;
    });
    starts.push(el.querySelector('.fc-add')!.getBoundingClientRect().left);
    return starts.map(Math.round);
  });

type Scenario = 'fit' | 'fit-fails' | 'main' | 'side' | 'foil';

async function open(page: Page, host: string, scenario?: Scenario, noPicture = false) {
  const context = page.context();
  // A colourless result can be asked about; a red one is off this commander's colours.
  const found = scenario === 'fit-fails' ? { ...card, colorIdentity: [] } : card;
  const held = scenario === 'foil' ? { ...copy, quantityFoil: 1 } : copy;
  await routeFixtures(page);
  await page.route('**/fixture/bolt.jpg', (r) =>
    noPicture
      ? r.abort()
      : r.fulfill({ path: process.env['BOLT'] ?? 'playwright/fixtures/placeholder.png' }),
  );
  await page.route('**/api/cards/' + oracleId + '/printings', (r) =>
    r.fulfill({ json: [printing] }),
  );
  await page.route('**/api/cards/' + oracleId, (r) => r.fulfill({ json: card }));
  await page.route('**/api/cards/search*', (r) => {
    const q = new URL(r.request().url()).searchParams.get('q') ?? '';
    return r.fulfill({ json: q.includes(card.name) || q === 'cmc>=0 f:pauper' ? [found] : [] });
  });
  const visit = (path: string, ready: string) =>
    openRoute(page, context, { id: host, path, ready, signedIn: true });
  if (host === 'collection' || host === 'deck') {
    if (host === 'deck')
      await page.route('**/api/decks/' + deck.id, (r) =>
        r.fulfill({ json: { ...deck, cards: [{ ...deck.cards[0], ...held }] } }),
      );
    await openFirstCard(
      page,
      context,
      host,
      () => [printing],
      (r) => ({ ...r, ...held }),
    );
  } else if (host.startsWith('binder ')) {
    const rows = [{ ...binder.cards[0], ...held }, binder.cards[1]];
    await page.route('**/api/collections/*/query', (r) =>
      r.fulfill({ json: { ...binder, cards: rows } }),
    );
    await page.route('**/api/collections/*/rows', (r) => r.fulfill({ json: rows }));
    await visit('/collection/' + binder.id, '.card-wrap');
    if (host === 'binder build') {
      await openDeckView(page);
      await page.locator('app-collection-view app-build-toggle button').click();
    } else await page.getByRole('button', { name: 'Add cards', exact: true }).click();
    const drawer = page.locator('app-card-search-panel.is-open');
    await drawer.locator('.search-input').fill(card.name);
    await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);
    await drawer.locator('.card-open').first().press('Enter');
  } else if (host === 'home') {
    await openRoute(page, context, ROUTES.find((r) => r.id === 'home')!);
    await page.locator('app-home .search-input').fill(card.name);
    await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);
    await page.locator('app-home .card-tile').first().click();
  } else if (host === 'forum') {
    await page.route('**/api/forum/' + FORUM_POST + '*', (r) =>
      r.fulfill({ json: { ...JSON.parse(forumPost()), cards: [{ ...deck.cards[0], ...copy }] } }),
    );
    await visit('/forum/' + FORUM_POST, '.card-row');
    await page.locator('.card-row .card-open').first().press('Enter');
  } else if (host === 'commander') {
    await routeCommanderPage(page, {
      cards: { totalDecks: 1234, cards: [{ ...COMMANDER_PAGE.cards.cards[0], card }] },
    });
    await visit(COMMANDER_ROUTE.path, '.cd-card-row');
    await page.locator('.cd-card-row').first().press('Enter');
  } else if (host === 'builder') {
    await page.addInitScript(
      ({ key, card }) =>
        localStorage.setItem(
          key,
          JSON.stringify({
            version: 1,
            brief: 'Burn',
            colors: [],
            bracket: 3,
            ownedOnly: false,
            step: 'commanders',
            suggestions: [{ ...card, typeLine: 'Legendary Creature' }],
            picked: null,
            plan: null,
            saveAttemptDeckId: null,
            stageLabel: '',
            stageStep: 0,
          }),
        ),
      { key: 'compleat.draft.v1.' + FIXTURE_USER + '.builder.current', card },
    );
    await visit('/deck/build', '.ab-cmd-art');
    await page.locator('.ab-cmd-art').first().press('Enter');
  } else if (host === 'explore') {
    const subject = deck.cards[0].cardDetails;
    await page.route('**/api/explore/commanders/' + subject.oracleId + '*', (r) =>
      r.fulfill({
        json: {
          charts: [],
          hasPage: true,
          source: 'edhrec',
          kind: 'commander',
          subject,
          variant: '',
          deckCount: 100,
          sections: [{ title: 'Instants', cards: [{ name: card.name, card }] }],
          variants: [],
          similar: [],
          commanders: [],
        },
      }),
    );
    await visit('/explore/commanders/' + subject.oracleId, '.card-preview');
    await page.locator('.card-preview').first().press('Enter');
  } else {
    const commanderOracleId = deck.cards[0].oracleId;
    // 'main' and 'side': Lightning Bolt is already held, on that board only.
    const held = { ...deck.cards[1], ...copy, id: 'bolt', board: scenario };
    const cards = scenario === 'side' || scenario === 'main' ? [...deck.cards, held] : deck.cards;
    const commanded = host === 'suggestions' || !!scenario?.startsWith('fit');
    await page.route('**/api/decks/' + deck.id, (r) =>
      r.fulfill({
        json: { ...deck, cards, ...(commanded ? { format: 'commander', commanderOracleId } : {}) },
      }),
    );
    await visit('/deck/' + deck.id, DECK_READY);
    if (host === 'build') {
      await openDeckView(page);
      await page.locator('app-collection-view app-build-toggle button').click();
      await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);
      await page.locator('.results .details').first().press('Enter');
    } else if (host === 'add') {
      await openAddCards(page);
      await page.locator('app-card-search-panel.is-open .search-input').fill(card.name);
      await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);
      await page.locator('.result-art').first().click();
    } else {
      await page.route('**/api/decks/suggestions/stream', (r) =>
        r.request().postDataJSON().commanderOracleId === commanderOracleId
          ? r.fulfill({
              contentType: 'text/event-stream',
              body:
                'event: final\ndata: ' +
                JSON.stringify({
                  latestSet: [{ card, name: card.name, score: 82, reason: 'Removal', scryfallId }],
                  topSynergy: [],
                  gameChangers: [],
                }) +
                '\n\n',
            })
          : r.fulfill({ status: 400 }),
      );
      await openDeckDrawer(page, 'suggest');
      await page.locator('.sugg-generate-btn').click();
      await page.locator('.sugg-card').first().click();
    }
  }
  await page.locator('.card-modal').waitFor();
  await settle(page);
}

sharedTest('card window', async (page, host) => {
  await open(page, host);
  // Some hosts launch by keyboard and others by pointer. The title itself gets
  // an 8px radius while keyboard-focused. Compare every title at rest.
  const close = page.locator('.modal-close-btn');
  await page.keyboard.press('Tab');
  await close.focus();
  await expect(close).toBeFocused();
  return {
    root: '.card-modal',
    points: {
      title: ['.modal-drag-name'],
      close: ['.modal-close-btn', 'right'],
      picture: ['.modal-scan', 'center', 'top', '.modal-art-col'],
      details: ['.modal-info-tab:has-text("Details")', 'left', 'top', '.modal-info-tabs'],
      rulings: ['.modal-info-tab:has-text("Rulings")', 'left', 'top', '.modal-info-tabs'],
      prices: ['.modal-info-tab:has-text("Prices")', 'left', 'top', '.modal-info-tabs'],
      history: ['.modal-info-tab:has-text("History")', 'left', 'top', '.modal-info-tabs'],
    },
  };
});

sharedTest('count stepper', async (page, host) => {
  await open(page, host, 'main');
  return {
    root: '.card-modal .fc-stepper',
    points: {
      minus: ['.fc-dec'],
      copies: ['.fc-num'],
      plus: ['.fc-inc', 'right'],
    },
  };
});

sharedTest('Undo bar', async (page, host) => {
  await open(page, host === 'add' ? 'add' : 'build');
  await page.route('**/api/decks/' + deck.id + '/cards', (r) => {
    expect(r.request().method()).toBe('POST');
    expect(r.request().postDataJSON()).toEqual({
      oracleId,
      scryfallId,
      quantity: 1,
      board: 'main',
    });
    return r.fulfill({
      status: 201,
      json: {
        ...deck.cards[1],
        ...copy,
        id: 'f0000000-0000-4000-8000-000000000003',
        board: 'main',
      },
      headers: {
        'X-Compleat-Undo': '00000000-0000-4000-8000-000000000042',
        'X-Compleat-Undo-Kind': 'add',
        'X-Compleat-Undo-Collections': deck.id,
        'X-Compleat-Undo-Expires': '2099-01-01T00:00:00Z',
      },
    });
  });
  await page.route('**/api/decks/*/legality', (r) =>
    r.fulfill({ json: { isLegal: true, issues: [], cards: [] } }),
  );
  await page.locator('.card-modal .fc-add').click();
  await page.locator('.collection-undo-banner').first().waitFor({ state: 'attached' });
  if (host === 'workspace' || host === 'sheet') await page.locator('.modal-close-btn').click();
  if (host === 'sheet') await page.locator('.workspace .filters').click();
  const owner =
    host === 'sheet'
      ? '.sheet'
      : host === 'workspace'
        ? '.workspace'
        : host === 'preview'
          ? '.card-modal'
          : '.app-shell';
  return {
    root: owner + ' > app-collection-undo .collection-undo-banner',
    points: {
      message: ['span', 'left', 'center'],
      Undo: ['button', 'right', 'center'],
    },
  };
});

for (const host of hosts)
  test('card window on ' + host, async ({ page }, info) => {
    test.skip(!['se-375', 'desktop-1280', 'forced-colors'].includes(info.project.name));
    await fonts(page, 'dejavu');
    await open(page, host);
    const touch = info.project.use.hasTouch;
    for (const [width, height, scale] of (touch
      ? [
          [375, 667, 1],
          [320, 568, 2],
          [667, 375, 1],
        ]
      : [
          [1280, 800, 1],
          [1920, 1080, 1],
        ]) as [number, number, 1 | 2][]) {
      await resize(page, { width, height });
      await textScale(page, scale);
      // The window recentres after the resize: measure it at rest.
      await settle(page);
      const name = host + '-' + width;
      await expect(page.locator('vite-error-overlay')).toHaveCount(0);
      await capture(page, name);
      const modal = page.locator('.card-modal');
      const [art] = await tokenDump(modal.locator('.modal-scan'), name + '-art');
      // Both boxes in one look, so a window still moving cannot fall between the two.
      const offset = await modal.evaluate(
        (el) =>
          el.querySelector('.modal-scan')!.getBoundingClientRect().y -
          el.querySelector('.modal-body')!.getBoundingClientRect().y,
      );
      expect.soft(offset, name).toBeCloseTo(touch && width < 640 ? 12 : 8, 0);
      const block = modal.locator('app-card-actions');
      const editable = host === 'suggestions' || pagesFor('count stepper').includes(host);
      expect.soft(await block.count(), name).toBe(Number(editable));
      if (!editable || !(await block.count())) continue;
      const [button] = await tokenDump(block.locator('.fc-add'), name + '-action');
      const column = await modal
        .locator(width === 667 ? '.modal-side-actions' : '.modal-art-col')
        .boundingBox();
      expect.soft(button.box.x - column!.x, name).toBeCloseTo(width === 667 ? 0 : 16, 0);
      expect.soft(button.box.height, name).toBe(ctlHeight(touch, width));
      expect
        .soft(
          await block.locator('.fc-add').evaluate((el) => {
            const r = el.getBoundingClientRect();
            return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
          }),
          name,
        )
        .toBe(true);
      await expect.soft(block.locator('.fc-add')).toBeInViewport({ ratio: 1, timeout: 600 });
      if (host !== 'collection') {
        const icon = (await block.locator('.fc-add i').boundingBox())!;
        expect
          .soft(icon.y + icon.height / 2, name)
          .toBeCloseTo(button.box.y + button.box.height / 2, 0);
      }
      expect.soft(button.borderRadius).toBe('8px');
      if (info.project.name !== 'forced-colors')
        expect
          .soft([button.background, button.color])
          .toEqual(['rgb(184, 0, 224)', 'rgb(255, 255, 255)']);
      expect.soft(await block.evaluate((e) => e.scrollWidth - e.clientWidth), name).toBe(0);
      const starts = await edges(block);
      expect.soft(starts.length, name).toBeGreaterThan(1);
      expect.soft(new Set(starts).size, name + ' left edges ' + starts.join(' ')).toBe(1);
      // A held card's picture stays readable at double text on the smallest phone.
      if (width === 320 && (await block.locator('.fc-row').count()))
        expect.soft(art.box.width, name).toBeGreaterThan(100);
    }
  });

test('a marked finish starts on the same edge as Regular', async ({ page }, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name));
  await fonts(page, 'dejavu');
  await open(page, 'deck', 'foil');
  const block = page.locator('.card-modal app-card-actions');
  await expect(block.locator('.fc-row')).toHaveCount(2);
  const starts = await edges(block);
  expect(new Set(starts).size, starts.join(' ')).toBe(1);
  // The mark is still there, after the name it marks.
  const mark = (await block.locator('[data-finish=foil] .fc-glyph').boundingBox())!;
  const label = (await block.locator('[data-finish=foil] .fc-label').boundingBox())!;
  expect(mark.x).toBeGreaterThan(label.x + label.width / 2);
  await capture(page, 'deck-foil');
});

test('suggestion removal names the board that holds the card', async ({ page }, info) => {
  test.skip(info.project.name !== 'se-375');
  await open(page, 'suggestions', 'side');
  const actions = page.locator('.card-modal app-card-actions');
  await expect(actions.locator('.board-row')).toContainText('Side', { timeout: 500 });
  await expect(actions.locator('.fc-add')).toHaveText('Remove from Deck');
  await expect(actions.locator('.fc-row')).toHaveCount(0);
  await capture(page, 'suggestion-side');
});

for (const host of ['add', 'build'])
  test(
    'choosing the board that holds the card keeps the picker on ' + host,
    async ({ page }, info) => {
      test.skip(!['se-375', 'desktop-1280'].includes(info.project.name));
      await fonts(page, 'dejavu');
      await open(page, host, 'side');
      const block = page.locator('.card-modal app-card-actions');
      const picker = block.locator('.board-row .asm-btn');
      const choose = async (board: string) => {
        await picker.click();
        await page.locator('.asm-menu [role=option]').filter({ hasText: board }).click();
      };
      await expect(block.locator('.fc-add')).toHaveText('Add to Main');
      await choose('Side');
      await expect(block.locator('.fc-add')).toHaveText('Add to Side', { timeout: 2000 });
      await expect(block.locator('.fc-row')).toHaveCount(1);
      await expect(picker).toHaveText('Side', { timeout: 2000 });
      await expect(picker).toBeFocused({ timeout: 2000 });
      await settle(page);
      await capture(page, host + '-side-chosen');
      await choose('Main');
      await expect(block.locator('.fc-add')).toHaveText('Add to Main');
      await expect(block.locator('.fc-row')).toHaveCount(0);
    },
  );

/** Whole on screen, with nothing over its top or bottom edge. */
async function seen(target: Locator) {
  await expect(target).toBeInViewport({ ratio: 1, timeout: 3000 });
  expect(
    await target.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return [r.top + 1, r.bottom - 1].every((y) =>
        el.contains(document.elementFromPoint(r.x + r.width / 2, y)),
      );
    }),
  ).toBe(true);
}

for (const [scenario, words] of [
  ['fit', '0% Color identity violation'],
  ['fit-fails', 'The AI service did not answer.'],
] as const)
  test('Does it fit shows its button and answer together, ' + scenario, async ({ page }, info) => {
    test.skip(!['se-375', 'desktop-1280'].includes(info.project.name));
    await fonts(page, 'dejavu');
    let answerNow = () => {};
    await page.context().route('**/api/decks/synergy', async (r) => {
      await new Promise<void>((done) => (answerNow = done));
      await r.fulfill({ status: 502, json: { detail: words } });
    });
    await open(page, 'add', scenario);
    const sizes: [number, number, 1 | 2][] = info.project.use.hasTouch
      ? [
          [320, 568, 2],
          [320, 667, 2],
          [667, 375, 2],
          [744, 1133, 2],
          [320, 568, 1],
          [375, 667, 1],
        ]
      : [[1280, 800, 1]];
    const modal = page.locator('.card-modal');
    const button = modal.locator('.modal-title-actions .fit-title');
    const answer = modal.locator('.fit-result');
    for (const [width, height, scale] of sizes) {
      await resize(page, { width, height });
      await textScale(page, scale);
      await settle(page);
      const at = `${scenario}-${width}x${height}-${scale}`;
      const before = (await button.boundingBox())!;
      await button.press('Enter');
      if (scenario === 'fit-fails') {
        await expect(button).toHaveText('Checking…');
        // The label changes without moving the title bar.
        expect(await button.boundingBox(), at).toEqual(before);
        answerNow();
      }
      await expect(button).toHaveText('Does it fit?');
      await expect(answer).toHaveCount(1);
      // Under the title bar at large text on every collapsed-navbar size.
      await expect(modal.locator('.fit-result.is-top')).toHaveCount(scale === 2 ? 1 : 0);
      await expect(answer).toContainText(words);
      if (scenario === 'fit-fails') await expect(answer).not.toContainText('%');
      await settle(page);
      await capture(page, at);
      await expect(button).toBeFocused();
      await seen(button);
      await seen(answer);
      // Sideways, the answer shares the left edge of the name beside it.
      if (width === 667) await expect(answer).toHaveCSS('padding-left', '0px');
    }
  });

test('a failed picture on the smallest face cuts no word', async ({ page }, info) => {
  test.skip(info.project.name !== 'se-375');
  await fonts(page, 'dejavu');
  await open(page, 'add', 'main', true);
  await resize(page, { width: 320, height: 568 });
  await textScale(page, 2);
  await settle(page);
  const face = page.locator('.card-modal .modal-scan');
  await expect(face.locator('.message')).toBeVisible();
  await capture(page, 'failed-face');
  expect((await face.boundingBox())!.width).toBeLessThan(110);
  // Every line of text that is drawn lies whole inside the face.
  const cut = await face.evaluate((host) => {
    const box = host.getBoundingClientRect();
    const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
    const bad: string[] = [];
    while (walker.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(walker.currentNode);
      for (const r of Array.from(range.getClientRects()))
        if (r.left < box.left || r.right > box.right || r.top < box.top || r.bottom > box.bottom)
          bad.push(walker.currentNode.textContent!);
    }
    return bad;
  });
  expect(cut).toEqual([]);
});

/** Two taps at one point, faster than a person can read what the first one did. */
for (const host of ['add', 'build'])
  test('a quick second tap does not undo the first on ' + host, async ({ page }, info) => {
    test.skip(info.project.name !== 'se-375');
    await fonts(page, 'dejavu');
    const writes: string[] = [];
    await page.context().route('**/api/decks/*/cards**', (r) => {
      writes.push(r.request().method());
      const json = { ...deck.cards[1], ...copy, id: 'bolt', board: 'main' };
      return r.request().method() === 'DELETE' ? r.fulfill({ status: 204 }) : r.fulfill({ json });
    });
    await page
      .context()
      .route('**/api/decks/*/legality', (r) =>
        r.fulfill({ json: { isLegal: true, issues: [], cards: [] } }),
      );
    const block = page.locator('.card-modal app-card-actions');
    const main = block.locator('.fc-add');
    const rows = block.locator('.fc-row');
    const centre = async (target: Locator) => {
      const box = (await target.boundingBox())!;
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    const twice = async ({ x, y }: { x: number; y: number }) => {
      await page.touchscreen.tap(x, y);
      await page.touchscreen.tap(x, y);
    };

    // Held: minus takes the last copy, and the main button moves up under the finger.
    await open(page, host, 'main');
    await expect(rows).toHaveCount(1);
    await twice(await centre(block.locator('.fc-dec')));
    await page.waitForTimeout(600);
    await expect(rows).toHaveCount(0);
    expect(writes).toEqual(['DELETE']);

    // Not held: the main button adds, and the row's minus arrives under the finger.
    const minusX = (await centre(main)).x + 70;
    const tap = { x: minusX, y: (await centre(main)).y };
    await twice(tap);
    await page.waitForTimeout(600);
    await expect(rows).toHaveCount(1);
    expect(writes).toEqual(['DELETE', 'POST']);
    // The second tap did aim at minus.
    const minus = (await block.locator('.fc-dec').boundingBox())!;
    expect(tap.x).toBeGreaterThan(minus.x);
    expect(tap.x).toBeLessThan(minus.x + minus.width);
    expect(tap.y).toBeGreaterThan(minus.y);
    expect(tap.y).toBeLessThan(minus.y + minus.height);
  });

test('a held Enter on the main button adds one copy', async ({ page }, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name));
  await fonts(page, 'dejavu');
  const writes: string[] = [];
  await page.context().route('**/api/decks/*/cards**', (r) => {
    writes.push(r.request().method());
    return r.fulfill({ json: { ...deck.cards[1], ...copy, id: 'bolt', board: 'main' } });
  });
  await page
    .context()
    .route('**/api/decks/*/legality', (r) =>
      r.fulfill({ json: { isLegal: true, issues: [], cards: [] } }),
    );
  await open(page, 'add');
  const block = page.locator('.card-modal app-card-actions');
  await block.locator('.fc-add').focus();
  // A key already down arrives again as a repeat.
  for (let i = 0; i < 4; i++) await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expect(block.locator('.fc-row')).toHaveCount(1);
  await page.waitForTimeout(600);
  expect(writes).toEqual(['POST']);
  // A second press of the key is a second copy.
  await block.locator('.fc-add').press('Enter');
  await expect.poll(() => writes).toEqual(['POST', 'POST']);
});
