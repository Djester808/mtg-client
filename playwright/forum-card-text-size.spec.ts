import type { BrowserContext, Page } from '@playwright/test';
import {
  expect,
  fonts,
  noHorizontalScroll,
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

async function openPost(page: Page, context: BrowserContext) {
  await routeFixtures(page);
  await page.route(`**/api/forum/${FORUM_POST}*`, (r) =>
    r.fulfill({ contentType: 'application/json', body: forumPost() }),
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
  { mode: 'list', name: '.card-list-section .card-row .card-name', qty: '.card-row .card-qty' },
  { mode: 'text', name: '.text-row .text-name', qty: '.text-row .text-qty' },
] as const;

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
