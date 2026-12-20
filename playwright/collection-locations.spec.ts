import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { noUnansweredApi, openRoute } from './support/open-route';

const fixture = (name: string) =>
  JSON.parse(readFileSync(join(__dirname, 'fixtures', name + '.json'), 'utf8'));
test('filters by a saved location or No location and groups without merging boxes', async ({
  page,
  context,
}, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'touch and keyboard');
  const detail = fixture('collection-detail');
  const [blue] = fixture('storage-locations');
  blue.name = 'A'.repeat(64);
  await page.route('**/api/storage-locations', (r) => r.fulfill({ json: [blue] }));
  detail.cards[0].storageLocationId = blue.id;
  const queries: Array<{
    location?: string;
    group?: string;
    groupSameCard?: boolean;
    page: number;
  }> = [];
  await page.route('**/api/collections/*/query', (r) => {
    const q = r.request().postDataJSON();
    queries.push(q);
    const cards = detail.cards.filter(
      (row: { storageLocationId?: string }) =>
        !q.location || (row.storageLocationId ?? 'none') === q.location,
    );
    return r.fulfill({
      json: { ...detail, cards, pageData: { ...detail.pageData, total: cards.length } },
    });
  });
  await page.route('**/api/preferences', (r) => r.fulfill({ json: {} }));
  await page.route('**/api/cards/*/printings', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/collections/*/filter-choices', (r) =>
    r.fulfill({ json: { types: [], tags: [] } }),
  );
  const api = await openRoute(page, context, {
    id: 'collection-detail',
    path: '/collection/' + detail.id,
    ready: '.card-wrap',
    signedIn: true,
  });
  if (info.project.name === 'se-375') {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.evaluate(() => document.documentElement.style.setProperty('--text-scale', '1.6'));
  }
  const option = (name: string) => page.getByRole('option', { name, exact: true });
  const choose = async (name: string) => {
    await page.locator('.filters-trigger').click();
    const field = page.getByRole('combobox', { name: /^Location:/ });
    await field.click();
    await option(name).click();
    await expect(field).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Remove Location: ' + name })).toBeVisible();
  };
  await choose(blue.name);
  await expect.poll(() => queries.at(-1)?.location).toBe(blue.id);
  await expect(page.locator('.card-wrap')).toHaveCount(1);
  await choose('No location');
  await expect.poll(() => queries.at(-1)?.location).toBe('none');
  await page.getByRole('button', { name: 'Remove Location: No location' }).click();
  await expect(page.locator('.card-wrap')).toHaveCount(2);
  expect(queries.at(-1)).not.toHaveProperty('location');
  await page.locator('.view-trigger').click();
  const merge = page.getByRole('switch', { name: 'Merge printings' });
  await merge.click();
  await expect(merge).toBeChecked();
  await page.getByRole('combobox', { name: /^Group by:/ }).click();
  await option('Location').click();
  await expect(merge).toBeDisabled();
  await expect(merge).not.toBeChecked();
  await expect(page.locator('#merge-hint')).toContainText('Paused');
  await page.keyboard.press('Escape');
  await expect
    .poll(() => queries.at(-1))
    .toMatchObject({ group: 'location', page: 1, groupSameCard: false });
  await expect(page.locator('.col-group-label')).toHaveText([blue.name, 'No location']);
  expect(
    await page
      .locator('.col-group-header')
      .first()
      .evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBe(0);
  await page.locator('.view-trigger').click();
  const groupBy = page.getByRole('combobox', { name: 'Group by: Location' });
  await groupBy.click();
  // Keys go to a menu that is open with the chosen option highlighted, never to a closed
  // trigger (Enter there would reopen it and the group would not change; MtgEngine#470).
  await expect(groupBy).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Home');
  await expect(page.locator('.app-menu-item.is-key-active')).toHaveText('No grouping');
  await page.keyboard.press('Enter');
  await expect(merge).toBeEnabled();
  await expect(merge).toBeChecked();
  await expect.poll(() => queries.at(-1)?.groupSameCard).toBe(true);
  noUnansweredApi(api);
});
