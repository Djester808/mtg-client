import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { settleLayout, textScale } from './support/kit';
import { expectAtLeastPx } from './support/min-size';
import { noUnansweredApi, openRoute } from './support/open-route';
import { resize } from './support/sweep';

test('Owned details lets a keyboard user file the card at the end of a full location list', async ({
  page,
  context,
}, info) => {
  const desktop = info.project.name === 'desktop-1280';
  test.skip(!desktop && info.project.name !== 'se-375', 'One phone drives both narrow widths');
  const binder = JSON.parse(
    readFileSync(join(__dirname, 'fixtures', 'collection-detail.json'), 'utf8'),
  );
  const first = binder.cards[0];
  const locations = Array.from({ length: 200 }, (_, index) => ({
    id: String(index),
    name: index === 199 ? 'R'.repeat(64) : 'Box ' + index,
  }));
  const writes: Record<string, unknown>[] = [];
  for (const [url, json] of [
    ['**/api/preferences', {}],
    ['**/api/cards/sets', []],
    ['**/api/cards/*/printings', [{ ...first.cardDetails, scryfallId: first.scryfallId }]],
    ['**/api/cards/*/rulings', []],
    ['**/api/collections/owned', []],
    ['**/api/collections/*/rows', binder.cards],
    ['**/api/storage-locations', locations],
  ] as const)
    await page.route(url, (r) => r.fulfill({ json }));
  await page.route('**/api/explore/cards/*', (r) => r.fulfill({ status: 404, json: {} }));
  await page.route('**/api/collections/*/cards/*/metadata*', (r) => {
    if (r.request().method() === 'PUT') {
      writes.push(r.request().postDataJSON());
      return r.fulfill({ status: 204 });
    }
    return r.fulfill({
      json: { language: 'en', condition: 'NM', tags: [], storageLocationId: '0' },
    });
  });
  const api = await openRoute(page, context, {
    id: 'collection-detail',
    path: '/collection/' + binder.id,
    ready: '.card-wrap',
    signedIn: true,
  });
  await page.locator('app-card-tile .ct-art > button').first().press('Enter');
  await page.getByRole('tab', { name: 'Owned details' }).click();
  const trigger = page.getByRole('button', { name: 'Location: Box 0' });
  const search = page.getByRole('combobox', { name: 'Find or create a location' });
  const last = page.getByRole('option', { name: locations[199].name });
  // A one-line name keeps the trigger at exactly --ctl-h (MtgEngine#513). The window opens
  // scaled, so measure it at rest.
  await settleLayout(page);
  expect(await trigger.evaluate((el) => el.getBoundingClientRect().height)).toBe(desktop ? 36 : 44);
  for (const width of desktop ? [1280] : [375, 320]) {
    await resize(page, { width, height: desktop ? 800 : width === 320 ? 568 : 667 });
    await textScale(page, 1.6);
    await trigger.press('Enter');
    const initial = width < 640 ? page.getByRole('button', { name: 'Close locations' }) : search;
    await expect(initial).toBeFocused();
    // A phone sheet has a title and Close. A desktop list has neither, like every other dropdown.
    const close = page.getByRole('button', { name: 'Close locations' });
    if (width < 640) {
      await search.press('Tab');
      await expect(close).toBeFocused();
      await close.press('Shift+Tab');
    } else await expect(close).toHaveCount(0);
    await expect(search).toBeFocused();
    await expect(last).toBeAttached();
    await search.press('ArrowUp');
    await expect(last).toBeInViewport({ ratio: 0.99 });
    const list = page.getByRole('listbox', { name: 'Locations' });
    await settleLayout(page);
    expect(await list.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    expectAtLeastPx(
      await last.evaluate((el) => el.getBoundingClientRect().height),
      desktop ? 36 : 44,
    );
    await search.press('Escape');
    await expect(trigger).toBeFocused();
  }
  await trigger.press('Enter');
  await search.press('ArrowUp');
  await search.press('Enter');
  await expect(
    page.getByRole('button', { name: 'Location: ' + locations[199].name }),
  ).toBeFocused();
  // MtgEngine#513: the 64-character name wraps on the trigger instead of ending in "…", and
  // the chevron stays inside. A touch screen never shows the title tooltip.
  const chosen = page.getByRole('button', { name: 'Location: ' + locations[199].name });
  await settleLayout(page);
  const fit = await chosen.evaluate((button) => {
    const label = button.querySelector('span')!;
    const chevron = button.querySelector('.bi-chevron-down')!.getBoundingClientRect();
    const box = button.getBoundingClientRect();
    return {
      clipped: label.scrollWidth - label.clientWidth,
      ellipsis: getComputedStyle(label).textOverflow,
      chevronInside: chevron.right <= box.right && chevron.left >= box.left,
    };
  });
  expect(fit).toEqual({ clipped: 0, ellipsis: 'clip', chevronInside: true });
  expect(writes).toHaveLength(0);
  await page.getByRole('button', { name: 'Save card details' }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]['storageLocationId']).toBe('199');
  expect(writes[0]).not.toHaveProperty('quantity');
  noUnansweredApi(api);
});
