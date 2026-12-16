import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { noUnansweredApi, openRoute } from './support/open-route';

// The collection's filter panel on a phone (MtgEngine#369, mtg-client#95). Its controls are
// 44 px boxes, so the shared facet block's 302 px pin (kept by the deck and the search panel)
// would wrap the seven colour boxes six over one and the CMC chips into two rows, with the
// Set select floating between them. The Karma suite cannot see this: the wrap only happens
// at a phone viewport, so it is measured here, in the real page at real widths.

const BINDER = 'c0000000-0000-4000-8000-000000000001';
const route = {
  id: 'collection-detail',
  path: `/collection/${BINDER}`,
  ready: '.card-wrap',
  signedIn: true,
};
const detail = readFileSync(join(__dirname, 'fixtures', 'collection-detail.json'), 'utf8');

/** Page-specific requests, including the hover prefetch when a resize moves a tile under the pointer. */
async function answerDetail(page: Page): Promise<void> {
  const json = (body: string) => ({ contentType: 'application/json', body });
  await page.route(`**/api/collections/${BINDER}/query`, (r) => r.fulfill(json(detail)));
  await page.route('**/api/preferences', (r) => r.fulfill(json('{}')));
  await page.route('**/api/cards/sets', (r) => r.fulfill(json('[]')));
  for (const card of JSON.parse(detail).cards) {
    await page.route(`**/api/cards/${card.oracleId}/printings`, (r) => r.fulfill(json('[]')));
  }
}

async function openPanel(page: Page): Promise<void> {
  await page.locator('.cgf-menu-btn').first().click();
  const pill = page.locator('app-collection-detail .cgf-clusters .fx-toggle').first();
  if ((await pill.getAttribute('aria-expanded')) === 'false') await pill.click();
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
}

/** Rows (distinct tops) of each facet group, the Set select's place, and any overflow. */
function panelGeometry(page: Page) {
  return page.evaluate(() => {
    const q = (s: string) =>
      Array.from(
        document.querySelectorAll<HTMLElement>(`app-collection-detail .cgf-clusters ${s}`),
      );
    const rows = (els: HTMLElement[]) => {
      const tops = els.map((e) => Math.round(e.getBoundingClientRect().top));
      return [...new Set(tops)].map((t) => tops.filter((x) => x === t).length);
    };
    const cmc = q('[data-chips="cmc"] button').map((e) => e.getBoundingClientRect());
    const set = q('[facetTrail] .asm-btn')[0]?.getBoundingClientRect();
    const panel = document.querySelector<HTMLElement>('app-collection-detail .cgf-clusters')!;
    return {
      colors: rows(q('[data-chips="colors"] button')),
      cmc: rows(q('[data-chips="cmc"] button')),
      // The Set select is under the last CMC row, never level with or between CMC rows.
      setBelowCmc: !!set && set.top >= Math.max(...cmc.map((r) => r.bottom)),
      overflow:
        document.documentElement.scrollWidth -
        innerWidth +
        Math.max(0, panel.scrollWidth - panel.clientWidth),
    };
  });
}

test.describe('collection filter panel on a phone', () => {
  test.beforeEach(({ page }, info) => {
    test.skip(info.project.name !== 'se-375', 'one phone project drives every width');
    return answerDetail(page);
  });

  test('keeps the seven colour boxes and the CMC chips on one line, Set under them', async ({
    page,
    context,
  }) => {
    const api = await openRoute(page, context, route);
    await openPanel(page);
    for (const width of [375, 390, 414]) {
      await page.setViewportSize({ width, height: 667 });
      const g = await panelGeometry(page);
      expect.soft(g.colors, `${width}: colour rows`).toEqual([7]);
      expect.soft(g.cmc, `${width}: CMC rows`).toEqual([7]);
      expect.soft(g.setBelowCmc, `${width}: Set under CMC`).toBe(true);
      expect.soft(g.overflow, `${width}: overflow`).toBe(0);
    }
    noUnansweredApi(api);
  });

  test('wraps four over three at 320 px and overflows nothing', async ({ page, context }) => {
    await page.setViewportSize({ width: 320, height: 667 });
    await openRoute(page, context, route);
    await openPanel(page);
    const g = await panelGeometry(page);
    expect.soft(g.colors).toEqual([4, 3]);
    expect.soft(g.cmc).toEqual([4, 3]);
    expect.soft(g.setBelowCmc).toBe(true);
    expect.soft(g.overflow).toBe(0);
  });

  test('draws the unselected rarity letters at 4.5:1 and their edges at 3:1', async ({
    page,
    context,
  }) => {
    await openRoute(page, context, route);
    await openPanel(page);
    const ratios = await page.evaluate(() => {
      const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
      const lum = (c: number[]) => {
        const [r, g, b] = c.map((v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const ratio = (a: number[], b: number[]) => {
        const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
        return (x + 0.05) / (y + 0.05);
      };
      const panel = rgb(
        getComputedStyle(document.querySelector('app-collection-detail .cgf-clusters')!)
          .backgroundColor,
      );
      return Array.from(
        document.querySelectorAll<HTMLElement>(
          'app-collection-detail .cgf-clusters [data-chips="rarities"] button:not(.is-active)',
        ),
      ).map((e) => {
        const s = getComputedStyle(e);
        // What the eye gets: each colour composited over the panel at the chip's opacity.
        const op = Number(s.opacity);
        const seen = (c: string) => rgb(c).map((v, i) => v * op + panel[i] * (1 - op));
        return {
          letter: e.textContent!.trim(),
          opacity: op,
          ink: ratio(seen(s.color), seen(s.backgroundColor)),
          edge: ratio(seen(s.borderTopColor), panel),
        };
      });
    });
    expect(ratios.map((r) => r.letter)).toEqual(['C', 'U', 'R', 'M']);
    for (const r of ratios) {
      expect.soft(r.opacity, r.letter).toBe(1);
      expect.soft(r.ink, `${r.letter} letter on its fill`).toBeGreaterThanOrEqual(4.5);
      expect.soft(r.edge, `${r.letter} edge on the panel`).toBeGreaterThanOrEqual(3);
    }
  });
});
