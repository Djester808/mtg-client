import type { Page } from '@playwright/test';
import { capture, expect, openRoute, openScreen, routeFixtures, test } from './support/kit';

// MtgEngine#714: the Mana font draws each symbol as a Private Use character in `::before`, and
// that character went into the name of whatever link or button held the cost: a commander's link
// ended in "\uE604 \uE600" for {G}{W}, which a screen reader cannot speak. A cost must be read
// once, as words, and no name on the Commander Hub or a commander's page may hold such a
// character, from the mana font or from the icon font beside it.

const ID = '0000aaaa-0000-4000-8000-000000000001';

const card = (name: string, manaCost: string) => ({
  oracleId: `card-${name}`,
  cardId: `card-${name}`,
  name,
  manaCost,
  manaValue: 3,
  cardTypes: ['Creature'],
  subtypes: [],
  supertypes: [],
  keywords: [],
  colorIdentity: [],
  legalities: {},
  oracleText: '',
  gameChanger: false,
});

const ATRAXA = {
  oracleId: ID,
  name: "Atraxa, Praetors' Voice",
  imageUri: null,
  imageUriArtCrop: null,
  colorIdentity: ['W', 'U', 'B', 'G'],
  manaCost: '{G}{W}{U}{B}',
  deckCount: 12,
  rank: 1,
  oracleText: '{1}{G/P}, {T}: Add {C}.\n+1: Draw a card.\n−X: You win.\n0: Untap.',
  topTags: [],
};

/** Every accessible name on the page that holds a Private Use character, with its role. */
async function unspeakableNames(page: Page): Promise<string[]> {
  const cdp = await page.context().newCDPSession(page);
  const { nodes } = await cdp.send('Accessibility.getFullAXTree');
  await cdp.detach();
  const named = nodes.filter(
    (n) => !n.ignored && !['StaticText', 'InlineTextBox'].includes(n.role?.value) && n.name?.value,
  );
  expect(named.length, 'named elements read').toBeGreaterThan(10);
  return named
    .filter((n) => /\p{Co}/u.test(n.name!.value))
    .map((n) => `${n.role!.value} ${JSON.stringify(n.name!.value)}`);
}

async function openCommander(page: Page, context: Parameters<typeof openRoute>[1]) {
  await routeFixtures(page);
  const base = `/api/commanders/${ID}`;
  const suggested = (name: string, cost: string) => ({
    name,
    reason: 'Fits',
    score: 90,
    scryfallId: null,
    card: card(name, cost),
  });
  const answers: Record<string, unknown> = {
    [base]: ATRAXA,
    [`${base}/cards`]: {
      totalDecks: 12,
      cards: [
        {
          card: card('Kitchen Finks', '{1}{G/W}{G/W}'),
          deckCount: 6,
          totalDecks: 12,
          inclusionPercent: 50,
          isGameChanger: true,
        },
      ],
    },
    [`${base}/history`]: [{ month: '2026-05', deckCount: 3 }],
    [`${base}/similar`]: [
      { ...ATRAXA, oracleId: 'other', name: 'Breya', colorIdentity: ['W', 'U'], sharedCards: 9 },
      { ...ATRAXA, oracleId: 'none', name: 'Karn', colorIdentity: [], sharedCards: 4 },
    ],
    [`${base}/decks`]: [
      {
        forumPostId: 'post',
        deckId: 'deck',
        name: 'Counters',
        description: null,
        authorUsername: 'reader',
        publishedAt: '2026-06-01T12:00:00Z',
        cardCount: 100,
        bracket: 2,
        tags: [],
        colorIdentity: ['W'],
      },
    ],
    [`${base}/suggestions`]: {
      latestSet: [],
      topSynergy: [suggested('Dismember', '{1}{B/P}{B/P}')],
      gameChangers: [],
    },
  };
  await page.route(
    (url) => url.pathname in answers,
    (r) => r.fulfill({ json: answers[new URL(r.request().url()).pathname] }),
  );
  await openRoute(page, context, { id: 'commander', path: `/commanders/${ID}`, ready: '.cd-name' });
}

