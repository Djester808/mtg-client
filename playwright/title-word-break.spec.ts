import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { FORUM_POST, forumPost } from './support/forum-post';
import { openRoute } from './support/open-route';
import { settle } from './support/settle';

// MtgEngine#550: on a 320 px phone at 200% text the binder's name was set in a 70 px column beside
// "← Collections" and broke inside a word ("Bind" / "er"). A title wraps between words. A word
// wider than its line shrinks the type first (the drawer title's `cqi` cap, MtgEngine#177), and
// only a word that does not fit even then is cut. The three pages whose title is a name the reader
// typed are measured here, in DejaVu Sans for both font tokens (the face CI draws).

const BINDER = 'c0000000-0000-4000-8000-000000000001';
const DECK = 'd0000000-0000-4000-8000-000000000103';
const fixture = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(__dirname, 'fixtures', name + '.json'), 'utf8'));

const json = (body: unknown) => ({ contentType: 'application/json', body: JSON.stringify(body) });

interface Host {
  name: string;
  title: string;
  open: (page: Page, context: BrowserContext, name: string) => Promise<void>;
}

const HOSTS: Host[] = [
  {
    name: 'binder',
    title: 'app-collection-detail .header-name',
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

/** Names made of words that fit a phone's row once the type is smaller, and an ordinary one. */
const NAMES = ['Bindertastically', 'Bindertastically Binder', 'Mono Red Burn Tribal', 'Binder'];
const WIDTHS = [320, 360, 375, 414];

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

/** The words of the title that are drawn on more than one line, and how far it sticks out. */
function brokenWords(page: Page, selector: string) {
  return page.evaluate((sel) => {
    const el = document.querySelector<HTMLElement>(sel)!;
    const text = Array.from(el.childNodes).find((n) => n.nodeType === Node.TEXT_NODE)!;
    const broken: string[] = [];
    for (const m of text.textContent!.matchAll(/\S+/g)) {
      const range = document.createRange();
      range.setStart(text, m.index!);
      range.setEnd(text, m.index! + m[0].length);
      // One rectangle per line a word is drawn on.
      if (new Set(Array.from(range.getClientRects()).map((r) => Math.round(r.top))).size > 1)
        broken.push(m[0]);
    }
    const box = el.getBoundingClientRect();
    return {
      broken,
      fontSize: getComputedStyle(el).fontSize,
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
    test(`${host.name}: "${name}" breaks between words only, 320 to 414 px at 100% and 200% text`, async ({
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
          const at = `${width} px at ${scale * 100}% (${m.fontSize})`;
          expect(m.broken, `words cut across lines at ${at}`).toEqual([]);
          expect(m.stickOut, `title past its box at ${at}`).toBe(0);
          expect(m.docOverflow, `page overflow at ${at}`).toBe(0);
        }
      }
    });
  }
}
