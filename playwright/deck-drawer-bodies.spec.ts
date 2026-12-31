import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserContext, Locator, Page } from '@playwright/test';
import { DECK_READY, pickMore, openDeckDrawer, type DeckDrawerName } from './support/deck-page';
import {
  capture,
  ctlHeight,
  openDialog,
  textScale,
  tokenDump,
  expect,
  fonts,
  noClippedControls,
  noCutText,
  noHorizontalScroll,
  noOverlappingText,
  openRoute,
  openScreen,
  resize,
  routeFixtures,
  settle,
  settleLayout,
  sweep,
  test,
} from './support/kit';

// The bodies of the deck page's Mana and Suggestions drawers at the phone floor and at desktop,
// at 100 % and 200 % text, in the face CI draws (MtgEngine#604). At 320 px and 200 % the Mana
// drawer cut "Current" and "Recommended" at the sheet's edges and drew "100%" over "~31"; the
// Suggestions drawer cut the commander's name to "S..." and the focus field to "+ foc".
// The page is the real deck page: a commander deck whose commander has the longest name a card
// has, one colour so a source row reads 100 %, and the land advice the Mana drawer asks for.

const DECK = 'd0000000-0000-4000-8000-000000000604';
const ART = 'https://cards.scryfall.io/art_crop/front';
const COMMANDER = {
  name: 'Asmoranomardicadaistinaculdacar',
  oracleId: '1f74e26f-5cf3-4b0e-bcc6-f858599474fc',
  scryfallId: 'd99a9a7d-d9ca-4c11-80ab-e39d5943a315',
  art: `${ART}/d/9/d99a9a7d-d9ca-4c11-80ab-e39d5943a315.jpg?1783926821`,
};
const LAND = {
  name: 'Shivan Reef',
  oracleId: '0fe16212-66c3-4e45-a641-7391e9b2e304',
  scryfallId: '9fb3938c-9ecf-46cc-865a-0091455419f9',
  art: `${ART}/9/f/9fb3938c-9ecf-46cc-865a-0091455419f9.jpg?1789599919`,
};
const json = (body: unknown) => ({ contentType: 'application/json', body: JSON.stringify(body) });

/** The deck: the commander, and the fixture's blue cards for the Mana drawer to count. */
function commanderDeck(tags: string[] = []) {
  const base = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'deck-detail.json'), 'utf8'));
  const [first] = base.cards;
  const commander = {
    ...first,
    id: 'f0000000-0000-4000-8000-000000000604',
    oracleId: COMMANDER.oracleId,
    scryfallId: COMMANDER.scryfallId,
    quantity: 1,
    cardDetails: {
      ...first.cardDetails,
      cardId: COMMANDER.scryfallId,
      oracleId: COMMANDER.oracleId,
      name: COMMANDER.name,
      manaCost: '{U}',
      supertypes: ['Legendary'],
      imageUriArtCrop: COMMANDER.art,
      legalities: { commander: 'legal' },
    },
  };
  return {
    ...base,
    id: DECK,
    tags,
    format: 'commander',
    commanderOracleId: COMMANDER.oracleId,
    cards: [commander, ...base.cards],
  };
}

interface Drawer {
  name: string;
  opens: DeckDrawerName;
  host: string;
  /** What the drawer shows once it has settled. */
  ready: string;
  /** The drawer's scrolling body: a capture also shows its far end. */
  body: string;
}

const DRAWERS: Drawer[] = [
  {
    name: 'mana',
    opens: 'mana',
    host: 'app-mana-suggest-panel',
    // The land advice arrives after the drawer's debounce; measure the drawer with it.
    ready: '.mana-land-suggestion-name',
    body: '.mana-body',
  },
  {
    name: 'suggestions',
    opens: 'suggest',
    host: 'app-deck-suggestions-panel',
    ready: '.sugg-cmdr-name',
    body: '.sugg-results',
  },
];

async function openDrawer(
  page: Page,
  context: BrowserContext,
  drawer: Drawer,
  tags: string[] = [],
  format = 'commander',
) {
  await page.route(`**/api/decks/${DECK}`, (r) =>
    r.fulfill(json({ ...commanderDeck(tags), format })),
  );
  await page.route('**/api/collections/owned-oracle-ids', (r) => r.fulfill(json([])));
  await page.route('**/api/preferences', (r) => r.fulfill(json({})));
  await page.route('**/api/cards/by-name*', (r) => r.fulfill({ status: 404, body: '' }));
  await page.route('**/api/decks/mana-tune', (r) =>
    r.fulfill(
      json({
        advice: ['Blue wants a few more untapped sources before turn three.'],
        landSuggestions: [
          {
            name: LAND.name,
            reason: 'Taps for blue without a life cost on the turns that matter.',
            scryfallId: LAND.scryfallId,
            card: {
              ...commanderDeck().cards[1].cardDetails,
              cardId: LAND.scryfallId,
              oracleId: LAND.oracleId,
              name: LAND.name,
              manaCost: '',
              cardTypes: ['Land'],
              imageUriArtCrop: LAND.art,
            },
          },
        ],
      }),
    ),
  );
  // A capture shows the real art; a check on CI draws the suite's placeholder instead.
  if (process.env['CAPTURE_DIR'] && format === 'commander')
    await page.route('https://cards.scryfall.io/**', (r) => r.continue());
  await openRoute(page, context, {
    id: 'deck-drawer-bodies',
    path: `/deck/${DECK}`,
    ready: DECK_READY,
    signedIn: true,
  });
  await fonts(page, 'dejavu');
  await openDeckDrawer(page, drawer.opens);
  // The suite holds Date.now still, and the Mana drawer's debounceTime(1200) reschedules until
  // the clock passes its due time. One fixed step past it lets the timer that is already running
  // emit; the clock then stays still again, so nothing else on the page moves on.
  const now = await page.evaluate(() => Date.now());
  await page.clock.setFixedTime(now + 5000);
  await expect(page.locator(`${drawer.host} ${drawer.ready}`)).toBeVisible();
  await page.waitForFunction(() => Array.from(document.images).every((i) => i.complete));
  await settle(page);
}

test('Brawl mana advice starts with a 60-card base', async ({ page, context }, info) => {
  test.skip(!['se-375', 'desktop-1280', 'forced-colors'].includes(info.project.name));
  await openDrawer(page, context, DRAWERS[0], [], 'brawl');
  await sweep(page, {
    widths: [page.viewportSize()!.width],
    scales: [1, 2],
    each: async ({ scale }) => {
      await page.locator('.mana-land-reason').scrollIntoViewIfNeeded();
      await expect(page.locator('.mana-land-num--target')).toHaveText('23');
      await capture(page, `brawl-mana-${scale}`);
      await noHorizontalScroll(page, 'mana');
      expect
        .soft(await page.locator('.mana-land-reason').innerText())
        .toContain('60-card base: 24 lands');
    },
  });
});

// MtgEngine#613: each section drew a 3 px frame on three sides, and its text was 10 and 11 px
// capitals. A section is divided from the next by one rule, and reads like the Stats tab.
test('mana drawer: sections carry one bottom rule and no frame, sentence-case text of 12 px or more', async ({
  page,
  context,
}, info) => {
  const widths = WIDTHS[info.project.name];
  test.skip(!widths, 'the phone floor, the SE and desktop');
  await page.setViewportSize({ width: widths[0], height: 800 });
  await openDrawer(page, context, DRAWERS[0]);
  await sweep(page, {
    widths,
    scales: [1],
    each: async ({ where }) => {
      const found = await page.locator('app-mana-suggest-panel').evaluate((host) => {
        const sections = Array.from(host.querySelectorAll('.mana-section'));
        const texts = Array.from(host.querySelectorAll('*')).filter((el) =>
          Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent!.trim()),
        );
        return {
          borders: sections.map((el) => {
            const s = getComputedStyle(el);
            return [s.borderTopWidth, s.borderRightWidth, s.borderBottomWidth, s.borderLeftWidth];
          }),
          small: texts
            .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 12)
            .map((el) => `${el.textContent!.trim()} ${getComputedStyle(el).fontSize}`),
          capitals: texts
            .filter((el) => getComputedStyle(el).textTransform === 'uppercase')
            .map((el) => el.textContent!.trim()),
        };
      });
      expect(found.borders.length, `${where}: sections`).toBeGreaterThan(2);
      expect(found.borders, `${where}: top, right, bottom, left border`).toEqual(
        found.borders.map((_, i) => [
          '0px',
          '0px',
          i === found.borders.length - 1 ? '0px' : '1px',
          '0px',
        ]),
      );
      expect(found.small, `${where}: text under 12 px`).toEqual([]);
      expect(found.capitals, `${where}: spaced capitals`).toEqual([]);
    },
  });
});

