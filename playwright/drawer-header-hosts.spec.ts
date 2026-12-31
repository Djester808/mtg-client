import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { DECK_READY, openDeckDrawer, type DeckDrawerName } from './support/deck-page';
import { fonts, textScale } from './support/kit';
import { noUnansweredApi, openRoute } from './support/open-route';
import { settle } from './support/settle';
import { resize } from './support/sweep';

// The four sheets that wear the shared drawer header and had no spec of their own: the keyword
// sheet, the tile quantity sheet, the seat sheet and its backdrop picker (MtgEngine#566).
// MtgEngine#547 made `drawer-header` a size container, and a size container takes no width
// from its own content, so a host that sizes to its content could collapse the header and
// squeeze the title and the close button. Measured in the real page at the narrowest phone and
// at desktop, with the text setting at 100 % and 200 % and the wider face CI draws.

const DECK = 'd0000000-0000-4000-8000-000000000103';
const BINDER = 'c0000000-0000-4000-8000-000000000001';
const LONG_NAME = 'Kodama of the East Tree, Sacred Grove Warden of the Moonlit Hollow';
const json = (body: unknown) => ({ contentType: 'application/json', body: JSON.stringify(body) });

interface Host {
  name: string;
  header: string;
  title: string;
  close: string;
  /** The smallest title size at 100 % text; body text unless the title is a control. */
  floor?: number;
  /** Opens the sheet and returns the API ledger of the page it opened on. */
  open: (page: Page, context: BrowserContext) => ReturnType<typeof openRoute>;
}

const LIFE_COUNTER = { id: 'life-counter', path: '/tools/life-counter', ready: '.setup' };

/** A game started and the first seat's options open, on the Seat tab where the backdrop lives. */
async function openSeatSheet(page: Page, context: BrowserContext) {
  const api = await openRoute(page, context, LIFE_COUNTER);
  await page.locator('.setup .primary-btn').click();
  await page.locator('.seat-menu').first().click();
  await expect(page.locator('.sheet-title')).toBeVisible();
  return api;
}

const HOSTS: Host[] = [
  {
    name: 'keyword sheet',
    header: '.kws-header',
    title: '.kws-title',
    close: '.kws-close',
    open: async (page, context) => {
      await page.route('**/api/rules/keywords/*', (r) =>
        r.fulfill(
          json({
            name: 'Partner with',
            category: 'Keyword Ability',
            ruleRef: '702.124',
            definition: 'A named pair of cards that can lead one deck.',
            rules: [],
          }),
        ),
      );
      const api = await openRoute(page, context, { id: 'home', path: '/', ready: 'app-home' });
      // What card text renders for a keyword: the sheet listens for a click on this link.
      await page.evaluate(() => {
        const link = document.createElement('a');
        link.className = 'kw-link';
        link.href = '/kb?kw=Partner%20with';
        document.body.append(link);
        link.click();
      });
      await expect(page.locator('.kws-title')).toHaveText('Partner with');
      return api;
    },
  },
  {
    name: 'tile quantity sheet',
    header: '.qty-sheet-header',
    title: '.qty-sheet-title',
    close: '.qty-sheet-close',
    open: async (page, context) => {
      const fixture = readFileSync(join(__dirname, 'fixtures', 'collection-detail.json'), 'utf8');
      // The one thing saying which card the buttons change is this title, so give it the
      // longest name a card has to wrap.
      await page.route(`**/api/collections/${BINDER}/query`, (r) =>
        r.fulfill({
          contentType: 'application/json',
          body: fixture.replace('Acorn Stash', LONG_NAME),
        }),
      );
      await page.route('**/api/preferences', (r) => r.fulfill(json({})));
      await page.route('**/api/collections/*/filter-choices', (r) =>
        r.fulfill(json({ types: ['Creature'], tags: [] })),
      );
      await page.route('**/api/cards/*/printings', (r) => r.fulfill(json([])));
      const api = await openRoute(page, context, {
        id: 'collection-detail',
        path: `/collection/${BINDER}`,
        ready: '.card-wrap',
        signedIn: true,
      });
      // A finger on the art. The page reads the pointer type, so say it directly: the same
      // sheet then opens at desktop width as well, where a mouse would open the card instead.
      await page
        .locator('.ct-art')
        .first()
        .evaluate((art) =>
          art.dispatchEvent(new PointerEvent('click', { pointerType: 'touch', bubbles: true })),
        );
      await expect(page.locator('.qty-sheet-title')).toContainText('Kodama');
      return api;
    },
  },
  {
    name: 'seat sheet',
    header: '.sheet-header',
    title: '.sheet-title',
    close: '.sheet-close',
    open: openSeatSheet,
  },
  {
    name: 'backdrop picker',
    header: '.picker-header',
    title: '.picker-title',
    close: '.picker-close',
    open: async (page, context) => {
      const api = await openSeatSheet(page, context);
      await page.locator('.sheet-tab', { hasText: 'Seat' }).click();
      await page.locator('.art-text .link-btn').click();
      await expect(page.locator('.picker-title')).toBeVisible();
      return api;
    },
  },
  // The deck page's drawers (MtgEngine#584): all wear drawer-title, so all owe it the floor.
  tabbedPanel('stats drawer', 'stats'),
  tabbedPanel('commander drawer', 'commander'),
  tabbedPanel('mana drawer', 'mana'),
  deckDrawer('suggestions drawer', 'suggest', 'sugg'),
  deckDrawer('refine drawer', 'refine', 'rf'),
  deckDrawer('add cards drawer', 'add', 'panel'),
];

