import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { FORUM_POST, forumPost } from './support/forum-post';
import { openRoute } from './support/open-route';
import { settle } from './support/settle';

// MtgEngine#550: on a 320 px phone at 200% text the binder's name was set in a 70 px column beside
// "← Collections" and broke inside a word ("Bind" / "er"). A title wraps between words, and only a
// word wider than its whole line breaks inside. A narrow box may shrink the title, but never below
// body text at the reader's text setting (WCAG 1.4.4), and never at 100% text on a phone. The
// three pages whose title is a name the reader typed are measured here, in DejaVu Sans for both
// font tokens (the face CI draws).

const BINDER = 'c0000000-0000-4000-8000-000000000001';
const DECK = 'd0000000-0000-4000-8000-000000000103';
const fixture = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(__dirname, 'fixtures', name + '.json'), 'utf8'));

const json = (body: unknown) => ({ contentType: 'application/json', body: JSON.stringify(body) });

interface Host {
  name: string;
  title: string;
  /** The title's size at 100% text, as before #550: no name is made smaller than this. */
  full: (width: number) => number;
  open: (page: Page, context: BrowserContext, name: string) => Promise<void>;
}

const HOSTS: Host[] = [
  {
    name: 'binder',
    title: 'app-collection-detail .header-name',
    full: (width) => (width < 900 ? 17 : 22),
    open: async (page, context, name) => {
      await page.route(`**/api/collections/${BINDER}/query`, (r) =>
        r.fulfill(json({ ...fixture('collection-detail'), name })),
      );
      await openRoute(page, context, {
        id: 'collection-detail',
        path: `/collection/${BINDER}`,
        ready: '.card-wrap',
        signedIn: true,
      });
    },
  },
  {
    name: 'deck',
    title: 'app-deck-detail .header-name',
    full: (width) => (width < 900 ? 16 : 19),
    open: async (page, context, name) => {
      await page.route(`**/api/decks/${DECK}`, (r) =>
        r.fulfill(json({ ...fixture('deck-detail'), name })),
      );
      await openRoute(page, context, {
        id: 'deck-detail',
        path: `/deck/${DECK}`,
        ready: '.tool-btn',
        signedIn: true,
      });
    },
  },
  {
    name: 'forum post',
    title: 'app-forum-detail .header-title',
    full: () => 28,
    open: async (page, context, name) => {
      await page.route(`**/api/forum/${FORUM_POST}*`, (r) =>
        r.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({ ...JSON.parse(forumPost()), deckName: name }),
        }),
      );
      await openRoute(page, context, {
        id: 'forum-post',
        path: `/forum/${FORUM_POST}`,
        ready: '.copy-deck-btn',
        signedIn: true,
      });
    },
  },
];

/** One word wider than a phone's line: the only name allowed to break inside a word. */
const LONG_WORD = 'Bindertastically';
/** Real names: short, medium, 30 characters of words, and one long word. */
const NAMES = ['Binder', 'Mono Red Burn Tribal', 'Grand Archive of Forgotten Ink', LONG_WORD];
const WIDTHS = [320, 360, 375, 414, 1280];
/** Body text at 100% (`$text-body`): no title is drawn smaller at any text setting. */
const BODY_PX = 15;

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

/**
 * The words of the title drawn on more than one line, split into those that would have fitted
 * their line whole (a defect) and those wider than the line at the title's size (they must
 * break), and how far the title sticks out.
 */
function brokenWords(page: Page, selector: string) {
  return page.evaluate((sel) => {
    const el = document.querySelector<HTMLElement>(sel)!;
    const css = getComputedStyle(el);
    const text = Array.from(el.childNodes).find((n) => n.nodeType === Node.TEXT_NODE)!;
    const line = el.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
    // A word's width unbroken, drawn in the title's own type.
    const probe = document.createElement('span');
    probe.style.cssText = `position:absolute;visibility:hidden;white-space:nowrap;font:${css.font};letter-spacing:${css.letterSpacing};text-transform:${css.textTransform}`;
    document.body.append(probe);
    const broken: string[] = [];
    const tooWide: string[] = [];
    for (const m of text.textContent!.matchAll(/\S+/g)) {
      const range = document.createRange();
      range.setStart(text, m.index!);
      range.setEnd(text, m.index! + m[0].length);
      // One rectangle per line a word is drawn on.
      if (new Set(Array.from(range.getClientRects()).map((r) => Math.round(r.top))).size < 2)
        continue;
      probe.textContent = m[0];
      (probe.getBoundingClientRect().width > line ? tooWide : broken).push(m[0]);
    }
    probe.remove();
    const box = el.getBoundingClientRect();
    return {
      broken,
      tooWide,
      fontSize: parseFloat(css.fontSize),
      stickOut: Math.max(
        0,
        Math.round(el.scrollWidth - el.clientWidth),
        Math.round(box.right - innerWidth),
      ),
      docOverflow: document.documentElement.scrollWidth - innerWidth,
    };
  }, selector);
}

for (const host of HOSTS) {
  for (const name of NAMES) {
    test(`${host.name}: "${name}" stays at least body size and breaks only a word wider than its line, 320 to 1280 px at 100% and 200% text`, async ({
      page,
      context,
    }, info) => {
      test.skip(info.project.name !== 'se-375', 'one phone project sets every width itself');
      await host.open(page, context, name);
      for (const scale of [1, 2]) {
        await setType(page, scale);
        for (const width of WIDTHS) {
          await page.setViewportSize({ width, height: 700 });
          await settle(page);
          const m = await brokenWords(page, host.title);
          const at = `${width} px at ${scale * 100}% (${m.fontSize}px)`;
          expect
            .soft(m.fontSize, `title below body text at ${at}`)
            .toBeGreaterThanOrEqual(BODY_PX * scale);
          if (scale === 1)
            expect.soft(m.fontSize, `title smaller than before at ${at}`).toBe(host.full(width));
          // An ordinary name's words always get a line wide enough to stay whole; the long word
          // breaks only where it is wider than the title's whole line.
          const cut = name === LONG_WORD ? m.broken : [...m.broken, ...m.tooWide];
          expect.soft(cut, `words cut across lines at ${at}`).toEqual([]);
          expect.soft(m.stickOut, `title past its box at ${at}`).toBe(0);
          expect.soft(m.docOverflow, `page overflow at ${at}`).toBe(0);
        }
      }
    });
  }
}