/** The drawer as the reader sees it, then with its body scrolled to the end. */
async function captureDrawer(page: Page, drawer: Drawer, name: string) {
  await capture(page, name);
  const body = page.locator(`${drawer.host} ${drawer.body}`);
  if (!process.env['CAPTURE_DIR'] || !(await body.count())) return;
  await body.evaluate((el) => (el.scrollTop = el.scrollHeight));
  await capture(page, `${name}-end`);
  await body.evaluate((el) => (el.scrollTop = 0));
}

/** The phone floor and the SE on se-375, and desktop: the widths the issue names. */
const WIDTHS: Record<string, number[]> = { 'se-375': [320, 375], 'desktop-1280': [1280] };

for (const drawer of DRAWERS) {
  test(`${drawer.name} drawer: no text is cut and none overlaps, at 100% and 200% text`, async ({
    page,
    context,
  }, info) => {
    const widths = WIDTHS[info.project.name];
    test.skip(!widths, 'the phone floor, the SE and desktop');
    await page.setViewportSize({ width: widths[0], height: 800 });
    await openDrawer(page, context, drawer);
    // Every size is measured even after one fails, so a run names all of them.
    const failures: string[] = [];
    await sweep(page, {
      widths: info.project.name === 'se-375' ? [...widths, { width: 667, height: 375 }] : widths,
      scales: [1, 2],
      each: async ({ width, scale, where }) => {
        await captureDrawer(page, drawer, `${drawer.name}-drawer-${width}-x${scale}`);
        for (const check of [
          () => noHorizontalScroll(page, where),
          () => noClippedControls(page, drawer.host, { where }),
          () => noCutText(page, drawer.host, { where }),
          () => noOverlappingText(page, drawer.host, { where }),
        ])
          await check().catch((e: Error) => failures.push(e.message));
      },
    });
    expect(failures.join('\n\n')).toBe('');
  });
}

// Generate was 26 px tall and the focus field 17 px, on touch as with a mouse (MtgEngine#614).
test('suggestions drawer: Generate and the focus field are a whole control, 44 px with a finger and 36 with a mouse', async ({
  page,
  context,
}, info) => {
  const widths = WIDTHS[info.project.name];
  test.skip(!widths, 'the SE and desktop');
  await page.setViewportSize({ width: widths[widths.length - 1], height: 800 });
  await openDrawer(page, context, DRAWERS[1]);
  const control = info.project.use.hasTouch ? 44 : 36;
  for (const name of ['.sugg-generate-btn', '.sugg-tag-input']) {
    const box = (await page.locator(`${DRAWERS[1].host} ${name}`).boundingBox())!;
    expect(Math.round(box.height), `${name} height`).toBe(control);
    expect(box.width, `${name} width`).toBeGreaterThanOrEqual(control);
  }
});

// ---- Show more: the filter chips (MtgEngine#680) ----------------------------------------------
//
// The pool dialog's type, mana value, sort and Clear chips were 19 px tall with 9-10 px text on a
// phone and with a mouse. They are controls: 44 px with a finger, 36 with a mouse, text at the
// 12 px floor, and the chosen chip's label readable on its fill.

/** The fixture deck's cards and the drawer's land, as the pool the server would page. */
interface PoolCard {
  cardId: string;
  oracleId: string;
  name: string;
  imageUriArtCrop?: string;
}

function pool() {
  const [, ...cards] = commanderDeck().cards;
  // Scryfall's own art for each card, so a capture shows the real list rather than broken images
  // (the deck fixture's art URLs are placeholders).
  const art: Record<string, string> = {
    'Spellstutter Sprite': `${ART}/3/8/3899605d-2203-4ab6-9ff5-69490382eea4.jpg?1783939994`,
    Island: `${ART}/9/4/947702ca-d065-4368-9f26-f859d4642cb6.jpg?1783909424`,
    [LAND.name]: LAND.art,
  };
  const details: PoolCard[] = cards.map((c: { cardDetails: PoolCard }) => c.cardDetails);
  details.push({
    ...details[details.length - 1],
    ...LAND,
    cardId: LAND.scryfallId,
    name: LAND.name,
  });
  for (const card of details) card.imageUriArtCrop = art[card.name];
  return {
    total: details.length,
    cards: details.map((card) => ({
      card,
      scryfallId: card.cardId,
      setCode: 'dsk',
      setName: 'Duskmourn: House of Horror',
      score: null,
    })),
  };
}

/** The suggestions drawer, generated, with Show more open on its first list. */
async function openShowMore(
  page: Page,
  context: BrowserContext,
  tags: string[] = [],
  { island = false, scored }: { island?: boolean; scored?: Promise<void> } = {},
) {
  const [, sprite, land] = commanderDeck().cards;
  const suggested = {
    name: sprite.cardDetails.name,
    reason: 'Counters a cheap spell on the turn it is cast.',
    score: 82,
    scryfallId: sprite.cardDetails.cardId,
    card: sprite.cardDetails,
  };
  // A second row with no mana cost and a three-digit score, so two rows in one list differ in
  // exactly what moved the score before (MtgEngine#721).
  const rows = island
    ? [
        suggested,
        {
          name: land.cardDetails.name,
          reason: 'Fixes the blue the deck is short of.',
          score: 100,
          scryfallId: land.cardDetails.cardId,
          card: land.cardDetails,
        },
      ]
    : [suggested];
  const lists = { latestSet: rows, topSynergy: rows, gameChangers: rows };
  await page.route('**/api/decks/suggestions/stream', (r) =>
    r.fulfill({
      contentType: 'text/event-stream',
      body: `event: final\ndata: ${JSON.stringify(lists)}\n\n`,
    }),
  );
  await page.route('**/api/cards/candidates*', (r) => r.fulfill(json(pool())));
  // `scored` holds the scorer's answer back until it settles, so the pool shows its pending scores.
  await page.route('**/api/decks/synergy/batch', async (r) => {
    await scored;
    await r.fulfill(
      json(
        pool().cards.map((c) => ({
          oracleId: c.card.oracleId,
          score: 74,
        })),
      ),
    );
  });
  await openDrawer(page, context, DRAWERS[1], tags);
  await page.locator('.sugg-generate-btn').click();
  await page.locator('.sugg-more-btn').first().click();
  await expect(page.locator('.sugg-more-modal .sugg-card').first()).toBeVisible();
  // A chosen type puts the Clear chip on the row, so every kind of chip is measured.
  await page.locator('.sugg-more-modal .sugg-chip', { hasText: 'Creature' }).click();
  await expect(page.locator('.sugg-more-modal .sugg-chip--clear')).toBeVisible();
  await settle(page);
}

