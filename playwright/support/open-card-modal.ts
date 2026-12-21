import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserContext, Page } from '@playwright/test';
import { openRoute } from './open-route';
import { settle } from './settle';

type Row = Record<string, unknown> & { scryfallId: string; cardDetails: Record<string, unknown> };

/**
 * Opens the first card of the host's fixture page in the card modal. One printing, the
 * card's own, unless `printings` makes the list from it (the owned printing first).
 * `first` replaces that card's row, for a spec that needs data the fixture lacks.
 */
export async function openFirstCard(
  page: Page,
  context: BrowserContext,
  host: string,
  printings: (own: Record<string, unknown>) => Record<string, unknown>[] = (own) => [own],
  first: (row: Row) => Row = (row) => row,
) {
  const detail = JSON.parse(
    readFileSync(join(__dirname, '..', 'fixtures', host + '-detail.json'), 'utf8'),
  );
  const card = (detail.cards[0] = first(detail.cards[0]));
  const own = { ...card.cardDetails, scryfallId: card.scryfallId };
  await page.route('**/api/cards/*/printings', (r) => r.fulfill({ json: printings(own) }));
  await page.route('**/api/preferences', (r) => r.fulfill({ json: {} }));
  await page.route('**/api/cards/sets', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/collections/*/rows', (r) => r.fulfill({ json: detail.cards }));
  await page.route('**/api/collections/*/query', (r) => r.fulfill({ json: detail }));
  await page.route('**/api/collections/*/cards/*/metadata*', (r) =>
    r.fulfill({ json: { tags: ['Binder'], language: 'en', condition: 'NM' } }),
  );
  await openRoute(page, context, {
    id: host + '-detail',
    path: '/' + host + '/' + detail.id,
    signedIn: true,
    ready: '.ct-art',
  });
  await page.locator('.ct-art .card-open').first().press('Enter');
  await page.locator('.card-modal').waitFor();
  // The whole page, not the modal's own animations: a chip's border is still fading in when
  // the window has arrived, and a colour read then is the transparent start (MtgEngine#618).
  await settle(page);
}
