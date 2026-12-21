import type { Page } from '@playwright/test';
import { capture, expect, fonts, openRoute, routeFixtures, sweep, test } from './support/kit';

// MtgEngine#739: the commander page and its charts drew their small text in
// `rgba(230, 220, 195, 0.3 to 0.55)`, which composites to 2.1 to 4.4:1 on the page, under the
// 4.5:1 WCAG 2.2 AA asks of text below 24 px (18.66 px bold). #722 fixed the same literal on the
// commanders grid. This spec reads the colour the browser really draws for every piece of text,
// every icon and the search placeholder on the page, composites it over what is behind it (each
// layer's fill and opacity, and the hero's blurred art), and holds each to its ratio, in every
// state the page has: full data with the AI recommendations open, the empty page, the failed
// suggestions and the missing commander, with the pointer over each control, and in forced
// colours.

const ID = '0000bbbb-0000-4000-8000-000000000739';
const route = { id: 'commander-detail', path: `/commanders/${ID}`, ready: '.cd-hero' };

/**
 * The hero's art crop. It sits behind the hero's text at 18% opacity, so the lightest art a
 * commander has lifts the page under the back link and the stat labels. A light grey stands for
 * bright art (white-framed or snow art goes lighter still); the page's text is held to 4.5:1
 * over it.
 */
const ART_GREY = 200;
const ART = 'https://cards.scryfall.io/art_crop/front/7/7/hero-art.jpg';
// A 1x1 grey PNG, built once.
const ART_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGPYuHMnAAPHAk8Hx5vjAAAAAElFTkSuQmCC',
  'base64',
);

const card = (name: string, types: string[], manaCost: string, mv: number, gc = false) => ({
  cardId: `c-${name}`,
  oracleId: `o-${name}`,
  name,
  manaCost,
  manaValue: mv,
  cardTypes: types,
  subtypes: [],
  supertypes: [],
  oracleText: '',
  power: null,
  toughness: null,
  startingLoyalty: null,
  keywords: [],
  imageUriSmall: null,
  imageUriNormal: null,
  imageUriLarge: null,
  imageUriNormalBack: null,
  imageUriArtCrop: null,
  colorIdentity: ['G'],
  colors: ['G'],
  flavorText: null,
  artist: null,
  setCode: 'cmm',
  collectorNumber: '1',
  rarity: 'rare',
  legalities: { commander: 'legal' },
  gameChanger: gc,
  prices: { usd: 1, usdFoil: null, usdEtched: null, eur: null },
});

const CARDS = [
  ['Sol Ring', ['Artifact'], '{1}', 1, true],
  ['Rhystic Study', ['Enchantment'], '{2}{U}', 3, true],
  ['Swords to Plowshares', ['Instant'], '{W}', 1, false],
  ['Cultivate', ['Sorcery'], '{2}{G}', 3, false],
  ['Doubling Season', ['Enchantment'], '{4}{G}', 5, false],
  ['Jace, the Mind Sculptor', ['Planeswalker'], '{2}{U}{U}', 4, false],
  ['Eternal Witness', ['Creature'], '{1}{G}{G}', 3, false],
  ['Craterhoof Behemoth', ['Creature'], '{5}{G}{G}{G}', 8, false],
  ['Counterspell', ['Instant'], '{U}{U}', 2, false],
].map(([n, t, m, v, g], i) => ({
  card: card(n as string, t as string[], m as string, v as number, g as boolean),
  deckCount: 1200 - i * 90,
  totalDecks: 1234,
  inclusionPercent: Math.round(((1200 - i * 90) / 1234) * 100),
  isGameChanger: g as boolean,
}));

const PROFILE = {
  oracleId: ID,
  name: "Atraxa, Praetors' Voice",
  imageUri: null,
  imageUriArtCrop: ART,
  colorIdentity: ['W', 'U', 'B', 'G'],
  manaCost: '{G}{W}{U}{B}',
  deckCount: 1234,
  rank: 3,
  oracleText:
    'Flying, vigilance, deathtouch, lifelink\nAt the beginning of your end step, proliferate.',
  topTags: [
    { tag: 'Proliferate', count: 312 },
    { tag: 'Superfriends', count: 188 },
    { tag: 'Counters', count: 97 },
  ],
};