/**
 * The shared panel (MtgEngine#1158): its chosen tab is its visible title, at the control label
 * size, which is 13 px with a mouse and 14 px with a finger.
 */
function tabbedPanel(name: string, drawer: DeckDrawerName): Host {
  return {
    ...deckDrawer(name, drawer, 'side-panel'),
    title: '.side-panel [role=tab][aria-selected=true]',
    floor: 13,
  };
}

/**
 * A drawer opened from the deck page's header. `prefix` names its header, title and close
 * (`.<prefix>-header`, `-title`, `-close`).
 */
function deckDrawer(name: string, drawer: DeckDrawerName, prefix: string): Host {
  return {
    name,
    header: `.${prefix}-header`,
    title: `.${prefix}-title`,
    close: `.${prefix}-close`,
    open: async (page, context) => {
      await page.route(`**/api/decks/${DECK}`, (r) => r.fulfill(json(commanderDeck())));
      await page.route('**/api/collections/owned-oracle-ids', (r) => r.fulfill(json([])));
      await page.route('**/api/preferences', (r) => r.fulfill(json({})));
      await page.route('**/api/cards/by-name*', (r) => r.fulfill({ status: 404, body: '' }));
      const api = await openRoute(page, context, {
        id: 'deck-drawer',
        path: `/deck/${DECK}`,
        ready: DECK_READY,
        signedIn: true,
      });
      await openDeckDrawer(page, drawer);
      await expect(page.locator(`.${prefix}-close:visible`).first()).toBeVisible();
      return api;
    },
  };
}

/** A commander deck, so the commander drawer has a tab to open on. */
function commanderDeck() {
  const base = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'deck-detail.json'), 'utf8'));
  const [first] = base.cards;
  return {
    ...base,
    id: DECK,
    format: 'commander',
    commanderOracleId: first.oracleId,
    cards: [first],
  };
}

/** The header against the box it sits in, its title against the header, its close button against the screen. */
async function measure(page: Page, host: Host) {
  const sel = { header: host.header, title: host.title, close: host.close };
  return page.evaluate((s) => {
    const header = document.querySelector<HTMLElement>(s.header)!;
    const title = document.querySelector<HTMLElement>(s.title)!;
    const close = document.querySelector<HTMLElement>(s.close)!;
    const h = header.getBoundingClientRect();
    const t = title.getBoundingClientRect();
    const c = close.getBoundingClientRect();
    /** Words of the title drawn on more than one line: a break inside a word, not between words. */
    function brokenWords(el: HTMLElement): string[] {
      const broken: string[] = [];
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (const m of node.textContent!.matchAll(/\S+/g)) {
          const range = document.createRange();
          range.setStart(node, m.index!);
          range.setEnd(node, m.index! + m[0].length);
          const tops = new Set(Array.from(range.getClientRects()).map((r) => Math.round(r.top)));
          if (tops.size > 1) broken.push(m[0]);
        }
      }
      return broken;
    }
    /**
     * The shown glyph against the title's first word: whether it sits on a line without that
     * word (an icon orphaned on a line of its own), and the space between them. Null when the
     * title has no glyph or the glyph is hidden.
     */
    function glyph(el: HTMLElement): { alone: boolean; gap: number } | null {
      const g = el.querySelector(':scope > i')?.getBoundingClientRect();
      if (!g || g.width === 0) return null;
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        // The glyph's own character (the seat sheet's ◆) is inside the <i>, not the title text.
        if (node.parentElement !== el) continue;
        const m = /\S+/.exec(node.textContent!);
        if (!m) continue;
        const range = document.createRange();
        range.setStart(node, m.index);
        range.setEnd(node, m.index + m[0].length);
        const w = range.getClientRects()[0];
        const middle = g.top + g.height / 2;
        return { alone: middle < w.top || middle > w.bottom, gap: w.left - g.right };
      }
      return null;
    }
    const hit = document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2);
    return {
      parentWidth: header.parentElement!.clientWidth,
      width: h.width,
      title: {
        insideHeader:
          t.left >= h.left - 1 &&
          t.right <= h.right + 1 &&
          t.top >= h.top - 1 &&
          t.bottom <= h.bottom + 1,
        clipped: title.scrollWidth > title.clientWidth + 1,
      },
      closeOnScreen: c.left >= 0 && c.top >= 0 && c.right <= innerWidth && c.bottom <= innerHeight,
      closeReachable: hit !== null && close.contains(hit),
      closeSize: { width: c.width, height: c.height },
      fontSize: parseFloat(getComputedStyle(title).fontSize),
      // The title's box and the close button's box share no area.
      overlapsClose:
        t.left < c.right - 0.5 &&
        t.right > c.left + 0.5 &&
        t.top < c.bottom - 0.5 &&
        t.bottom > c.top + 0.5,
      brokenWords: brokenWords(title),
      glyph: glyph(title),
    };
  }, sel);
}

