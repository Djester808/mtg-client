import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { noUnansweredApi, openRoute } from './support/open-route';

// MtgEngine#495: the Add Cards panel's "Add or remove copies in" row has to keep the panel's
// side inset, the same left and right edges as the search field under it, at every width. The
// row once ran from x=0 to the panel's right edge at 375.

const BINDER = 'c0000000-0000-4000-8000-000000000001';
const route = {
  id: 'collection-detail',
  path: `/collection/${BINDER}`,
  ready: '.card-wrap',
  signedIn: true,
};
const detail = readFileSync(join(__dirname, 'fixtures', 'collection-detail.json'), 'utf8');

const WIDTHS = [
  320, 340, 360, 375, 380, 400, 414, 420, 440, 460, 480, 500, 520, 540, 560, 580, 600, 620, 639,
  640, 700, 768, 900, 1024, 1280, 1920,
];

for (const [label, font, scale, offline] of [
  ['default type', null, '1', false],
  ['DejaVu Sans at 200% text', '"DejaVu Sans", sans-serif', '2', false],
  ['offline, after a search', null, '1', true],
] as const) {
  test(`the Add Cards panel's language row shares the search field's edges (${label})`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'se-375', 'one project sweeps the widths itself');
    const json = (body: string) => ({ contentType: 'application/json', body });
    await page.route(`**/api/collections/${BINDER}/query`, (r) => r.fulfill(json(detail)));
    await page.route('**/api/preferences', (r) => r.fulfill(json('{}')));
    await page.route('**/api/collections/*/filter-choices', (r) =>
      r.fulfill({ json: { types: ['Creature'], tags: [] } }),
    );
    for (const card of JSON.parse(detail).cards) {
      await page.route(`**/api/cards/${card.oracleId}/printings`, (r) => r.fulfill(json('[]')));
    }
    const api = await openRoute(page, context, route);
    await page.evaluate(
      ([f, s]) => {
        if (f) document.documentElement.style.setProperty('--font-body', f);
        document.documentElement.style.setProperty('--text-scale', s);
      },
      [font, scale],
    );
    await page.getByRole('button', { name: 'Add cards', exact: true }).click();
    const pane = page.locator('app-card-search-panel.is-open');
    await expect(pane.locator('.search-input')).toBeVisible();
    if (offline) {
      await context.route(/\/api\/cards\/search|\/api\/cards\?/, (r) =>
        r.abort('internetdisconnected'),
      );
      await page.evaluate(() => {
        Object.defineProperty(Navigator.prototype, 'onLine', { get: () => false });
        window.dispatchEvent(new Event('offline'));
      });
      await pane.locator('.search-input').fill('Lightning');
      await expect(page.getByRole('status').filter({ hasText: /offline/ })).toBeVisible();
    }

    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 667 });
      await page.evaluate(() =>
        Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))),
      );
      const m = await pane.evaluate((el) => {
        const edges = (e: Element) => {
          const r = e.getBoundingClientRect();
          return { left: r.left, right: r.right };
        };
        const row = el.querySelector('app-copy-language-picker .copy-language')!;
        const field = el.querySelector('.search-input')!;
        const select = row.querySelector('app-select-menu')!;
        const label = row.querySelector('.copy-language-label')!;
        return {
          label: edges(label),
          select: edges(select),
          field: edges(field),
          labelClipped: label.scrollWidth > label.clientWidth,
          overflow: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
      expect(m.label.left, `label left at ${width}`).toBeCloseTo(m.field.left, 0);
      expect(m.select.right, `select right at ${width}`).toBeLessThanOrEqual(m.field.right + 0.5);
      expect(m.labelClipped, `label clipped at ${width}`).toBe(false);
      expect(m.overflow, `overflow at ${width}`).toBeLessThanOrEqual(0);
    }
    if (!offline) noUnansweredApi(api);
  });
}
