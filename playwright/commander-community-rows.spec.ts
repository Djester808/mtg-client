import type { Page } from '@playwright/test';
import {
  capture,
  COMMANDER_PAGE,
  COMMANDER_ROUTE,
  ctlHeight,
  expect,
  noCutText,
  noOverlappingText,
  openRoute,
  routeCommanderPage,
  routeFixtures,
  sweep,
  test,
} from './support/kit';

const list = '.cd-card-list';
const hybrid = '{W/U}{U/B}{B/R}{R/G}{G/W}';
const cards = [
  ['Kitchen Finks', '{1}{G/W}{G/W}'],
  ["The World Tree's Eternal Guardian", hybrid],
  ['Asmoranomardicadaistinaculdacar', hybrid],
].map(([name, manaCost], i) => ({
  card: {
    ...COMMANDER_PAGE.cards.cards[i].card,
    name,
    manaCost,
    cardTypes: ['Creature'],
    imageUriArtCrop: i === 0 ? COMMANDER_PAGE.profile.imageUriArtCrop : null,
  },
  deckCount: [50, 21, 10][i],
  totalDecks: 50,
  inclusionPercent: [100, 42, 20][i],
  isGameChanger: i !== 2,
}));

async function openCards(page: Page) {
  await routeFixtures(page);
  await routeCommanderPage(page, { cards: { totalDecks: 50, cards } });
  await openRoute(page, page.context(), { ...COMMANDER_ROUTE, ready: list });
  await expect(page.locator(`${list} a .cd-card-name`)).toHaveText(cards.map((c) => c.card.name));
  await expect(page.locator('.cd-card-art-placeholder')).toHaveCount(2);
  await expect(page.locator('.cd-card-row').first()).toHaveAccessibleName(
    /Kitchen Finks.*Creature.*1 generic, green or white, green or white.*100%.*50\/50.*Game Changer$/,
  );
}

// noCutText sees text nodes. The mana font draws pseudo-elements, so also check every
// symbol's box against the other symbols, art, badge, text, inclusion bar and row edges.
async function checkRows(
  page: Page,
  where: string,
  scale: number,
  zoom: number,
  minHeight: number,
) {
  await noCutText(page, list, { where });
  await noOverlappingText(page, list, { where });
  const rows = await page.locator('.cd-card-row').evaluateAll((links) =>
    links.map((link) => {
      const row = link.getBoundingClientRect();
      const box = (s: string) => link.querySelector(s)!.getBoundingClientRect();
      const parts = Array.from(
        link.querySelectorAll(
          '.cd-card-name, .cd-card-types, .cd-card-mana .ms, .badge-gc, .cd-inclusion-pct, .cd-deck-count, .cd-card-art-wrap, .cd-inclusion-bar',
        ),
      );
      const faults: string[] = [];
      for (const [i, part] of parts.entries()) {
        const a = part.getBoundingClientRect();
        if (
          !part.checkVisibility({ checkVisibilityCSS: true }) ||
          !a.width ||
          !a.height ||
          a.left < row.left ||
          a.right > row.right ||
          a.top < row.top ||
          a.bottom > row.bottom
        )
          faults.push(`missing or outside row: ${part.className}`);
        for (const other of parts.slice(i + 1)) {
          const b = other.getBoundingClientRect();
          if (a.right > b.left && b.right > a.left && a.bottom > b.top && b.bottom > a.top)
            faults.push(`${part.className} overlaps ${other.className}`);
        }
      }
      const name = box('.cd-card-name');
      const stats = box('.cd-card-stats');
      const mana = box('.cd-card-mana');
      const pips = parts.filter((p) => p.matches('.ms'));
      return {
        faults,
        width: row.width,
        height: row.height,
        right: row.right,
        art: box('.cd-card-art-wrap').width,
        smallest: Math.min(...parts.map((p) => parseFloat(getComputedStyle(p).fontSize))),
        pips: pips.length,
        whole: pips.every((p) => {
          const r = p.getBoundingClientRect();
          return r.left >= mana.left && r.right <= mana.right && Math.abs(r.width - r.height) < 1;
        }),
        badge: link.querySelector('.badge-gc')?.getBoundingClientRect().top,
        nameTop: name.top,
        nameRight: name.right,
        statsRight: stats.right,
        stacked: stats.top >= mana.bottom && stats.left === name.left && mana.top >= name.bottom,
        share: box('.cd-inclusion-fill').width / box('.cd-inclusion-bar').width,
      };
    }),
  );
  expect(rows, where).toHaveLength(cards.length);
  for (const [i, r] of rows.entries()) {
    const label = `${where} ${cards[i].card.name}`;
    expect(r.faults, label).toEqual([]);
    expect(r.right, label).toBeLessThanOrEqual(page.viewportSize()!.width);
    expect(r.height, label).toBeGreaterThanOrEqual(minHeight);
    expect(r.smallest, label).toBeGreaterThanOrEqual(12 * scale);
    expect(r.pips, label).toBe(i === 0 ? 3 : 5);
    expect(r.whole, label).toBe(true);
    expect(r.share, label).toBeCloseTo(cards[i].inclusionPercent / 100, 2);
    expect(r.art, label).toBeCloseTo(Math.min(64 * zoom, (r.width - 16) / 3), 0);
    if (r.width < 520) {
      expect(r.stacked, label).toBe(true);
      if (cards[i].isGameChanger) expect(r.badge, label).toBeCloseTo(r.nameTop, 0);
      else expect(r.nameRight, label).toBeCloseTo(r.statsRight, 0);
    }
  }
}

