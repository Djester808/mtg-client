import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { noUnansweredApi, openRoute } from './support/open-route';

// The deck page's Commander panel (MtgEngine#521). Its labels were 10 px, uppercase and tracked,
// and its blocks started at three different x positions: the commander's buttons flush with the
// panel, the second commander and the notes 16 px in. Every claim reads the page's own computed
// styles, never a typed colour. Run on every project: the panel is a drawer at 1280 and a
// full-screen sheet on a phone.

const DECK = 'd0000000-0000-4000-8000-000000000150';
const json = (body: string) => ({ contentType: 'application/json', body });

/** A commander deck: one commander, a partner to pick, and a few other cards. */
function commanderDeck(): string {
  const base = JSON.parse(
    readFileSync(join(__dirname, 'fixtures', 'deck-detail.json'), 'utf8'),
  ) as { cards: { oracleId: string; cardDetails: Record<string, unknown> }[] };
  const [first, second] = base.cards;
  const legendary = (c: typeof first, name: string, oracleId: string) => ({
    ...c,
    oracleId,
    cardDetails: {
      ...c.cardDetails,
      name,
      oracleId,
      supertypes: ['Legendary'],
      imageUriLarge: 'https://cards.scryfall.io/large/front/commander.jpg',
      legalities: { commander: 'legal' },
    },
  });
  const commander = legendary(first, 'Tymna the Weaver', '0000cccc-0000-4000-8000-000000000001');
  const partner = {
    ...legendary(second, 'Thrasios, Triton Hero', '0000cccc-0000-4000-8000-000000000002'),
    id: 'f0000000-0000-4000-8000-000000000099',
  };
  return JSON.stringify({
    ...base,
    id: DECK,
    name: 'Tymna and Thrasios',
    format: 'commander',
    commanderOracleId: commander.oracleId,
    secondaryCommanderOracleId: null,
    notes: 'Partner value.',
    cards: [commander, partner],
  });
}

async function openPanel(page: Page, context: Parameters<typeof openRoute>[1]) {
  await page.route(`**/api/decks/${DECK}`, (r) => r.fulfill(json(commanderDeck())));
  // What a commander deck asks for beyond the fixtures every route shares.
  await page.route('**/api/collections/owned-oracle-ids', (r) => r.fulfill(json('[]')));
  await page.route('**/api/preferences', (r) => r.fulfill(json('{}')));
  await page.route('**/api/cards/by-name*', (r) => r.fulfill({ status: 404, body: '' }));
  const api = await openRoute(page, context, {
    id: 'commander-panel',
    path: `/deck/${DECK}`,
    ready: '.tool-btn--cmdr',
    signedIn: true,
  });
  await page.locator('.tool-btn--cmdr').click();
  await expect(page.locator('.cp-panel')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return api;
}

// Every text the panel draws as a label or a button caption.
const LABELS = [
  '.cp-cmdr-label',
  '.cp-portrait-actions button',
  'app-secondary-commander .label',
  '.cp-notes-label',
  '.cp-bracket',
];

// The first element of each block, which is what draws that block's left edge.
const BLOCKS = [
  '.cp-cmdr-label',
  '.cp-portrait-actions button:first-child',
  'app-secondary-commander .label',
  'app-secondary-commander app-select-menu',
  '.cp-notes-label',
  '.cp-notes-textarea',
  '.cp-bracket',
];

test('every label in the Commander panel is at least 12 px, sentence case and untracked', async ({
  page,
  context,
}) => {
  const api = await openPanel(page, context);
  const looks = await page.evaluate((selectors) => {
    const out: { sel: string; size: number; transform: string; tracking: string }[] = [];
    for (const sel of selectors)
      for (const el of Array.from(document.querySelectorAll(sel))) {
        const s = getComputedStyle(el);
        out.push({
          sel,
          size: parseFloat(s.fontSize),
          transform: s.textTransform,
          tracking: s.letterSpacing,
        });
      }
    return out;
  }, LABELS);
  expect(looks.length, 'labels found').toBeGreaterThanOrEqual(LABELS.length + 2);
  for (const look of looks) {
    expect(look.size, `${look.sel} size`).toBeGreaterThanOrEqual(12);
    expect(look.transform, `${look.sel} case`).toBe('none');
    expect(look.tracking, `${look.sel} tracking`).toBe('normal');
  }
  noUnansweredApi(api);
});

test('every block in the Commander panel starts at one left edge', async ({ page, context }) => {
  const api = await openPanel(page, context);
  const edges = await page.evaluate((selectors) => {
    // The drawer's own 1 px border is outside the inset.
    const drawer = document.querySelector('.side-panel.is-open')!;
    const panel = drawer.getBoundingClientRect().left + drawer.clientLeft;
    return {
      panel,
      lefts: selectors.map((sel) => ({
        sel,
        left: document.querySelector(sel)!.getBoundingClientRect().left - panel,
      })),
    };
  }, BLOCKS);
  const first = edges.lefts[0].left;
  expect(first, 'the one left edge is the 16 px inset').toBe(16);
  for (const { sel, left } of edges.lefts) expect(left, `${sel} left edge`).toBe(first);
  noUnansweredApi(api);
});

test('the captions over a field share one colour', async ({ page, context }) => {
  const api = await openPanel(page, context);
  const colours = await page.evaluate(() =>
    ['app-secondary-commander .label', '.cp-notes-label'].map(
      (sel) => getComputedStyle(document.querySelector(sel)!).color,
    ),
  );
  expect(colours[1], 'Notes caption colour matches Second commander').toBe(colours[0]);
  noUnansweredApi(api);
});