// Compare real title bars, including the case where no count can push Close to the right.
test('deck windows match New Deck with and without a count and return focus', async ({
  page,
  context,
}, info) => {
  test.setTimeout(120000);
  const sizes = [page.viewportSize()!];
  if (info.project.name === 'se-375') sizes.push({ width: 320, height: 568 });
  const ref = await context.newPage();
  await openScreen(ref, context, 'decks');
  await fonts(ref, 'dejavu');
  const create = await openDialog(ref, 'New Deck');
  await create.locator('#create-deck-name').fill('Faeries');
  const measure = async (window: Locator, name: string) => {
    await settle(window.page());
    await capture(window.page(), name);
    if (process.env['CAPTURE_DIR']) await tokenDump(window.locator('*:visible'), name);
    return window.evaluate((el) => {
      const title = document.getElementById(el.getAttribute('aria-labelledby')!)!;
      const css = getComputedStyle(title);
      const close = el.querySelector('[aria-label="Close"]')?.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      // The shared title drops its tracking when its bar is under ten of the bar's ems.
      let bar = title.parentElement!;
      while (getComputedStyle(bar).containerType !== 'inline-size') bar = bar.parentElement!;
      const pad = getComputedStyle(bar);
      const inner = bar.clientWidth - parseFloat(pad.paddingLeft) - parseFloat(pad.paddingRight);
      return {
        narrow: inner < 10 * parseFloat(pad.fontSize),
        font: css.fontFamily,
        size: css.fontSize,
        weight: css.fontWeight,
        color: css.color,
        spacing: css.letterSpacing,
        transform: css.textTransform,
        close: close && [Math.round(box.right - close.right), close.width, close.height],
        actions: Array.from(
          el.querySelectorAll('.modal-actions button,.publish-modal-actions button'),
          (b) => [b.getBoundingClientRect().height, getComputedStyle(b).backgroundColor],
        ),
      };
    });
  };
  await openShowMore(page, context);
  const more = page.locator('.sugg-more-modal');
  const publish = page.locator('.publish-modal');
  const references = new Map<string, Awaited<ReturnType<typeof measure>>>();
  const visit = async (target: Locator, label: string) => {
    await sweep(page, {
      widths: sizes,
      scales: [1, 2],
      each: async ({ width, height, scale }) => {
        const key = width + '-' + scale;
        if (!references.has(key)) {
          await resize(ref, { width, height });
          await textScale(ref, scale!);
          references.set(key, await measure(create, 'new-deck-' + key));
        }
        const baseline = references.get(key)!;
        const actual = await measure(target, label + '-' + key);
        expect.soft(actual, label + ' ' + key).toEqual({
          ...baseline,
          narrow: actual.narrow,
          spacing: actual.narrow ? 'normal' : parseFloat(actual.size) * 0.08 + 'px',
          actions: label === 'publish' ? baseline.actions : [],
        });
        if (label === 'results') {
          // A title that has to wrap gets the whole bar: the count goes under it, not beside it.
          const squeezed = await target.locator('h2').evaluate((el) => {
            const title = el.getBoundingClientRect();
            const count = el.nextElementSibling!.getBoundingClientRect();
            const wrapped = title.height > 1.5 * parseFloat(getComputedStyle(el).lineHeight);
            return wrapped && count.top < title.bottom - 1;
          });
          expect.soft(squeezed, 'The count squeezes the title ' + key).toBeFalsy();
          const rows = await measureRows(page, '.sugg-more-list');
          expect.soft(rows.length, 'Show more rows ' + key).toBeGreaterThan(0);
          const broken = rows.filter((r) => r.broken).map((r) => r.name);
          expect.soft(broken, 'Card names broken inside a word ' + key).toEqual([]);
          // With the text under the picture and the button, both end at one right edge.
          if (scale === 2 && width < 640) {
            const gaps = rows.map((r) => Math.round(r.edgeGap));
            expect.soft(gaps, 'Add buttons at the text edge ' + key).toEqual(gaps.map(() => 0));
          }
        }
        if (label === 'publish') {
          const submit = target.locator('.publish-modal-submit');
          await submit.scrollIntoViewIfNeeded();
          await expect(submit).toBeInViewport({ ratio: 1 });
          await capture(page, 'actions-' + key);
          await target.locator('label').evaluate((el) => (el.parentElement!.scrollTop = 0));
        }
        const heightPx = ctlHeight(info.project.use.hasTouch, width);
        expect.soft(actual.close).toEqual([19, heightPx, heightPx]);
        expect.soft(await target.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
      },
    });
    await resize(page, sizes[0]);
    await textScale(page, 1);
  };
  await expect.soft(more.locator('h2')).toHaveText('New from Latest Sets');
  await visit(more, 'results');
  await page.route('**/api/cards/candidates*', (r) => r.fulfill(json({ cards: [], total: 0 })), {
    times: 1,
  });
  const query = page.waitForRequest('**/api/cards/candidates*');
  const search = more.locator('input').first();
  await search.fill('no-such-card');
  expect(Object.fromEntries(new URL((await query).url()).searchParams)).toEqual({
    commanderOracleId: COMMANDER.oracleId,
    scope: 'latest',
    limit: '30',
    offset: '0',
    types: 'Creature',
    q: 'no-such-card',
    rank: 'relevance',
  });
  await expect(more.getByText('No cards match those filters.')).toBeVisible();
  await visit(more, 'empty');
  await page.keyboard.press('Escape');
  await expect(page.locator('.sugg-more-btn').first()).toBeFocused();
  await page.locator('.sugg-close').click();
  const direct = page.locator('button.publish-btn');
  const compact = !(await direct.isVisible());
  if (compact) await pickMore(page, 'Publish');
  else await direct.click();
  await expect(publish.getByLabel('Description (optional)')).toBeFocused();
  await expect(publish.locator('h2')).toHaveText('Publish to Forum');
  await expect(publish.locator('.publish-modal-actions button')).toHaveText(['Cancel', 'Publish']);
  await visit(publish, 'publish');
  await page.keyboard.press('Shift+Tab');
  await expect(publish.locator('.modal-close-btn')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(publish.locator('.publish-modal-submit')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(publish.locator('.modal-close-btn')).toBeFocused();
  let answer!: () => void;
  const held = new Promise<void>((done) => (answer = done));
  await page.route('**/api/forum', async (r) => {
    await held;
    await r.fulfill({ status: 404, json: { detail: 'Deck not found' } });
  });
  // Trailing spaces only: they prove the trim without indenting the captured text.
  await publish.locator('textarea').fill('My deck  ');
  const sent = page.waitForRequest('**/api/forum');
  await settle(page);
  const resting = await publish.boundingBox();
  await publish.locator('.publish-modal-submit').click();
  expect((await sent).postDataJSON()).toEqual({ deckId: DECK, description: 'My deck' });
  await expect(publish.getByRole('status').filter({ hasText: 'Publishing…' })).toHaveCount(1);
  expect(await publish.boundingBox(), 'Sending does not move the window').toEqual(resting);
  await capture(page, 'sending');
  answer();
  await expect(publish.getByRole('alert')).toHaveText('Deck not found');
  // The open window says it; no toast says it a second time.
  await expect(page.getByText('Deck not found')).toHaveCount(1);
  await capture(page, 'refused');
  await expect(publish.locator('textarea')).toHaveValue('My deck  ');
  await page.keyboard.press('Escape');
  await expect(compact ? page.locator('.deck-more-btn') : direct).toBeFocused();
  await ref.close();
});

/** Every chip's box and type size, and the chosen chips' label contrast on their fill. */
async function measureChips(page: Page) {
  return page.locator('.sugg-more-modal').evaluate((modal) => {
    const channel = (v: number) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    const rgba = (css: string) => {
      const [r, g, b, a = 1] = css.match(/[\d.]+/g)!.map(Number);
      return [r, g, b, a];
    };
    const luminance = ([r, g, b]: number[]) =>
      0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    // The fill as drawn: each translucent layer laid over the boxes behind it, down to the
    // first opaque one (a chosen chip was an 18 % accent tint over the dialog).
    const fillOf = (el: Element | null): number[] => {
      if (!el) return [0, 0, 0];
      const [r, g, b, a] = rgba(getComputedStyle(el).backgroundColor);
      if (a >= 1) return [r, g, b];
      const [br, bg, bb] = fillOf(el.parentElement);
      return [r * a + br * (1 - a), g * a + bg * (1 - a), b * a + bb * (1 - a)];
    };
    const contrast = (el: HTMLElement) => {
      const fill = fillOf(el);
      const [r, g, b, a] = rgba(getComputedStyle(el).color);
      const ink = [r * a + fill[0] * (1 - a), g * a + fill[1] * (1 - a), b * a + fill[2] * (1 - a)];
      const [hi, lo] = [luminance(ink), luminance(fill)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };
    const chips = Array.from(modal.querySelectorAll<HTMLElement>('.sugg-chip')).map((el) => {
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      const chosen =
        el.getAttribute('aria-pressed') === 'true' || el.getAttribute('aria-checked') === 'true';
      return {
        label: el.textContent!.trim(),
        width: box.width,
        height: box.height,
        font: parseFloat(style.fontSize),
        contrast: chosen ? contrast(el) : null,
        // The label runs past its own chip (the rows are skipped by the shared cut checks).
        cut: el.scrollWidth > el.clientWidth + 1,
        // The row it pans in cuts its top or bottom off (a squeezed scroller clips, it does not
        // shrink the chip, so the chip's own box still reads 44).
        squeezed: (() => {
          const row = el.closest('.sugg-more-filters')!.getBoundingClientRect();
          return box.top < row.top - 0.5 || box.bottom > row.bottom + 0.5;
        })(),
      };
    });
    // Every drawn word in the two filter rows: chips, the MV and Sort captions, the Clear glyph.
    const smallest = Array.from(modal.querySelectorAll<HTMLElement>('.sugg-more-filters *'))
      .filter((el) =>
        Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent!.trim()),
      )
      .map((el) => ({
        text: el.textContent!.trim(),
        font: parseFloat(getComputedStyle(el).fontSize),
      }))
      .sort((a, b) => a.font - b.font)[0];
    // How many lines each filter row draws its chips on, and how tall the list under them is.
    const lines = Array.from(modal.querySelectorAll('.sugg-more-filters')).map(
      (row) =>
        new Set(
          Array.from(row.querySelectorAll('.sugg-chip')).map((c) =>
            Math.round(c.getBoundingClientRect().top),
          ),
        ).size,
    );
    const list = modal.querySelector('.sugg-more-list')!.getBoundingClientRect().height;
    // Whether any row has chips scrolled out of view.
    const pans = Array.from(modal.querySelectorAll('.sugg-more-filters')).some(
      (row) => row.scrollWidth > row.clientWidth + 1,
    );
    return { chips, smallest, lines, list, pans };
  });
}

/** The phone floor, the SE, the SE on its side, a tablet the 640 px dialog nearly fills, and desktop. */
const MORE_WIDTHS: Record<string, (number | { width: number; height: number })[]> = {
  'se-375': [320, 375, { width: 667, height: 375 }, { width: 768, height: 1024 }],
  'desktop-1280': [1280],
};

test('Show more: every filter chip is a whole control with text at the 12 px floor, each row one panning line, at 100, 160 and 200% text', async ({
  page,
  context,
}, info) => {
  const widths = MORE_WIDTHS[info.project.name];
  test.skip(!widths, 'the phone floor, the SE, the SE on its side and desktop');
  await openShowMore(page, context);
  const control = info.project.use.hasTouch ? 44 : 36;
  // The text floor scales with the reader's text size; the tolerance is float noise (12 x 1.6).
  const below = (font: number, scale: number) => font < 12 * scale - 0.01;
  const failures: string[] = [];
  await sweep(page, {
    widths,
    scales: [1, 1.6, 2],
    each: async ({ width, height, scale = 1, where }) => {
      await capture(page, `sugg-more-chips-${width}x${height}-x${scale}`);
      const { chips, smallest, lines, list, pans } = await measureChips(page);
      // A mouse has no swipe: at desktop and normal text every chip is in view.
      if (width === 1280 && scale === 1 && pans)
        failures.push(`${where}: a filter row pans at normal text on desktop`);
      // Wrapped, the chips took seven lines at 375 px, left "5+" and Clear alone on a line and,
      // at 200 % text, pushed the list out of the dialog. Each row is one line that pans.
      if (lines.some((n) => n !== 1))
        failures.push(`${where}: the filter rows draw on ${lines.join(' and ')} lines, not 1 each`);
      // The list keeps at least a control's height: 87 px at 667 x 375 and 200 % text, where
      // the header and the search field take the rest of a 375 px screen.
      if (list < control)
        failures.push(`${where}: the list under the filters is ${list.toFixed(0)} px tall`);
      // The dialog is 640 px wide where there is room: it never runs past the screen.
      const modal = (await page.locator('.sugg-more-modal').boundingBox())!;
      if (
        modal.x < 0 ||
        modal.y < 0 ||
        modal.x + modal.width > width ||
        modal.y + modal.height > height
      )
        failures.push(`${where}: the dialog runs past the screen (${JSON.stringify(modal)})`);
      for (const chip of chips) {
        if (chip.cut) failures.push(`${where}: "${chip.label}" runs past its chip`);
        if (chip.squeezed) failures.push(`${where}: "${chip.label}" is cut by its row`);
        if (Math.round(chip.height) < control)
          failures.push(
            `${where}: "${chip.label}" is ${chip.height.toFixed(1)} px tall, under ${control}`,
          );
        if (Math.round(chip.width) < control)
          failures.push(
            `${where}: "${chip.label}" is ${chip.width.toFixed(1)} px wide, under ${control}`,
          );
        if (below(chip.font, scale))
          failures.push(`${where}: "${chip.label}" text is ${chip.font} px, under ${12 * scale}`);
        if (chip.contrast !== null && chip.contrast < 4.5)
          failures.push(
            `${where}: chosen "${chip.label}" reads ${chip.contrast.toFixed(2)}:1, under 4.5:1`,
          );
      }
      if (below(smallest.font, scale))
        failures.push(
          `${where}: "${smallest.text}" in the filter rows is ${smallest.font} px, under ${12 * scale}`,
        );
      for (const check of [
        () => noHorizontalScroll(page, where),
        // The rows pan on purpose, so a chip scrolled past the edge is not cut; the list is
        // content, and the search field's placeholder is MtgEngine#608.
        () => noClippedControls(page, '.sugg-more-modal', { where, skip: ['.sugg-more-filters'] }),
        () =>
          noCutText(page, '.sugg-more-modal', {
            where,
            skip: ['.sugg-more-filters', '.sugg-more-list', '.sugg-more-search'],
          }),
        () => noOverlappingText(page, '.sugg-more-modal', { where }),
      ])
        await check().catch((e: Error) => failures.push(e.message));
    },
  });
  // The three kinds of chosen chip were all measured: a type, a mana value and a sort.
  const { chips } = await measureChips(page);
  expect(chips.filter((c) => c.contrast !== null).map((c) => c.label)).toEqual([
    'Creature',
    'Any',
    'Relevance',
  ]);
  expect(failures.join('\n')).toBe('');
});

// ---- The Suggestions drawer and Show more: every text role at the 12 px floor (MtgEngine#693) ----
//
// Eleven roles drew at 9-11 px: the commander caption, the focus tags and their icon and remove
// glyph, "Show more", the dialog's card total, a pool row's set code, a list's count, the score,
// the type line and the reason. The floor is `--type-min` on the reader's text size.

/** Every drawn text node and icon glyph under `scope` whose type is under the floor at `scale`. */
async function underFloor(page: Page, scope: string, scale: number) {
  return page.locator(scope).evaluate((root, floor) => {
    const drawn = Array.from(root.querySelectorAll<HTMLElement>('*')).filter(
      (el) =>
        Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent!.trim()) ||
        (el.matches('i.bi') && getComputedStyle(el, '::before').content !== 'none'),
    );
    return drawn
      .map((el) => ({
        what: `${el.tagName.toLowerCase()}.${el.className} "${(el.textContent ?? '').trim().slice(0, 24)}"`,
        font: parseFloat(getComputedStyle(el).fontSize),
      }))
      .filter((n) => n.font < floor - 0.01)
      .map((n) => `${n.what} is ${n.font} px`);
  }, 12 * scale);
}

test('Suggestions drawer and Show more: no text is under the 12 px floor, at 100 and 200% text', async ({
  page,
  context,
}, info) => {
  const widths = WIDTHS[info.project.name];
  test.skip(!widths, 'the phone floor, the SE and desktop');
  await page.setViewportSize({ width: widths[0], height: 800 });
  await openShowMore(page, context, ['ramp']);
  // A focus tag, so its remove glyph is drawn.
  await page.locator('.sugg-tag-input').fill('draw');
  await page.locator('.sugg-tag-input').press('Enter');
  await expect(page.locator('.sugg-tag--focus')).toHaveCount(1);
  const failures: string[] = [];
  await sweep(page, {
    widths,
    scales: [1, 2],
    each: async ({ width, scale = 1, where }) => {
      await capture(page, `sugg-type-floor-${width}-x${scale}`);
      for (const scope of ['app-deck-suggestions-panel', '.sugg-more-modal'])
        for (const line of await underFloor(page, scope, scale)) failures.push(`${where}: ${line}`);
      for (const check of [
        () => noCutText(page, 'app-deck-suggestions-panel', { where }),
        () => noOverlappingText(page, 'app-deck-suggestions-panel', { where }),
        () =>
          noCutText(page, '.sugg-more-modal', {
            where,
            skip: ['.sugg-more-filters', '.sugg-more-list', '.sugg-more-search'],
          }),
        () => noOverlappingText(page, '.sugg-more-modal', { where }),
      ])
        await check().catch((e: Error) => failures.push(e.message));
    },
  });
  expect(failures.join('\n')).toBe('');
});

// ---- Show more: the dialog is a modal layer, not a page under the navbar (MtgEngine#700) --------
//
// The dialog's backdrop sat at z 200, under the navbar's 1000, and centred its panel in the whole
// screen. At 667 x 375 the panel's top was 24 px down: the header and Close were under the 52 px
// bar, out of a finger's reach; at 375 x 667 and 200 % text the title's first line was under it.

/** The sizes the issue names: a phone on its side, the SE and the floor, and desktop. */
const MODAL_SIZES: Record<string, { width: number; height: number }[]> = {
  'se-375': [
    { width: 667, height: 375 },
    { width: 375, height: 667 },
    { width: 320, height: 667 },
    { width: 320, height: 568 },
  ],
  'desktop-1280': [{ width: 1280, height: 800 }],
};

test('Show more: the header and Close are the top layer, whole and reachable, at every size and text size', async ({
  page,
  context,
}, info) => {
  const sizes = MODAL_SIZES[info.project.name];
  test.skip(!sizes, 'the phone sizes and desktop');
  await fonts(page, 'dejavu');
  await openShowMore(page, context);
  const control = info.project.use.hasTouch ? 44 : 36;
  const failures: string[] = [];
  await sweep(page, {
    widths: sizes,
    scales: [1, 2],
    each: async ({ width, height, where }) => {
      await capture(
        page,
        `sugg-more-layer-${width}x${height}-${where.endsWith('200% text') ? 2 : 1}`,
      );
      const m = await page.evaluate(() => {
        const box = (sel: string) => {
          const r = document.querySelector(sel)!.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
        };
        // What a finger lands on at the centre of an element: the element or something inside it.
        const topAt = (sel: string) => {
          const el = document.querySelector<HTMLElement>(sel)!;
          const r = el.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return !!hit && el.contains(hit);
        };
        const bar = document.querySelector('.top-bar')!.getBoundingClientRect();
        const dialog = document.querySelector('.sugg-more-modal')!;
        const list = document.querySelector<HTMLElement>('.sugg-more-list')!;
        const before = box('.sugg-more-header');
        list.scrollTop = list.scrollHeight;
        const after = box('.sugg-more-header');
        return {
          header: before,
          headerStill: before.top === after.top && before.bottom === after.bottom,
          close: box('.sugg-more-close'),
          closeSize: document.querySelector('.sugg-more-close')!.getBoundingClientRect(),
          closeOnTop: topAt('.sugg-more-close'),
          titleOnTop: topAt('#sugg-more-title'),
          barBottom: bar.bottom,
          barOnTop: (() => {
            const hit = document.elementFromPoint(
              bar.left + bar.width / 2,
              bar.top + bar.height / 2,
            );
            return !!hit && !dialog.contains(hit) && !!hit.closest('.top-bar');
          })(),
        };
      });
      // A true modal layer: the bar is covered by the backdrop, never drawn over the dialog.
      if (m.barOnTop) failures.push(`${where}: the navbar is drawn over the page's modal layer`);
      if (!m.closeOnTop) failures.push(`${where}: Close is not the top element at its centre`);
      if (!m.titleOnTop) failures.push(`${where}: the title is not the top element at its centre`);
      if (m.header.top < 0 || m.header.bottom > height)
        failures.push(`${where}: the header is off the screen (${JSON.stringify(m.header)})`);
      if (m.close.top < m.header.top || m.close.bottom > m.header.bottom)
        failures.push(`${where}: Close runs out of the header (${JSON.stringify(m.close)})`);
      if (m.close.right > width)
        failures.push(`${where}: Close runs off the right edge of the screen`);
      if (Math.round(m.closeSize.width) < control || Math.round(m.closeSize.height) < control)
        failures.push(
          `${where}: Close is ${m.closeSize.width.toFixed(0)} x ${m.closeSize.height.toFixed(0)} px, under ${control}`,
        );
      // The body scrolls, the header does not.
      if (!m.headerStill) failures.push(`${where}: the header moved when the list scrolled`);
      await noClippedControls(page, '.sugg-more-modal', {
        where,
        skip: ['.sugg-more-filters'],
      }).catch((e: Error) => failures.push(e.message));
    },
  });
  expect(failures.join('\n')).toBe('');
});

/** Whether `el` (or something inside it) is what paints on top at its own centre. */
const paintsOnTop = (el: Element) => {
  // A toast lets the pointer through; for this one read it takes hits like anything else.
  const quiet = [el, ...Array.from(el.querySelectorAll('*'))].filter(
    (e): e is HTMLElement => e instanceof HTMLElement,
  );
  quiet.forEach((e) => e.style.setProperty('pointer-events', 'auto', 'important'));
  const r = el.getBoundingClientRect();
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  quiet.forEach((e) => e.style.removeProperty('pointer-events'));
  return !!hit && el.contains(hit);
};

// Raising the dialog over the bar (1200) left what opens from inside it on the layers it had
// under the old 200: a row's card modal (301, 1100 on a phone) opened unseen under the dialog,
// and a failed add's toast (600) was drawn under its backdrop (MtgEngine#700).
test('Show more: a card opened from a row is drawn over the dialog, and Escape goes back to it', async ({
  page,
  context,
}, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'a phone and desktop');
  await routeFixtures(page);
  await openShowMore(page, context);
  await page.locator('.sugg-more-modal .sugg-card').first().click();
  const window = page.locator('.card-modal');
  await expect(window).toBeVisible();
  await settle(page);
  expect(await window.locator('.modal-close-btn').evaluate(paintsOnTop), 'Close on top').toBe(true);
  expect(await window.evaluate(paintsOnTop), 'the card window on top').toBe(true);

  await page.keyboard.press('Escape');
  await expect(window).toHaveCount(0);
  await expect(page.locator('.sugg-more-modal')).toBeVisible();
});

test('Show more: a card that fails to add says so over the dialog', async ({
  page,
  context,
}, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'a phone and desktop');
  await openShowMore(page, context);
  await page.route('**/api/decks/*/cards', (r) =>
    r.request().method() === 'POST'
      ? r.fulfill({ status: 500, json: { title: 'Server error', status: 500 } })
      : r.fallback(),
  );
  await page.locator('.sugg-more-modal .sugg-add-btn:not(.sugg-add-btn--added)').first().click();
  const toast = page.locator('.toast').first();
  await expect(toast).toBeVisible();
  await expect(page.locator('.sugg-more-modal')).toBeVisible();
  expect(await toast.evaluate(paintsOnTop), 'the toast is drawn over the dialog').toBe(true);
});

