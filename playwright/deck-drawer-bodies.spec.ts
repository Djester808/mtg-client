import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserContext, Page } from '@playwright/test';
import {
  capture,
  expect,
  fonts,
  noClippedControls,
  noCutText,
  noHorizontalScroll,
  noOverlappingText,
  openRoute,
  settle,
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
function commanderDeck() {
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
    format: 'commander',
    commanderOracleId: COMMANDER.oracleId,
    cards: [commander, ...base.cards],
  };
}

interface Drawer {
  name: string;
  button: string;
  host: string;
  /** What the drawer shows once it has settled. */
  ready: string;
  /** The drawer's scrolling body: a capture also shows its far end. */
  body: string;
}

const DRAWERS: Drawer[] = [
  {
    name: 'mana',
    button: '.tool-btn--mana',
    host: 'app-mana-suggest-panel',
    // The land advice arrives after the drawer's debounce; measure the drawer with it.
    ready: '.mana-land-suggestion-name',
    body: '.mana-body',
  },
  {
    name: 'suggestions',
    button: '.tool-btn--suggest',
    host: 'app-deck-suggestions-panel',
    ready: '.sugg-cmdr-name',
    body: '.sugg-results',
  },
];

async function openDrawer(page: Page, context: BrowserContext, drawer: Drawer) {
  await page.route(`**/api/decks/${DECK}`, (r) => r.fulfill(json(commanderDeck())));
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
  if (process.env['CAPTURE_DIR'])
    await page.route('https://cards.scryfall.io/**', (r) => r.continue());
  await openRoute(page, context, {
    id: 'deck-drawer-bodies',
    path: `/deck/${DECK}`,
    ready: drawer.button,
    signedIn: true,
  });
  await fonts(page, 'dejavu');
  await page.locator(drawer.button).first().click();
  // The suite holds Date.now still, and the Mana drawer's debounceTime(1200) reschedules until
  // the clock passes its due time. One fixed step past it lets the timer that is already running
  // emit; the clock then stays still again, so nothing else on the page moves on.
  const now = await page.evaluate(() => Date.now());
  await page.clock.setFixedTime(now + 5000);
  await expect(page.locator(`${drawer.host} ${drawer.ready}`)).toBeVisible();
  await page.waitForFunction(() => Array.from(document.images).every((i) => i.complete));
  await settle(page);
}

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
      widths,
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
