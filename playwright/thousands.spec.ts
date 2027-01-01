import binder from './fixtures/collection-detail.json';
import collections from './fixtures/collections.json';
import decks from './fixtures/decks.json';
import { deck100 } from './support/deck-100';
import {
  capture,
  expect,
  fonts,
  noHorizontalScroll,
  openRoute,
  routeFixtures,
  settle,
  sweep,
  sweepFixtures,
  test,
} from './support/kit';

const screens = [
  ['binder', '/collection/' + binder.id, '.card-wrap', '1,234'],
  ['collections', '/collection', '.collection-card', '1,875'],
  ['decks', '/deck', '.deck-card', '1,333'],
  ['deck', '/deck/' + decks[1].id, '.deck-count', '1,333'],
];

for (const [id, path, ready, grouped] of screens) {
  test(
    id + ' groups large counts in visible and accessible words',
    async ({ page, context }, info) => {
      // The phone run sweeps two faces, two widths and two text sizes after the first look.
      test.setTimeout(180_000);
      await routeFixtures(page);
      const deck = deck100();
      deck.cards[0].quantity = 1234;
      for (const row of deck.cards) row.cardDetails['cardId'] = row.oracleId;
      if (id === 'deck') await sweepFixtures(page, 'deck-detail');
      for (const [url, json] of [
        ['collections', collections],
        ['decks', [decks[0], { ...decks[1], cardCount: 1333 }]],
        ['decks/' + deck.id, deck],
      ] as const) {
        await page.route('**/api/' + url, (r) => {
          expect(r.request().method()).toBe('GET');
          return r.fulfill({ json });
        });
      }
      await page.route('**/api/collections/' + binder.id + '/query', (r) => {
        expect(r.request().method()).toBe('POST');
        expect(r.request().postDataJSON()).toMatchObject({ page: 1, pageSize: 100 });
        return r.fulfill({
          json: {
            ...binder,
            cards: deck.cards.map((row) => ({ ...binder.cards[0], ...row })),
            pageData: {
              ...binder.pageData,
              total: 1234,
              totalRows: 1234,
              matchingCopies: 2467,
              valuation: { value: 1234.56, priced: 2467, copies: 2467 },
            },
          },
        });
      });
      await openRoute(page, context, { id, path, ready, signedIn: true });
      await settle(page);
      await capture(page, id);
      const body = page.locator('body');
      if (id === 'binder') await expect.soft(body).toContainText('1,234 matching rows');
      if (id === 'deck') {
        await expect.soft(page.locator('.deck-count').first()).toContainText('1,333 cards');
        await expect.soft(page.locator('.board-tab-count').first()).toHaveText('(1,333)');
      }
      const words = [
        await body.innerText(),
        await body.ariaSnapshot(),
        ...(await page
          .locator('[aria-label]:visible,[title]:visible')
          .evaluateAll((nodes) =>
            nodes.flatMap((n) => [n.getAttribute('aria-label'), n.getAttribute('title')]),
          )),
      ].join('\n');
      // Dates retain their years. URL paths, ids and collector numbers are identifiers.
      const display = words.replace(
        /\/url: .+|https?:\/\/\S+|[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}|#\d+|\b202[56]\b/g,
        '',
      );
      expect.soft(display.match(/\d{4,}/g), id).toBeNull();
      expect.soft(await body.innerText(), id).toContain(grouped);
      if (info.project.name !== 'se-375') return;
      for (const face of ['system', 'dejavu'] as const) {
        await fonts(page, face);
        await sweep(page, {
          widths: [375, { width: 320, height: 568 }],
          scales: [1, 2],
          height: 667,
          each: async ({ where }) => {
            await noHorizontalScroll(page, where, true);
            const broken = await page.evaluate((expected) => {
              let measured = false;
              const failures: string[] = [];
              const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
              for (let n = walker.nextNode(); n; n = walker.nextNode()) {
                const el = n.parentElement!;
                if (!el.offsetWidth || el.closest('.sr-only,.visually-hidden,[inert],script,style'))
                  continue;
                for (const m of n.textContent!.matchAll(/\d{1,3}(?:,\d{3})+(?:\.\d+)?/g)) {
                  const range = new Range();
                  range.setStart(n, m.index!);
                  range.setEnd(n, m.index! + m[0].length);
                  const box = range.getBoundingClientRect();
                  if (!box.width) continue;
                  if (m[0] === expected) measured = true;
                  if (range.getClientRects().length > 1)
                    failures.push('split ' + el.className + ' ' + m[0]);
                  for (let p: HTMLElement | null = el; p; p = p.parentElement) {
                    if (!['hidden', 'clip'].includes(getComputedStyle(p).overflowX)) continue;
                    const rect = p.getBoundingClientRect();
                    if (box.left < rect.left - 1 || box.right > rect.right + 1)
                      failures.push('cut ' + el.className + ' ' + m[0] + ' by ' + p.className);
                  }
                }
              }
              if (!measured) failures.push('No visible ' + expected);
              return [...new Set(failures)];
            }, grouped);
            expect.soft(broken, face + ' ' + where).toEqual([]);
          },
        });
      }
    },
  );
}
