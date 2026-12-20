import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { openRoute } from './support/open-route';

// The forum post page draws every colour from a token and keeps one left edge for its header,
// board tabs, filter bar and columns (MtgEngine#511, #512). Claims read the page's own tokens
// through a probe, never a typed hex.

const FORUM_POST = 'f0000000-0000-4000-8000-000000000001';
const json = (body: string) => ({ contentType: 'application/json', body });
const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name), 'utf8');

/** A published deck with a sideboard, so the board tabs render. */
function forumPost(): string {
  const deck = JSON.parse(fixture('deck-detail.json')) as {
    cards: { board: string; [k: string]: unknown }[];
  };
  const main = deck.cards.slice(0, 3).map((c) => ({ ...c, board: 'main' }));
  const side = deck.cards.slice(0, 1).map((c) => ({ ...c, id: `${c['id']}-side`, board: 'side' }));
  return JSON.stringify({
    id: FORUM_POST,
    deckId: 'd0000000-0000-4000-8000-000000000101',
    authorUsername: 'stax-enjoyer',
    deckName: 'Orb and Chill',
    deckCoverUri: null,
    deckFormat: 'commander',
    commanderOracleId: null,
    commanderImageUri: null,
    commanderName: null,
    description: 'Prison that actually wins.',
    colorIdentity: ['W', 'U'],
    publishedAt: '2026-06-12T18:00:00Z',
    updatedAt: '2026-06-12T18:00:00Z',
    cards: [...main, ...side],
    comments: [],
  });
}

async function openPost(page: Page, context: Parameters<typeof openRoute>[1]) {
  await page.route(`**/api/forum/${FORUM_POST}*`, (r) => r.fulfill(json(forumPost())));
  await page.route('**/api/preferences', (r) => r.fulfill(json('{}')));
  return openRoute(page, context, {
    id: 'forum-post',
    path: `/forum/${FORUM_POST}`,
    ready: '.copy-deck-btn',
    signedIn: true,
  });
}

/** The left edge of the first box each selector matches, as the page lays it out. */
async function leftEdges(page: Page, selectors: string[]): Promise<Record<string, number>> {
  return page.evaluate(
    (sels) =>
      Object.fromEntries(
        sels.map((s) => [s, Math.round(document.querySelector(s)!.getBoundingClientRect().left)]),
      ),
    selectors,
  );
}

const EDGES = [
  '.back-btn',
  '.copy-deck-btn',
  '.header-title',
  '.board-tabs',
  'app-card-grid-filters',
  '.card-list-section',
];

test.describe('one left edge', () => {
  test.beforeEach(async ({ page }, info) => {
    test.skip(
      !['se-375', 'desktop-1280', 'desktop-1920'].includes(info.project.name),
      'a phone, the 1280 desktop where the header was 40 px in, and the centred 1920 desktop',
    );
    await page.route('**/api/preferences', (r) => r.fulfill(json('{}')));
  });

  test('the header, board tabs, filter bar and columns start at one x', async ({
    page,
    context,
  }) => {
    await openPost(page, context);
    const edges = await leftEdges(page, EDGES);
    expect(new Set(Object.values(edges)).size, JSON.stringify(edges)).toBe(1);
  });

  test('they still share one x at 900 px, where the page is full width', async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'one desktop is enough for the odd width');
    await page.setViewportSize({ width: 900, height: 800 });
    await openPost(page, context);
    const edges = await leftEdges(page, EDGES);
    expect(new Set(Object.values(edges)).size, JSON.stringify(edges)).toBe(1);
  });
});

// CI draws the system font as DejaVu Sans, about 18% wider than Segoe UI: the edges must hold
// and nothing may push the page sideways at the 320 px floor in that face.
test('at 320 px in DejaVu Sans the edges hold and the page does not scroll sideways', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375', 'a phone width');
  await page.setViewportSize({ width: 320, height: 568 });
  await openPost(page, context);
  await page.evaluate(async () => {
    document.documentElement.style.setProperty('--font-body', "'DejaVu Sans'");
    document.documentElement.style.setProperty('--font-display', "'DejaVu Sans'");
    await document.fonts.ready;
  });
  const edges = await leftEdges(page, EDGES);
  expect(new Set(Object.values(edges)).size, JSON.stringify(edges)).toBe(1);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow, 'page overflow').toBeLessThanOrEqual(0);
});