// A row that pans must keep every chip reachable: a finger swipes it, and the keys bring the chip
// they land on clear of the fade. Chrome scrolls a focused chip only when none of it shows, so at
// 375 px Tab stopped on "Artifact" 17 px under the fade and on Clear 74 px under it, and an arrow
// on "5+" 26 px under it.

/**
 * How far a chip (the focused one by default) sits inside its row's faded edges: negative is under a fade.
 *
 * Measured once the layout has settled: `appScrollEdges` moves the fade from the row's `scroll`
 * event, which Chrome dispatches in the next frame, not when scrollLeft changes. Read straight
 * after the key, the row was already at its end with Clear 14 px clear of it, but the right fade
 * was still on, so Clear read 14 px under it (MtgEngine#708).
 */
async function clearance(page: Page, selector?: string) {
  await settleLayout(page);
  return page.evaluate((selector: string | null) => {
    const chip = (
      selector ? document.querySelector(selector) : document.activeElement
    ) as HTMLElement;
    const row = chip.closest('.sugg-more-filters')!;
    const fade = (side: string) => (row.classList.contains(`can-scroll-${side}`) ? 28 : 0);
    const r = row.getBoundingClientRect();
    const b = chip.getBoundingClientRect();
    return {
      label: chip.textContent!.trim(),
      clear: Math.min(b.left - (r.left + fade('left')), r.right - fade('right') - b.right),
    };
  }, selector ?? null);
}

