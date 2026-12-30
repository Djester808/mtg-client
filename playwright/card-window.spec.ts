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

// Hold the picture, name and printing constant across the ten entry points (#1156).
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
const hosts = [
  'collection',
  'deck',
  'build',
  'add',
  'suggestions',
  'builder',
  'commander',
  'explore',
  'forum',
  'home',
];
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

async function open(page: Page, host: string, scenario?: 'fit' | 'side' | 'foil') {
  const context = page.context();
  const held = scenario === 'foil' ? { ...copy, quantityFoil: 1 } : copy;
  await routeFixtures(page);
  await page.route('**/fixture/bolt.jpg', (r) =>
    r.fulfill({ path: process.env['BOLT'] ?? 'playwright/fixtures/placeholder.png' }),
  );
  await page.route('**/api/cards/' + oracleId + '/printings', (r) =>
    r.fulfill({ json: [printing] }),
  );
  await page.route('**/api/cards/' + oracleId, (r) => r.fulfill({ json: card }));
  await page.route('**/api/cards/search*', (r) => {
    const q = new URL(r.request().url()).searchParams.get('q') ?? '';
    return r.fulfill({ json: q.includes(card.name) || q === 'cmc>=0 f:pauper' ? [card] : [] });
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
    // 'side': Lightning Bolt is already held, on the sideboard only.
    const held = { ...deck.cards[1], ...copy, board: 'side' };
    const cards = scenario === 'side' ? [...deck.cards, held] : deck.cards;
    const commanded = host === 'suggestions' || scenario === 'fit';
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
      const editable = hosts.indexOf(host) < 5;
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

test('Does it fit keeps its pressed button on screen at double text', async ({ page }, info) => {
  test.skip(info.project.name !== 'se-375');
  await fonts(page, 'dejavu');
  await open(page, 'add', 'fit');
  await resize(page, { width: 320, height: 568 });
  await textScale(page, 2);
  const modal = page.locator('.card-modal');
  const fit = modal.getByRole('button', { name: 'Does it fit?' });
  await fit.press('Enter');
  await expect(fit).toBeFocused();
  await settle(page);
  await capture(page, 'fit-answer');
  const answer = modal.locator('.modal-info-col .fit-result');
  await expect(answer).toContainText('0% Color identity violation');
  // The answer lies further down than the sheet may scroll without losing the pressed
  // button, so the button stays on screen and in front.
  await expect(fit).toBeInViewport({ ratio: 1 });
  expect(
    await fit.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return [r.top + 1, r.bottom - 1].every((y) =>
        el.contains(document.elementFromPoint(r.x + r.width / 2, y)),
      );
    }),
  ).toBe(true);
});
