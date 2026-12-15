import { expect, test, type Locator, type Page } from '@playwright/test';
import { ROUTES } from './routes';
import { answerWithLongList } from './support/long-list';
import { noUnansweredApi, openRoute } from './support/open-route';
import { repaintPage } from './support/repaint-page';

// An open tile menu on the deck list and the collection list (MtgEngine#325). The route
// shots photograph both lists closed, so the menu's placement and row height could change
// with no red check, and a first tile's menu once opened upward under the header with none
// of its rows reachable (MtgEngine#181). Two sizes are enough: the phone floor and the
// desktop; the menu is the same component everywhere in between.
const SIZES = ['se-375', 'desktop-1280'];

const LISTS = [
  {
    id: 'collection',
    endpoint: '/api/collections',
    fixture: 'collections.json',
    tile: '.collection-card',
  },
  { id: 'deck', endpoint: '/api/decks', fixture: 'decks.json', tile: '.deck-card' },
] as const;

const TILES = 14;

/** Scrolls the list's own scroller, the nearest ancestor that scrolls, until the trigger's top
 * is `from` px below the scroller's top, and returns once the page has settled. */
async function scrollTriggerTo(trigger: Locator, from: 'top' | 'end'): Promise<void> {
  await trigger.evaluate((btn, where) => {
    let el: HTMLElement | null = btn.parentElement;
    while (el && !/(auto|scroll)/.test(getComputedStyle(el).overflowY)) el = el.parentElement;
    if (!el) throw new Error('no scrolling ancestor');
    if (where === 'end') el.scrollTop = el.scrollHeight;
    else el.scrollTop += btn.getBoundingClientRect().top - el.getBoundingClientRect().top - 8;
  }, from);
}

/** Every row of the open menu is on screen and is what a finger or pointer would hit there. */
async function reachableRows(page: Page): Promise<{ rows: number; reachable: number }> {
  return page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll<HTMLElement>('.tile-menu .menu-item'));
    const reachable = rows.filter((row) => {
      const r = row.getBoundingClientRect();
      if (r.top < 0 || r.left < 0 || r.bottom > innerHeight || r.right > innerWidth) return false;
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return hit !== null && row.contains(hit);
    });
    return { rows: rows.length, reachable: reachable.length };
  });
}

for (const list of LISTS) {
  const route = ROUTES.find((r) => r.id === list.id)!;

  // `first`: the trigger is scrolled up under the header, so there is no room above it.
  // `last`: the list is scrolled to its end, so there is no room below the last tile.
  for (const [where, opens] of [
    ['first', 'below'],
    ['last', 'above'],
  ] as const) {
    test(`${list.id} tile menu, ${where} tile, opens ${opens} with every row reachable`, async ({
      page,
      context,
    }, info) => {
      test.skip(!SIZES.includes(info.project.name), 'two sizes are enough for one component');
      await answerWithLongList(page, list.endpoint, list.fixture, TILES);
      const api = await openRoute(page, context, route);

      const tiles = page.locator(list.tile);
      await expect(tiles).toHaveCount(TILES);
      const trigger = (where === 'first' ? tiles.first() : tiles.last()).locator('.menu-btn');
      await scrollTriggerTo(trigger, where === 'first' ? 'top' : 'end');
      await trigger.click();
      const menu = page.locator('.tile-menu');
      await expect(menu).toBeVisible();
      // The menu grows from the trigger's corner; measure it once that has finished.
      await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));

      const rows = await reachableRows(page);
      expect(rows.rows).toBeGreaterThan(0);
      expect(rows.reachable, 'menu rows on screen and not covered').toBe(rows.rows);
      const [m, t] = await Promise.all([menu.boundingBox(), trigger.boundingBox()]);
      if (opens === 'below') expect(m!.y).toBeGreaterThanOrEqual(t!.y + t!.height);
      else expect(m!.y + m!.height).toBeLessThanOrEqual(t!.y);

      await repaintPage(page);
      noUnansweredApi(api);
      await expect(page).toHaveScreenshot(`${list.id}-menu-${where}.png`);
    });
  }
}
