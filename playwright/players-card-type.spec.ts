import type { Page } from '@playwright/test';
import {
  capture,
  expect,
  fonts,
  openRoute,
  routeFixtures,
  sweep,
  test,
  tokenDump,
} from './support/kit';

// MtgEngine#713: the Players card drew its tagline in `rgba(230, 220, 195, 0.5)` over `#111113`
// (4.2:1, under the 4.5:1 floor for text), its tagline and "Since" line at 11 px, and the tagline
// in a literal 'Inter'. Every text node on the page is measured the way a reader meets it: the
// colour the browser computes, through every opacity above it, over the backgrounds stacked
// behind it; its drawn size; and its face. In DejaVu Sans for both font tokens (the face CI
// draws), at 320, 375 and 1280 px, at 100% and 200% text, and under forced colours.

/** WCAG 1.4.3 for text under 24 px (or 18.66 px bold). */
const TEXT_MIN_RATIO = 4.5;
/** The smallest text the app draws, `--type-min`. */
const TYPE_MIN_PX = 12;

const PLAYERS = [
  {
    username: 'stax-enjoyer',
    displayName: 'Stax Enjoyer',
    tagline: 'Winter Orb is a lifestyle',
    avatarUrl: null,
    joinedAt: '2026-01-08T21:10:00Z',
    deckCount: 14,
    commentCount: 48,
  },
  {
    username: 'archivist',
    displayName: 'Grand Archivist of the Forgotten Library',
    tagline: 'Collecting every printing of every Llanowar Elves since Alpha, one binder at a time',
    avatarUrl: null,
    joinedAt: '2025-03-02T15:00:00Z',
    deckCount: 1234,
    commentCount: 9876,
  },
  {
    username: 'mox-collector',
    displayName: null,
    tagline: null,
    avatarUrl: null,
    joinedAt: '2025-11-20T09:30:00Z',
    deckCount: 0,
    commentCount: 0,
  },
  {
    username: 'sakura',
    displayName: '渡辺 さくら',
    tagline: 'シミックのランプが好きです',
    avatarUrl: null,
    joinedAt: '2024-07-14T12:00:00Z',
    deckCount: 1,
    commentCount: 1,
  },
];

interface TextNode {
  /** "div.pl-tagline: Winter Orb is a…", for the message. */
  who: string;
  inCard: boolean;
  ratio: number;
  px: number;
  family: string;
}

/**
 * Every text node under the Players page: its contrast against what is behind it, its computed
 * size and its face. The ink is the computed colour at the opacity left above it, laid over the
 * element's own background and each background above it, down to the page.
 */
