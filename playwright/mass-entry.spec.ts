import { test, expect } from '@playwright/test';
import { openRoute, noUnansweredApi } from './support/open-route';

test('a wrapped Mass Entry filename leaves the focused download in view', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375');
  await page.setViewportSize({ width: 320, height: 667 });
  await page.route('**/api/preferences', (r) => r.fulfill({ json: {} }));
  await page.route('**/api/cards/sets', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/collections/*/export/limits', (r) =>
    r.fulfill({
      json: {
        presets: [
          {
            format: 'tcgplayer-mass-entry',
            warnings: [],
            fixed: ['Language, condition and board are not included.'],
          },
        ],
      },
    }),
  );
  await page.route('**/api/collections/*/export?format=tcgplayer-mass-entry', (r) =>
    r.fulfill({ contentType: 'text/plain', body: '6 Lightning Bolt [M11] 149' }),
  );
  const api = await openRoute(page, context, {
    id: 'collection-detail',
    path: '/collection/c0000000-0000-4000-8000-000000000001',
    signedIn: true,
    ready: '.ct-art',
  });
  await page.evaluate(() => document.documentElement.style.setProperty('--text-scale', '1.6'));
  await page.getByRole('button', { name: 'Export', exact: true }).tap();
  await page.getByRole('menuitem', { name: 'More formats…' }).tap();
  const download = page.getByRole('button', { name: 'Download TCGplayer Mass Entry file' });
  await expect(download).toHaveAccessibleDescription(
    'Language, condition and board are not included.',
  );
  // No empty band is drawn before a download (MtgEngine#419).
  expect(
    await page.locator('.export-status').evaluate((e) => e.getBoundingClientRect().height),
  ).toBe(0);
  await download.tap();
  await expect(page.locator('.export-status')).toHaveText(
    'collection-tcgplayer-mass-entry.txt downloaded.',
  );
  await expect(download).toBeFocused();
  await expect(download).toBeInViewport({ ratio: 1 });
  noUnansweredApi(api);
});
