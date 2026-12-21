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

// A seven-symbol mana cost stays inside its row at every zoom and text size (MtgEngine#657).
// `app-mana-cost` draws its symbols in `em` on a row that did not wrap, and the forum list row's
// type grows with both the reader's text size and the view's zoom slider (MtgEngine#640): at
// zoom 2 and 200% text on a 320 px phone Progenitus' cost was 421 px wide in a 230 px row, and
// the last four symbols were clipped. The cost now wraps onto another line inside the row.

const CARDS: [string, string][] = [
  ['Progenitus', '{W}{W}{U}{U}{B}{B}{R}'],
  ['Asmoranomardicadaistinaculdacar', '{B}{B}'],
];

const ROW = '.card-list-section .card-row';

/** The view's zoom slider, set on the page component. */
const setZoom = (page: Page, zoom: number) =>
  page.evaluate((z) => {
    const host = document.querySelector('app-forum-detail')!;
    const ng = (window as unknown as { ng: Record<string, (el: Element) => unknown> }).ng;
    (ng['getComponent'](host) as { zoomLevel: number }).zoomLevel = z;
    ng['applyChanges'](host);
  }, zoom);

async function openForumList(page: Page, context: BrowserContext) {
  await routeFixtures(page);
  const body = JSON.parse(forumPost()) as { cards: { cardDetails: Record<string, unknown> }[] };
  const [first] = body.cards;
  body.cards = CARDS.map(([name, manaCost], i) => ({
    ...first,
    id: `f0000000-0000-4000-8000-00000000065${i}`,
    oracleId: `0000aaaa-0000-4000-8000-00000000065${i}`,
    board: 'main',
    quantity: 1,
    cardDetails: { ...first.cardDetails, name, manaCost },
  }));
  await page.route(`**/api/forum/${FORUM_POST}*`, (r) => r.fulfill({ json: body }));
  // CI draws both font tokens in DejaVu Sans, about 18% wider than Segoe UI.
  await fonts(page, 'dejavu');
  await openRoute(page, context, {
    id: 'forum-post',
    path: `/forum/${FORUM_POST}`,
    ready: ROW,
    signedIn: true,
  });
}

/**
 * Every mana symbol not drawn, or drawn outside its row's box or off the screen, each measured
 * by its own box.
 */
const symbolsOutside = (page: Page, row: string) =>
  page.locator(row).evaluateAll((rows) => {
    const out: string[] = [];
    for (const r of rows) {
      const cost = r.querySelector('app-mana-cost');
      if (!cost) continue;
      const name = r.querySelector('.card-name')!.textContent!.trim();
      const box = r.getBoundingClientRect();
      const right = Math.min(box.right, document.documentElement.clientWidth);
      const pips = Array.from(cost.querySelectorAll('i.ms'));
      pips.forEach((pip, i) => {
        const p = pip.getBoundingClientRect();
        if (p.width < 1 || p.height < 1) out.push(`${name}: symbol ${i + 1} not drawn`);
        else if (
          p.left < box.left - 0.5 ||
          p.right > right + 0.5 ||
          p.top < box.top - 0.5 ||
          p.bottom > box.bottom + 0.5
        )
          out.push(
            `${name}: symbol ${i + 1} at ${Math.round(p.left)}-${Math.round(p.right)} x ` +
              `${Math.round(p.top)}-${Math.round(p.bottom)}, row ${Math.round(box.left)}-` +
              `${Math.round(right)} x ${Math.round(box.top)}-${Math.round(box.bottom)}`,
          );
      });
    }
    return out;
  });

test('forum list: every symbol of a seven-symbol cost is drawn inside its row at zoom 1 and 2, text 100% and 200%', async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await openForumList(page, context);
  const pips = await page
    .locator(ROW, { hasText: 'Progenitus' })
    .locator('app-mana-cost i.ms')
    .count();
  expect(pips, 'Progenitus draws seven symbols').toBe(7);
  for (const zoom of [1, 2]) {
    await setZoom(page, zoom);
    await sweep(page, {
      widths: [320, 375, 1280],
      scales: [1, 2],
      each: async ({ where }) => {
        const at = `${where}, zoom ${zoom}`;
        expect(await symbolsOutside(page, ROW), `${at}: symbols outside the row`).toEqual([]);
        await noCutText(page, '.card-groups', { where: at });
        await noOverlappingText(page, '.card-groups', { where: at });
        await noHorizontalScroll(page, at);
      },
    });
  }
});