test('Show more: a chip that Tab or an arrow key lands on is clear of the fade', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375', 'the SE, where both rows pan');
  await page.setViewportSize({ width: 375, height: 667 });
  await openShowMore(page, context);
  const missed: string[] = [];
  const check = async (how: string) => {
    const { label, clear } = await clearance(page);
    if (clear < 0) missed.push(`${how} "${label}" is ${(-clear).toFixed(0)} px under the fade`);
  };
  // Tab through the seven types, then the mana value and sort groups and Clear.
  await page.locator('.sugg-more-modal .sugg-chip').first().focus();
  for (let i = 0; i < 9; i++) {
    await page.keyboard.press('Tab');
    await check('Tab to');
  }
  // The arrows move through a radio group, to "5+" at the far end of the mana values.
  await page.locator('.sugg-more-modal [aria-label="Mana value"] [aria-checked="true"]').focus();
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('ArrowRight');
    await check('ArrowRight to');
  }
  expect(missed.join('\n')).toBe('');
});

test('Show more: a sort chosen last time is in view when the dialog opens again', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375', 'the SE, where the sort sits past the edge');
  await page.setViewportSize({ width: 375, height: 667 });
  await openShowMore(page, context);
  const sort = page.locator('.sugg-more-modal [aria-label="Sort"] [role="radio"]').last();
  await sort.click();
  await page.locator('.sugg-more-close').click();
  await expect(page.locator('.sugg-more-modal')).toHaveCount(0);

  await page.locator('.sugg-more-btn').first().click();
  await expect(page.locator('.sugg-more-modal .sugg-card').first()).toBeVisible();
  await settle(page);

  // The sort is kept between opens; the mana value and the types start over.
  await expect(sort).toHaveAttribute('aria-checked', 'true');
  // Measured where it opens, not focused: focus would bring it into view by itself.
  const { label, clear } = await clearance(
    page,
    '.sugg-more-modal [aria-label="Sort"] [aria-checked="true"]',
  );
  expect(clear, `"${label}" in view and clear of the fade`).toBeGreaterThanOrEqual(0);
});