/** Body text at 100 % (`$text-body` in _detail-page.scss); a drawer title is never drawn below it. */
const BODY_PX = 15;
/**
 * The widths each project measures: the phone floor and the SE on se-375, the Fold's own 344 px,
 * forced colours at the SE (the title is drawn in system colours there), and desktop.
 */
const WIDTHS = {
  'se-375': [320, 375],
  'fold-344': [344],
  'forced-colors': [375],
  'desktop-1280': [1280],
} as const;

for (const host of HOSTS) {
  for (const width of [320, 344, 375, 1280]) {
    test(`${host.name} at ${width} px: the header keeps its width, its title and its close button`, async ({
      page,
      context,
    }, info) => {
      const project = info.project.name as keyof typeof WIDTHS;
      test.skip(!WIDTHS[project]?.includes(width as never), 'the phone floor and desktop');
      await resize(page, { width, height: 800 });
      await checkHeader(page, context, host);
    });
  }
}

async function checkHeader(page: Page, context: BrowserContext, host: Host) {
  const api = await host.open(page, context);
  // A drawer slides in: measure it at rest, not on its way.
  await settle(page);
  await fonts(page, 'dejavu');
  for (const scale of [1, 2] as const) {
    await textScale(page, scale); // MtgEngine#622: measure and photograph the settled frame
    const at = `${host.name}, text ${scale}`;
    const seen = await measure(page, host);
    // CAPTURE_DIR, when set, also saves what the run looked at.
    const dir = process.env['CAPTURE_DIR'];
    if (dir) {
      const file = `${host.name.replace(/ /g, '-')}-${page.viewportSize()!.width}-x${scale}.png`;
      await page.screenshot({ path: `${dir}/${file}` });
    }
    expect(seen.width, `${at}: header fills the sheet`).toBeGreaterThanOrEqual(
      seen.parentWidth - 2,
    );
    expect(seen.width, `${at}: header is not collapsed`).toBeGreaterThanOrEqual(240);
    expect(seen.title.insideHeader, `${at}: title sits inside the header`).toBe(true);
    expect(seen.title.clipped, `${at}: title is not cut off`).toBe(false);
    // MtgEngine#584: a larger text setting never gives a smaller heading than body text.
    expect(seen.fontSize, `${at}: title is at least body text`).toBeGreaterThanOrEqual(
      (host.floor ?? BODY_PX) * scale - 0.01,
    );
    expect(seen.brokenWords, `${at}: no word of the title breaks inside`).toEqual([]);
    if (seen.glyph) {
      expect(seen.glyph.alone, `${at}: the glyph is not on a line of its own`).toBe(false);
      // One word space of the title face, at least 4 px at 100 % text.
      expect(seen.glyph.gap, `${at}: the glyph stands clear of the title`).toBeGreaterThanOrEqual(
        4 * scale,
      );
    }
    expect(seen.overlapsClose, `${at}: title does not overlap close`).toBe(false);
    expect(seen.closeOnScreen, `${at}: close button is on screen`).toBe(true);
    expect(seen.closeReachable, `${at}: a tap on close lands on close`).toBe(true);
    // Layout is sub-pixel: the tile sheet's close measured 43.99997 px tall in one run, which
    // is 44 px to the eye. Round to whole pixels so that noise does not fail a 44 px target.
    expect(
      Math.round(seen.closeSize.width),
      `${at}: close button is 44 px wide`,
    ).toBeGreaterThanOrEqual(44);
    expect(
      Math.round(seen.closeSize.height),
      `${at}: close button is 44 px tall`,
    ).toBeGreaterThanOrEqual(44);
  }
  noUnansweredApi(api);
}
