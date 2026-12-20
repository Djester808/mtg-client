import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { noUnansweredApi, openRoute } from './support/open-route';

// The four sheets that wear the shared drawer header and had no spec of their own: the keyword
// sheet, the tile quantity sheet, the seat sheet and its backdrop picker (MtgEngine#566).
// MtgEngine#547 made `drawer-header` a size container, and a size container takes no width
// from its own content, so a host that sizes to its content could collapse the header and
// squeeze the title and the close button. Measured in the real page at the narrowest phone and
// at desktop, with the text setting at 100 % and 200 % and the wider face CI draws.

const BINDER = 'c0000000-0000-4000-8000-000000000001';
const LONG_NAME = 'Kodama of the East Tree, Sacred Grove Warden of the Moonlit Hollow';
const json = (body: unknown) => ({ contentType: 'application/json', body: JSON.stringify(body) });

interface Host {
  name: string;
  header: string;
  title: string;
  close: string;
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
];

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
    };
  }, sel);
}

for (const host of HOSTS) {
  test(`${host.name}: the header keeps its width, its title and its close button`, async ({
    page,
    context,
  }, info) => {
    const phone = info.project.name === 'se-375';
    test.skip(!phone && info.project.name !== 'desktop-1280', 'the phone floor and desktop');
    await page.setViewportSize({ width: phone ? 320 : 1280, height: 800 });
    const api = await host.open(page, context);
    await page.evaluate(() => {
      const root = document.documentElement.style;
      root.setProperty('--font-body', "'DejaVu Sans'");
      root.setProperty('--font-display', "'DejaVu Sans'");
    });
    for (const scale of ['1', '2']) {
      await page.evaluate(
        (s) => document.documentElement.style.setProperty('--text-scale', s),
        scale,
      );
      const at = `${host.name}, text ${scale}`;
      const seen = await measure(page, host);
      expect(seen.width, `${at}: header fills the sheet`).toBeGreaterThanOrEqual(
        seen.parentWidth - 2,
      );
      expect(seen.width, `${at}: header is not collapsed`).toBeGreaterThanOrEqual(240);
      expect(seen.title.insideHeader, `${at}: title sits inside the header`).toBe(true);
      expect(seen.title.clipped, `${at}: title is not cut off`).toBe(false);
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
  });
}
