import type { Locator, Page } from '@playwright/test';
import { expect, openScreen, settleLayout } from './kit';
import binder from '../fixtures/collection-detail.json';
export const scope = 'app-collection-insights';
export const point = (label: string, value: number) => ({ label, value });

/**
 * Opens every chart at a phone width. A viewport change reaches the app after
 * `setViewportSize` returns, so an immediate `isVisible()` can miss the button;
 * reading its attribute waits for it.
 */
export async function showAll(page: Page) {
  if (page.viewportSize()!.width >= 640) return;
  const toggle = page.locator(scope).getByRole('button', { name: /^Show (all|fewer) charts/ });
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
}

export const unbroken = 'UnbrokenLongCardName'.repeat(8);
export const spaced = 'Very long card name with several words that has to wrap at narrow widths';
export const artCards = (
  [
    ['Rhystic Study', '9f37c5b6-a59c-45cd-9a99-e9357fe9ea1b', 142.82, 2],
    ['Smothering Tithe', '861b5889-0183-4bee-afeb-a4b2aa700a8e', 61.25, 1],
    ['Cyclonic Rift', 'dfb7c4b9-f2f4-4d4e-baf2-86551c8150fe', 38.64, 1],
    ['Doubling Season', 'f2c4f80e-84a0-463b-82c3-5c6503809351', 33.08, 1],
    ['Dockside Extortionist', '9e2e3efb-75cb-430f-b9f4-cb58f3aeb91b', 25.44, 2],
  ] as const
).map(([label, scryfallId, value, copies]) => ({
  label,
  scryfallId,
  value,
  copies,
  artUri:
    'https://cards.scryfall.io/art_crop/front/' +
    scryfallId[0] +
    '/' +
    scryfallId[1] +
    '/' +
    scryfallId +
    '.jpg',
}));

export function sections(n: number, copies: number) {
  const split = (title: string, a: string, b: string) => ({
    title,
    points: [point(a, copies - 1), point(b, 1)],
  });
  // The kit freezes the clock in June 2026. Only some copies have recent dates.
  const dates = [
    '2025-07',
    '2025-08',
    '2025-09',
    '2025-10',
    '2025-11',
    '2025-12',
    '2026-01',
    '2026-02',
    '2026-03',
    '2026-04',
    '2026-05',
    '2026-06',
  ];
  const identity = split('Color identity', 'U', 'G');
  if (copies === 500) identity.points = [point('U', 410), point('M', 90)];
  const top = artCards.map((card, i) => ({
    ...card,
    label: i === 0 ? unbroken : i === 1 ? spaced : card.label,
  }));
  return [
    {
      title: 'Movers since added',
      money: true,
      points: [],
      gains: [
        { ...point(spaced, 28.4), copies: 2 },
        point(unbroken, 9.6),
        point('Doubling Season', 4.1),
      ],
      losses: [
        { ...point('Dockside Extortionist', -17.8), copies: 1 },
        point('Cyclonic Rift', -3.3),
      ],
    },
    { ...identity, buckets: identity.points },
    { ...split('Mana curve', '1', '0'), lands: 1 },
    split('Types', 'Creature', 'Instant'),
    {
      title: 'Sets',
      tailLabels: 19,
      points: [
        point('MH3', copies - 350),
        point('BLB', 100),
        point('DSK', 80),
        point('FDN', 70),
        point('Other', 100),
      ],
    },
    {
      title: 'Rarity',
      points: [
        point('common', copies - 6),
        ...['uncommon', 'rare', 'mythic', 'special', 'bonus', 'Unknown'].map((r) => point(r, 1)),
      ],
    },
    { title: 'Most valuable', money: true, points: top },
    { title: 'Acquisitions', points: dates.slice(-n).map((date, i) => point(date, i + 1)) },
    split('Finish', 'Nonfoil', 'Etched'),
  ];
}

