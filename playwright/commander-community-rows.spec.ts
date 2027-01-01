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
const totalDecks = 1234;
const cards = [
  ['Kitchen Finks', '{1}{G/W}{G/W}'],
  ['Noble Hierarch', '{G}'],
  ["The World Tree's Eternal Guardian", hybrid],
  ['Asmoranomardicadaistinaculdacar', hybrid],
  ['Reaper King', '{2/W}{2/U}{2/B}{2/R}{2/G}'],
].map(([name, manaCost], i) => ({
  card: {
    ...COMMANDER_PAGE.cards.cards[i].card,
    name,
    manaCost,
    cardTypes: ['Creature'],
    imageUriArtCrop: i === 0 ? COMMANDER_PAGE.profile.imageUriArtCrop : null,
  },
  deckCount: [1234, 1038, 518, 25, 9][i],
  totalDecks,
  inclusionPercent: [100, 84.1, 42, 2, 0.7][i],
  isGameChanger: i < 3,
}));

async function openCards(page: Page, entries = cards) {
  await routeFixtures(page);
  await routeCommanderPage(page, { cards: { totalDecks, cards: entries } });
  await openRoute(page, page.context(), { ...COMMANDER_ROUTE, ready: list });
  await expect(page.locator(`${list} a .cd-card-name`)).toHaveText(cards.map((c) => c.card.name));
  await expect(page.locator('.cd-card-art .bi-image')).toHaveCount(4);
  await expect(page.locator('.cd-inclusion-pct')).toHaveText(
    entries.map((c) => `${c.inclusionPercent}%`),
  );
  await expect(page.locator('.cd-deck-count')).toHaveText(
    cards.map(
      (c) => `${c.deckCount.toLocaleString('en-US')}/${totalDecks.toLocaleString('en-US')}`,
    ),
  );
  await expect(page.locator('.cd-card-row').first()).toHaveAccessibleName(
    /Kitchen Finks.*Creature.*1 generic, green or white, green or white.*100%.*1,234\/1,234.*Game Changer$/,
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
      const track = box('.cd-inclusion-bar');
      // Measure the ink's alignment even if the column boxes are equal but left-aligned.
      const textBox = (selector: string) => {
        const range = document.createRange();
        range.selectNodeContents(link.querySelector(selector)!);
        return range.getBoundingClientRect();
      };
      const pct = textBox('.cd-inclusion-pct');
      const count = textBox('.cd-deck-count');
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
        nameLeft: name.left,
        nameRight: name.right,
        statsRight: stats.right,
        stacked: stats.top >= mana.bottom && stats.left === name.left && mana.top >= name.bottom,
        trackLeft: track.left,
        trackRight: track.right,
        trackWidth: track.width,
        pctRight: pct.right,
        countRight: count.right,
        countBelow: count.top >= pct.bottom,
        pctBesideTrack: pct.top <= track.top && pct.bottom >= track.bottom,
        share: box('.cd-inclusion-fill').width / track.width,
      };
    }),
  );
  expect(rows, where).toHaveLength(cards.length);
  const viewport = page.viewportSize()!.width;
  for (const [i, r] of rows.entries()) {
    const label = `${where} ${cards[i].card.name}`;
    expect(r.faults, label).toEqual([]);
    expect(r.right, label).toBeLessThanOrEqual(viewport);
    expect(r.height, label).toBeGreaterThanOrEqual(minHeight);
    expect(r.smallest, label).toBeGreaterThanOrEqual(Number((12 * scale).toFixed(1)));
    expect(r.pips, label).toBe(cards[i].card.manaCost.split('{').length - 1);
    expect(r.whole, label).toBe(true);
    expect(r.share, label).toBeCloseTo(cards[i].inclusionPercent / 100, 2);
    expect(r.trackLeft, label).toBeCloseTo(rows[0].trackLeft, 1);
    expect(r.trackRight, label).toBeCloseTo(rows[0].trackRight, 1);
    expect(r.trackWidth, label).toBeGreaterThanOrEqual(80);
    expect(r.pctRight, label).toBeCloseTo(rows[0].pctRight, 0);
    expect(r.countRight, label).toBeCloseTo(r.statsRight, 0);
    expect(r.countBelow, label).toBe(rows[0].countBelow);
    expect(r.art, label).toBeCloseTo(Math.min(64 * zoom, (r.width - 16) / 3), 0);
    if (r.width < 520) {
      expect(r.trackLeft, label).toBeCloseTo(r.nameLeft, 0);
      if (zoom === 1 && viewport === 375) {
        expect(r.pctBesideTrack, label).toBe(true);
        if (scale === 1) expect(r.countBelow, label).toBe(false);
        if (scale === 2) expect(r.countBelow, label).toBe(true);
      }
      if (viewport === 320 && scale === 2) expect(r.countBelow, label).toBe(true);
      if (viewport === 920) expect(r.countBelow, label).toBe(false);
      expect(r.stacked, label).toBe(true);
      if (cards[i].isGameChanger) expect(r.badge, label).toBeCloseTo(r.nameTop, 0);
      else expect(r.nameRight, label).toBeCloseTo(r.statsRight, 0);
    } else {
      expect(r.trackWidth, label).toBe(80);
      expect(r.countBelow, label).toBe(true);
    }
  }
}

