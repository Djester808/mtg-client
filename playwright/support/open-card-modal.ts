import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserContext, Page } from '@playwright/test';
import { openRoute } from './open-route';

/** Opens the first card of the host's fixture page in the card modal; one printing. */
export async function openFirstCard(page: Page, context: BrowserContext, host: string) {
  const detail = JSON.parse(
    readFileSync(join(__dirname, '..', 'fixtures', host + '-detail.json'), 'utf8'),
  );
  const card = detail.cards[0];
  await page.route('**/api/cards/*/printings', (r) =>
    r.fulfill({ json: [{ ...card.cardDetails, scryfallId: card.scryfallId }] }),
  );
  await page.route('**/api/preferences', (r) => r.fulfill({ json: {} }));
  await page.route('**/api/cards/sets', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/collections/*/rows', (r) => r.fulfill({ json: detail.cards }));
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
  await page
    .locator('.card-modal')
    .evaluate((modal) => Promise.all(modal.getAnimations().map((animation) => animation.finished)));
}