test('community rows keep names and every mana symbol whole at both zoom limits', async ({
  page,
}, info) => {
  test.skip(
    !['se-375', 'desktop-1280'].includes(info.project.name),
    'one touch and one mouse sweep',
  );
  await openCards(page);
  const touch = info.project.use.hasTouch;
  for (const zoom of [0.5, 2]) {
    const button = page.getByTitle(zoom === 2 ? 'Zoom in' : 'Zoom out', { exact: true });
    for (let i = 0; i < (zoom === 2 ? 6 : 2); i++) await button.click();
    await expect(page.locator('.cd-zoom-label')).toHaveText(`${zoom * 100}%`);
    await sweep(page, {
      // At 920 the page has two columns and the list is narrower than at 768.
      widths: touch ? [375, 320, 414, 768] : [920, 1280],
      scales: [1, 2],
      each: async ({ width, scale, where }) => {
        await capture(page, `community-${width}-${scale}-${zoom}`, page.locator(list));
        await checkRows(page, `${where}, zoom ${zoom}`, scale!, zoom, ctlHeight(touch, width));
      },
    });
  }
});

test('the normal desktop row keeps its four columns and height with readable small type', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  await openCards(page);
  const row = page.locator('.cd-card-row').first();
  await capture(page, 'community-desktop', page.locator(list));
  const columns = await row.evaluate((el) =>
    getComputedStyle(el).gridTemplateColumns.split(' ').map(parseFloat),
  );
  expect(columns).toEqual([64, expect.any(Number), 180, 28]);
  expect((await row.boundingBox())!.height).toBeCloseTo(75, 0);
  await checkRows(page, '1280 default', 1, 1, ctlHeight(false, 1280));
});

test('forced colours distinguish the inclusion fill from its track', async ({ page }, info) => {
  test.skip(info.project.use.forcedColors !== 'active');
  await openCards(page);
  const bar = page.locator('.cd-inclusion-bar').nth(1);
  const [track, fill] = await bar.evaluate((el) =>
    [el, el.firstElementChild!].map((part) => getComputedStyle(part).backgroundColor),
  );
  expect(fill).not.toBe('rgba(0, 0, 0, 0)');
  expect(fill).not.toBe(track);
  await capture(page, 'community-forced', page.locator(list));
});