test('community rows align inclusion bars and figures and keep names and mana whole across zooms', async ({
  page,
}, info) => {
  test.skip(
    !['se-375', 'desktop-1280'].includes(info.project.name),
    'one touch and one mouse sweep',
  );
  await openCards(page);
  const touch = info.project.use.hasTouch;
  for (const zoom of [1, 0.5, 2]) {
    if (zoom !== 1) {
      const button = page.getByTitle(zoom === 2 ? 'Zoom in' : 'Zoom out', { exact: true });
      for (let i = 0; i < (zoom === 2 ? 6 : 2); i++) await button.click();
    }
    await expect(page.locator('.cd-zoom-label')).toHaveText(`${zoom * 100}%`);
    await sweep(page, {
      // At 920 the page has two columns and the list is narrower than at 768.
      widths: touch ? [375, 320, 414, 768] : [920, 1280],
      scales: [1, 1.6, 2],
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
  // The original desktop capture has only whole percentages.
  await openCards(
    page,
    cards.map((c) => ({ ...c, inclusionPercent: Math.round(c.inclusionPercent) })),
  );
  const row = page.locator('.cd-card-row').first();
  await capture(page, 'community-desktop', page.locator(list));
  const columns = await row.evaluate((el) =>
    getComputedStyle(el).gridTemplateColumns.split(' ').map(parseFloat),
  );
  expect(columns).toEqual([64, expect.any(Number), 180, 28]);
  expect((await row.boundingBox())!.height).toBeCloseTo(75, 0);
  const spacing = await row.evaluate((el) => {
    const pct = document.createRange();
    pct.selectNodeContents(el.querySelector('.cd-inclusion-pct')!);
    return {
      afterBar:
        el.querySelector('.cd-card-stats')!.getBoundingClientRect().right -
        el.querySelector('.cd-inclusion-bar')!.getBoundingClientRect().right,
      fullPercent: pct.getBoundingClientRect().width,
    };
  });
  expect(spacing.afterBar).toBeCloseTo(7 + Math.max(38, spacing.fullPercent), 0);
});

test('forced colours distinguish the inclusion fill from its track', async ({ page }, info) => {
  test.skip(info.project.use.forcedColors !== 'active');
  await openCards(page);
  const bar = page.locator('.cd-inclusion-bar').nth(1);
  const drawn = await bar.evaluate((el) => {
    const text = document.createElement('i');
    text.style.color = 'CanvasText';
    el.append(text);
    const ink = getComputedStyle(text).color;
    text.remove();
    const track = getComputedStyle(el);
    return {
      fill: getComputedStyle(el.firstElementChild!).backgroundColor === ink,
      edge: track.outlineStyle === 'solid' && track.outlineColor === ink,
      open: track.backgroundColor !== ink,
    };
  });
  expect(drawn).toEqual({ fill: true, edge: true, open: true });
  await capture(page, 'community-forced', page.locator(list));
});
