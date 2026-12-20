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
  '.cp-portrait-actions button',
  'app-secondary-commander .label',
  '.cp-notes-label',
  '.cp-bracket',
];

// The first element of each block, which is what draws that block's left edge.
const BLOCKS = [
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

// MtgEngine#533: the drawer title and the first caption both said "Commander". A screen reader
// heard the word twice, and the title was a bare span, so it heard no heading at all.
test('the panel is one heading named Commander, then the labelled fields', async ({
  page,
  context,
}) => {
  const api = await openPanel(page, context);
  const panel = page.locator('.side-panel.is-open');

  const heading = panel.getByRole('heading', { name: 'Commander', exact: true });
  await expect(heading, 'one heading names the panel').toHaveCount(1);
  expect(await heading.evaluate((el) => el.tagName), 'a real h2, level under the deck h1').toBe(
    'H2',
  );

  // The word "Commander" is drawn once as a title. No second element repeats it as a caption.
  const repeats = await panel.getByText('Commander', { exact: true }).count();
  expect(repeats, 'elements whose whole text is "Commander"').toBe(1);

  // The first slot is the commander itself: the heading names its group of actions.
  const group = panel.getByRole('group', { name: 'Commander', exact: true });
  await expect(group.getByRole('button', { name: 'Change' })).toBeVisible();
  await expect(group.getByRole('button', { name: 'Remove' })).toBeVisible();

  // With the caption gone the card sits one 8 px gap under the drawer header, not against it.
  const gap = await page.evaluate(
    () =>
      document.querySelector('.cp-portrait-wrap')!.getBoundingClientRect().top -
      document.querySelector('.side-panel.is-open .side-panel-header')!.getBoundingClientRect()
        .bottom,
  );
  expect(gap, 'header to card').toBe(8);

  // The fields below carry their own names.
  await expect(panel.getByText('Second commander', { exact: true })).toHaveCount(1);
  await expect(panel.getByText('Notes', { exact: true })).toHaveCount(1);

  // Outline: the page's h1, then this h2, and no level skipped on the way down.
  const levels = await page.evaluate(() =>
    Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6'))
      .filter((el) => (el as HTMLElement).offsetParent !== null || el.closest('.side-panel'))
      .map((el) => Number(el.tagName[1])),
  );
  for (let i = 1; i < levels.length; i++)
    expect(levels[i] - levels[i - 1], `heading ${i} follows ${levels[i - 1]}`).toBeLessThanOrEqual(
      1,
    );
  expect(levels[0], 'the outline opens on the deck h1').toBe(1);
  noUnansweredApi(api);
});

// The drawer is always in the DOM, so a closed one would put its h2 in the outline and its
// fields in the tab order. One tab's title shows at a time, and a closed drawer shows none.
test('the outline holds the drawer heading only while the drawer shows that tab', async ({
  page,
  context,
}) => {
  const api = await openPanel(page, context);
  const headings = page.getByRole('heading', { level: 2 });

  await expect(headings, 'Commander tab: one h2').toHaveText(['Commander']);

  // Close it (a phone sheet covers the toolbar), then open Stats from the toolbar.
  await page.locator('.side-panel.is-open .side-panel-close').click();
  await expect(page.locator('.side-panel.is-open')).toHaveCount(0);
  await expect(headings, 'closed drawer: no h2, no Stats heading').toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Close stats' }),
    'closed: out of the tab order',
  ).toHaveCount(0);

  await page.locator('.tool-btn:has-text("Stats")').click();
  await expect(headings, 'Stats tab: one h2').toHaveText(['Stats']);
  const levels = await page.evaluate(() =>
    Array.from(
      document.querySelectorAll(
        '.side-panel.is-open h1, .side-panel.is-open h2, .side-panel.is-open h3',
      ),
    ).map((el) => Number(el.tagName[1])),
  );
  expect(levels[0], 'the Stats drawer opens on its h2').toBe(2);
  for (let i = 1; i < levels.length; i++) expect(levels[i] - levels[i - 1]).toBeLessThanOrEqual(1);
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
