import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { noUnansweredApi, openRoute } from './support/open-route';

// The forum post page's own buttons wear the control system (MtgEngine#500). After #469 the
// board tabs drew the control label while "Copy to My Decks" and the back link kept a 12 px,
// 700, tracked display-face label of their own, so one screen showed three button styles.
// Every claim reads the tokens in the page, never a typed number. Phone claims run on se-375,
// mouse claims on desktop-1280.

const FORUM_POST = 'f0000000-0000-4000-8000-000000000001';
const json = (body: string) => ({ contentType: 'application/json', body });
const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name), 'utf8');

/** A published deck with a sideboard. `author` is who wrote the post; the viewer is the fixture user. */
function forumPost(author: string): string {
  const deck = JSON.parse(fixture('deck-detail.json')) as {
    cards: { board: string; [k: string]: unknown }[];
  };
  const main = deck.cards.slice(0, 3).map((c) => ({ ...c, board: 'main' }));
  const side = deck.cards.slice(0, 1).map((c) => ({ ...c, id: `${c['id']}-side`, board: 'side' }));
  return JSON.stringify({
    id: FORUM_POST,
    deckId: 'd0000000-0000-4000-8000-000000000101',
    authorUsername: author,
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

async function openPost(page: Page, context: Parameters<typeof openRoute>[1], author: string) {
  await page.route(`**/api/forum/${FORUM_POST}*`, (r) => r.fulfill(json(forumPost(author))));
  const api = await openRoute(page, context, {
    id: 'forum-post',
    path: `/forum/${FORUM_POST}`,
    ready: '.copy-deck-btn',
    signedIn: true,
  });
  return api;
}

interface Look {
  family: string;
  size: string;
  weight: string;
  transform: string;
  tracking: string;
  height: number;
  background: string;
  color: string;
}

const lookOf = (el: Locator): Promise<Look> =>
  el.evaluate((n) => {
    const s = getComputedStyle(n);
    return {
      family: s.fontFamily,
      size: s.fontSize,
      weight: s.fontWeight,
      transform: s.textTransform,
      tracking: s.letterSpacing,
      height: n.getBoundingClientRect().height,
      background: s.backgroundColor,
      color: s.color,
    };
  });

/** What `ctl-button` draws, resolved from the page's tokens through a probe. */
function control(page: Page): Promise<Look & { accent: string; onAccent: string }> {
  return page.evaluate(() => {
    const probe = document.createElement('button');
    probe.style.cssText =
      'font-family: var(--font-body); font-size: calc(var(--ctl-font-size) * var(--text-scale, 1));' +
      'font-weight: var(--ctl-font-weight); text-transform: none; letter-spacing: normal;' +
      'min-height: var(--ctl-h); background: var(--accent); color: var(--on-accent);';
    document.body.append(probe);
    const s = getComputedStyle(probe);
    const look = {
      family: s.fontFamily,
      size: s.fontSize,
      weight: s.fontWeight,
      transform: s.textTransform,
      tracking: s.letterSpacing,
      height: parseFloat(getComputedStyle(probe).minHeight),
      background: s.backgroundColor,
      color: s.color,
      accent: s.backgroundColor,
      onAccent: s.color,
    };
    probe.remove();
    return look;
  });
}

const labelOnly = ({ family, size, weight, transform, tracking }: Look) => ({
  family,
  size,
  weight,
  transform,
  tracking,
});

test.beforeEach(async ({ page }, info) => {
  test.skip(
    !['se-375', 'desktop-1280'].includes(info.project.name),
    'one phone and one mouse width',
  );
  await page.route('**/api/preferences', (r) => r.fulfill(json('{}')));
});

test('Copy to My Decks is the primary control: its label, accent fill and height', async ({
  page,
  context,
}, info) => {
  const api = await openPost(page, context, 'stax-enjoyer');
  const want = await control(page);
  const copy = await lookOf(page.getByRole('button', { name: /Copy to My Decks/ }));
  expect(labelOnly(copy)).toEqual(labelOnly(want));
  expect(copy.background, 'accent fill').toBe(want.accent);
  expect(copy.color, 'on-accent label').toBe(want.onAccent);
  expect(copy.height, 'control height').toBe(info.project.name === 'se-375' ? 44 : 36);
  noUnansweredApi(api);
});

// The frame dims a disabled control to 0.4. While a copy runs the button is disabled and its
// label is the only status, so it must stay whole: dimmed, the white label on the accent fill
// measured about 2.3:1.
test('Copy to My Decks keeps its fill and label undimmed while the copy runs', async ({
  page,
  context,
}) => {
  await page.route('**/api/decks', (r) =>
    r.request().method() === 'POST' ? undefined : r.fallback(),
  );
  const api = await openPost(page, context, 'stax-enjoyer');
  const copy = page.locator('.copy-deck-btn');
  await copy.click();
  await expect(copy).toBeDisabled();
  await expect(copy).toContainText('Copying');
  expect(await copy.evaluate((n) => getComputedStyle(n).opacity)).toBe('1');
  noUnansweredApi(api);
});

test('the back link draws the control label at the control height', async ({
  page,
  context,
}, info) => {
  await openPost(page, context, 'stax-enjoyer');
  const want = await control(page);
  const back = await lookOf(page.getByRole('link', { name: /Community Decks/ }));
  expect(labelOnly(back)).toEqual(labelOnly(want));
  expect(back.height, 'control height').toBe(info.project.name === 'se-375' ? 44 : 36);
});

test('the author sees Delete Post in the same label as the other buttons', async ({
  page,
  context,
}) => {
  await openPost(page, context, 'fixture-planeswalker');
  const want = labelOnly(await control(page));
  for (const name of [/Copy to My Decks/, /Delete Post/]) {
    const button = page.getByRole('button', { name });
    await expect(button, `${name}`).toBeVisible();
    expect(labelOnly(await lookOf(button)), `${name}`).toEqual(want);
  }
});

// The destructive action wears the shared danger variant (--red-accent fill, on-accent label),
// read from the page's tokens, so it is set apart from the accent-filled primary beside it.
test('Delete Post wears the shared danger variant', async ({ page, context }) => {
  await openPost(page, context, 'fixture-planeswalker');
  const want = await page.evaluate(() => {
    const probe = document.createElement('button');
    probe.style.cssText = 'background: var(--red-accent); color: var(--on-accent);';
    document.body.append(probe);
    const s = getComputedStyle(probe);
    const look = { background: s.backgroundColor, color: s.color };
    probe.remove();
    return look;
  });
  const del = await lookOf(page.getByRole('button', { name: /Delete Post/ }));
  expect({ background: del.background, color: del.color }).toEqual(want);
});

// Hover is a mouse state: it fills with the darker danger token and keeps the label.
test('Delete Post darkens on hover with a mouse', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'hover needs a mouse');
  await openPost(page, context, 'fixture-planeswalker');
  const hoverFill = await page.evaluate(() => {
    const probe = document.createElement('button');
    probe.style.cssText = 'background: var(--red-accent-hover);';
    document.body.append(probe);
    const fill = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return fill;
  });
  const del = page.getByRole('button', { name: /Delete Post/ });
  const rest = await lookOf(del);
  await del.hover();
  await expect.poll(async () => (await lookOf(del)).background).toBe(hoverFill);
  expect(hoverFill, 'hover differs from rest').not.toBe(rest.background);
  expect((await lookOf(del)).color, 'label stays on-accent').toBe(rest.color);
});

test('every button on the page shares one label style, tabs included', async ({
  page,
  context,
}) => {
  await openPost(page, context, 'fixture-planeswalker');
  const want = labelOnly(await control(page));
  const all = page.locator('.board-tab, .copy-deck-btn, .delete-post-btn, a.back-btn');
  expect(await all.count(), 'two tabs, copy, delete, back').toBe(5);
  for (let i = 0; i < 5; i++) {
    expect(labelOnly(await lookOf(all.nth(i))), `button ${i}`).toEqual(want);
  }
});

test('hover keeps the primary fill and keyboard focus draws the ring', async ({
  page,
  context,
}, info) => {
  await openPost(page, context, 'stax-enjoyer');
  const copy = page.getByRole('button', { name: /Copy to My Decks/ });
  if (info.project.name === 'desktop-1280') {
    const hover = await page.evaluate(() => {
      const probe = document.createElement('div');
      probe.style.background = 'var(--accent-hover)';
      document.body.append(probe);
      const c = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return c;
    });
    await copy.hover();
    // The fill fades in over --dur-hover, so wait for it to land.
    await expect.poll(async () => (await lookOf(copy)).background, 'hover fill').toBe(hover);
  }
  await copy.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(copy).toBeFocused();
  const ring = await copy.evaluate((n) => {
    const s = getComputedStyle(n);
    return { style: s.outlineStyle, width: s.outlineWidth };
  });
  expect(ring).toEqual({ style: 'solid', width: '2px' });
});

// The sentence-case label is 14 px on a phone and CI draws it in DejaVu Sans, about 18% wider
// than Segoe UI, so the two labels are checked whole at the 320 px floor in that face.
test.describe('at 320 px in DejaVu Sans', () => {
  test.beforeEach(async ({ page }, info) => {
    test.skip(info.project.name !== 'se-375', 'a phone width');
    await page.setViewportSize({ width: 320, height: 568 });
  });

  test('Copy to My Decks and the back link keep their label on one line', async ({
    page,
    context,
  }) => {
    await openPost(page, context, 'fixture-planeswalker');
    await page.evaluate(async () => {
      document.documentElement.style.setProperty('--font-body', "'DejaVu Sans'");
      await document.fonts.ready;
    });
    const lines = (el: Locator): Promise<number> =>
      el.evaluate((n) => {
        // The label's own text only: a glyph beside it sits at a different height.
        const tops = new Set<number>();
        const walker = document.createTreeWalker(n, NodeFilter.SHOW_TEXT);
        for (let t = walker.nextNode(); t; t = walker.nextNode()) {
          if (!t.textContent?.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(t);
          for (const r of Array.from(range.getClientRects())) {
            if (r.width > 0) tops.add(Math.round(r.top));
          }
        }
        return tops.size;
      });
    for (const el of [
      page.getByRole('button', { name: /Copy to My Decks/ }),
      page.getByRole('link', { name: /Community Decks/ }),
      page.getByRole('button', { name: /Delete Post/ }),
    ]) {
      expect(await lines(el), await el.innerText()).toBe(1);
    }
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow, 'page overflow').toBeLessThanOrEqual(0);
  });
});