test('the sheet draws no colour from a hex or rgb literal, nor mixes one', ({}, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'reads a file, not a screen: once is enough');
  const source = readFileSync(
    join(__dirname, '../src/app/forum/forum-detail/forum-detail.component.scss'),
    'utf8',
  );
  // Comments name old values to explain a choice; only code counts.
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const literals = code
    .split('\n')
    .map((text, i) => ({ line: i + 1, text: text.trim() }))
    .filter(({ text }) => /#[0-9a-fA-F]{3,8}\b|\brgba?\(/.test(text));
  expect(literals, 'lines that still carry a colour literal').toEqual([]);
  // A packaged build runs in the phone's WebKit, and iOS before 16.2 drops a color-mix()
  // declaration whole (the header lost its scrim): translucent steps come from tokens.
  const mixes = code
    .split('\n')
    .map((text, i) => ({ line: i + 1, text: text.trim() }))
    .filter(({ text }) => /\bcolor-mix\(/.test(text));
  expect(mixes, 'lines that mix a colour iOS 15 cannot paint').toEqual([]);
});

/** Resolves a token to the colour the browser paints it as, through a probe. */
const token = (page: Page, name: string): Promise<string> =>
  page.evaluate((n) => {
    const probe = document.createElement('i');
    probe.style.color = `var(${n})`;
    document.body.append(probe);
    const c = getComputedStyle(probe).color;
    probe.remove();
    return c;
  }, name);

test.describe('board switch', () => {
  test.beforeEach(async ({}, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'one width');
  });

  /** The thumb's box and fill, and the pressed option's box and ink. */
  const switchState = (page: Page) =>
    page.locator('.board-tabs').evaluate((group) => {
      const box = (n: Element) => {
        const r = n.getBoundingClientRect();
        return [r.left, r.top, r.width, r.height].map(Math.round);
      };
      const thumb = group.querySelector('.ctl-seg-thumb')!;
      const on = group.querySelector('[aria-pressed="true"]')!;
      return {
        thumb: box(thumb),
        thumbFill: getComputedStyle(thumb).backgroundColor,
        on: box(on),
        onLabel: on.textContent!.trim(),
        ink: getComputedStyle(on).color,
      };
    });

  test('is the shared segmented control: the accent thumb sits under the board on show', async ({
    page,
    context,
  }) => {
    await openPost(page, context);
    const accent = await token(page, '--accent');
    const onAccent = await token(page, '--on-accent');
    const first = await switchState(page);
    expect(first.onLabel).toMatch(/^Mainboard/);
    expect(first).toMatchObject({ thumbFill: accent, ink: onAccent, thumb: first.on });

    await page.getByRole('button', { name: /^Sideboard/ }).click();
    await expect(page.getByRole('button', { name: /^Mainboard/ })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await page.waitForTimeout(400); // the thumb's 220 ms slide
    const second = await switchState(page);
    expect(second.onLabel).toMatch(/^Sideboard/);
    expect(second).toMatchObject({ thumbFill: accent, ink: onAccent, thumb: second.on });
  });
});

/** sRGB relative luminance of a CSS colour string the browser has resolved. */
function luminance(css: string): number {
  const nums = (css.match(/-?[\d.]+/g) ?? []).map(Number);
  const [r, g, b] = css.startsWith('color(')
    ? nums.slice(0, 3).map((v) => v * 255)
    : nums.slice(0, 3);
  const lin = [r, g, b].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

const contrast = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test.describe('text on the panels', () => {
  test.beforeEach(async ({}, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'one width');
  });

  test('the card rows and the description read at 4.5:1', async ({ page, context }) => {
    await openPost(page, context);
    const panel = await page
      .locator('.card-list-section')
      .evaluate((n) => getComputedStyle(n).backgroundColor);
    const row = await page
      .locator('.card-row')
      .first()
      .evaluate((n) => getComputedStyle(n).color);
    expect(contrast(row, panel), 'card row on its panel').toBeGreaterThanOrEqual(4.5);
    const shell = await token(page, '--bg-surface');
    const desc = await page.locator('.header-desc').evaluate((n) => getComputedStyle(n).color);
    expect(contrast(desc, shell), 'description on the header').toBeGreaterThanOrEqual(4.5);
  });
});