test('Show more: a swipe pans its filter row and moves neither the dialog nor the page', async ({
  page,
  context,
}, info) => {
  test.skip(!info.project.use.hasTouch || info.project.name !== 'se-375', 'a finger, on the SE');
  await page.setViewportSize({ width: 375, height: 667 });
  await openShowMore(page, context);
  const row = page.locator('.sugg-more-modal .sugg-more-filters').first();
  const modal = page.locator('.sugg-more-modal');
  const before = (await modal.boundingBox())!;
  const box = (await row.boundingBox())!;
  // A real touch drag, as a finger draws it: Playwright's touchscreen only taps.
  const cdp = await context.newCDPSession(page);
  const swipe = async (dx: number) => {
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let i = 1; i <= 12; i++)
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: x + (dx * i) / 12, y }],
      });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await settle(page);
  };

  await swipe(-600);
  // Twice: the second swipe starts at the row's end, where an unchecked swipe moves on outward.
  await swipe(-600);

  const [left, end] = await row.evaluate((el) => [el.scrollLeft, el.scrollWidth - el.clientWidth]);
  expect(end, 'the row pans').toBeGreaterThan(0);
  expect(left, 'swiped to its end').toBeGreaterThanOrEqual(end - 1);
  expect(await modal.boundingBox()).toEqual(before);
  expect(await page.evaluate(() => [scrollX, scrollY])).toEqual([0, 0]);
});

// The binders page's New Collection dialog sat on the same low layer (z 100), so on a phone on its
// side the bar was drawn over its header and Close (MtgEngine#700). It takes the dialog layer.
test('New Collection: the header and Close are the top layer on a phone on its side', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375', 'the SE on its side');
  await openScreen(page, context, 'binders');
  await resize(page, { width: 667, height: 375 });
  await page
    .getByRole('button', { name: /New Collection/ })
    .first()
    .click();
  const dialog = page.getByRole('dialog', { name: 'New Collection' });
  await expect(dialog).toBeVisible();
  await settle(page);
  const onTop = (selector: string) =>
    dialog.locator(selector).evaluate((el) => {
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !!hit && el.contains(hit);
    });
  expect(await onTop('#create-collection-title'), 'the title is the top element').toBe(true);
  expect(await onTop('.modal-close-btn'), 'Close is the top element').toBe(true);
});

// ---- A suggestion row: the add button and the score (MtgEngine#721) ---------------------------
//
// At 320 px and 200% text a Show more row's name ran under its add button: the check sat on
// "Spellstutter", and noOverlappingText missed it because the button draws no text. At 375 px the
// score sat beside the name in one row and on a line of its own in the next, so the scores did
// not line up down a list.

/** The phone floor, the SE, the SE on its side, and desktop. */
const ROW_SIZES: Record<string, (number | { width: number; height: number })[]> = {
  'se-375': [320, 375, { width: 667, height: 375 }],
  'desktop-1280': [1280],
};

/**
 * For every suggestion row under `scope`: each drawn line of text the add button covers, and where
 * the score sits against the name (its left edge and whether it is under the name's last line).
 */
async function measureRows(page: Page, scope: string) {
  return page.locator(scope).evaluate((root) => {
    const hits = (a: DOMRect, b: DOMRect) =>
      Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
      Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
    return Array.from(root.querySelectorAll<HTMLElement>('.sugg-card:not(.sugg-card--skeleton)'))
      .filter((row) => row.getClientRects().length > 0)
      .map((row) => {
        const name = row.querySelector<HTMLElement>('.sugg-card-name')!;
        const add = row.querySelector<HTMLElement>('.sugg-add-btn')!.getBoundingClientRect();
        // Every line of text in the row's body, and the boxes that draw no text (mana symbols).
        const walker = document.createTreeWalker(
          row.querySelector('.sugg-card-body')!,
          NodeFilter.SHOW_TEXT,
        );
        const covered: string[] = [];
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          if (!n.textContent!.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(n);
          if (Array.from(range.getClientRects()).some((r) => hits(r, add)))
            covered.push(n.textContent!.trim().slice(0, 24));
        }
        for (const box of Array.from(
          row.querySelectorAll('.sugg-card-body app-mana-cost, .sugg-score'),
        ))
          if (hits(box.getBoundingClientRect(), add)) covered.push(box.className);
        const score = row.querySelector<HTMLElement>('.sugg-score')?.getBoundingClientRect();
        const lines = Array.from(name.getClientRects());
        const chipEl = row.querySelector<HTMLElement>('.sugg-set-chip');
        const chip = chipEl?.getBoundingClientRect();
        // The type line's own words: a chip with one before it on its line does not open the line.
        const words = Array.from(row.querySelector('.sugg-card-type')?.childNodes ?? [])
          .filter((n) => n !== chipEl && n.textContent!.trim())
          .flatMap((n) => {
            const range = document.createRange();
            range.selectNodeContents(n);
            return Array.from(range.getClientRects()).filter((r) => r.width > 1);
          });
        const before = words.filter(
          (r) => chip && r.left < chip.left && r.bottom > chip.top + 4 && r.top < chip.bottom - 4,
        );
        const opensLine = !!chip && !!score && chip.top >= score.bottom - 1 && !before.length;
        const text = name.firstChild!;
        const broken = Array.from(text.textContent!.matchAll(/\S+/g)).some((word) => {
          const range = document.createRange();
          range.setStart(text, word.index);
          range.setEnd(text, word.index + word[0].length);
          return range.getClientRects().length > 1;
        });
        const body = row.querySelector('.sugg-card-body')!.getBoundingClientRect();
        return {
          name: name.textContent!.trim(),
          broken,
          // How far the add button's right edge is from the text's.
          edgeGap: body.right - add.right,
          // The space between a set chip and the word before it on its line.
          chipGap: before.length ? chip!.left - Math.max(...before.map((r) => r.right)) : null,
          // How far a set chip that opens a line of its own starts from the text's left edge.
          chipIndent: opensLine ? chip!.left - score!.left : 0,
          add: { width: add.width, height: add.height },
          covered,
          score: score
            ? {
                left: score.left,
                belowName: score.top >= lines[lines.length - 1].bottom - 1,
              }
            : null,
        };
      });
  });
}