const DECKS = [1, 2, 3, 4].map((b) => ({
  forumPostId: `f000000${b}-0000-4000-8000-000000000739`,
  deckId: `d000000${b}-0000-4000-8000-000000000739`,
  name: `Atraxa Bracket ${b} Counters`,
  description: null,
  authorUsername: `player${b}`,
  publishedAt: `2026-0${b + 1}-1${b}T12:00:00Z`,
  cardCount: 100,
  bracket: b,
  tags: ['Counters', 'Proliferate', 'Superfriends'],
  colorIdentity: ['W', 'U', 'B', 'G'],
}));

const SUGGESTED = (name: string) => ({
  name,
  reason: `${name} proliferates every counter on the table at once, which this commander rewards.`,
  score: 88,
  scryfallId: null,
  card: null,
});
const SUGGESTIONS = {
  latestSet: [SUGGESTED('Evolution Sage')],
  topSynergy: [SUGGESTED('Flux Channeler'), SUGGESTED('Contagion Engine')],
  gameChangers: [SUGGESTED('Doubling Season')],
};

const HISTORY = Array.from({ length: 12 }, (_, i) => ({
  month: `2026-${String(i + 1).padStart(2, '0')}`,
  deckCount: 20 + ((i * 37) % 90),
}));
const SIMILAR = ['Ghave', 'Vorinclex', 'Atraxa, Grand Unifier'].map((name, i) => ({
  oracleId: `0000cccc-0000-4000-8000-00000000073${i}`,
  name,
  imageUri: null,
  imageUriArtCrop: null,
  colorIdentity: ['G', 'W'],
  deckCount: 300 - i * 40,
  sharedCards: 61 - i * 7,
  rank: 10 + i,
}));

interface Data {
  profile?: object | 404;
  cards?: object[];
  decks?: object[];
  suggestions?: object | 500;
  history?: object[];
  similar?: object[];
}

async function serve(page: Page, d: Data = {}) {
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  await page.route(ART, (r) => r.fulfill({ body: ART_PNG, contentType: 'image/png' }));
  const answer = (suffix: string, body: unknown) =>
    page.route(new RegExp(`/api/commanders/${ID}${suffix}(\\?.*)?$`), (r) =>
      body === 404 || body === 500
        ? r.fulfill({ status: body, json: {} })
        : r.fulfill({ json: body }),
    );
  await answer('', d.profile ?? PROFILE);
  await answer('/cards', {
    totalDecks: d.cards ? (d.cards.length ? 1234 : 0) : 1234,
    cards: d.cards ?? CARDS,
  });
  await answer('/decks', d.decks ?? DECKS);
  await answer('/suggestions', d.suggestions ?? SUGGESTIONS);
  await answer('/history', d.history ?? HISTORY);
  await answer('/similar', d.similar ?? SIMILAR);
}

/** One drawn piece of the page: its ink over what is behind it. */
interface Reading {
  what: string;
  text: string;
  ratio: number;
  need: number;
  px: number;
}

/**
 * Every visible text, icon and placeholder under the commander page, read the way the browser
 * draws it. The ink (its alpha, and every ancestor's opacity) is composited over the layers
 * behind it, outermost first; the hero's art is one of those layers for what sits in the hero.
 * Anything drawn over an image the scan cannot read is returned in `unread` instead of being
 * passed.
 */