function measureText(page: Page): Promise<{ nodes: TextNode[]; tokens: string[] }> {
  return page.evaluate(() => {
    const parse = (c: string) => {
      const m = c.match(/[\d.]+/g)!.map(Number);
      return { r: m[0], g: m[1], b: m[2], a: m.length > 3 ? m[3] : 1 };
    };
    const over = (top: ReturnType<typeof parse>, under: ReturnType<typeof parse>) => ({
      r: top.r * top.a + under.r * (1 - top.a),
      g: top.g * top.a + under.g * (1 - top.a),
      b: top.b * top.a + under.b * (1 - top.a),
      a: 1,
    });
    const lum = ({ r, g, b }: { r: number; g: number; b: number }) => {
      const [lr, lg, lb] = [r, g, b].map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
    };
    const contrast = (a: ReturnType<typeof parse>, b: ReturnType<typeof parse>) => {
      const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };
    const family = (el: Element) => getComputedStyle(el).fontFamily.replace(/["']/g, '');
    const probe = (token: string) => {
      const el = document.createElement('span');
      el.style.fontFamily = `var(${token})`;
      document.documentElement.append(el);
      const used = family(el);
      el.remove();
      return used;
    };

    const host = document.querySelector('app-players-list')!;
    const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
    const nodes: TextNode[] = [];
    for (let t = walker.nextNode(); t; t = walker.nextNode()) {
      const text = t.textContent!.trim();
      const el = t.parentElement!;
      if (!text || getComputedStyle(el).visibility === 'hidden') continue;
      // The avatar's initial is aria-hidden and sized to its avatar, not to the text setting; its
      // contrast is MtgEngine#727.
      if (el.closest('[aria-hidden="true"]')) continue;
      const box = el.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      let opacity = 1;
      const stack: ReturnType<typeof parse>[] = [];
      for (let n: Element | null = el; n; n = n.parentElement) {
        const css = getComputedStyle(n);
        opacity *= parseFloat(css.opacity);
        const bg = parse(css.backgroundColor);
        if (bg.a > 0) stack.push(bg);
        // The checked Sort option is drawn over the sliding thumb, a sibling and not an ancestor.
        const thumb =
          n.getAttribute('role') === 'radio' && n.getAttribute('aria-checked') === 'true'
            ? n.parentElement!.querySelector('.ctl-seg-thumb')
            : null;
        if (thumb) {
          const tb = parse(getComputedStyle(thumb).backgroundColor);
          if (tb.a > 0) stack.push(tb);
        }
      }
      // The root's canvas is the colour behind everything; opaque, so the stack ends there.
      let back = parse('rgb(0 0 0)');
      for (const layer of stack.reverse()) back = over(layer, back);
      const ink = parse(getComputedStyle(el).color);
      const drawn = over({ ...ink, a: ink.a * opacity }, back);
      nodes.push({
        who: `${el.tagName.toLowerCase()}.${el.className}: ${text.slice(0, 24)}`,
        inCard: !!el.closest('.pl-card'),
        ratio: contrast(drawn, back),
        px: parseFloat(getComputedStyle(el).fontSize),
        family: family(el),
      });
    }
    return { nodes, tokens: [probe('--font-body'), probe('--font-display')] };
  });
}

async function openPlayers(page: Page, context: Parameters<typeof openRoute>[1]) {
  await routeFixtures(page);
  await page.route('**/api/users', (r) => r.fulfill({ json: PLAYERS }));
  await openRoute(page, context, { id: 'players', path: '/community/players', ready: '.pl-card' });
  await fonts(page, 'dejavu');
}

for (const forced of [false, true]) {
  test(`players: every text node reads at ${TEXT_MIN_RATIO}:1, is ${TYPE_MIN_PX} px or more and draws a font token${forced ? ', under forced colours' : ''}, at 320, 375 and 1280 px, 100% and 200% text`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'se-375', 'one phone project sets every size itself');
    if (forced) await page.emulateMedia({ forcedColors: 'active' });
    await openPlayers(page, context);
    expect(
      await page.evaluate(() => matchMedia('(forced-colors: active)').matches),
      'forced colours are on',
    ).toBe(forced);
    const failures: string[] = [];
    await sweep(page, {
      widths: [320, 375, 1280],
      height: 667,
      scales: [1, 2],
      each: async ({ where, scale }) => {
        const { nodes, tokens } = await measureText(page);
        expect(nodes.filter((n) => n.inCard).length, `card text nodes at ${where}`).toBeGreaterThan(
          8,
        );
        for (const n of nodes) {
          if (n.ratio < TEXT_MIN_RATIO)
            failures.push(
              `${where}: ${n.who} is ${n.ratio.toFixed(2)}:1, under ${TEXT_MIN_RATIO}:1`,
            );
          if (n.px + 0.01 < TYPE_MIN_PX)
            failures.push(`${where}: ${n.who} is ${n.px} px, under ${TYPE_MIN_PX} px`);
          // The card's text follows the reader's text size: never under the floor times it.
          if (n.inCard && n.px + 0.01 < TYPE_MIN_PX * (scale ?? 1))
            failures.push(
              `${where}: ${n.who} is ${n.px} px, under ${TYPE_MIN_PX * (scale ?? 1)} px at this text size`,
            );
          if (n.inCard && !tokens.includes(n.family))
            failures.push(`${where}: ${n.who} draws "${n.family}", not a font token (${tokens})`);
        }
        await capture(
          page,
          `players-713-${forced ? 'forced-' : ''}${where}`.replace(/\W+/g, '-'),
          page.locator('app-players-list .pl-card').first(),
        );
        if (!forced && scale === 1 && where.startsWith('375'))
          await tokenDump(
            page.locator('app-players-list .pl-card').first().locator('*'),
            'players-713-card',
          );
      },
    });
    expect(failures, 'players page text').toEqual([]);
  });
}