/** Rows at large text on a phone: names whole, the text under the button and ending where it does. */
function stackedRowFaults(rows: Awaited<ReturnType<typeof measureRows>>, where: string) {
  return rows.flatMap((row) => [
    ...(row.broken ? [`${where} "${row.name}": the name breaks inside a word`] : []),
    ...(Math.abs(row.edgeGap) > 0.5
      ? [
          `${where} "${row.name}": the add button ends ${row.edgeGap.toFixed(1)} px off the text's edge`,
        ]
      : []),
  ]);
}

test('suggestion rows: the add button covers no text and the score sits in one slot, at 100 and 200% text', async ({
  page,
  context,
}, info) => {
  const sizes = ROW_SIZES[info.project.name];
  test.skip(!sizes, 'the phone floor, the SE, the SE on its side and desktop');
  await openShowMore(page, context, [], { island: true });
  const control = info.project.use.hasTouch ? 44 : 36;
  const failures: string[] = [];
  await sweep(page, {
    widths: sizes,
    scales: [1, 2],
    each: async ({ width, height, scale, where }) => {
      await capture(page, `sugg-rows-${width}x${height}-x${scale}`);
      for (const [label, scope] of [
        ['drawer', 'app-deck-suggestions-panel .sugg-results'],
        ['Show more', '.sugg-more-list'],
      ]) {
        const rows = await measureRows(page, scope);
        if (rows.length < 2) failures.push(`${where}: ${label} has ${rows.length} rows, not 2+`);
        for (const row of rows) {
          if (row.covered.length)
            failures.push(
              `${where}: ${label} "${row.name}": the add button covers ${row.covered.join(', ')}`,
            );
          // The row's one action is a whole control, 44 px with a finger and 36 with a mouse.
          if (Math.round(row.add.width) < control || Math.round(row.add.height) < control)
            failures.push(
              `${where}: ${label} "${row.name}": the add button is ${row.add.width.toFixed(0)} x ${row.add.height.toFixed(0)} px, under ${control}`,
            );
        }
        if (label === 'drawer' && scale === 2 && width < 640)
          failures.push(...stackedRowFaults(rows, `${where}: drawer`));
        const scored = rows.filter((r) => r.score);
        for (const row of scored)
          if (!row.score!.belowName)
            failures.push(`${where}: ${label} "${row.name}": the score sits beside the name`);
        for (const row of rows)
          if (Math.abs(row.chipIndent) > 0.5)
            failures.push(
              `${where}: ${label} "${row.name}": the wrapped set chip starts ${row.chipIndent.toFixed(1)} px off the text's edge`,
            );
        for (const row of rows)
          if (row.chipGap !== null && row.chipGap < 3)
            failures.push(
              `${where}: ${label} "${row.name}": the set chip is ${row.chipGap.toFixed(1)} px from the type`,
            );
        const lefts = scored.map((r) => r.score!.left);
        if (lefts.length && Math.max(...lefts) - Math.min(...lefts) > 0.5)
          failures.push(
            `${where}: ${label} scores start at ${lefts.map((x) => x.toFixed(1)).join(', ')}`,
          );
      }
      for (const check of [
        () => noHorizontalScroll(page, where),
        () => noClippedControls(page, 'app-deck-suggestions-panel', { where }),
        () => noCutText(page, 'app-deck-suggestions-panel', { where }),
        () => noOverlappingText(page, 'app-deck-suggestions-panel', { where }),
        // The list scrolls, so a row past its fold is clipped by it, not cut: the rows themselves
        // are measured above.
        () => noClippedControls(page, '.sugg-more-modal', { where, skip: ['.sugg-more-filters'] }),
        () =>
          noCutText(page, '.sugg-more-modal', {
            where,
            skip: ['.sugg-more-filters', '.sugg-more-list', '.sugg-more-search'],
          }),
        () => noOverlappingText(page, '.sugg-more-modal', { where }),
      ])
        await check().catch((e: Error) => failures.push(e.message));
    },
  });
  expect(failures.join('\n')).toBe('');
});

// Forced colours drop every fill, and a score centred in a slot nobody can see reads as text
// indented for no reason.
test('suggestion rows: a score keeps a visible edge in forced colours', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'forced-colors', 'forced colours only');
  await openShowMore(page, context);
  const score = page.locator('.sugg-more-list .sugg-score').first();
  await expect(score).toHaveText('74%');
  await capture(page, 'sugg-rows-forced');
  await expect(score).toHaveCSS('outline-style', 'solid');
  await expect(score).toHaveCSS('outline-width', '1px');
});

// While the pool is being scored, each row's score slot holds a pulsing dot, centred in the chip
// and under the name like the score that replaces it.
test('Show more: a score still being worked out shows its dot in the score slot', async ({
  page,
  context,
}, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'a phone and desktop');
  let release!: () => void;
  const scored = new Promise<void>((resolve) => (release = resolve));
  await openShowMore(page, context, [], { scored });
  const pending = page.locator('.sugg-more-list .sugg-score--pending');
  await expect(pending.first()).toBeVisible();
  const m = await pending.evaluateAll((chips) =>
    chips.map((chip) => {
      const c = chip.getBoundingClientRect();
      const dot = chip.querySelector<HTMLElement>('.dot-pulse')!;
      // Drawn box for the centre (its pulse scales about the centre), layout size for the size.
      const d = dot.getBoundingClientRect();
      const name = chip.closest('.sugg-card')!.querySelector('.sugg-card-name')!;
      const lines = Array.from(name.getClientRects());
      return {
        dot: [dot.offsetWidth, dot.offsetHeight],
        offCentre: Math.max(
          Math.abs(d.left + d.width / 2 - (c.left + c.width / 2)),
          Math.abs(d.top + d.height / 2 - (c.top + c.height / 2)),
        ),
        left: c.left,
        belowName: c.top >= lines[lines.length - 1].bottom - 1,
      };
    }),
  );
  release();
  expect(m.length).toBeGreaterThan(1);
  for (const chip of m) {
    expect(chip.dot, 'the dot is drawn at its size').toEqual([5, 5]);
    expect(chip.offCentre, 'the dot is centred in its chip').toBeLessThan(1);
    expect(chip.belowName, 'the pending score is under the name').toBe(true);
  }
  const lefts = m.map((c) => c.left);
  expect(Math.max(...lefts) - Math.min(...lefts), 'one x down the list').toBeLessThan(0.5);
  // The real scores replace the dots in the same slot.
  await expect(
    page.locator('.sugg-more-list .sugg-score:not(.sugg-score--pending)').first(),
  ).toHaveText('74%');
});

// ---- A focus tag's remove button (MtgEngine#720) ------------------------------------------------
//
// The × on a focus tag was a bare 12 x 12.5 px glyph. Its target is a whole control, 44 px with a
// finger and 36 with a mouse, while the tag itself stays the height of the deck's own tags, and no
// two targets in the tag row overlap.