test('a commander’s link on the hub reads its cost as words', async ({ page, context }) => {
  await routeFixtures(page);
  await openRoute(page, context, {
    id: 'commanders',
    path: '/community/commanders',
    ready: '.commander-card',
  });
  await expect(page.locator('.commander-card', { hasText: 'Meren' })).toHaveAccessibleName(
    '#3 Meren of Clan Nel Toth 3 decks 2 generic, black, green',
  );
  expect(await unspeakableNames(page)).toEqual([]);
});

test('the hub’s filter controls, open and with a filter on, have no unspeakable name', async ({
  page,
  context,
}) => {
  await routeFixtures(page);
  await openRoute(page, context, {
    id: 'commanders',
    path: '/community/commanders',
    ready: '.commander-card',
  });
  const pill = page.locator('.clf-menu-btn');
  if (await pill.isVisible()) {
    await pill.click();
    await expect(pill).toHaveAccessibleName('Filters');
  }
  await page.getByRole('button', { name: 'Black', exact: true }).click();
  await expect(page.getByTitle('Clear all filters')).toHaveAccessibleName('Clear');
  expect(await unspeakableNames(page)).toEqual([]);
});

test('a commander’s page reads every cost once, as words, in its links and its rules text', async ({
  page,
  context,
}) => {
  await openCommander(page, context);
  await page.getByRole('button', { name: 'Get AI Recommendations' }).click();
  await expect(page.locator('.suggest-card')).toBeVisible();
  await expect(page.locator('.similar-card')).toHaveCount(2);
  for (const part of ['cd-hero-content', 'cd-suggestions', 'charts-row', 'similar-grid'])
    await capture(page, part, page.locator(`.${part}`));
  await capture(page, 'cd-card-list', page.locator('.cd-card-list'));

  await expect(page.locator('.cd-mana-icons')).toMatchAriaSnapshot(
    `- img "green, white, blue, black"`,
  );
  await expect(page.locator('.cd-oracle')).toMatchAriaSnapshot(`
    - paragraph:
      - img "1 generic, Phyrexian green"
      - text: ","
      - img "tap"
      - text: ": Add"
      - img "colorless"
      - text: "."
      - img "plus 1 loyalty"
      - text: ": Draw a card."
      - img "minus X loyalty"
      - text: ": You win."
      - img "0 loyalty"
      - text: ": Untap."
  `);
  await expect(page.locator('.suggest-card')).toHaveAccessibleName(
    /Dismember 1 generic, Phyrexian black, Phyrexian black Fits/,
  );
  await expect(page.locator('.cd-card-row')).toHaveAccessibleName(
    /Kitchen Finks.*1 generic, green or white, green or white.*Game Changer$/,
  );
  const similar = page.locator('.similar-card');
  await expect(similar.filter({ hasText: 'Breya' })).toHaveAccessibleName(/9 shared White, Blue$/);
  await expect(similar.filter({ hasText: 'Karn' })).toHaveAccessibleName(/4 shared Colorless$/);

  await page.locator('.deck-search').fill('Count');
  await expect(page.locator('.deck-search-clear')).toHaveAccessibleName('Clear deck search');
  // An icon beside text is in no name, but it is still read out unless it is hidden.
  await expect(page.locator('.commander-detail-page i.bi:not([aria-hidden="true"])')).toHaveCount(
    0,
  );
  expect(await unspeakableNames(page)).toEqual([]);
});

test('a binder search match is named by its card, its cost in words and its set', async ({
  page,
  context,
}) => {
  await openScreen(page, context, 'binder');
  const box = page.getByRole('combobox', { name: 'Search this collection by name' });
  await box.fill('acorn');
  await expect(page.getByRole('option')).toHaveCount(2);
  await capture(page, 'binder-matches', page.getByRole('listbox', { name: 'Matching cards' }));
  await expect(page.getByRole('option', { name: 'Acornelia' })).toHaveAccessibleName(
    'Acornelia, Fashionable Filcher 3 generic, black und',
  );
  // A card with no cost is named without one, not with a gap or an unnamed image.
  await expect(page.getByRole('option', { name: 'Acorn Stash' })).toHaveAccessibleName(
    'Acorn Stash tund',
  );
});
