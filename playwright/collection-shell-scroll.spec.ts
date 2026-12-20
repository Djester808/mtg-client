import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { noUnansweredApi, openRoute } from './support/open-route';
import { resize } from './support/sweep';

// The binder page's shell clips sideways, and clipped content can still be scrolled from
// code: a focus call or scrollIntoView moved .detail-shell 16 px left on a phone and
// 100 px on a desktop, and it stayed there after the popover closed (MtgEngine#432). The
// page-level overflow audit cannot see this, since the document itself never got wider.

const fixture = (name: string) =>
  JSON.parse(readFileSync(join(__dirname, 'fixtures', name + '.json'), 'utf8'));

/** The shell's sideways scroll and its spare scroll width, together. */
const shell = (page: Page) =>
  page
    .locator('.detail-shell')
    .evaluate((el) => ({ scrollLeft: el.scrollLeft, spare: el.scrollWidth - el.clientWidth }));

test('the binder shell never scrolls sideways through Filters, View, a long location and the card modal', async ({
  page,
  context,
}, info) => {
  const desktop = info.project.name === 'desktop-1280';
  test.skip(!desktop && info.project.name !== 'se-375', 'one phone drives the narrow widths');
  const detail = fixture('collection-detail');
  const [box] = fixture('storage-locations');
  box.name = 'Long box of rares on the bottom shelf, second row from the left';
  const first = detail.cards[0];
  for (const [url, json] of [
    ['**/api/storage-locations', [box]],
    ['**/api/preferences', {}],
    ['**/api/cards/sets', []],
    ['**/api/cards/*/printings', [{ ...first.cardDetails, scryfallId: first.scryfallId }]],
    ['**/api/cards/*/rulings', []],
    ['**/api/collections/owned', []],
    ['**/api/collections/*/rows', detail.cards],
    ['**/api/collections/*/filter-choices', { types: [], tags: [] }],
    ['**/api/collections/*/cards/*/metadata*', { language: 'en', condition: 'NM', tags: [] }],
  ] as const)
    await page.route(url, (r) => r.fulfill({ json }));
  await page.route('**/api/explore/cards/*', (r) => r.fulfill({ status: 404, json: {} }));
  await page.route('**/api/collections/*/query', (r) => {
    const location = r.request().postDataJSON().location;
    const cards = location ? [{ ...first, storageLocationId: box.id }] : detail.cards;
    return r.fulfill({
      json: { ...detail, cards, pageData: { ...detail.pageData, total: cards.length } },
    });
  });
  const api = await openRoute(page, context, {
    id: 'collection-detail',
    path: '/collection/' + detail.id,
    ready: '.card-wrap',
    signedIn: true,
  });
  const still = async (step: string) =>
    expect(await shell(page), `${step} at ${page.viewportSize()!.width} px`).toEqual({
      scrollLeft: 0,
      spare: 0,
    });
  const remove = page.getByRole('button', { name: 'Remove Location: ' + box.name });
  for (const width of desktop ? [1280] : [320, 375, 414, 768]) {
    await resize(page, { width, height: desktop ? 800 : width === 320 ? 568 : 667 });
    await still('loaded');
    await page.locator('.filters-trigger').click();
    await expect(page.getByRole('combobox', { name: /^Location:/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await still('Filters opened and closed');
    await page.locator('.view-trigger').click();
    await expect(page.getByRole('combobox', { name: /^Group by:/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await still('View opened and closed');
    await page.locator('.filters-trigger').click();
    await page.getByRole('combobox', { name: /^Location:/ }).click();
    await page.getByRole('option', { name: box.name, exact: true }).click();
    await still('long Location chosen');
    await page.keyboard.press('Escape');
    await expect(remove).toBeVisible();
    await still('long Location token shown');
    await page.locator('app-card-tile .ct-art > button').first().press('Enter');
    const modal = page.getByRole('dialog', { name: first.cardDetails.name });
    await expect(modal).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(modal).toBeHidden();
    await still('card modal opened and closed');
    await remove.click();
    await expect(remove).toBeHidden();
    await still('Location removed');
  }
  noUnansweredApi(api);
});
