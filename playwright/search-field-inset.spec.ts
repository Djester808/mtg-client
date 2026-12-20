import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { openAddCardsPanel } from './support/add-cards-panel';
import { FORUM_POST, forumPost } from './support/forum-post';
import { openRoute } from './support/open-route';
import { settle } from './support/settle';
import { ROUTES } from './routes';

// MtgEngine#549: at 200% text the search glyph is drawn at twice its size and the field's left
// padding stayed where it was, so the glyph ran 10 px into the placeholder and the typed text
// on the deck and on the forum post. Every search field in the app is measured here: the glyph's
// right edge against the x at which the field's text starts, at 100% and at 200% text, in
// DejaVu Sans for both font tokens (the face CI draws). The glyph is found by the field's own
// wrapper, not by a list of pages, so a new field that copies the old arrangement fails too.

const DETAIL_BINDER = 'c0000000-0000-4000-8000-000000000001';
const DETAIL_DECK = 'd0000000-0000-4000-8000-000000000103';
/** The least room between the glyph and the text it sits beside (the issue's acceptance bar). */
const GAP_MIN = 6;

interface Host {
  name: string;
  /** Search fields this page must show, so a selector that finds none cannot pass. */
  fields: number;
  open: (page: Page, context: BrowserContext) => Promise<void>;
}

const route = (id: string) => ROUTES.find((r) => r.id === id)!;
const list =
  (id: string): Host['open'] =>
  async (page, context) => {
    await openRoute(page, context, route(id));
  };

const HOSTS: Host[] = [
  { name: 'home', fields: 1, open: list('home') },
  { name: 'community decks', fields: 1, open: list('forum') },
  { name: 'commanders', fields: 1, open: list('commanders') },
  { name: 'players', fields: 1, open: list('players') },
  { name: 'knowledge base', fields: 1, open: list('kb') },
  {
    name: 'cover picker',
    fields: 1,
    open: async (page, context) => {
      await openRoute(page, context, route('collection'));
      await page.locator('.collection-card .menu-btn').first().click();
      await page.getByRole('menuitem', { name: 'Set Cover Image' }).click();
      await expect(page.getByLabel('Search any card by name')).toBeVisible();
    },
  },
  {
    name: 'collection (binder)',
    fields: 1,
    open: async (page, context) => {
      await page.route(`**/api/collections/${DETAIL_BINDER}/query`, (r) =>
        r.fulfill({
          contentType: 'application/json',
          body: readFileSync(join(__dirname, 'fixtures', 'collection-detail.json'), 'utf8'),
        }),
      );
      await openRoute(page, context, {
        id: 'collection-detail',
        path: `/collection/${DETAIL_BINDER}`,
        ready: '.card-wrap',
        signedIn: true,
      });
    },
  },
  {
    name: 'deck',
    fields: 1,
    open: async (page, context) => {
      await openRoute(page, context, {
        id: 'deck-detail',
        path: `/deck/${DETAIL_DECK}`,
        ready: '.tool-btn',
        signedIn: true,
      });
    },
  },
  {
    name: 'forum post',
    fields: 1,
    open: async (page, context) => {
      await page.route(`**/api/forum/${FORUM_POST}*`, (r) =>
        r.fulfill({ contentType: 'application/json', body: forumPost() }),
      );
      await openRoute(page, context, {
        id: 'forum-post',
        path: `/forum/${FORUM_POST}`,
        ready: '.copy-deck-btn',
        signedIn: true,
      });
    },
  },
  {
    name: 'collection with the Add Cards panel',
    fields: 2,
    open: async (page, context) => {
      await openAddCardsPanel(page, context, { font: null, scale: '1' });
    },
  },
];

/** Both font tokens and the text setting, the way the preferences service writes them. */
async function setType(page: Page, scale: number) {
  await page.evaluate((s) => {
    const root = document.documentElement;
    root.style.setProperty('--font-body', '"DejaVu Sans"');
    root.style.setProperty('--font-display', '"DejaVu Sans"');
    root.style.setProperty('--text-scale', String(s));
    root.toggleAttribute('data-large-text', s >= 1.25);
  }, scale);
  await page.evaluate(() => document.fonts.ready);
  await settle(page);
}

/** Each visible search field: where its glyph ends and where its own text starts. */
function readFields(page: Page) {
  return page.evaluate(() => {
    const GLYPH =
      '.filter-icon, .si-icon, .search-icon, .search-icon-inner, .cp-search-icon, .bi-search';
    const out: { field: string; glyphRight: number; textLeft: number; glyphWidth: number }[] = [];
    for (const input of Array.from(document.querySelectorAll<HTMLInputElement>('input'))) {
      if (!/^(text|search|)$/.test(input.type)) continue;
      const box = input.getBoundingClientRect();
      // Not drawn, or parked off screen (the closed Add Cards drawer waits past the right edge).
      if (box.width === 0 || box.height === 0 || box.left >= innerWidth || box.right <= 0) continue;
      // The glyph is drawn inside the field's own wrapper (one or two levels up), and sits over
      // the field's left edge; an icon button or a glyph in a neighbouring control does not.
      let glyph: Element | null = null;
      for (let up: Element | null = input.parentElement, n = 0; up && n < 3 && !glyph; n++) {
        glyph =
          Array.from(up.querySelectorAll(GLYPH)).find((g) => {
            const r = g.getBoundingClientRect();
            return (
              r.width > 0 &&
              r.right > box.left &&
              r.left < box.left + box.width / 2 &&
              r.top >= box.top - 2 &&
              r.bottom <= box.bottom + 2
            );
          }) ?? null;
        up = up.parentElement;
      }
      if (!glyph) continue;
      const s = getComputedStyle(input);
      const inner = glyph.querySelector('i, svg') ?? glyph;
      out.push({
        field: input.placeholder || input.getAttribute('aria-label') || input.className,
        glyphRight: inner.getBoundingClientRect().right,
        glyphWidth: inner.getBoundingClientRect().width,
        textLeft: box.left + parseFloat(s.borderLeftWidth) + parseFloat(s.paddingLeft),
      });
    }
    return out;
  });
}

for (const host of HOSTS) {
  test(`${host.name}: the search glyph stays ${GAP_MIN} px clear of the field's text at 100% and 200% text`, async ({
    page,
    context,
  }, info) => {
    const hasTouch = !!info.project.use.hasTouch;
    await host.open(page, context);
    for (const scale of [1, 2]) {
      await setType(page, scale);
      const fields = await readFields(page);
      // At 200% a mouse-width bar folds the collection's name field into its Filters menu, so
      // there it may be one short; every field that is drawn is still measured.
      const folds = scale > 1 && host.name.startsWith('collection') && !hasTouch;
      if (folds) expect(fields.length).toBeLessThanOrEqual(host.fields);
      else expect(fields.length, `search fields with a glyph at ${scale * 100}%`).toBe(host.fields);
      for (const f of fields) {
        expect(
          f.textLeft - f.glyphRight,
          `"${f.field}": glyph ends ${f.glyphRight}, text starts ${f.textLeft} at ${scale * 100}%`,
        ).toBeGreaterThanOrEqual(GAP_MIN);
      }
    }
  });
}