test('focus tags: each remove target is a whole control, apart from its neighbours, on a tag no taller than the rest', async ({
  page,
  context,
}, info) => {
  const sizes = ROW_SIZES[info.project.name];
  test.skip(!sizes, 'the phone floor, the SE, the SE on its side and desktop');
  await page.setViewportSize({ width: 320, height: 800 });
  await openDrawer(page, context, DRAWERS[1], ['ramp']);
  // Enough focus tags that the row wraps at the phone floor: targets on two lines and side by side.
  const field = page.locator('.sugg-tag-input');
  for (const tag of ['draw', 'tokens', 'lifegain', 'counters']) {
    await field.fill(tag);
    await field.press('Enter');
  }
  await expect(page.locator('.sugg-tag--focus')).toHaveCount(4);
  // The field's suggestion menu opens over the tags while it has focus; a finger reaches the tags
  // with it closed.
  await field.press('Escape');
  await field.blur();
  await expect(page.locator('.sugg-tag-menu')).toHaveCount(0);
  const control = info.project.use.hasTouch ? 44 : 36;
  const failures: string[] = [];
  await sweep(page, {
    widths: sizes,
    scales: [1, 2],
    each: async ({ width, height, scale, where }) => {
      await page.locator('.sugg-tags-row').scrollIntoViewIfNeeded();
      await capture(page, `sugg-tags-${width}x${height}-x${scale}`);
      const m = await page.locator('.sugg-tags-row').evaluate((row) => {
        const box = (el: Element) => el.getBoundingClientRect();
        const removes = Array.from(row.querySelectorAll('.sugg-tag-remove')).map((el) => {
          const r = box(el);
          // A finger landing anywhere in the box reaches this button: its centre and the middle of
          // each edge (the rounded corners themselves take no hits, in any button).
          const inset = 2;
          // What a finger lands on instead, at each point it misses.
          const covers = [
            [r.left + r.width / 2, r.top + r.height / 2],
            [r.left + inset, r.top + r.height / 2],
            [r.right - inset, r.top + r.height / 2],
            [r.left + r.width / 2, r.top + inset],
            [r.left + r.width / 2, r.bottom - inset],
          ]
            .map(([x, y]) => document.elementFromPoint(x, y))
            .filter((hit) => !hit || !el.contains(hit))
            .map((hit) => (hit ? `${hit.tagName.toLowerCase()}.${hit.className}` : 'nothing'));
          return {
            label: el.getAttribute('aria-label')!,
            width: r.width,
            height: r.height,
            covers,
          };
        });
        const targets = Array.from(row.querySelectorAll('button, input')).map((el) => ({
          label: el.getAttribute('aria-label') ?? el.getAttribute('placeholder') ?? '',
          r: box(el),
        }));
        const overlaps: string[] = [];
        for (let i = 0; i < targets.length; i++)
          for (let j = i + 1; j < targets.length; j++) {
            const [a, b] = [targets[i].r, targets[j].r];
            const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
            const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
            if (x > 0.5 && y > 0.5) overlaps.push(`${targets[i].label} / ${targets[j].label}`);
          }
        const heights = (sel: string) =>
          Array.from(row.querySelectorAll(sel)).map((el) => box(el).height);
        // The space drawn between neighbours on one line: the tags' own edges, and the field's.
        const drawn = Array.from(row.querySelectorAll('.sugg-tag, .sugg-tag-input')).map(box);
        const gaps: number[] = [];
        for (let i = 1; i < drawn.length; i++)
          if (
            Math.abs(
              drawn[i].top + drawn[i].height / 2 - (drawn[i - 1].top + drawn[i - 1].height / 2),
            ) < 1
          )
            gaps.push(drawn[i].left - drawn[i - 1].right);
        return {
          removes,
          overlaps,
          gaps,
          deckTag: heights('.sugg-tag:not(.sugg-tag--focus)')[0],
          focusTags: heights('.sugg-tag--focus'),
        };
      });
      for (const r of m.removes) {
        if (Math.round(r.width) < control || Math.round(r.height) < control)
          failures.push(
            `${where}: "${r.label}" is ${r.width.toFixed(1)} x ${r.height.toFixed(1)} px, under ${control}`,
          );
        if (r.covers.length)
          failures.push(
            `${where}: "${r.label}" is covered in its own box by ${r.covers.join(', ')}`,
          );
      }
      for (const o of m.overlaps) failures.push(`${where}: targets overlap: ${o}`);
      // The remove target adds no space of its own: every neighbour on a line is the row's gap apart.
      if (m.gaps.length && Math.max(...m.gaps) - Math.min(...m.gaps) > 0.5)
        failures.push(
          `${where}: uneven gaps in the tag row: ${m.gaps.map((g) => g.toFixed(1)).join(', ')}`,
        );
      for (const h of m.focusTags)
        if (Math.abs(h - m.deckTag) > 0.5)
          failures.push(
            `${where}: a focus tag is ${h.toFixed(1)} px tall, the deck's tag ${m.deckTag.toFixed(1)}`,
          );
      for (const check of [
        () => noHorizontalScroll(page, where),
        () => noClippedControls(page, '.sugg-tags-section', { where }),
        () => noCutText(page, '.sugg-tags-section', { where }),
        () => noOverlappingText(page, '.sugg-tags-section', { where }),
      ])
        await check().catch((e: Error) => failures.push(e.message));
    },
  });
  // The remove button still removes its own tag.
  await page.getByRole('button', { name: 'Remove focus tag tokens' }).click();
  await expect(page.locator('.sugg-tag--focus')).toHaveText(['draw', 'lifegain', 'counters']);
  expect(failures.join('\n')).toBe('');
});

// The remove target is a control-tall square laid over a tag that is shorter at 100% text, so a
// ring drawn round the square crossed the tag's top and bottom edges (review of MtgEngine#720).
// With the keyboard on a remove button, one ring is drawn, and it hugs the tag it removes.
test('focus tags: the keyboard ring on a remove button goes round its tag, at 100 and 200% text', async ({
  page,
  context,
}, info) => {
  const sizes = ROW_SIZES[info.project.name];
  test.skip(!sizes, 'the phone floor, the SE, the SE on its side and desktop');
  await page.setViewportSize({ width: 320, height: 800 });
  await openDrawer(page, context, DRAWERS[1], ['ramp']);
  const field = page.locator('.sugg-tag-input');
  for (const tag of ['draw', 'counters']) {
    await field.fill(tag);
    await field.press('Enter');
  }
  await field.press('Escape');
  const failures: string[] = [];
  await sweep(page, {
    widths: sizes,
    scales: [1, 2],
    each: async ({ where }) => {
      // Back from the field, the keyboard lands on the last tag's remove button.
      await field.focus();
      await page.keyboard.press('Shift+Tab');
      await expect(page.locator(':focus')).toHaveAccessibleName('Remove focus tag counters');
      await capture(
        page,
        `sugg-tag-ring-${where.replace(/\W+/g, '-')}`,
        page.locator('.sugg-tags-row'),
      );
      const m = await page.locator('.sugg-focus-tag', { hasText: 'counters' }).evaluate((item) => {
        // Every ring drawn in the item, as the box its outline covers.
        const rings = Array.from(item.querySelectorAll<HTMLElement>('*'))
          .map((el) => ({ el, cs: getComputedStyle(el) }))
          .filter(({ cs }) => cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0)
          .map(({ el, cs }) => {
            const r = el.getBoundingClientRect();
            const out = parseFloat(cs.outlineOffset) + parseFloat(cs.outlineWidth);
            return {
              top: r.top - out,
              bottom: r.bottom + out,
              left: r.left - out,
              right: r.right + out,
            };
          });
        const tag = item.querySelector('.sugg-tag')!.getBoundingClientRect();
        return {
          rings,
          tag: { top: tag.top, bottom: tag.bottom, left: tag.left, right: tag.right },
        };
      });
      if (m.rings.length !== 1) {
        failures.push(`${where}: ${m.rings.length} focus rings drawn, not 1`);
        return;
      }
      const [ring] = m.rings;
      // Outside the tag on every side, and by no more than the ring's own offset and width.
      for (const side of ['top', 'left'] as const) {
        const d = m.tag[side] - ring[side];
        if (d < 0 || d > 4.5)
          failures.push(`${where}: the ring's ${side} is ${d.toFixed(1)} px outside the tag's`);
      }
      for (const side of ['bottom', 'right'] as const) {
        const d = ring[side] - m.tag[side];
        if (d < 0 || d > 4.5)
          failures.push(`${where}: the ring's ${side} is ${d.toFixed(1)} px outside the tag's`);
      }
    },
  });
  expect(failures.join('\n')).toBe('');
});
