import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import type { ApiLedger } from './mock-api';
import { openRoute } from './open-route';

const BINDER = 'c0000000-0000-4000-8000-000000000001';
const detail = readFileSync(join(__dirname, '..', 'fixtures', 'collection-detail.json'), 'utf8');

/**
 * Opens a collection's Add Cards panel from the fixtures, with the page's body font and text
 * scale set the way a reader's settings (or CI's DejaVu Sans) would set them.
 */
export async function openAddCardsPanel(
  page: Page,
  context: BrowserContext,
  type: { font: string | null; scale: string },
): Promise<{ pane: Locator; api: ApiLedger }> {
  const json = (body: string) => ({ contentType: 'application/json', body });
  await page.route(`**/api/collections/${BINDER}/query`, (r) => r.fulfill(json(detail)));
  await page.route('**/api/preferences', (r) => r.fulfill(json('{}')));
  await page.route('**/api/collections/*/filter-choices', (r) =>
    r.fulfill({ json: { types: ['Creature'], tags: [] } }),
  );
  for (const card of JSON.parse(detail).cards) {
    await page.route(`**/api/cards/${card.oracleId}/printings`, (r) => r.fulfill(json('[]')));
  }
  const api = await openRoute(page, context, {
    id: 'collection-detail',
    path: `/collection/${BINDER}`,
    ready: '.card-wrap',
    signedIn: true,
  });
  await page.evaluate(
    ([font, scale]) => {
      if (font) document.documentElement.style.setProperty('--font-body', font);
      document.documentElement.style.setProperty('--text-scale', scale ?? '1');
    },
    [type.font, type.scale],
  );
  await page.getByRole('button', { name: 'Add cards', exact: true }).click();
  const pane = page.locator('app-card-search-panel.is-open');
  await expect(pane.locator('.search-input')).toBeVisible();
  return { pane, api };
}
