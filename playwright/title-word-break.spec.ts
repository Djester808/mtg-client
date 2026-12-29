import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { ROUTES } from './routes';
import { DECK_READY } from './support/deck-page';
import { FORUM_POST, forumPost } from './support/forum-post';
import {
  expect,
  fonts,
  noHorizontalScroll,
  openRoute,
  routeFixtures,
  sweepFixtures,
  capture,
  sweep,
  test,
} from './support/kit';

// MtgEngine#550: on a 320 px phone at 200% text the binder's name was set in a 70 px column beside
// "← Collections" and broke inside a word ("Bind" / "er"). A title wraps between words, and only a
// word wider than its whole line breaks inside. A narrow box may shrink the title, but never below
// body text at the reader's text setting (WCAG 1.4.4), and never at 100% text on a phone. The
// pages whose title is a name the reader typed are measured here, in DejaVu Sans for both
// font tokens (the face CI draws).

const fixture = (name: string) =>
  JSON.parse(readFileSync(join(__dirname, 'fixtures', name + '.json'), 'utf8'));

const HOSTS = [
  {
    name: 'profile',
    title: '.up-name',
    full: (width: number) => (width < 640 ? 22 : 28),
    api: '**/api/users/other-player',
    body: (displayName: string) => ({
      ...fixture('my-profile').profile,
      username: 'other-player',
      displayName,
    }),
    route: { id: 'profile', path: '/u/other-player', ready: '.up-name' },
  },
  {
    name: 'binder',
    title: 'app-collection-detail .header-name',
    /** The title's size at 100% text (MtgEngine#1022): no name is made smaller than this. */
    full: (width: number) => (width < 900 ? 18 : 19),
    api: '**/api/collections/*/query',
    body: (name: string) => ({ ...fixture('collection-detail'), name }),
    route: {
      id: 'collection-detail',
      path: '/collection/c0000000-0000-4000-8000-000000000001',
      ready: '.card-wrap',
    },
  },
  {
    name: 'deck',
    title: 'app-deck-detail .header-name',
    full: (width: number) => (width < 900 ? 16 : 19),
    api: '**/api/decks/d0000000-0000-4000-8000-000000000103',
    body: (name: string) => ({ ...fixture('deck-detail'), name }),
    route: {
      id: 'deck-detail',
      path: '/deck/d0000000-0000-4000-8000-000000000103',
      ready: DECK_READY,
    },
  },
  {
    name: 'forum post',
    title: 'app-forum-detail .header-title',
    full: () => 28,
    api: `**/api/forum/${FORUM_POST}*`,
    body: (name: string) => ({ ...JSON.parse(forumPost()), deckName: name }),
    route: { id: 'forum-post', path: `/forum/${FORUM_POST}`, ready: '.copy-deck-btn' },
  },
];

/** One word wider than a phone's line: the only name allowed to break inside a word. */
const LONG_WORD = 'Bindertastically';
/** Real names: short, medium, 30 characters of words, and one long word. */
const PROFILE_WORD = 'a'.repeat(30);
const NAMES = ['Binder', 'Mono Red Burn Tribal', 'Grand Archive of Forgotten Ink', LONG_WORD];
/** Body text at 100% (`$text-body`): no title is drawn smaller at any text setting. */
const BODY_PX = 15;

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
    for (const m of text.textContent!.matchAll(/[^\s-]+/g)) {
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
    };
  }, selector);
}

for (const host of HOSTS) {
  for (const name of host.name === 'profile' ? ['mono-green-mike', PROFILE_WORD] : NAMES) {
    test(`${host.name}: "${name}" stays at least body size and breaks only a word wider than its line, 320 to 1280 px at 100% and 200% text`, async ({
      page,
      context,
    }, info) => {
      test.skip(info.project.name !== 'se-375', 'one phone project sets every width itself');
      if (host.name === 'profile') await sweepFixtures(page, 'profile');
      else await routeFixtures(page);
      await page.route(host.api, (r) => r.fulfill({ json: host.body(name) }));
      await openRoute(page, context, { ...host.route, signedIn: true });
      await fonts(page, 'dejavu');
      await sweep(page, {
        widths: [320, 360, 375, 414, 1280],
        scales: [1, 2],
        height: 700,
        each: async ({ width, scale = 1, where }) => {
          if (host.name === 'profile' && [320, 375, 1280].includes(width)) {
            await capture(
              page,
              'profile-' + width + '-' + scale + '-' + name,
              page.locator('.up-hero'),
            );
          }
          if (host.name === 'profile' && width === 320 && scale === 2) {
            const menu = (await page.locator('.up-menu').boundingBox())!;
            expect
              .soft((await page.locator(host.title).boundingBox())!.y)
              .toBeGreaterThan(menu.y + menu.height);
          }
          const m = await brokenWords(page, host.title);
          const at = `${where} (${m.fontSize}px)`;
          expect
            .soft(m.fontSize, `title below body text at ${at}`)
            .toBeGreaterThanOrEqual(BODY_PX * scale);
          if (scale === 1)
            expect.soft(m.fontSize, `title smaller than before at ${at}`).toBe(host.full(width));
          // An ordinary name's words always get a line wide enough to stay whole; the long word
          // breaks only where it is wider than the title's whole line.
          const cut =
            name === LONG_WORD || name === PROFILE_WORD ? m.broken : [...m.broken, ...m.tooWide];
          expect.soft(cut, `words cut across lines at ${at}`).toEqual([]);
          expect.soft(m.stickOut, `title past its box at ${at}`).toBe(0);
          await noHorizontalScroll(page, at, true);
        },
      });
    });
  }
}

test('list headings keep every word on screen at large text', async ({ page, context }) => {
  for (const id of ['collection', 'deck']) {
    await openRoute(page, context, ROUTES.find((route) => route.id === id)!);
    await fonts(page, 'dejavu');
    const title = '.list-header h1';
    // Both lists share one header (MtgEngine#1098): sentence case, 20 px at 100% text.
    const [name, size] = id === 'collection' ? ['My collections', 20] : ['Decks', 20];
    await expect(page.locator(title)).toHaveText(name as string);
    await sweep(page, {
      widths: [320, 375, { width: 1280, height: 800 }],
      height: 667,
      scales: [1, 1.6, 2],
      each: async ({ width, scale = 1, where }) => {
        const at = id + ' ' + where;
        await capture(page, id + '-' + width + '-' + scale * 100);
        const m = await brokenWords(page, title);
        expect.soft([...m.broken, ...m.tooWide], at).toEqual([]);
        if (scale === 1) expect.soft(m.fontSize, at).toBe(size);
        else expect.soft(m.fontSize, at).toBeGreaterThan(BODY_PX * scale);
        const bounds = await page.locator(title).evaluate((heading) => {
          const range = document.createRange();
          range.selectNodeContents(heading);
          const { left, right } = range.getBoundingClientRect();
          // One rect per drawn line: how far apart the lines are, in the heading's own letters.
          const tops = Array.from(range.getClientRects())
            .map((line) => line.top)
            .sort((a, b) => a - b);
          const size = parseFloat(getComputedStyle(heading).fontSize);
          const steps = tops.slice(1).map((top, i) => (top - tops[i]) / size);
          return { left, right, steps };
        });
        for (const step of bounds.steps) expect.soft(step, at + ' line step').toBeLessThan(1.3);
        expect.soft(bounds.left, at).toBeGreaterThanOrEqual(0);
        expect.soft(bounds.right, at).toBeLessThanOrEqual(width);
      },
    });
  }
});