function readPage(page: Page, art: number, scope = '.commander-detail-page') {
  return page.evaluate(
    ([artGrey, scope]) => {
      const rgba = (css: string) => {
        const m = css.match(/[\d.]+/g)!.map(Number);
        return { c: m.slice(0, 3), a: m.length > 3 ? m[3] : 1 };
      };
      const over = (back: number[], c: number[], a: number) =>
        back.map((v, i) => c[i] * a + v * (1 - a));
      const lum = (rgb: number[]) => {
        const [r, g, b] = rgb.map((v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const ratio = (a: number[], b: number[]) => {
        const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
        return (hi + 0.05) / (lo + 0.05);
      };
      const hero = document.querySelector('.cd-hero');
      const heroBg = document.querySelector('.cd-hero-bg');

      // What can be behind `el`: one colour, or one per colour stop where a layer is a gradient
      // (the text is held to its worst stop). An image the scan cannot read is flagged instead.
      const behind = (el: Element) => {
        const chain: Element[] = [];
        for (let e: Element | null = el; e; e = e.parentElement) chain.unshift(e);
        let backs = [[255, 255, 255]];
        let unread = false;
        for (const e of chain) {
          const s = getComputedStyle(e);
          const { c, a } = rgba(s.backgroundColor);
          backs = backs.map((b) => over(b, c, a));
          if (s.backgroundImage !== 'none' && e !== heroBg) {
            const stops = (s.backgroundImage.match(/rgba?\([^)]*\)/g) ?? []).map(rgba);
            if (!s.backgroundImage.startsWith('linear-gradient') || !stops.length) unread = true;
            else backs = stops.flatMap((st) => backs.map((b) => over(b, st.c, st.a)));
          }
          if (e === hero && heroBg && getComputedStyle(heroBg).backgroundImage !== 'none')
            backs = backs.map((b) =>
              over(b, [artGrey, artGrey, artGrey], parseFloat(getComputedStyle(heroBg).opacity)),
            );
        }
        return { backs, unread };
      };
      const opacityOf = (el: Element) => {
        let o = 1;
        for (let e: Element | null = el; e; e = e.parentElement)
          o *= parseFloat(getComputedStyle(e).opacity);
        return o;
      };
      const visible = (el: Element) => {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
      };
      const name = (el: Element) =>
        el.tagName.toLowerCase() +
        (el.className && typeof el.className === 'string'
          ? '.' + el.className.trim().split(/\s+/).join('.')
          : '');

      const readings: Reading[] = [];
      const unread: string[] = [];
      const take = (el: Element, ink: string, text: string, kind: string, color: string) => {
        const { backs, unread: blocked } = behind(el);
        if (blocked) return void unread.push(`${name(el)} "${text}"`);
        const { c, a } = rgba(color);
        const alpha = a * opacityOf(el);
        if (alpha === 0) return;
        const s = getComputedStyle(el);
        const px = parseFloat(s.fontSize);
        const bold = parseInt(s.fontWeight, 10) >= 700;
        const large = px >= 24 || (px >= 18.66 && bold);
        readings.push({
          what: `${kind} ${name(el)}${ink}`,
          text: text.slice(0, 30),
          ratio: Math.round(Math.min(...backs.map((b) => ratio(over(b, c, alpha), b))) * 100) / 100,
          need: kind === 'icon' ? 3 : large ? 3 : 4.5,
          px,
        });
      };

      for (const el of Array.from(document.querySelectorAll(`${scope}, ${scope} *`))) {
        if (!visible(el)) continue;
        const own = Array.from(el.childNodes)
          .filter((n) => n.nodeType === Node.TEXT_NODE)
          .map((n) => n.textContent!.trim())
          .join(' ')
          .trim();
        if (el.tagName === 'INPUT') {
          const input = el as HTMLInputElement;
          take(el, ' value', input.value || '(empty)', 'text', getComputedStyle(el).color);
          if (input.placeholder)
            take(
              el,
              ' ::placeholder',
              input.placeholder,
              'text',
              getComputedStyle(el, '::placeholder').color,
            );
        } else if (own) {
          take(el, '', own, 'text', getComputedStyle(el).color);
        } else if (el.matches('i.bi')) {
          take(el, '', el.className, 'icon', getComputedStyle(el).color);
        }
      }
      return { readings, unread };
    },
    [art, scope] as const,
  );
}

/** The readings under their ratio, worst first, for a failure message. */
const failing = (rs: Reading[]) =>
  rs
    .filter((r) => r.ratio < r.need)
    .sort((a, b) => a.ratio - b.ratio)
    .map((r) => `${r.ratio}:1 (needs ${r.need}) ${r.what} "${r.text}" ${r.px}px`);

async function holds(page: Page, where: string, least = 5) {
  const { readings, unread } = await readPage(page, ART_GREY);
  expect(readings.length, `${where}: texts and icons read`).toBeGreaterThan(least);
  expect.soft(unread, `${where}: drawn over an image the scan cannot read`).toEqual([]);
  expect.soft(failing(readings), `${where}: ink under its contrast`).toEqual([]);
  return readings;
}

const WIDTHS = (hasTouch: boolean) => (hasTouch ? [320, 375] : [1280]);

test('every text and icon on the commander page and its charts holds its contrast over the real background, 320 to 1280 px, 100% and 200% text', async ({
  page,
  context,
}, info) => {
  await serve(page);
  await openRoute(page, context, route);
  await page.getByRole('button', { name: /Get AI Recommendations/ }).click();
  await expect(page.locator('.suggest-card').first()).toBeVisible();
  await expect(page.locator('.chart-card').first()).toBeVisible();
  await expect(page.locator('.cd-deck-card').first()).toBeVisible();
  // The search clear button only exists while the field has text.
  await page.locator('.deck-search').fill('atraxa');
  await sweep(page, {
    widths: WIDTHS(!!info.project.use.hasTouch),
    scales: [1, 2],
    height: info.project.use.viewport!.height,
    each: async ({ where }) => {
      await holds(page, where);
      for (const part of ['.cd-hero', '.charts-section', '.cd-community-row']) {
        await page.locator(part).scrollIntoViewIfNeeded();
        await page.locator(part).evaluate((e) => e.scrollIntoView({ block: 'start' }));
        await capture(page, `commander-detail-${part.slice(1)}-${where.replace(/\W+/g, '-')}`);
      }
    },
  });
});

test('the history area chart, the ring and the horizontal bars hold their contrast', async ({
  page,
  context,
}) => {
  await serve(page);
  await openRoute(page, context, route);
  await page.locator('.chart-card').first().waitFor();
  // Every chart toggle in turn, so each chart's labels are on screen once.
  const toggles = page.locator('.chart-toggle');
  const n = await toggles.count();
  for (let i = 0; i < n; i++) {
    await toggles.nth(i).click();
    await holds(page, `chart toggle ${i}`);
  }
});

test('hover over a control keeps a visible difference and its contrast', async ({
  page,
  context,
}, info) => {
  test.skip(!!info.project.use.hasTouch, 'a touch device has no hover');
  await serve(page);
  await openRoute(page, context, route);
  await page.locator('.deck-search').fill('a');
  await expect(page.locator('.cd-deck-card').first()).toBeVisible();
  const controls = [
    '.back-link',
    '.cd-type-tab:not(.active)',
    '.cd-sort-btn:not(.active)',
    '.chart-toggle:not(.active)',
    '.deck-chip:not(.active)',
    '.deck-search-clear',
  ];
  for (const sel of controls) {
    const el = page.locator(sel).first();
    await el.scrollIntoViewIfNeeded();
    await page.mouse.move(0, 0);
    const look = () =>
      el.evaluate((e) => {
        const s = getComputedStyle(e);
        return { color: s.color, background: s.backgroundColor, border: s.borderTopColor };
      });
    const rest = await look();
    await el.hover();
    await page.waitForTimeout(400);
    const hover = await look();
    expect(hover, `${sel}: hover looks like rest`).not.toEqual(rest);
    await el.evaluate((e) => e.setAttribute('data-probe', ''));
    const { readings: own } = await readPage(page, ART_GREY, '[data-probe]');
    await el.evaluate((e) => e.removeAttribute('data-probe'));
    expect(own.length, `${sel}: read while hovered`).toBeGreaterThan(0);
    expect(failing(own), `${sel}: contrast while hovered`).toEqual([]);
  }
});

test('the empty page, the failed suggestions and the missing commander hold their contrast', async ({
  page,
  context,
}) => {
  await serve(page, {
    cards: [],
    decks: [],
    history: [],
    similar: [],
    suggestions: 500,
  });
  await openRoute(page, context, route);
  await expect(page.locator('.cd-cards-empty').first()).toBeVisible();
  await page.getByRole('button', { name: /Get AI Recommendations/ }).click();
  await expect(page.locator('.suggest-error')).toBeVisible();
  await holds(page, 'empty page and failed suggestions');
});

test('the missing-commander message holds its contrast', async ({ page, context }) => {
  await serve(page, { profile: 404 });
  await openRoute(page, context, { ...route, ready: '.cd-error' });
  await holds(page, 'missing commander', 0);
});

test('forced colours still draw every text and icon at its contrast', async ({ page, context }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await serve(page);
  await openRoute(page, context, route);
  await page.getByRole('button', { name: /Get AI Recommendations/ }).click();
  await expect(page.locator('.suggest-card').first()).toBeVisible();
  const { readings } = await readPage(page, ART_GREY);
  expect(readings.length).toBeGreaterThan(5);
  expect(failing(readings), 'forced colours: ink under its contrast').toEqual([]);
});