export async function open(
  page: Page,
  n = 12,
  copies = 500,
  remaining = 9,
  sets?: { points: ReturnType<typeof point>[]; tailLabels?: number },
  options: { hidden?: boolean; wishlist?: boolean; singleDay?: number; summary?: object[] } = {},
) {
  if (options.hidden)
    await page.addInitScript(() =>
      localStorage.setItem(
        'compleat.ui.preferences',
        JSON.stringify({ hideCollectionValue: true }),
      ),
    );
  let data = sections(n, copies);
  if (sets) Object.assign(data.find((s) => s.title === 'Sets')!, sets);
  if (remaining < 9) data = data.slice(0, remaining - 1);
  const valuation = { value: options.singleDay ?? 2063.32, priced: copies, copies };
  const history = [
    { date: '2026-03-17', valueUsd: 1760, pricedCopies: copies },
    { date: '2026-05-01', valueUsd: 1890, pricedCopies: copies },
    { date: '2026-06-14', valueUsd: valuation.value, pricedCopies: copies },
  ];
  await page.route('**/api/collections/*/query', (route) =>
    route.fulfill({
      json: {
        ...binder,
        ...(options.wishlist ? { kind: 'wishlist' } : {}),
        pageData: {
          ...binder.pageData,
          valuation,
          insights:
            options.summary ??
            (data.length ? data : [{ title: 'Finish', points: [point('Foil', copies)] }]),
        },
      },
    }),
  );
  await page.route('**/api/collections/*/value-history*', (r) =>
    r.fulfill({ json: options.singleDay == null ? history : history.slice(-1) }),
  );
  await openScreen(page, page.context(), 'binder');
  await page.getByRole('button', { name: 'Insights', exact: true }).click();
  if (copies === 0)
    await expect(
      page.locator(scope).getByText('Insights appear once cards are added.'),
    ).toBeVisible();
  else if (options.hidden)
    await expect(page.locator(scope).getByText('Value is hidden.')).toBeVisible();
  else if (options.wishlist)
    await expect(page.locator(scope).getByText('Most valuable')).toBeVisible();
  else await expect(page.locator(scope + ' h3').first()).toHaveText('Value over time');
  await settleLayout(page);
}

/** Words of the tables in `root` that stand over more than one line. */
export const brokenTableWords = (page: Page, root: string) =>
  page.locator(root + ' app-insight-table table').evaluateAll((tables) =>
    tables.flatMap((table) => {
      const walker = document.createTreeWalker(table, NodeFilter.SHOW_TEXT);
      const found: string[] = [];
      for (let text = walker.nextNode(); text; text = walker.nextNode())
        for (const word of (text.textContent ?? '').matchAll(/[^\s-]+-?/g)) {
          const range = document.createRange();
          range.setStart(text, word.index);
          range.setEnd(text, word.index + word[0].length);
          // A name with no space to wrap at may break; the fixtures make one on purpose.
          if (range.getClientRects().length > 1 && word[0].length < 30)
            found.push(table.getAttribute('aria-label') + ': ' + word[0]);
        }
      return found;
    }),
  );

/** Words under the located elements that stand over more than one line. */
export const brokenWords = (roots: Locator) =>
  roots.evaluateAll((all) => {
    const found: string[] = [];
    for (const root of all) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode())
        for (const word of node.textContent!.matchAll(/[^\s]+/g)) {
          const range = document.createRange();
          range.setStart(node, word.index);
          range.setEnd(node, word.index + word[0].length);
          if (range.getClientRects().length > 1) found.push(word[0]);
        }
    }
    return found;
  });

/**
 * Count-and-share cells set wrong. A share leaves its count only where the two do not fit side
 * by side, and side by side the two must not read as one number.
 */
export const partedShares = (cells: Locator) =>
  cells.evaluateAll((all) =>
    all
      .filter((td) => {
        const [count, share] = [td.querySelector('b'), td.querySelector('b + span')];
        if (!count || !share?.textContent) return false;
        // The words' own boxes: a block share is as wide as its cell.
        const words = (e: Element) => {
          const range = document.createRange();
          range.selectNodeContents(e);
          return range.getBoundingClientRect();
        };
        const a = words(count);
        const b = words(share);
        const gap = parseFloat(getComputedStyle(td).fontSize);
        const under = b.top >= a.bottom - 1;
        return under ? a.width + b.width + gap <= td.clientWidth : b.left - a.right < gap / 4;
      })
      .map((td) => td.textContent!.trim()),
  );

/** Puts every card of `root` that offers a table into it. */
export async function showTables(page: Page, root: string) {
  const buttons = page.locator(root + ' article app-view-menu button');
  for (let i = 0; i < (await buttons.count()); i++) {
    await buttons.nth(i).evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await buttons.nth(i).click();
    const table = page.getByRole('menuitemradio', { name: 'Table', exact: true });
    if (await table.count()) await table.click();
    else await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
  }
  await settleLayout(page);
}
