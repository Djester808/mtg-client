import type { BrowserContext, Page } from '@playwright/test';
import {
  expect,
  fonts,
  noCutText,
  noHorizontalScroll,
  noOverlappingText,
  openRoute,
  routeFixtures,
  sweep,
  test,
} from './support/kit';
import { FORUM_POST, forumPost } from './support/forum-post';

// A forum post's card names follow the reader's text size (MtgEngine#640). The count beside each
// name did (`--text-scale`) and the name scaled only with the view's zoom slider, so at 200% text
// the number doubled and the name stayed small. Both now draw at the type floor (--type-min,
// 12 px) on the text setting, as the deck's text rows do; the zoom slider only grows them.

const TYPE_MIN = 12;

// Real names, the longest word and a long two-faced name, beside a seven-symbol cost and a
// three-digit count: the worst a row has to hold. At 200% text on a 320 px phone the cost left
// Progenitus no room at all, and the other names were cut to "Asmora...".
const LONG: [string, string, number][] = [
  ['Asmoranomardicadaistinaculdacar', '{B}{B}', 1],
  ['Jace, Vryn’s Prodigy // Jace, Telepath Unbound', '{1}{U}', 12],
  ['Progenitus', '{W}{W}{U}{U}{B}{B}{R}', 100],
];

/** The post, with its main board swapped for `cards` when given. */
function post(cards?: [string, string, number][]): string {
  const body = JSON.parse(forumPost()) as { cards: Record<string, unknown>[] };
  if (!cards) return JSON.stringify(body);
  const [first] = body.cards as { cardDetails: Record<string, unknown> }[];
  body.cards = cards.map(([name, manaCost, quantity], i) => ({
    ...first,
    id: `f0000000-0000-4000-8000-00000000064${i}`,
    oracleId: `0000aaaa-0000-4000-8000-00000000064${i}`,
    board: 'main',
    quantity,
    cardDetails: { ...first.cardDetails, name, manaCost },
  }));
  return JSON.stringify(body);
}

async function openPost(page: Page, context: BrowserContext, cards?: [string, string, number][]) {
  await routeFixtures(page);
  await page.route(`**/api/forum/${FORUM_POST}*`, (r) =>
    r.fulfill({ contentType: 'application/json', body: post(cards) }),
  );
  // CI draws both font tokens in DejaVu Sans, about 18% wider than Segoe UI.
  await fonts(page, 'dejavu');
  await openRoute(page, context, {
    id: 'forum-post',
    path: `/forum/${FORUM_POST}`,
    ready: '.card-list-section .card-row',
    signedIn: true,
  });
}

const setView = (page: Page, mode: 'list' | 'text') =>
  page.evaluate((m) => {
    const host = document.querySelector('app-forum-detail')!;
    const ng = (window as unknown as { ng: Record<string, (el: Element) => unknown> }).ng;
    (ng['getComponent'](host) as { setViewMode(v: string): void }).setViewMode(m);
    ng['applyChanges'](host);
  }, mode);

const setZoom = (page: Page, zoom: number) =>
  page.evaluate((z) => {
    const host = document.querySelector('app-forum-detail')!;
    const ng = (window as unknown as { ng: Record<string, (el: Element) => unknown> }).ng;
    (ng['getComponent'](host) as { zoomLevel: number }).zoomLevel = z;
    ng['applyChanges'](host);
  }, zoom);

const VIEWS = [
  {
    mode: 'list',
    row: '.card-list-section .card-row',
    name: '.card-list-section .card-row .card-name',
    qty: '.card-row .card-qty',
  },
  { mode: 'text', row: '.text-row', name: '.text-row .text-name', qty: '.text-row .text-qty' },
] as const;

/**
 * Rows whose name is drawn over its count or its mana cost, or whose name or cost is squeezed
 * to nothing or runs out of the row. The name is measured by its glyphs (a Range), the count
 * and the cost by their boxes.
 */
const crowded = (page: Page, row: string) =>
  page.locator(row).evaluateAll((rows) => {
    const hit = (a: DOMRect, b: DOMRect) =>
      a.left < b.right - 0.5 &&
      b.left < a.right - 0.5 &&
      a.top < b.bottom - 0.5 &&
      b.top < a.bottom - 0.5;
    const out: string[] = [];
    for (const r of rows) {
      const name = r.querySelector('.card-name, .text-name')!;
      const range = document.createRange();
      range.selectNodeContents(name);
      const glyphs = Array.from(range.getClientRects());
      const label = name.textContent!.trim();
      const box = r.getBoundingClientRect();
      if (name.getBoundingClientRect().width < 1) out.push(`${label}: name has no room`);
      for (const part of Array.from(r.querySelectorAll('.card-qty, .text-qty, app-mana-cost'))) {
        const p = part.getBoundingClientRect();
        if (glyphs.some((g) => hit(g, p))) out.push(`${label}: drawn over ${part.className}`);
        if (p.left < box.left - 0.5 || p.right > box.right + 0.5)
          out.push(`${label}: ${part.className} runs out of the row`);
      }
    }
    return out;
  });

const size = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));

test.describe('forum card names follow the text size', () => {
  for (const view of VIEWS) {
    test(`${view.mode} view: the name is drawn at the type floor times the text size, beside a count of the same size`, async ({
      page,
      context,
    }) => {
      await openPost(page, context);
      await setView(page, view.mode);
      await expect(page.locator(view.name).first()).toBeVisible();
      await sweep(page, {
        widths: [320, 375, 1280],
        scales: [1, 2],
        each: async ({ where, scale }) => {
          expect(await size(page, view.name), `${where}: the name's font size`).toBeCloseTo(
            TYPE_MIN * scale!,
            1,
          );
          expect(await size(page, view.qty), `${where}: the count's font size`).toBeCloseTo(
            TYPE_MIN * scale!,
            1,
          );
          await noHorizontalScroll(page, where);
        },
      });
    });

    test(`${view.mode} view: a long name is read whole, clear of its count and its mana cost`, async ({
      page,
      context,
    }) => {
      await openPost(page, context, LONG);
      await setView(page, view.mode);
      await expect(page.locator(view.name).first()).toBeVisible();
      await sweep(page, {
        widths: [320, 375, 1280],
        scales: [1, 2],
        each: async ({ where }) => {
          const scope = view.mode === 'list' ? '.card-groups' : '.text-groups';
          await noCutText(page, scope, { where });
          await noOverlappingText(page, scope, { where });
          expect(await crowded(page, view.row), `${where}: names clear of count and cost`).toEqual(
            [],
          );
          await noHorizontalScroll(page, where);
        },
      });
    });

    test(`${view.mode} view: the zoom slider still grows the name`, async ({ page, context }) => {
      await openPost(page, context);
      await setView(page, view.mode);
      const base = await size(page, view.name);
      await setZoom(page, 1.5);
      expect(await size(page, view.name), 'name at zoom 1.5').toBeCloseTo(base * 1.5, 1);
      await setZoom(page, 2);
      expect(await size(page, view.name), 'name at zoom 2').toBeCloseTo(base * 2, 1);
    });
  }
});
